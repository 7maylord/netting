// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {GroupBuy} from "../src/GroupBuy.sol";
import {externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {console} from "forge-std/console.sol";

/// @dev FHE cost (HCU) of each call, measured alone, against the testnet defaults:
///      20,000,000 HCU per transaction and 5,000,000 HCU sequential depth (TRD section 4).
abstract contract HCUBase is NettingBase {
    uint256 internal constant TX_CAP = 20_000_000;
    uint256 internal constant DEPTH_CAP = 5_000_000;

    function _within(string memory what, FhevmHCUMeter memory m) internal pure {
        console.log(what, m.transaction, m.maxHandle);
        assertLt(m.transaction, TX_CAP, string.concat(what, ": tx cap"));
        assertLt(m.maxHandle, DEPTH_CAP, string.concat(what, ": depth cap"));
    }

    /// Each firm's invoice has been through `history` pay steps first, so the handles carry depth
    /// from earlier transactions, as on chain (depth restarts per transaction).
    function _clearLoop(uint256 k, bool firstClearing) internal returns (FhevmHCUMeter memory m) {
        address[] memory firms = firmList(k);
        uint64[] memory amts = new uint64[](k);
        for (uint256 i; i < k; ++i) {
            amts[i] = uint64(1_000 + i);
        }
        consentAll(firms);
        uint256[] memory ids = makeLoop(firms, amts);
        if (!firstClearing) {
            // Clear a 2-loop for every firm first, so cleared totals already exist.
            for (uint256 i; i < k; ++i) {
                uint256 a = issueActive(firms[i], firms[(i + 1) % k], 5);
                uint256 b = issueActive(firms[(i + 1) % k], firms[i], 5);
                resetHCU();
                netting.clear(ids2(a, b));
            }
        }
        resetHCU();
        netting.clear(ids);
        m = lastHCU();
    }
}

contract HCUNettingTest is HCUBase {
    function test_HCU_Issue() public {
        (externalEuint64 h, bytes memory p) = enc(1_000e6, address(netting), ada);
        resetHCU();
        vm.prank(ada);
        netting.issue(musa, h, p, 0);
        _within("issue", lastHCU());
    }

    function test_HCU_Pay() public {
        uint256 id = issueActive(ada, musa, 1_000e6);
        fund(musa, 5_000e6);
        (externalEuint64 h, bytes memory p) = enc(400e6, address(netting), musa);
        resetHCU();
        vm.prank(musa);
        netting.pay(id, h, p);
        _within("pay", lastHCU());
    }

    function test_HCU_Clear3_First() public {
        _within("clear k=3 (first)", _clearLoop(3, true));
    }

    function test_HCU_Clear3_Later() public {
        _within("clear k=3 (later)", _clearLoop(3, false));
    }

    function test_HCU_Clear8_First() public {
        _within("clear k=8 (first)", _clearLoop(8, true));
    }

    function test_HCU_Clear16_First() public {
        _within("clear k=16 (first)", _clearLoop(16, true));
    }

    function test_HCU_Clear16_Later() public {
        _within("clear k=16 (later)", _clearLoop(16, false));
    }

    function test_HCU_Share() public {
        uint256 id = issueActive(ada, musa, 1_000e6);
        resetHCU();
        vm.prank(ada);
        netting.share(id, outsider);
        _within("share", lastHCU());
    }
}

contract HCUGroupBuyTest is HCUBase {
    uint256 internal constant BATCH = 20;
    uint256 internal poolId;
    uint64 internal deadline;

    function _open() internal {
        GroupBuy.Tier[] memory t = new GroupBuy.Tier[](3);
        t[0] = GroupBuy.Tier({minQty: 100, unitPrice: 10e6});
        t[1] = GroupBuy.Tier({minQty: 500, unitPrice: 9e6});
        t[2] = GroupBuy.Tier({minQty: 1_000, unitPrice: 8e6});
        deadline = uint64(block.timestamp + 7 days);
        resetHCU();
        vm.prank(supplier);
        poolId = groupBuy.openPool(t, deadline, 30);
        _within("openPool", lastHCU());
    }

    function _join(address member, uint64 qty) internal returns (FhevmHCUMeter memory) {
        (externalEuint64 h, bytes memory p) = encryptUint64(qty, address(groupBuy), member);
        resetHCU();
        vm.prank(member);
        groupBuy.join(poolId, h, p);
        return lastHCU();
    }

    function test_HCU_JoinChangeCancel() public {
        _open();
        _within("join", _join(ada, 300));
        (externalEuint64 h, bytes memory p) = encryptUint64(400, address(groupBuy), ada);
        resetHCU();
        vm.prank(ada);
        groupBuy.changeOrder(poolId, h, p);
        _within("changeOrder", lastHCU());
        resetHCU();
        vm.prank(ada);
        groupBuy.cancelOrder(poolId);
        _within("cancelOrder", lastHCU());
    }

    function test_HCU_CloseFinalizeAndBatch() public {
        _open();
        for (uint256 i; i < BATCH; ++i) {
            _join(address(uint160(0xC000 + i)), 60); // 1200 units -> tier 3
        }
        vm.warp(deadline + 1);
        resetHCU();
        groupBuy.close(poolId);
        _within("close (3 tiers)", lastHCU());

        (uint8 tier, bytes memory proof) = decryptPublicWithSignatures(groupBuy.tierHandleOf(poolId));
        assertEq(tier, 3);
        resetHCU();
        groupBuy.finalize(poolId, tier, proof);
        _within("finalize", lastHCU());

        resetHCU();
        assertEq(groupBuy.invoiceBatch(poolId, BATCH), BATCH);
        _within("invoiceBatch n=20", lastHCU());
    }
}
