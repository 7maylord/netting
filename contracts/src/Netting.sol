// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, euint128, externalEuint64, externalEuint128} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @notice One firm's side of an invoice.
struct Side {
    address wallet; // the wallet the firm uses with this partner; nothing on chain ties it to the firm
    bool clears; // may this invoice be cleared in a loop?
    bytes11 code; // the firm's code, sealed for this wallet: only the clearer can open it, a copy is nonsense
    bytes32 codeKey; // the one-time public key the code is sealed with
    euint128 number; // the firm's secret number: the contract compares it, nobody can read it
}

/// @notice What a firm sends to take its side of an invoice or a pool.
struct SideInput {
    bool clears;
    bytes11 code;
    bytes32 codeKey;
    externalEuint128 number;
}

/// @dev The caller takes a side. Shared with GroupBuy. A number that is already on chain cannot be
///      sent again by someone else, because no wallet is ever allowed to use one.
function takeSide(SideInput calldata input, bytes calldata proof) returns (Side memory side) {
    side = Side(msg.sender, input.clears, input.code, input.codeKey, FHE.fromExternal(input.number, proof));
    FHE.allowThis(side.number);
}

/// @title Netting
/// @notice Private invoices between firms, private payments, and private clearing of debt loops.
///
/// Nobody on the chain can see who owes whom. A firm uses a different wallet with each trading
/// partner, so an invoice names two wallets that say nothing about the firms. What ties an invoice
/// to a firm is the firm's secret number, stored encrypted, which the contract compares under FHE.
///
/// A loop is a list of accepted invoices where the creditor of each is the debtor of the next, and
/// the last creditor is the debtor of the first (A owes B, B owes C, C owes A). `clear` subtracts
/// the smallest outstanding amount in the loop from every invoice in it. The amounts stay encrypted
/// the whole time. No money moves, and no firm's net position changes.
///
/// Guarantees:
///  - INV-1 A creditor issues an invoice with an encrypted amount and a public due date.
///  - INV-2 Only accepted (Active) invoices can be paid or cleared.
///  - INV-3 Only the two wallets on an invoice and the viewers that one of them names can decrypt
///          its amount and its balance. Nobody can decrypt a firm's secret number.
///  - INV-4 A payment reduces the balance by what really moved, never more.
///  - INV-5 The creditor can close an invoice.
///  - INV-6 A party can share one invoice with a viewer.
///  - ACC-1 A firm opens one account, and only with the signature of its own wallet. Money leaves
///          an account only as a payment on an invoice, or back to that wallet.
///  - ACC-2 A payment rewrites every balance in the groups of accounts it touches. It hides among
///          the accounts of those groups: a group with few firms in it hides little.
///  - ACC-3 Two accounts of one group never hold the same secret number, so a payment leaves one
///          account and arrives in one account.
///  - CLR-1 The clearer can submit a loop of 2 to 16 Active invoices. A firm can submit one too, if
///          every invoice in it is its own.
///  - CLR-2 The contract checks the loop under FHE. If it holds, the smallest amount in it is
///          subtracted from each invoice. If not, 0 is, and the chain does not show which it was.
///  - CLR-3 An invoice is cleared only while both sides allow it. Every firm in a loop learns the
///          amount taken, because it sees its own invoice go down by it. That is the balance of the
///          smallest invoice in the loop, so allowing it means that others can learn that balance.
///  - CLR-4 Clearing never changes a firm's net position.
///  - CLR-5 The creditors in a loop can decrypt the amount taken.
///
/// Public: that an invoice exists, its due date and status, which invoices were cleared together,
/// which firms have an account, and that money went into or out of one (not how much).
/// The clearer opens the sealed codes to find loops. It learns that one code owes another, but not
/// which firms they are, and no amounts.
contract Netting is ZamaBscConfig, IERC7984Receiver {
    // ------------------------------------------------------------------ types

    enum Status {
        None,
        Proposed,
        Active,
        Closed,
        Rejected
    }

    struct Invoice {
        Side creditor;
        Side debtor;
        uint64 dueDate;
        uint32 poolId; // 0 if issued directly
        Status status;
        euint64 original; // never changes
        euint64 outstanding; // goes down on pay and clear
    }

    struct Account {
        address owner; // the firm's own wallet
        address wallet; // the wallet the site derives for the firm; it can read the balance
        bytes32 key; // public key of `wallet` (x only, y is even): partners derive wallets from it
        euint128 number; // the firm's secret number
        euint64 balance;
    }

    struct Cycle {
        uint64 blockNumber;
        euint64 taken;
        uint32[] ids;
    }

    // ------------------------------------------------------------------ storage

    uint256 public constant MAX_CYCLE = 16;
    uint256 public constant MAX_VIEWERS = 4;
    uint256 public constant GROUP = 16; // accounts a payment hides among

    IERC7984 public immutable token;
    address public immutable owner;

    address public clearer;
    bytes32 public clearerKey; // public key of the clearer (x only): firms seal their codes to it
    bool public issuerSet;

    uint256 public invoiceCount;
    uint256 public accountCount;
    uint256 public cycleCount;

    mapping(uint256 => Invoice) private _invoices;
    mapping(uint256 => address[]) private _viewers;
    mapping(uint256 => Account) private _accounts;
    mapping(uint256 => Cycle) private _cycles;
    mapping(address => uint256) public accountIdOf; // by the firm's own wallet or its derived one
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
    event ClearingSet(uint256 indexed id, address indexed wallet, bool on);
    event CycleCleared(uint256 indexed cycleId, uint256[] ids);
    event AccountOpened(uint256 indexed id, address indexed owner, address indexed wallet);
    event Deposited(uint256 indexed id);
    event Withdrawn(uint256 indexed id);
    event IssuerSet(address indexed issuer);
    event ClearerSet(address indexed clearer, bytes32 key);

    // ------------------------------------------------------------------ errors

    error NotOwner();
    error NotIssuer();
    error NotToken();
    error NotAllowed();
    error IssuerAlreadySet();
    error ZeroAddress();
    error SelfInvoice();
    error UnknownInvoice(uint256 id);
    error NotCreditor(uint256 id);
    error NotDebtor(uint256 id);
    error NotParty(uint256 id);
    error BadStatus(uint256 id, Status status);
    error BadLength(uint256 length);
    error DuplicateInvoice(uint256 id);
    error ClearingOff(uint256 id);
    error HandleNotAllowed();
    error TooManyViewers(uint256 id);
    error AlreadyViewer(uint256 id, address viewer);
    error NoAccount();
    error HasAccount();
    error UnknownAccount(uint256 id);
    error UnknownGroup(uint256 group);
    error WrongKey();
    error BadSignature();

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

    /// @notice Names the wallet that finds and clears loops, and the key firms seal their codes to.
    ///         A new clearer cannot open codes that were sealed to the old one.
    function setClearer(address clearer_, bytes32 key) external {
        if (msg.sender != owner) revert NotOwner();
        clearer = clearer_;
        clearerKey = key;
        emit ClearerSet(clearer_, key);
    }

    // ------------------------------------------------------------------ invoices

    /// @notice INV-1. The caller (creditor) bills `debtor` an encrypted amount.
    /// @param debtor The wallet the other firm uses with the caller's firm. The site derives it.
    /// @param proof One proof for `amount` and `me.number`.
    function issue(address debtor, uint64 dueDate, externalEuint64 amount, SideInput calldata me, bytes calldata proof)
        external
        returns (uint256 id)
    {
        Side memory other;
        other.wallet = debtor;
        id = _create(takeSide(me, proof), other, FHE.fromExternal(amount, proof), dueDate, 0, Status.Proposed);
    }

    /// @notice GroupBuy only. The member agreed to the terms when it joined, so the invoice is Active.
    /// @dev The issuer must first call `FHE.allowTransient` for this contract on the amount and on
    ///      both numbers.
    function issueFromPool(Side calldata creditor, Side calldata debtor, euint64 amount, uint64 dueDate, uint32 poolId)
        external
        returns (uint256 id)
    {
        if (!isIssuer[msg.sender]) revert NotIssuer();
        if (!FHE.isAllowed(amount, address(this))) revert HandleNotAllowed();
        FHE.allowThis(creditor.number);
        FHE.allowThis(debtor.number);
        id = _create(creditor, debtor, amount, dueDate, poolId, Status.Active);
    }

    /// @notice INV-2. The debtor accepts a Proposed invoice.
    function accept(uint256 id, SideInput calldata me, bytes calldata proof) external {
        Invoice storage inv = _asDebtor(id, Status.Proposed);
        inv.debtor = takeSide(me, proof);
        inv.status = Status.Active;
        emit InvoiceAccepted(id);
    }

    /// @notice INV-2. The debtor rejects a Proposed invoice.
    function reject(uint256 id) external {
        _asDebtor(id, Status.Proposed).status = Status.Rejected;
        emit InvoiceRejected(id);
    }

    /// @notice INV-5. The creditor closes an Active invoice (paid or forgiven).
    function close(uint256 id) external {
        Invoice storage inv = _get(id);
        if (msg.sender != inv.creditor.wallet) revert NotCreditor(id);
        if (inv.status != Status.Active) revert BadStatus(id, inv.status);
        inv.status = Status.Closed;
        emit InvoiceClosed(id);
    }

    /// @notice INV-6. The creditor or the debtor lets `viewer` decrypt this invoice.
    function share(uint256 id, address viewer) external {
        Invoice storage inv = _get(id);
        (address creditor, address debtor) = (inv.creditor.wallet, inv.debtor.wallet);
        if (msg.sender != creditor && msg.sender != debtor) revert NotParty(id);
        if (viewer == address(0)) revert ZeroAddress();
        if (viewer == creditor || viewer == debtor) revert AlreadyViewer(id, viewer);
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

    // ------------------------------------------------------------------ accounts

    /// @notice What a firm's own wallet signs to open its account.
    function openingMessage(address wallet) public view returns (string memory) {
        return string.concat(
            "Open my Netting account.\n\nThis costs nothing and moves no money. Netting will send transactions for my firm from the wallet ",
            Strings.toChecksumHexString(wallet),
            ".\n\nContract: ",
            Strings.toChecksumHexString(address(this)),
            "\nChain: ",
            Strings.toString(block.chainid)
        );
    }

    /// @notice ACC-1. Opens the account of `owner_`. The caller is the wallet the site derived for it.
    /// @param key The caller's public key: x only, with an even y.
    /// @param signature `openingMessage(msg.sender)`, signed by `owner_`.
    function openAccount(
        address owner_,
        bytes32 key,
        externalEuint128 number,
        bytes calldata proof,
        bytes calldata signature
    ) external returns (uint256 id) {
        if (accountIdOf[owner_] != 0 || accountIdOf[msg.sender] != 0) revert HasAccount();
        // With a zero hash and r = s = x, ecrecover returns the address of the public key x itself.
        if (ecrecover(bytes32(0), 27, key, key) != msg.sender) revert WrongKey();
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(bytes(openingMessage(msg.sender)));
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError || signer != owner_) revert BadSignature();

        id = ++accountCount;
        accountIdOf[owner_] = id;
        accountIdOf[msg.sender] = id;
        Account storage a = _accounts[id];
        a.owner = owner_;
        a.wallet = msg.sender;
        a.key = key;
        a.number = _freeNumber(id, FHE.fromExternal(number, proof));
        FHE.allowThis(a.number);
        a.balance = FHE.asEuint64(0);
        _grantBalance(a);
        emit AccountOpened(id, owner_, msg.sender);
    }

    /// @notice Money in. The token calls this after a `confidentialTransferAndCall` to this contract.
    /// @param data The account to credit: `abi.encode(uint256 id)`. Anyone can pay into any account.
    function onConfidentialTransferReceived(address, address, euint64 amount, bytes calldata data)
        external
        returns (ebool accepted)
    {
        if (msg.sender != address(token)) revert NotToken();
        uint256 id = abi.decode(data, (uint256));
        Account storage a = _accounts[id];
        if (a.owner == address(0)) revert UnknownAccount(id);
        a.balance = FHE.add(a.balance, amount); // at most the token's supply: no overflow
        _grantBalance(a);
        emit Deposited(id);
        accepted = FHE.asEbool(true);
        FHE.allowTransient(accepted, msg.sender);
    }

    /// @notice ACC-1. Money out: up to the whole balance, always to the firm's own wallet.
    function withdraw(externalEuint64 amount, bytes calldata proof) external {
        uint256 id = accountIdOf[msg.sender];
        if (id == 0) revert NoAccount();
        Account storage a = _accounts[id];
        euint64 out = FHE.min(FHE.fromExternal(amount, proof), a.balance);
        a.balance = FHE.sub(a.balance, out);
        _grantBalance(a);
        FHE.allowTransient(out, address(token));
        token.confidentialTransfer(a.owner, out); // this contract holds the sum of all accounts
        emit Withdrawn(id);
    }

    /// @notice INV-4, ACC-2. The debtor pays up to the outstanding balance, from its firm's account
    ///         to the creditor's. If the account holds less than that, nothing moves.
    /// @param from The group of accounts the debtor's is in (accounts 1 to 16 are group 0).
    /// @param to The group the creditor's account is in. With a wrong group nothing moves.
    function pay(uint256 id, uint256 from, uint256 to, externalEuint64 amount, bytes calldata proof) external {
        Invoice storage inv = _asDebtor(id, Status.Active);
        euint64 want = FHE.min(FHE.fromExternal(amount, proof), inv.outstanding);
        euint64 moved = _move(from, to, inv.debtor.number, inv.creditor.number, want);
        inv.outstanding = FHE.sub(inv.outstanding, moved);
        _grantInvoice(id, inv);
        emit InvoicePaid(id);
    }

    // ------------------------------------------------------------------ clearing

    /// @notice CLR-3. Lets (or stops) loops go through these invoices. Each side decides for itself.
    function setClearing(uint256[] calldata ids, bool on) external {
        for (uint256 i; i < ids.length; ++i) {
            Invoice storage inv = _get(ids[i]);
            if (msg.sender == inv.creditor.wallet) inv.creditor.clears = on;
            else if (msg.sender == inv.debtor.wallet) inv.debtor.clears = on;
            else revert NotParty(ids[i]);
            emit ClearingSet(ids[i], msg.sender, on);
        }
    }

    /// @notice CLR-1, CLR-2. Clears one loop of invoices.
    /// @param ids Invoice ids in loop order: the creditor of ids[i] is the debtor of ids[i + 1], and
    ///        the creditor of the last is the debtor of ids[0].
    function clear(uint256[] calldata ids) external returns (uint256 cycleId) {
        uint256 k = ids.length;
        if (k < 2 || k > MAX_CYCLE) revert BadLength(k);
        for (uint256 i; i < k; ++i) {
            uint256 id = ids[i];
            for (uint256 j; j < i; ++j) {
                if (ids[j] == id) revert DuplicateInvoice(id);
            }
            Invoice storage inv = _get(id);
            if (inv.status != Status.Active) revert BadStatus(id, inv.status);
            if (!inv.creditor.clears || !inv.debtor.clears) revert ClearingOff(id);
            // A firm learns whether a loop with its invoice in it was real. If it could put a
            // stranger's invoice in, it could test who is on it.
            if (msg.sender != clearer && msg.sender != inv.creditor.wallet && msg.sender != inv.debtor.wallet) {
                revert NotAllowed();
            }
        }

        euint64 taken = _loopMinimum(ids);
        FHE.allowThis(taken);
        cycleId = ++cycleCount;
        Cycle storage c = _cycles[cycleId];
        c.blockNumber = uint64(block.number);
        c.taken = taken;
        for (uint256 i; i < k; ++i) {
            Invoice storage inv = _invoices[ids[i]];
            inv.outstanding = FHE.sub(inv.outstanding, taken); // taken <= every outstanding: no underflow
            _grantInvoice(ids[i], inv);
            FHE.allow(taken, inv.creditor.wallet);
            c.ids.push(uint32(ids[i]));
        }
        emit CycleCleared(cycleId, ids);
    }

    // ------------------------------------------------------------------ views

    function invoiceOf(uint256 id) external view returns (Invoice memory) {
        return _invoices[id];
    }

    function accountOf(uint256 id) external view returns (Account memory) {
        return _accounts[id];
    }

    function cycleOf(uint256 id) external view returns (Cycle memory) {
        return _cycles[id];
    }

    function viewersOf(uint256 id) external view returns (address[] memory) {
        return _viewers[id];
    }

    // ------------------------------------------------------------------ internal: invoices

    function _create(
        Side memory creditor,
        Side memory debtor,
        euint64 value,
        uint64 dueDate,
        uint32 poolId,
        Status status
    ) internal returns (uint256 id) {
        if (creditor.wallet == address(0) || debtor.wallet == address(0)) revert ZeroAddress();
        if (creditor.wallet == debtor.wallet) revert SelfInvoice();
        id = ++invoiceCount;
        Invoice storage inv = _invoices[id];
        inv.creditor = creditor;
        inv.debtor = debtor;
        inv.dueDate = dueDate;
        inv.poolId = poolId;
        inv.status = status;
        inv.original = value;
        inv.outstanding = value;
        _grantInvoice(id, inv);
        emit InvoiceIssued(id, creditor.wallet, debtor.wallet, dueDate, poolId);
    }

    function _get(uint256 id) internal view returns (Invoice storage inv) {
        inv = _invoices[id];
        if (inv.status == Status.None) revert UnknownInvoice(id);
    }

    function _asDebtor(uint256 id, Status status) internal view returns (Invoice storage inv) {
        inv = _get(id);
        if (msg.sender != inv.debtor.wallet) revert NotDebtor(id);
        if (inv.status != status) revert BadStatus(id, inv.status);
    }

    /// @dev INV-3. Every new handle is allowed to this contract, the two wallets and the viewers.
    function _grantInvoice(uint256 id, Invoice storage inv) internal {
        FHE.allowThis(inv.original);
        FHE.allow(inv.original, inv.creditor.wallet);
        FHE.allow(inv.original, inv.debtor.wallet);
        FHE.allowThis(inv.outstanding);
        FHE.allow(inv.outstanding, inv.creditor.wallet);
        FHE.allow(inv.outstanding, inv.debtor.wallet);
        address[] storage list = _viewers[id];
        for (uint256 i; i < list.length; ++i) {
            FHE.allow(inv.original, list[i]);
            FHE.allow(inv.outstanding, list[i]);
        }
    }

    /// @dev CLR-2. The smallest amount in the loop, or 0 if the invoices do not form one. Works in
    ///      pairs, so the sequential depth grows with log2 of the length.
    function _loopMinimum(uint256[] calldata ids) internal returns (euint64) {
        uint256 n = ids.length;
        euint64[] memory least = new euint64[](n);
        ebool[] memory linked = new ebool[](n);
        for (uint256 i; i < n; ++i) {
            Invoice storage inv = _invoices[ids[i]];
            least[i] = inv.outstanding;
            linked[i] = FHE.eq(inv.creditor.number, _invoices[ids[(i + 1) % n]].debtor.number);
        }
        for (; n > 1; n = (n + 1) / 2) {
            for (uint256 j; j < n / 2; ++j) {
                least[j] = FHE.min(least[2 * j], least[2 * j + 1]);
                linked[j] = FHE.and(linked[2 * j], linked[2 * j + 1]);
            }
            if (n % 2 == 1) (least[n / 2], linked[n / 2]) = (least[n - 1], linked[n - 1]);
        }
        return FHE.select(linked[0], least[0], FHE.asEuint64(0));
    }

    // ------------------------------------------------------------------ internal: accounts

    /// @dev Only the firm (and this contract) can decrypt its balance.
    function _grantBalance(Account storage a) internal {
        FHE.allowThis(a.balance);
        FHE.allow(a.balance, a.wallet);
    }

    /// @dev The first and the last account of a group. The newest group can be part full.
    function _group(uint256 group) internal view returns (uint256 first, uint256 last) {
        // Dividing the count, not multiplying `group`, so that no value of it can overflow.
        if (accountCount == 0 || group > (accountCount - 1) / GROUP) revert UnknownGroup(group);
        first = group * GROUP + 1;
        last = first + GROUP - 1;
        if (last > accountCount) last = accountCount;
    }

    /// @dev ACC-3. `number`, or a random one if an earlier account in the group of `id` has it.
    function _freeNumber(uint256 id, euint128 number) internal returns (euint128) {
        ebool taken = FHE.asEbool(false);
        for (uint256 i = id - ((id - 1) % GROUP); i < id; ++i) {
            taken = FHE.or(taken, FHE.eq(_accounts[i].number, number));
        }
        return FHE.select(taken, FHE.randEuint128(), number);
    }

    /// @dev Moves `want` from the account that holds `payer` to the one that holds `payee`: all of it,
    ///      or 0 if the payer has less, or if one of them is not in the group it should be in.
    function _move(uint256 from, uint256 to, euint128 payer, euint128 payee, euint64 want)
        internal
        returns (euint64 moved)
    {
        ebool[] memory pays = _find(from, payer);
        ebool[] memory gets = _find(to, payee);
        euint64 have = _balance(from, pays);
        moved = FHE.select(FHE.and(FHE.le(want, have), _any(gets)), want, FHE.asEuint64(0));
        _write(from, pays, FHE.sub(have, moved));
        // Read after the first write: one firm can be both.
        _write(to, gets, FHE.add(_balance(to, gets), moved));
        _grantGroup(from);
        if (to != from) _grantGroup(to);
    }

    /// @dev For each account of the group, an encrypted yes or no: is `number` its number?
    function _find(uint256 group, euint128 number) internal returns (ebool[] memory hit) {
        (uint256 first, uint256 last) = _group(group);
        hit = new ebool[](last - first + 1);
        for (uint256 i; i < hit.length; ++i) {
            hit[i] = FHE.eq(_accounts[first + i].number, number);
        }
    }

    function _any(ebool[] memory hit) internal returns (ebool found) {
        found = hit[0];
        for (uint256 i = 1; i < hit.length; ++i) {
            found = FHE.or(found, hit[i]);
        }
    }

    /// @dev The balance of the account that was found, or 0.
    function _balance(uint256 group, ebool[] memory hit) internal returns (euint64 value) {
        value = FHE.asEuint64(0);
        for (uint256 i; i < hit.length; ++i) {
            value = FHE.select(hit[i], _accounts[group * GROUP + 1 + i].balance, value);
        }
    }

    /// @dev ACC-2. Every account of the group gets a new ciphertext. Only the found one gets `value`.
    function _write(uint256 group, ebool[] memory hit, euint64 value) internal {
        for (uint256 i; i < hit.length; ++i) {
            Account storage a = _accounts[group * GROUP + 1 + i];
            a.balance = FHE.select(hit[i], value, a.balance);
        }
    }

    function _grantGroup(uint256 group) internal {
        (uint256 first, uint256 last) = _group(group);
        for (uint256 i = first; i <= last; ++i) {
            _grantBalance(_accounts[i]);
        }
    }
}
