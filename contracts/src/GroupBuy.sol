// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint8, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Netting, Side, SideInput, takeSide} from "./Netting.sol";

/// @title GroupBuy
/// @notice Firms pool encrypted orders to reach a supplier's wholesale price tier.
///
/// Guarantees:
///  - GB-1 A supplier opens a pool with 1 to 3 public price tiers, a deadline and credit days.
///  - GB-2 A member enters, changes or cancels an encrypted order before the deadline. It joins from
///         the wallet it uses with this supplier, so nobody else can tell which firm it is.
///  - GB-3 At close, only the tier reached becomes public. The pool total stays encrypted,
///         and nobody (not even the supplier) can decrypt it.
///  - GB-4 If a tier is reached, each member gets an Active invoice in Netting for
///         order x tier price, payable to the supplier.
///  - GB-5 The supplier can decrypt an order only after the pool succeeds.
///
/// Public: the supplier, the pool terms, the number of members and the tier reached.
/// Orders are capped at MAX_ORDER units under FHE (a larger order counts as MAX_ORDER), so that
/// order x price always fits in 64 bits.
contract GroupBuy is ZamaBscConfig {
    // ------------------------------------------------------------------ types

    enum PoolState {
        None,
        Open,
        Closing,
        Succeeded,
        Failed
    }

    enum MemberState {
        None,
        Active,
        Cancelled
    }

    struct Tier {
        uint64 minQty;
        uint64 unitPrice;
    }

    struct Pool {
        Side supplier;
        uint64 deadline;
        uint64 creditDays;
        uint8 tierCount;
        uint8 tierReached; // 0 = not set or failed; 1..tierCount after finalize
        PoolState state;
        uint32 activeMembers;
        uint256 nextToInvoice;
        euint64 total; // only this contract is allowed
        euint8 tierHandle; // publicly decryptable after close
    }

    // ------------------------------------------------------------------ storage

    uint8 public constant MAX_TIERS = 3;
    uint64 public constant MAX_ORDER = 1_000_000; // units
    uint64 public constant MAX_UNIT_PRICE = 1_000_000_000_000; // token base units
    uint64 public constant MAX_CREDIT_DAYS = 365;

    Netting public immutable netting;

    uint256 public poolCount;
    mapping(uint256 => Pool) private _pools;
    mapping(uint256 => Tier[MAX_TIERS]) private _tiers;
    mapping(uint256 => address[]) private _members;
    mapping(uint256 => mapping(address => MemberState)) public memberState;
    mapping(uint256 => mapping(address => Side)) private _sideOf;
    mapping(uint256 => mapping(address => euint64)) private _orderOf;
    mapping(uint256 => mapping(address => uint256)) public invoiceOf; // pool => member => invoice id

    // ------------------------------------------------------------------ events

    event PoolOpened(uint256 indexed poolId, address indexed supplier, uint64 deadline, uint64 creditDays);
    event Joined(uint256 indexed poolId, address indexed member);
    event OrderChanged(uint256 indexed poolId, address indexed member);
    event OrderCancelled(uint256 indexed poolId, address indexed member);
    event PoolClosing(uint256 indexed poolId, bytes32 tierHandle);
    event PoolFinalized(uint256 indexed poolId, uint8 tierReached, bool succeeded);
    event MemberInvoiced(uint256 indexed poolId, address indexed member, uint256 invoiceId);

    // ------------------------------------------------------------------ errors

    error ZeroAddress();
    error BadTiers();
    error BadDeadline();
    error BadCreditDays();
    error UnknownPool(uint256 poolId);
    error BadState(uint256 poolId, PoolState state);
    error DeadlinePassed(uint256 poolId);
    error DeadlineNotReached(uint256 poolId);
    error AlreadyMember(uint256 poolId, address member);
    error NotMember(uint256 poolId, address member);
    error SupplierCannotJoin(uint256 poolId);
    error BadTier(uint8 tier);
    error PoolTooLarge(uint256 poolId);

    // ------------------------------------------------------------------ setup

    constructor(Netting netting_) {
        if (address(netting_) == address(0)) revert ZeroAddress();
        netting = netting_;
    }

    // ------------------------------------------------------------------ pools

    /// @notice GB-1. The caller (supplier) opens a pool. Tiers must have rising quantities and
    ///         falling unit prices. `proof` is for `me.number`.
    function openPool(
        Tier[] calldata tiers,
        uint64 deadline,
        uint64 creditDays,
        SideInput calldata me,
        bytes calldata proof
    ) external returns (uint256 poolId) {
        uint256 n = tiers.length;
        if (n == 0 || n > MAX_TIERS) revert BadTiers();
        if (deadline <= block.timestamp) revert BadDeadline();
        if (creditDays > MAX_CREDIT_DAYS) revert BadCreditDays();
        for (uint256 i; i < n; ++i) {
            Tier calldata t = tiers[i];
            if (t.minQty == 0 || t.unitPrice == 0 || t.unitPrice > MAX_UNIT_PRICE) revert BadTiers();
            // L-1: a higher tier must be cheaper per unit, or a supplier could join from a second
            // address to push the pool into a dearer tier.
            if (i > 0 && (t.minQty <= tiers[i - 1].minQty || t.unitPrice >= tiers[i - 1].unitPrice)) revert BadTiers();
        }

        poolId = ++poolCount;
        Pool storage p = _pools[poolId];
        p.supplier = takeSide(me, proof);
        p.deadline = deadline;
        p.creditDays = creditDays;
        p.tierCount = uint8(n);
        p.state = PoolState.Open;
        p.total = FHE.asEuint64(0);
        FHE.allowThis(p.total);
        for (uint256 i; i < n; ++i) {
            _tiers[poolId][i] = tiers[i];
        }
        emit PoolOpened(poolId, msg.sender, deadline, creditDays);
    }

    /// @notice GB-2. Join with an encrypted order (units). A cancelled member can join again.
    /// @param proof One proof for `qty` and `me.number`.
    function join(uint256 poolId, externalEuint64 qty, SideInput calldata me, bytes calldata proof) external {
        Pool storage p = _openPool(poolId);
        if (msg.sender == p.supplier.wallet) revert SupplierCannotJoin(poolId);
        MemberState s = memberState[poolId][msg.sender];
        if (s == MemberState.Active) revert AlreadyMember(poolId, msg.sender);
        if (s == MemberState.None) _members[poolId].push(msg.sender);
        memberState[poolId][msg.sender] = MemberState.Active;
        ++p.activeMembers;
        _sideOf[poolId][msg.sender] = takeSide(me, proof);

        euint64 order = _capped(FHE.fromExternal(qty, proof));
        _setOrder(poolId, msg.sender, order);
        p.total = FHE.add(p.total, order);
        FHE.allowThis(p.total);
        emit Joined(poolId, msg.sender);
    }

    /// @notice GB-2. Replace the caller's order before the deadline.
    function changeOrder(uint256 poolId, externalEuint64 qty, bytes calldata proof) external {
        Pool storage p = _openPool(poolId);
        if (memberState[poolId][msg.sender] != MemberState.Active) revert NotMember(poolId, msg.sender);
        euint64 old = _orderOf[poolId][msg.sender];
        euint64 order = _capped(FHE.fromExternal(qty, proof));
        _setOrder(poolId, msg.sender, order);
        p.total = FHE.add(FHE.sub(p.total, old), order); // old is part of total: no underflow
        FHE.allowThis(p.total);
        emit OrderChanged(poolId, msg.sender);
    }

    /// @notice GB-2. Cancel the caller's order before the deadline.
    function cancelOrder(uint256 poolId) external {
        Pool storage p = _openPool(poolId);
        if (memberState[poolId][msg.sender] != MemberState.Active) revert NotMember(poolId, msg.sender);
        memberState[poolId][msg.sender] = MemberState.Cancelled;
        --p.activeMembers;
        p.total = FHE.sub(p.total, _orderOf[poolId][msg.sender]);
        FHE.allowThis(p.total);
        emit OrderCancelled(poolId, msg.sender);
    }

    /// @notice GB-3. After the deadline, anyone computes the tier reached and makes only the
    ///         tier index publicly decryptable.
    function close(uint256 poolId) external {
        Pool storage p = _get(poolId);
        if (p.state != PoolState.Open) revert BadState(poolId, p.state);
        if (block.timestamp <= p.deadline) revert DeadlineNotReached(poolId);

        euint8 t = FHE.asEuint8(0);
        for (uint8 i; i < p.tierCount; ++i) {
            t = FHE.select(FHE.ge(p.total, _tiers[poolId][i].minQty), FHE.asEuint8(i + 1), t);
        }
        p.tierHandle = FHE.makePubliclyDecryptable(t);
        FHE.allowThis(t);
        p.state = PoolState.Closing;
        emit PoolClosing(poolId, euint8.unwrap(t));
    }

    /// @notice GB-3. Anyone submits the public decryption of the tier with the KMS proof.
    ///         The state change stops a second call (checkSignatures alone does not stop replay).
    function finalize(uint256 poolId, uint8 tier, bytes calldata decryptionProof) external {
        Pool storage p = _get(poolId);
        if (p.state != PoolState.Closing) revert BadState(poolId, p.state);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint8.unwrap(p.tierHandle);
        FHE.checkSignatures(handles, abi.encode(tier), decryptionProof);
        if (tier > p.tierCount) revert BadTier(tier);

        p.tierReached = tier;
        bool ok = tier > 0;
        p.state = ok ? PoolState.Succeeded : PoolState.Failed;
        emit PoolFinalized(poolId, tier, ok);
    }

    /// @notice GB-4, GB-5. Issues the next `count` member invoices in Netting, and lets the
    ///         supplier decrypt those orders. Anyone can call this; batches keep HCU in limits.
    function invoiceBatch(uint256 poolId, uint256 count) external returns (uint256 issued) {
        Pool storage p = _get(poolId);
        if (p.state != PoolState.Succeeded) revert BadState(poolId, p.state);
        if (poolId > type(uint32).max) revert PoolTooLarge(poolId);
        Side memory supplier = p.supplier;
        FHE.allowTransient(supplier.number, address(netting));
        uint64 price = _tiers[poolId][p.tierReached - 1].unitPrice;
        uint64 due = p.deadline + p.creditDays * 1 days;
        address[] storage list = _members[poolId];
        uint256 i = p.nextToInvoice;
        uint256 end = i + count;
        if (end > list.length) end = list.length;

        for (; i < end; ++i) {
            address member = list[i];
            if (memberState[poolId][member] != MemberState.Active) continue;
            _invoiceMember(poolId, supplier, member, price, due);
            ++issued;
        }
        p.nextToInvoice = i;
    }

    // ------------------------------------------------------------------ views

    function poolOf(uint256 poolId)
        external
        view
        returns (
            address supplier,
            uint64 deadline,
            uint64 creditDays,
            uint8 tierCount,
            uint8 tierReached,
            PoolState state,
            uint32 activeMembers,
            uint256 nextToInvoice
        )
    {
        Pool storage p = _pools[poolId];
        return (
            p.supplier.wallet,
            p.deadline,
            p.creditDays,
            p.tierCount,
            p.tierReached,
            p.state,
            p.activeMembers,
            p.nextToInvoice
        );
    }

    function tierOf(uint256 poolId, uint8 index) external view returns (Tier memory) {
        return _tiers[poolId][index];
    }

    function membersOf(uint256 poolId) external view returns (address[] memory) {
        return _members[poolId];
    }

    function orderOf(uint256 poolId, address member) external view returns (euint64) {
        return _orderOf[poolId][member];
    }

    function totalOf(uint256 poolId) external view returns (euint64) {
        return _pools[poolId].total;
    }

    function tierHandleOf(uint256 poolId) external view returns (euint8) {
        return _pools[poolId].tierHandle;
    }

    // ------------------------------------------------------------------ internal

    function _get(uint256 poolId) internal view returns (Pool storage p) {
        p = _pools[poolId];
        if (p.state == PoolState.None) revert UnknownPool(poolId);
    }

    function _openPool(uint256 poolId) internal view returns (Pool storage p) {
        p = _get(poolId);
        if (p.state != PoolState.Open) revert BadState(poolId, p.state);
        if (block.timestamp > p.deadline) revert DeadlinePassed(poolId);
    }

    function _invoiceMember(uint256 poolId, Side memory supplier, address member, uint64 price, uint64 due) internal {
        euint64 order = _orderOf[poolId][member];
        euint64 amount = FHE.mul(order, price);
        FHE.allowTransient(amount, address(netting));
        Side memory debtor = _sideOf[poolId][member];
        FHE.allowTransient(debtor.number, address(netting));
        uint256 invoiceId = netting.issueFromPool(supplier, debtor, amount, due, uint32(poolId));
        invoiceOf[poolId][member] = invoiceId;
        FHE.allow(order, supplier.wallet);
        emit MemberInvoiced(poolId, member, invoiceId);
    }

    function _capped(euint64 qty) internal returns (euint64) {
        return FHE.min(qty, MAX_ORDER);
    }

    function _setOrder(uint256 poolId, address member, euint64 order) internal {
        _orderOf[poolId][member] = order;
        FHE.allowThis(order);
        FHE.allow(order, member);
    }
}
