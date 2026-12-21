// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting} from "../src/Netting.sol";
import {euint64} from "encrypted-types/EncryptedTypes.sol";

/// @dev INV-3, INV-6, CLR-5: who can decrypt what. Reads the real ACL.
contract NettingACLTest is NettingBase {
    uint256 internal a;
    uint256 internal b;
    uint256 internal c;

    function setUp() public override {
        super.setUp();
        a = issueActive(ada, chidi, 4_000); // chidi owes ada
        b = issueActive(musa, ada, 2_500); // ada owes musa
        c = issueActive(chidi, musa, 3_000); // musa owes chidi
        consent(ada);
        consent(musa);
        consent(chidi);
    }

    function _onlyParties(uint256 id, address creditor, address debtor) internal view {
        euint64[2] memory hs = [netting.originalOf(id), netting.outstandingOf(id)];
        for (uint256 i; i < 2; ++i) {
            assertTrue(canDecrypt(hs[i], creditor), "creditor");
            assertTrue(canDecrypt(hs[i], debtor), "debtor");
            assertTrue(canDecrypt(hs[i], address(netting)), "contract");
            assertFalse(canDecrypt(hs[i], outsider), "outsider");
            assertFalse(canDecrypt(hs[i], clearer), "clearer");
            assertFalse(canDecrypt(hs[i], supplier), "supplier");
            assertFalse(canDecrypt(hs[i], address(groupBuy)), "groupBuy");
            assertFalse(canDecrypt(hs[i], address(token)), "token");
        }
    }

    function test_ACL_ProposedInvoiceOnlyParties() public {
        uint256 id = issueProposed(ada, bola, 99);
        _onlyParties(id, ada, bola);
    }

    function test_ACL_ActiveInvoicesOnlyParties() public view {
        _onlyParties(a, ada, chidi);
        _onlyParties(b, musa, ada);
        _onlyParties(c, chidi, musa);
    }

    function test_ACL_OtherLoopFirmCannotReadInvoice() public view {
        // musa is in the loop but is not a party to invoice a.
        assertFalse(canDecrypt(netting.originalOf(a), musa));
        assertFalse(canDecrypt(netting.outstandingOf(a), musa));
        assertFalse(canDecrypt(netting.outstandingOf(b), chidi));
        assertFalse(canDecrypt(netting.outstandingOf(c), ada));
    }

    function test_ACL_AfterClearOnlyParties() public {
        vm.prank(clearer);
        netting.clear(ids3(a, b, c));
        _onlyParties(a, ada, chidi);
        _onlyParties(b, musa, ada);
        _onlyParties(c, chidi, musa);
        assertFalse(canDecrypt(netting.outstandingOf(a), musa));
    }

    function test_ACL_AfterPayOnlyParties() public {
        fund(chidi, 10_000);
        pay(chidi, a, 1_000);
        _onlyParties(a, ada, chidi);
    }

    function test_ACL_UserDecryptFlowWorksForParty() public {
        // Full user-decryption flow (signed permit), as the browser SDK does it.
        assertEq(decrypt(netting.outstandingOf(a), address(netting), "ada"), 4_000);
        assertEq(decrypt(netting.outstandingOf(a), address(netting), "chidi"), 4_000);
    }

    // ---------------------------------------------------------------- CLR-5 cleared totals

    function test_ACL_ClearedTotalOnlyFirm() public {
        vm.prank(clearer);
        netting.clear(ids3(a, b, c));
        uint256 extra = issueActive(ada, musa, 500); // ada's total grows past the shared minimum
        uint256 back = issueActive(musa, ada, 200);
        consent(ada);
        netting.clear(ids2(extra, back));
        euint64 adaTotal = netting.clearedTotalOf(ada);
        assertEq(plaintextOf(adaTotal), 2_700);
        assertTrue(canDecrypt(adaTotal, ada));
        assertFalse(canDecrypt(adaTotal, musa));
        assertFalse(canDecrypt(adaTotal, chidi));
        assertFalse(canDecrypt(adaTotal, outsider));
        assertFalse(canDecrypt(adaTotal, clearer));
    }

    function test_ACL_ClearedTotalNotForOutsiders() public {
        vm.prank(clearer);
        netting.clear(ids3(a, b, c));
        address[3] memory firms = [ada, musa, chidi];
        for (uint256 i; i < 3; ++i) {
            euint64 h = netting.clearedTotalOf(firms[i]);
            assertTrue(canDecrypt(h, firms[i]));
            assertFalse(canDecrypt(h, outsider));
            assertFalse(canDecrypt(h, clearer));
            assertFalse(canDecrypt(h, bola));
            // Other firms in the same loop learn the minimum, but get no access to this total.
            assertFalse(canDecrypt(h, firms[(i + 1) % 3]));
            assertFalse(canDecrypt(h, firms[(i + 2) % 3]));
        }
    }

    function test_ACL_NoClearedTotalBeforeClearing() public view {
        assertEq(euint64.unwrap(netting.clearedTotalOf(ada)), bytes32(0));
    }

    // ---------------------------------------------------------------- INV-6 share

    function test_Share_ByCreditor() public {
        address auditor = makeAddr("auditor");
        vm.expectEmit(true, true, false, false);
        emit Netting.InvoiceShared(a, auditor);
        vm.prank(ada);
        netting.share(a, auditor);
        assertTrue(canDecrypt(netting.originalOf(a), auditor));
        assertTrue(canDecrypt(netting.outstandingOf(a), auditor));
        assertFalse(canDecrypt(netting.outstandingOf(b), auditor));
        assertEq(netting.viewersOf(a).length, 1);
    }

    function test_Share_ByDebtor() public {
        address accountant = makeAddr("accountant");
        vm.prank(chidi);
        netting.share(a, accountant);
        assertTrue(canDecrypt(netting.outstandingOf(a), accountant));
    }

    function test_Share_ViewerKeepsAccessAfterPayAndClear() public {
        address auditor = makeAddr("auditor");
        vm.prank(ada);
        netting.share(a, auditor);
        netting.clear(ids3(a, b, c));
        assertTrue(canDecrypt(netting.outstandingOf(a), auditor));
        fund(chidi, 10_000);
        pay(chidi, a, 100);
        assertTrue(canDecrypt(netting.outstandingOf(a), auditor));
        assertEq(decrypt(netting.outstandingOf(a), address(netting), "auditor"), 1_400);
    }

    function test_Share_OnlyParties() public {
        vm.prank(musa);
        vm.expectRevert(abi.encodeWithSelector(Netting.NotParty.selector, a));
        netting.share(a, outsider);
    }

    function test_Share_RejectsZeroAndParties() public {
        vm.startPrank(ada);
        vm.expectRevert(Netting.ZeroAddress.selector);
        netting.share(a, address(0));
        vm.expectRevert(abi.encodeWithSelector(Netting.AlreadyViewer.selector, a, chidi));
        netting.share(a, chidi);
        vm.expectRevert(abi.encodeWithSelector(Netting.AlreadyViewer.selector, a, ada));
        netting.share(a, ada);
        vm.stopPrank();
    }

    function test_Share_RejectsDuplicateViewer() public {
        vm.prank(ada);
        netting.share(a, outsider);
        vm.prank(chidi);
        vm.expectRevert(abi.encodeWithSelector(Netting.AlreadyViewer.selector, a, outsider));
        netting.share(a, outsider);
    }

    function test_Share_MaxViewers() public {
        vm.startPrank(ada);
        for (uint256 i; i < netting.MAX_VIEWERS(); ++i) {
            netting.share(a, address(uint160(0xA000 + i)));
        }
        vm.expectRevert(abi.encodeWithSelector(Netting.TooManyViewers.selector, a));
        netting.share(a, address(0xB000));
        vm.stopPrank();
    }

    function test_Share_UnknownInvoice() public {
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(Netting.UnknownInvoice.selector, 77));
        netting.share(77, outsider);
    }
}
