// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting} from "../src/Netting.sol";
import {euint64, euint128} from "encrypted-types/EncryptedTypes.sol";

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
    }

    function _onlyParties(uint256 id, address creditor, address debtor) internal {
        Netting.Invoice memory inv = netting.invoiceOf(id);
        euint64[2] memory hs = [inv.original, inv.outstanding];
        for (uint256 i; i < 2; ++i) {
            assertTrue(canDecrypt(hs[i], wal(creditor, debtor)), "creditor");
            assertTrue(canDecrypt(hs[i], wal(debtor, creditor)), "debtor");
            assertTrue(canDecrypt(hs[i], address(netting)), "contract");
            assertFalse(canDecrypt(hs[i], outsider), "outsider");
            assertFalse(canDecrypt(hs[i], clearer), "clearer");
            assertFalse(canDecrypt(hs[i], address(groupBuy)), "groupBuy");
            assertFalse(canDecrypt(hs[i], address(token)), "token");
            // The permission list is public. A firm's own wallet on it would say who is on the invoice.
            assertFalse(canDecrypt(hs[i], creditor), "creditor's own wallet");
            assertFalse(canDecrypt(hs[i], debtor), "debtor's own wallet");
        }
    }

    function test_ACL_ProposedInvoiceOnlyParties() public {
        uint256 id = issueProposed(ada, bola, 99);
        _onlyParties(id, ada, bola);
    }

    function test_ACL_ActiveInvoicesOnlyParties() public {
        _onlyParties(a, ada, chidi);
        _onlyParties(b, musa, ada);
        _onlyParties(c, chidi, musa);
    }

    function test_ACL_OtherLoopFirmCannotReadInvoice() public {
        // musa is in the loop but is not a party to invoice a.
        assertFalse(canDecrypt(outstandingOf(a), wal(musa, ada)));
        assertFalse(canDecrypt(outstandingOf(a), wal(musa, chidi)));
        // nor can ada read it with the wallet she uses for someone else
        assertFalse(canDecrypt(outstandingOf(a), wal(ada, musa)));
    }

    /// Whoever can read a firm's secret number can take its side of a loop, so nobody may:
    /// not the other firm, not the clearer, not even the firm itself.
    function test_ACL_SecretNumbersReadableByNobody() public {
        openAccount(ada);
        euint128[3] memory hs = [
            netting.invoiceOf(a).creditor.number,
            netting.invoiceOf(a).debtor.number,
            netting.accountOf(netting.accountIdOf(ada)).number
        ];
        address[8] memory all =
            [wal(ada, chidi), wal(chidi, ada), ada, chidi, app(ada), clearer, address(groupBuy), address(token)];
        for (uint256 i; i < 3; ++i) {
            assertTrue(canDecrypt(hs[i], address(netting)), "contract");
            for (uint256 j; j < 8; ++j) {
                assertFalse(canDecrypt(hs[i], all[j]), "a secret number leaked");
            }
            assertFalse(acl.isAllowedForDecryption(euint128.unwrap(hs[i])), "public");
        }
    }

    function test_ACL_AfterClearOnlyParties() public {
        clear(ids3(a, b, c));
        _onlyParties(a, ada, chidi);
        _onlyParties(b, musa, ada);
        _onlyParties(c, chidi, musa);
    }

    function test_ACL_AfterPayOnlyParties() public {
        fund(chidi, 10_000);
        openAccount(ada);
        pay(chidi, ada, a, 1_000);
        _onlyParties(a, ada, chidi);
    }

    function test_ACL_UserDecryptFlowWorksForParty() public {
        // Full user-decryption flow (signed permit), as the browser SDK does it.
        assertEq(decrypt(outstandingOf(a), address(netting), tag(ada, chidi)), 4_000);
        assertEq(decrypt(outstandingOf(a), address(netting), tag(chidi, ada)), 4_000);
    }

    // ---------------------------------------------------------------- CLR-5 amount taken off

    function test_ACL_TakenOnlyFirmsInTheLoop() public {
        uint256 cycle = clear(ids3(a, b, c));
        euint64 h = netting.cycleOf(cycle).taken;
        assertEq(plaintextOf(h), 2_500);
        // each firm reads it with the wallet it is owed from
        assertEq(decrypt(h, address(netting), tag(ada, chidi)), 2_500);
        assertEq(decrypt(h, address(netting), tag(musa, ada)), 2_500);
        assertEq(decrypt(h, address(netting), tag(chidi, musa)), 2_500);
        address[5] memory others = [outsider, clearer, wal(bola, ada), ada, address(groupBuy)];
        for (uint256 i; i < 5; ++i) {
            assertFalse(canDecrypt(h, others[i]));
        }
    }

    // ---------------------------------------------------------------- INV-6 share

    function test_Share_ByCreditor() public {
        address auditor = makeAddr("auditor");
        vm.expectEmit(true, true, false, false);
        emit Netting.InvoiceShared(a, auditor);
        vm.prank(wal(ada, chidi));
        netting.share(a, auditor);
        assertTrue(canDecrypt(netting.invoiceOf(a).original, auditor));
        assertTrue(canDecrypt(outstandingOf(a), auditor));
        assertFalse(canDecrypt(outstandingOf(b), auditor));
        assertEq(netting.viewersOf(a).length, 1);
    }

    function test_Share_ByDebtor() public {
        address accountant = makeAddr("accountant");
        vm.prank(wal(chidi, ada));
        netting.share(a, accountant);
        assertTrue(canDecrypt(outstandingOf(a), accountant));
    }

    function test_Share_ViewerKeepsAccessAfterPayAndClear() public {
        address auditor = makeAddr("auditor");
        vm.prank(wal(ada, chidi));
        netting.share(a, auditor);
        clear(ids3(a, b, c));
        assertTrue(canDecrypt(outstandingOf(a), auditor));
        fund(chidi, 10_000);
        openAccount(ada);
        pay(chidi, ada, a, 100);
        assertTrue(canDecrypt(outstandingOf(a), auditor));
        assertEq(decrypt(outstandingOf(a), address(netting), "auditor"), 1_400);
    }

    function test_Share_OnlyParties() public {
        vm.prank(wal(musa, ada));
        vm.expectRevert(abi.encodeWithSelector(Netting.NotParty.selector, a));
        netting.share(a, outsider);
    }

    function test_Share_RejectsZeroAndParties() public {
        (address me, address other) = (wal(ada, chidi), wal(chidi, ada));
        vm.startPrank(me);
        vm.expectRevert(Netting.ZeroAddress.selector);
        netting.share(a, address(0));
        vm.expectRevert(abi.encodeWithSelector(Netting.AlreadyViewer.selector, a, other));
        netting.share(a, other);
        vm.expectRevert(abi.encodeWithSelector(Netting.AlreadyViewer.selector, a, me));
        netting.share(a, me);
        vm.stopPrank();
    }

    function test_Share_RejectsDuplicateViewer() public {
        vm.prank(wal(ada, chidi));
        netting.share(a, outsider);
        vm.prank(wal(chidi, ada));
        vm.expectRevert(abi.encodeWithSelector(Netting.AlreadyViewer.selector, a, outsider));
        netting.share(a, outsider);
    }

    function test_Share_MaxViewers() public {
        vm.startPrank(wal(ada, chidi));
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
