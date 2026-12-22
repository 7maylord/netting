// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice Plaintext model of Netting's clearing rules and GroupBuy's tier rule, fuzzed by medusa.
/// @dev NOT the deployed code. Encrypted values are plain uint64 here, because medusa cannot run
///      the Zama FHE mock (it needs Foundry-only cheatcodes). Keep the rules below in step with
///      src/Netting.sol and src/GroupBuy.sol by hand. The Foundry suite tests the real contracts.
///      Run: cd contracts/medusa && medusa fuzz  (solc >= 0.8.27 on PATH)
contract NettingModel {
    enum Status {
        None,
        Proposed,
        Active,
        Closed
    }

    struct Invoice {
        address creditor;
        address debtor;
        Status status;
        uint64 original;
        uint64 outstanding;
    }

    uint256 internal constant MAX_CYCLE = 16;
    address[4] internal firms = [address(0x10000), address(0x20000), address(0x30000), address(0x40000)];

    Invoice[] internal invoices;
    mapping(address => mapping(address => bool)) public trusts;

    // Ghost: each firm's net position (owed minus owes over Active invoices), updated only by
    // accept, pay and close. Clearing must never move it (CLR-4).
    mapping(address => int256) internal ghostNet;

    // ------------------------------------------------------------- Netting rules (msg.sender = firm)

    function issue(uint8 debtorIdx, uint64 amount) external {
        address debtor = firms[debtorIdx % 4];
        require(debtor != msg.sender);
        invoices.push(Invoice(msg.sender, debtor, Status.Proposed, amount, amount));
    }

    function accept(uint256 id) external {
        Invoice storage a = _get(id);
        require(msg.sender == a.debtor && a.status == Status.Proposed);
        a.status = Status.Active;
        _ghost(a, int256(uint256(a.outstanding)));
    }

    function close(uint256 id) external {
        Invoice storage a = _get(id);
        require(msg.sender == a.creditor && a.status == Status.Active);
        a.status = Status.Closed;
        _ghost(a, -int256(uint256(a.outstanding)));
    }

    function pay(uint256 id, uint64 amount) external {
        Invoice storage a = _get(id);
        require(msg.sender == a.debtor && a.status == Status.Active);
        uint64 moved = amount < a.outstanding ? amount : a.outstanding;
        a.outstanding -= moved;
        _ghost(a, -int256(uint256(moved)));
    }

    function setClearingPeer(uint8 peerIdx, bool on) external {
        trusts[msg.sender][firms[peerIdx % 4]] = on;
    }

    /// Same checks as Netting.clear; `idx` picks invoices by index so loops are easy to hit.
    function clear(uint8[] calldata idx) external {
        uint256 k = idx.length;
        require(k >= 2 && k <= MAX_CYCLE && invoices.length > 0);
        uint256[] memory ids = new uint256[](k);
        for (uint256 i; i < k; ++i) {
            ids[i] = idx[i] % invoices.length;
        }

        address[] memory loopFirms = new address[](k);
        uint64 m = type(uint64).max;
        for (uint256 i; i < k; ++i) {
            for (uint256 j; j < i; ++j) {
                require(ids[j] != ids[i]);
            }
            Invoice storage a = invoices[ids[i]];
            require(a.status == Status.Active);
            require(a.creditor == invoices[ids[(i + 1) % k]].debtor);
            loopFirms[i] = a.creditor;
            if (a.outstanding < m) m = a.outstanding;
        }
        for (uint256 i; i < k; ++i) {
            for (uint256 j; j < k; ++j) {
                require(loopFirms[i] == loopFirms[j] || trusts[loopFirms[i]][loopFirms[j]]);
            }
        }

        // M-1 oracle, computed independently from both parties of every invoice (not just the
        // creditors the rule above uses): every party must trust every other party in the loop.
        for (uint256 i; i < k; ++i) {
            Invoice storage a = invoices[ids[i]];
            for (uint256 j; j < k; ++j) {
                Invoice storage b = invoices[ids[j]];
                _assertTrust(a.creditor, b.creditor);
                _assertTrust(a.creditor, b.debtor);
                _assertTrust(a.debtor, b.creditor);
                _assertTrust(a.debtor, b.debtor);
            }
        }

        for (uint256 i; i < k; ++i) {
            invoices[ids[i]].outstanding -= m;
        }
    }

    // ------------------------------------------------------------- GroupBuy tier rule

    /// For any tiers GroupBuy.openPool accepts, a bigger pool total never gives a dearer unit
    /// price (L-1). `tierAt` mirrors the select loop in GroupBuy.close.
    function checkTierPriceNeverRises(uint64[3] calldata qty, uint64[3] calldata price, uint8 n, uint64 t1, uint64 t2)
        external
        pure
    {
        n = n % 3 + 1;
        for (uint256 i; i < n; ++i) {
            if (qty[i] == 0 || price[i] == 0 || price[i] > 1e12) return;
            if (i > 0 && (qty[i] <= qty[i - 1] || price[i] >= price[i - 1])) return; // openPool rule
        }
        if (t1 > t2) (t1, t2) = (t2, t1);
        uint256 a = _tierAt(qty, n, t1);
        uint256 b = _tierAt(qty, n, t2);
        assert(b >= a);
        if (a > 0) assert(price[b - 1] <= price[a - 1]);
    }

    // ------------------------------------------------------------- properties

    /// CLR-4: clearing never changes any firm's net position.
    function property_netPositionConserved() external view returns (bool) {
        int256[4] memory net;
        for (uint256 i; i < invoices.length; ++i) {
            Invoice storage a = invoices[i];
            if (a.status != Status.Active) continue;
            net[_idx(a.creditor)] += int256(uint256(a.outstanding));
            net[_idx(a.debtor)] -= int256(uint256(a.outstanding));
        }
        for (uint256 f; f < 4; ++f) {
            if (net[f] != ghostNet[firms[f]]) return false;
        }
        return true;
    }

    /// INV-4 / CLR-2: no balance ever exceeds the original amount (no underflow wrap).
    function property_outstandingNeverAboveOriginal() external view returns (bool) {
        for (uint256 i; i < invoices.length; ++i) {
            if (invoices[i].outstanding > invoices[i].original) return false;
        }
        return true;
    }

    // ------------------------------------------------------------- internal

    function _get(uint256 id) internal view returns (Invoice storage) {
        require(invoices.length > 0);
        return invoices[id % invoices.length];
    }

    function _ghost(Invoice storage a, int256 d) internal {
        ghostNet[a.creditor] += d;
        ghostNet[a.debtor] -= d;
    }

    function _assertTrust(address f, address g) internal view {
        assert(f == g || trusts[f][g]);
    }

    function _idx(address f) internal view returns (uint256) {
        for (uint256 i; i < 4; ++i) {
            if (firms[i] == f) return i;
        }
        revert();
    }

    function _tierAt(uint64[3] calldata qty, uint256 n, uint64 total) internal pure returns (uint256 t) {
        for (uint256 i; i < n; ++i) {
            if (total >= qty[i]) t = i + 1;
        }
    }
}
