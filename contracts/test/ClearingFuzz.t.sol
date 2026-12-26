// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";

/// @dev CLR-1 and CLR-2 with random amounts and loop sizes.
contract ClearingFuzzTest is NettingBase {
    function testFuzz_Clear_ThreeFirms(uint64 x, uint64 y, uint64 z) public {
        address[] memory firms = firmList(3);
        uint64[] memory amts = new uint64[](3);
        (amts[0], amts[1], amts[2]) = (x, y, z);
        _check(firms, amts);
    }

    function testFuzz_Clear_AnySize(uint8 rawK, uint256 seed) public {
        uint256 k = 2 + (uint256(rawK) % 15); // 2..16
        address[] memory firms = firmList(k);
        uint64[] memory amts = new uint64[](k);
        for (uint256 i; i < k; ++i) {
            amts[i] = uint64(uint256(keccak256(abi.encode(seed, i))));
            if (seed % 3 == 0) amts[i] %= 1_000; // small values make equal minimums likely
        }
        _check(firms, amts);
    }

    /// Any one invoice swapped for one between two other firms: nothing may move.
    function testFuzz_Clear_AnyBreakTakesNothing(uint8 rawK, uint8 rawAt, uint64 amount) public {
        uint256 k = 3 + (uint256(rawK) % 6); // 3..8
        address[] memory firms = firmList(k);
        uint64[] memory amts = new uint64[](k);
        for (uint256 i; i < k; ++i) {
            amts[i] = amount;
        }
        uint256[] memory ids = makeLoop(firms, amts);
        ids[rawAt % k] = issueActive(outsider, bola, amount);
        clear(ids);
        for (uint256 i; i < k; ++i) {
            assertEq(outstanding(ids[i]), amount);
        }
    }

    function _check(address[] memory firms, uint64[] memory amts) internal {
        uint256 k = firms.length;
        uint64 min = type(uint64).max;
        for (uint256 i; i < k; ++i) {
            if (amts[i] < min) min = amts[i];
        }
        uint256[] memory ids = makeLoop(firms, amts);
        assertEq(plaintextOf(netting.cycleOf(clear(ids)).taken), min, "taken");
        bool someZero;
        for (uint256 i; i < k; ++i) {
            uint64 left = outstanding(ids[i]);
            assertEq(left, amts[i] - min, "outstanding = old - min");
            assertLe(left, amts[i], "never grows");
            assertEq(original(ids[i]), amts[i], "original unchanged");
            if (left == 0) someZero = true;
        }
        assertTrue(someZero, "at least one edge is 0");
    }
}
