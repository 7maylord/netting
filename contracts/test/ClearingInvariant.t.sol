// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";

/// @dev CLR-4, INV-4 and ACC-3 as a property over random sequences of issue, pay and clear.
///
/// For every firm: (owed to it) - (owed by it) + (account balance) must equal
/// (start balance) + (sum of originals as creditor) - (sum of originals as debtor).
/// Paying moves value from a receivable into a balance, clearing cancels equal amounts on both
/// sides, so neither may change this number. Loops that are not loops are thrown in too, and
/// must change nothing. The test also checks that the accounts add up to the tokens the contract holds.
///
/// Implemented as a fuzzed sequence (not forge's invariant runner), because each step needs the
/// FHE test helpers to encrypt inputs.
contract ClearingInvariantTest is NettingBase {
    uint256 internal constant FIRMS = 4;
    uint64 internal constant START = 1_000_000;

    struct Edge {
        uint256 id;
        address creditor;
        address debtor;
    }

    address[] internal firms;
    Edge[] internal edges;
    mapping(address => int256) internal expected;
    uint256 internal clears;
    uint256 internal pays;
    uint256 internal falseLoops;

    function setUp() public override {
        super.setUp();
        firms = firmList(FIRMS);
        for (uint256 i; i < FIRMS; ++i) {
            fund(firms[i], START);
            expected[firms[i]] = int256(uint256(START));
        }
    }

    function testFuzz_Sequence_NetPositionConserved(uint256 seed) public {
        _run(seed);
    }

    /// Fixed seeds, to show the sequence really reaches every kind of step.
    function test_Sequence_ExercisesEveryStep() public {
        for (uint256 s; s < 3; ++s) {
            _run(s);
        }
        assertGt(pays, 0, "no pay step ran");
        assertGt(clears, 0, "no clear step ran");
        assertGt(falseLoops, 0, "no false loop was tried");
    }

    function _run(uint256 seed) internal {
        for (uint256 step; step < 24; ++step) {
            uint256 r = uint256(keccak256(abi.encode(seed, step)));
            uint256 op = r % 4;
            if (op == 0 || edges.length < 3) _issue(r);
            else if (op == 1) _pay(r);
            else if (op == 2) _clearTriangle(r);
            else _clearAnything(r);
            _assertConserved();
        }
    }

    function _issue(uint256 r) internal {
        uint256 i = (r >> 8) % FIRMS;
        uint256 j = (i + 1 + ((r >> 16) % (FIRMS - 1))) % FIRMS; // j != i
        uint64 amount = uint64((r >> 32) % 5_000);
        edges.push(Edge(issueActive(firms[i], firms[j], amount), firms[i], firms[j]));
        expected[firms[i]] += int256(uint256(amount));
        expected[firms[j]] -= int256(uint256(amount));
    }

    function _pay(uint256 r) internal {
        Edge memory e = edges[(r >> 8) % edges.length];
        uint64 amount = uint64((r >> 32) % 6_000); // sometimes more than outstanding
        pay(e.debtor, e.creditor, e.id, amount);
        ++pays;
    }

    /// Picks a random triangle of firms and clears it if three matching invoices exist.
    function _clearTriangle(uint256 r) internal {
        uint256 a = (r >> 8) % FIRMS;
        uint256 b = (a + 1) % FIRMS;
        uint256 c = (a + 2) % FIRMS;
        uint256 e1 = _find(firms[b], firms[a]); // a owes b
        uint256 e2 = _find(firms[c], firms[b]); // b owes c
        uint256 e3 = _find(firms[a], firms[c]); // c owes a
        uint256 back = _find(firms[a], firms[b]); // b owes a: a 2-loop instead
        if (e1 != 0 && e2 != 0 && e3 != 0) clear(ids3(e1, e2, e3));
        else if (e1 != 0 && back != 0) clear(ids2(e1, back));
        else return;
        ++clears;
    }

    /// Any three different invoices, whether or not they go round.
    function _clearAnything(uint256 r) internal {
        uint256 n = edges.length;
        uint256 i = (r >> 8) % n;
        Edge[3] memory e = [edges[i], edges[(i + 1) % n], edges[(i + 2) % n]];
        bool loop = e[0].creditor == e[1].debtor && e[1].creditor == e[2].debtor && e[2].creditor == e[0].debtor;
        uint256 cycle = clear(ids3(e[0].id, e[1].id, e[2].id));
        if (loop) return;
        assertEq(plaintextOf(netting.cycleOf(cycle).taken), 0, "a false loop took something");
        ++falseLoops;
    }

    function _find(address creditor, address debtor) internal view returns (uint256) {
        for (uint256 i = edges.length; i > 0; --i) {
            if (edges[i - 1].creditor == creditor && edges[i - 1].debtor == debtor) return edges[i - 1].id;
        }
        return 0;
    }

    function _assertConserved() internal {
        int256 sumBalances;
        for (uint256 f; f < FIRMS; ++f) {
            address who = firms[f];
            int256 net = int256(uint256(balanceOf(who)));
            sumBalances += net;
            for (uint256 i; i < edges.length; ++i) {
                if (edges[i].creditor != who && edges[i].debtor != who) continue;
                int256 o = int256(uint256(outstanding(edges[i].id)));
                net += edges[i].creditor == who ? o : -o;
            }
            assertEq(net, expected[who], "net position");
        }
        assertEq(sumBalances, int256(uint256(START) * FIRMS), "accounts");
        assertEq(tokensOf(address(netting)), START * FIRMS, "tokens held");
    }
}
