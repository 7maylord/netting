// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {euint64} from "encrypted-types/EncryptedTypes.sol";

/// @dev CLR-4 and INV-4 as a property over random sequences of issue, pay and clear.
///
/// For every firm: (owed to it) - (owed by it) + (token balance) must equal
/// (start balance) + (sum of originals as creditor) - (sum of originals as debtor).
/// Paying moves value from a receivable into a balance, clearing cancels equal amounts on both
/// sides, so neither may change this number. The test also checks the token supply is conserved.
///
/// Implemented as a fuzzed sequence (not forge's invariant runner), because each step needs the
/// FHE test helpers to encrypt inputs.
contract ClearingInvariantTest is NettingBase {
    uint256 internal constant N = 4;
    uint64 internal constant START = 1_000_000;

    address[N] internal firms;
    uint256[] internal ids;
    mapping(address => int256) internal expected;
    uint256 internal clears;
    uint256 internal pays;

    function setUp() public override {
        super.setUp();
        // A forge test is one transaction, so handle depth keeps growing across the whole
        // sequence; on chain each step is its own transaction. Per-call budgets are in HCU.t.sol.
        disableHCULimits();
        for (uint256 i; i < N; ++i) {
            firms[i] = address(uint160(0xF2000 + i));
            fund(firms[i], START);
            expected[firms[i]] = int256(uint256(START));
        }
        address[] memory all = new address[](N);
        for (uint256 i; i < N; ++i) {
            all[i] = firms[i];
        }
        consentAll(all);
    }

    function testFuzz_Sequence_NetPositionConserved(uint256 seed) public {
        _run(seed);
    }

    /// Fixed seeds, to show the sequence really reaches pay and clear steps.
    function test_Sequence_ExercisesPayAndClear() public {
        for (uint256 s; s < 3; ++s) {
            _run(s);
        }
        assertGt(pays, 0, "no pay step ran");
        assertGt(clears, 0, "no clear step ran");
    }

    function _run(uint256 seed) internal {
        for (uint256 step; step < 24; ++step) {
            uint256 r = uint256(keccak256(abi.encode(seed, step)));
            uint256 op = r % 3;
            if (op == 0 || ids.length < 3) _issue(r);
            else if (op == 1) _pay(r);
            else _clearTriangle(r);
            _assertConserved();
        }
    }

    function _issue(uint256 r) internal {
        uint256 i = (r >> 8) % N;
        uint256 j = (i + 1 + ((r >> 16) % (N - 1))) % N; // j != i
        uint64 amount = uint64((r >> 32) % 5_000);
        uint256 id = issueActive(firms[i], firms[j], amount);
        ids.push(id);
        expected[firms[i]] += int256(uint256(amount));
        expected[firms[j]] -= int256(uint256(amount));
    }

    function _pay(uint256 r) internal {
        uint256 id = ids[(r >> 8) % ids.length];
        (, address debtor,,,) = netting.invoiceOf(id);
        uint64 amount = uint64((r >> 32) % 6_000); // sometimes more than outstanding
        pay(debtor, id, amount);
        ++pays;
    }

    /// Picks a random triangle of firms and clears it if three matching invoices exist.
    function _clearTriangle(uint256 r) internal {
        uint256 a = (r >> 8) % N;
        uint256 b = (a + 1) % N;
        uint256 c = (a + 2) % N;
        uint256 e1 = _find(firms[b], firms[a]); // a owes b
        uint256 e2 = _find(firms[c], firms[b]); // b owes c
        uint256 e3 = _find(firms[a], firms[c]); // c owes a
        if (e1 == 0 || e2 == 0 || e3 == 0) {
            // try a 2-loop instead
            uint256 f1 = _find(firms[b], firms[a]);
            uint256 f2 = _find(firms[a], firms[b]);
            if (f1 != 0 && f2 != 0) {
                netting.clear(ids2(f1, f2));
                ++clears;
            }
            return;
        }
        netting.clear(ids3(e1, e2, e3));
        ++clears;
    }

    function _find(address creditor, address debtor) internal view returns (uint256) {
        for (uint256 i = ids.length; i > 0; --i) {
            (address cr, address db,,,) = netting.invoiceOf(ids[i - 1]);
            if (cr == creditor && db == debtor) return ids[i - 1];
        }
        return 0;
    }

    function _assertConserved() internal {
        int256 sumBalances;
        for (uint256 f; f < N; ++f) {
            address firm = firms[f];
            int256 net = int256(uint256(balanceOf(firm)));
            sumBalances += net;
            for (uint256 i; i < ids.length; ++i) {
                (address cr, address db,,,) = netting.invoiceOf(ids[i]);
                int256 o = int256(uint256(outstanding(ids[i])));
                if (cr == firm) net += o;
                if (db == firm) net -= o;
                assertGe(o, 0);
            }
            assertEq(net, expected[firm], "net position");
        }
        assertEq(sumBalances, int256(uint256(START) * N), "token supply");
    }
}
