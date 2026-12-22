// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @title Netting
/// @notice Private invoices between firms, and private clearing of debt loops.
///
/// A loop is a list of accepted invoices where each creditor is the debtor of the next invoice,
/// and the last creditor is the debtor of the first invoice (A owes B, B owes C, C owes A).
/// `clear` subtracts the smallest outstanding amount in the loop from every invoice in it.
/// The amounts stay encrypted the whole time. No money moves, and no firm's net position changes.
///
/// Guarantees (see docs/PRD.md):
///  - INV-1 A creditor issues an invoice with an encrypted amount and a public due date.
///  - INV-2 Only accepted (Active) invoices can be paid or cleared.
///  - INV-3 Only the creditor, the debtor and viewers that one of them names can decrypt
///          the amount and the outstanding balance.
///  - INV-4 A payment reduces the balance by what really moved, never more.
///  - INV-5 The creditor can close an invoice.
///  - INV-6 A party can share one invoice with a viewer.
///  - CLR-1 Anyone can submit a loop of 2 to 16 Active invoices. The contract checks the loop.
///  - CLR-2 The smallest amount in the loop is subtracted from each invoice, under FHE.
///  - CLR-3 A loop is cleared only if every firm in it trusts every other firm in it. Each firm
///          in a loop learns the loop minimum, so a firm names the peers it accepts that from.
///          (A global on/off flag let any counterparty pick a loop and learn the amount of an
///          invoice between two other firms.)
///  - CLR-4 Clearing never changes a firm's net position.
///  - CLR-5 Each firm can decrypt its own total cleared amount.
///
/// Public: who owes whom, due dates, invoice status, clearing peers and which invoices were
/// cleared together. Every firm in a cleared loop learns the loop minimum, because it sees
/// its own invoice go down by that amount.
contract Netting is ZamaBscConfig {
    // ------------------------------------------------------------------ types

    enum Status {
        None,
        Proposed,
        Active,
        Closed,
        Rejected
    }

    struct Invoice {
        address creditor;
        address debtor;
        uint64 dueDate;
        Status status;
        uint32 poolId; // 0 if issued directly
        euint64 original; // never changes
        euint64 outstanding; // goes down on pay and clear
    }

    // ------------------------------------------------------------------ storage

    uint8 public constant MAX_CYCLE = 16;
    uint8 public constant MAX_VIEWERS = 4;

    IERC7984 public immutable token;
    address public immutable owner;

    uint256 public invoiceCount;
    uint256 public cycleCount;
    bool public issuerSet;

    mapping(uint256 => Invoice) private _invoices;
    mapping(uint256 => address[]) private _viewers;
    mapping(address => mapping(address => bool)) public trusts; // firm => peer => may share a loop
    mapping(address => euint64) private _clearedTotal;
    mapping(address => bool) public isIssuer;

    // ------------------------------------------------------------------ events

    event InvoiceIssued(
        uint256 indexed id, address indexed creditor, address indexed debtor, uint64 dueDate, uint32 poolId
    );
    event InvoiceAccepted(uint256 indexed id);
    event InvoiceRejected(uint256 indexed id);
    event InvoiceClosed(uint256 indexed id);
    event InvoicePaid(uint256 indexed id);
    event InvoiceShared(uint256 indexed id, address indexed viewer);
    event PeerSet(address indexed firm, address indexed peer, bool on);
    event CycleCleared(uint256 indexed cycleId, uint256[] ids);
    event IssuerSet(address indexed issuer);

    // ------------------------------------------------------------------ errors

    error NotOwner();
    error NotIssuer();
    error IssuerAlreadySet();
    error ZeroAddress();
    error SelfInvoice();
    error UnknownInvoice(uint256 id);
    error NotCreditor(uint256 id);
    error NotDebtor(uint256 id);
    error NotParty(uint256 id);
    error BadStatus(uint256 id, Status status);
    error BadLength(uint256 length);
    error NotACycle(uint256 index);
    error DuplicateInvoice(uint256 id);
    error NotTrusted(address firm, address peer);
    error HandleNotAllowed();
    error TooManyViewers(uint256 id);
    error AlreadyViewer(uint256 id, address viewer);

    // ------------------------------------------------------------------ setup

    constructor(IERC7984 token_) {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = token_;
        owner = msg.sender;
    }

    /// @notice Lets one contract (the GroupBuy) issue accepted invoices. The owner can call this once.
    function setIssuer(address issuer) external {
        if (msg.sender != owner) revert NotOwner();
        if (issuerSet) revert IssuerAlreadySet();
        if (issuer == address(0)) revert ZeroAddress();
        issuerSet = true;
        isIssuer[issuer] = true;
        emit IssuerSet(issuer);
    }

    // ------------------------------------------------------------------ invoices

    /// @notice INV-1. The caller (creditor) bills `debtor` an encrypted amount.
    function issue(address debtor, externalEuint64 amount, bytes calldata proof, uint64 dueDate)
        external
        returns (uint256 id)
    {
        euint64 value = FHE.fromExternal(amount, proof);
        id = _create(msg.sender, debtor, value, dueDate, 0, Status.Proposed);
    }

    /// @notice GroupBuy only. The member agreed to the terms when it joined, so the invoice is Active.
    /// @dev The issuer must call `FHE.allowTransient(amount, address(this))` first.
    function issueFromPool(address creditor, address debtor, euint64 amount, uint64 dueDate, uint32 poolId)
        external
        returns (uint256 id)
    {
        if (!isIssuer[msg.sender]) revert NotIssuer();
        if (!FHE.isAllowed(amount, address(this))) revert HandleNotAllowed();
        id = _create(creditor, debtor, amount, dueDate, poolId, Status.Active);
    }

    /// @notice INV-2. The debtor accepts a Proposed invoice.
    function accept(uint256 id) external {
        Invoice storage inv = _get(id);
        if (msg.sender != inv.debtor) revert NotDebtor(id);
        if (inv.status != Status.Proposed) revert BadStatus(id, inv.status);
        inv.status = Status.Active;
        emit InvoiceAccepted(id);
    }

    /// @notice INV-2. The debtor rejects a Proposed invoice.
    function reject(uint256 id) external {
        Invoice storage inv = _get(id);
        if (msg.sender != inv.debtor) revert NotDebtor(id);
        if (inv.status != Status.Proposed) revert BadStatus(id, inv.status);
        inv.status = Status.Rejected;
        emit InvoiceRejected(id);
    }

    /// @notice INV-5. The creditor closes an Active invoice (paid or forgiven).
    function close(uint256 id) external {
        Invoice storage inv = _get(id);
        if (msg.sender != inv.creditor) revert NotCreditor(id);
        if (inv.status != Status.Active) revert BadStatus(id, inv.status);
        inv.status = Status.Closed;
        emit InvoiceClosed(id);
    }

    /// @notice INV-4. The debtor pays up to the outstanding balance in the confidential token.
    /// @dev The debtor must first call `token.setOperator(address(this), until)`. ERC-7984 moves 0
    ///      if the balance is too low, so the invoice goes down only by the amount that moved.
    function pay(uint256 id, externalEuint64 amount, bytes calldata proof) external returns (euint64 moved) {
        Invoice storage inv = _get(id);
        if (msg.sender != inv.debtor) revert NotDebtor(id);
        if (inv.status != Status.Active) revert BadStatus(id, inv.status);

        euint64 want = FHE.min(FHE.fromExternal(amount, proof), inv.outstanding);
        FHE.allowTransient(want, address(token));
        moved = token.confidentialTransferFrom(inv.debtor, inv.creditor, want);
        inv.outstanding = FHE.sub(inv.outstanding, moved);
        _grantInvoice(id, inv);
        emit InvoicePaid(id);
    }

    /// @notice INV-6. The creditor or the debtor lets `viewer` decrypt this invoice.
    function share(uint256 id, address viewer) external {
        Invoice storage inv = _get(id);
        if (msg.sender != inv.creditor && msg.sender != inv.debtor) revert NotParty(id);
        if (viewer == address(0)) revert ZeroAddress();
        if (viewer == inv.creditor || viewer == inv.debtor) revert AlreadyViewer(id, viewer);
        address[] storage list = _viewers[id];
        uint256 n = list.length;
        if (n >= MAX_VIEWERS) revert TooManyViewers(id);
        for (uint256 i; i < n; ++i) {
            if (list[i] == viewer) revert AlreadyViewer(id, viewer);
        }
        list.push(viewer);
        FHE.allow(inv.original, viewer);
        FHE.allow(inv.outstanding, viewer);
        emit InvoiceShared(id, viewer);
    }

    // ------------------------------------------------------------------ clearing

    /// @notice CLR-3. Lets (or stops) the caller's invoices be cleared in loops with `peers`.
    function setClearingPeers(address[] calldata peers, bool on) external {
        for (uint256 i; i < peers.length; ++i) {
            trusts[msg.sender][peers[i]] = on;
            emit PeerSet(msg.sender, peers[i], on);
        }
    }

    /// @notice CLR-1, CLR-2. Clears one loop of invoices. Anyone can call this.
    /// @param ids Invoice ids in loop order: creditor of ids[i] is the debtor of ids[i + 1],
    ///        and the creditor of the last id is the debtor of ids[0].
    function clear(uint256[] calldata ids) external returns (uint256 cycleId) {
        uint256 k = ids.length;
        if (k < 2 || k > MAX_CYCLE) revert BadLength(k);

        euint64[] memory values = new euint64[](k);
        address[] memory firms = new address[](k); // creditor of ids[i]; every firm is one
        for (uint256 i; i < k; ++i) {
            uint256 id = ids[i];
            for (uint256 j; j < i; ++j) {
                if (ids[j] == id) revert DuplicateInvoice(id);
            }
            Invoice storage a = _get(id);
            if (a.status != Status.Active) revert BadStatus(id, a.status);
            Invoice storage b = _invoices[ids[(i + 1) % k]];
            if (a.creditor != b.debtor) revert NotACycle(i);
            firms[i] = a.creditor;
            values[i] = a.outstanding;
        }
        // ponytail: k^2 trust reads (240 at k = 16); fine at MAX_CYCLE, revisit if it grows
        for (uint256 i; i < k; ++i) {
            for (uint256 j; j < k; ++j) {
                if (firms[i] != firms[j] && !trusts[firms[i]][firms[j]]) revert NotTrusted(firms[i], firms[j]);
            }
        }

        euint64 m = _minTree(values);
        for (uint256 i; i < k; ++i) {
            Invoice storage a = _invoices[ids[i]];
            a.outstanding = FHE.sub(a.outstanding, m); // m <= every outstanding: no underflow
            _grantInvoice(ids[i], a);
            _addCleared(a.creditor, m);
        }

        cycleId = ++cycleCount;
        emit CycleCleared(cycleId, ids);
    }

    // ------------------------------------------------------------------ views

    function invoiceOf(uint256 id)
        external
        view
        returns (address creditor, address debtor, uint64 dueDate, Status status, uint32 poolId)
    {
        Invoice storage inv = _invoices[id];
        return (inv.creditor, inv.debtor, inv.dueDate, inv.status, inv.poolId);
    }

    function statusOf(uint256 id) external view returns (Status) {
        return _invoices[id].status;
    }

    function originalOf(uint256 id) external view returns (euint64) {
        return _invoices[id].original;
    }

    function outstandingOf(uint256 id) external view returns (euint64) {
        return _invoices[id].outstanding;
    }

    function clearedTotalOf(address firm) external view returns (euint64) {
        return _clearedTotal[firm];
    }

    function viewersOf(uint256 id) external view returns (address[] memory) {
        return _viewers[id];
    }

    // ------------------------------------------------------------------ internal

    function _create(address creditor, address debtor, euint64 value, uint64 dueDate, uint32 poolId, Status status)
        internal
        returns (uint256 id)
    {
        if (creditor == address(0) || debtor == address(0)) revert ZeroAddress();
        if (creditor == debtor) revert SelfInvoice();
        id = ++invoiceCount;
        Invoice storage inv = _invoices[id];
        inv.creditor = creditor;
        inv.debtor = debtor;
        inv.dueDate = dueDate;
        inv.status = status;
        inv.poolId = poolId;
        inv.original = value;
        inv.outstanding = value;
        _grantInvoice(id, inv);
        emit InvoiceIssued(id, creditor, debtor, dueDate, poolId);
    }

    function _get(uint256 id) internal view returns (Invoice storage inv) {
        inv = _invoices[id];
        if (inv.status == Status.None) revert UnknownInvoice(id);
    }

    /// @dev INV-3. Every new handle is allowed to this contract, the two parties and the viewers.
    function _grantInvoice(uint256 id, Invoice storage inv) internal {
        FHE.allowThis(inv.original);
        FHE.allow(inv.original, inv.creditor);
        FHE.allow(inv.original, inv.debtor);
        FHE.allowThis(inv.outstanding);
        FHE.allow(inv.outstanding, inv.creditor);
        FHE.allow(inv.outstanding, inv.debtor);
        address[] storage list = _viewers[id];
        for (uint256 i; i < list.length; ++i) {
            FHE.allow(inv.original, list[i]);
            FHE.allow(inv.outstanding, list[i]);
        }
    }

    /// @dev CLR-5. Only the firm (and this contract) can decrypt its cleared total.
    function _addCleared(address firm, euint64 m) internal {
        euint64 current = _clearedTotal[firm];
        euint64 next;
        if (FHE.isInitialized(current)) {
            next = FHE.add(current, m);
        } else {
            // Handles are derived from their inputs, so firms with the same clearing history
            // would share one handle (and one ACL entry). A firm-specific salt that cancels out
            // (wrapping add then sub) gives each firm its own handle on its first clearing.
            uint64 salt = uint64(uint160(firm));
            next = FHE.sub(FHE.add(m, salt), salt);
        }
        _clearedTotal[firm] = next;
        FHE.allowThis(next);
        FHE.allow(next, firm);
    }

    /// @dev Pairwise min, so the sequential depth is ceil(log2 k) min operations, not k - 1.
    function _minTree(euint64[] memory values) internal returns (euint64) {
        uint256 n = values.length;
        while (n > 1) {
            uint256 half = n / 2;
            for (uint256 j; j < half; ++j) {
                values[j] = FHE.min(values[2 * j], values[2 * j + 1]);
            }
            if (n % 2 == 1) {
                values[half] = values[n - 1];
                n = half + 1;
            } else {
                n = half;
            }
        }
        return values[0];
    }
}
