// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting, SideInput} from "../src/Netting.sol";
import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {Vm} from "forge-std/Vm.sol";

/// @dev INV-4 and ACC-2. A payment moves at most the outstanding balance, the invoice goes down only
///      by what really moved, and nobody can tell which accounts it moved between.
contract PayTest is NettingBase {
    uint256 internal id;

    function setUp() public override {
        super.setUp();
        openAccount(ada);
        fund(musa, 5_000e6);
        fund(bola, 100e6);
        openAccount(chidi);
        id = issueActive(ada, musa, 1_000e6); // musa owes ada
    }

    function test_Pay_Partial() public {
        pay(musa, ada, id, 400e6);
        assertEq(outstanding(id), 600e6);
        assertEq(original(id), 1_000e6);
        assertEq(balanceOf(musa), 4_600e6);
        assertEq(balanceOf(ada), 400e6);
        _othersKeepTheirs();
    }

    function test_Pay_Full() public {
        pay(musa, ada, id, 1_000e6);
        assertEq(outstanding(id), 0);
        assertEq(balanceOf(ada), 1_000e6);
        // Status stays Active until the creditor closes it.
        assertEq(uint8(statusOf(id)), uint8(Netting.Status.Active));
    }

    function test_Pay_OverpayCappedAtOutstanding() public {
        pay(musa, ada, id, 3_000e6);
        assertEq(outstanding(id), 0);
        assertEq(balanceOf(musa), 4_000e6);
        assertEq(balanceOf(ada), 1_000e6);
    }

    function test_Pay_PayingZeroBalanceInvoiceMovesNothing() public {
        pay(musa, ada, id, 1_000e6);
        pay(musa, ada, id, 50e6);
        assertEq(balanceOf(musa), 4_000e6);
        assertEq(balanceOf(ada), 1_000e6);
    }

    function test_Pay_LowBalanceMovesZeroAndKeepsDebt() public {
        uint256 id2 = issueActive(chidi, bola, 800e6);
        pay(bola, chidi, id2, 300e6); // bola has 100
        assertEq(outstanding(id2), 800e6);
        assertEq(balanceOf(bola), 100e6);
        assertEq(balanceOf(chidi), 0);
        pay(bola, chidi, id2, 100e6); // exactly what it has
        assertEq(outstanding(id2), 700e6);
        assertEq(balanceOf(bola), 0);
        assertEq(balanceOf(chidi), 100e6);
    }

    function test_Pay_SeveralPartsAddUp() public {
        pay(musa, ada, id, 100e6);
        pay(musa, ada, id, 250e6);
        pay(musa, ada, id, 50e6);
        assertEq(outstanding(id), 600e6);
        assertEq(balanceOf(ada), 400e6);
        assertEq(balanceOf(musa), 4_600e6);
        _othersKeepTheirs();
    }

    function test_Pay_AfterClearingPaysOnlyRest() public {
        // musa owes ada 1000 (id), ada owes chidi 700 (b), chidi owes musa 300 (c).
        uint256 b = issueActive(chidi, ada, 700e6);
        uint256 c = issueActive(musa, chidi, 300e6);
        clear(ids3(id, b, c)); // loop minimum is 300
        assertEq(outstanding(id), 700e6);
        pay(musa, ada, id, 1_000e6);
        assertEq(outstanding(id), 0);
        assertEq(balanceOf(ada), 700e6);
    }

    /// One firm on both sides (it billed itself through two wallets): no money may appear.
    function test_Pay_ToItself() public {
        (address owed, address owes) = (makeAddr("musa's wallet 1"), makeAddr("musa's wallet 2"));
        (externalEuint64 h, SideInput memory s, bytes memory p) = encAmountSide(500e6, musa, owed, address(netting));
        vm.prank(owed);
        uint256 id2 = netting.issue(owes, 0, h, s, p);
        accept(id2, musa, owes);
        (h, p) = enc(200e6, address(netting), owes);
        vm.prank(owes);
        netting.pay(id2, 0, 0, h, p);
        assertEq(outstanding(id2), 300e6);
        assertEq(balanceOf(musa), 5_000e6);
        _othersKeepTheirs();
    }

    // ---------------------------------------------------------------- ACC-2 nobody can tell who paid whom

    /// Every balance in the group gets a new ciphertext, so the two that changed do not stand out.
    function test_Pay_RewritesEveryBalanceInTheGroup() public {
        address[4] memory firms = [ada, musa, bola, chidi];
        bytes32[4] memory before;
        for (uint256 i; i < 4; ++i) {
            before[i] = _handle(firms[i]);
        }
        pay(musa, ada, id, 400e6);
        for (uint256 i; i < 4; ++i) {
            assertNotEq(_handle(firms[i]), before[i], "this balance was left alone");
            // and only the firm itself can read its own
            for (uint256 j; j < 4; ++j) {
                assertEq(canDecrypt(euint64.wrap(_handle(firms[i])), app(firms[j])), i == j);
            }
        }
    }

    /// The payment names the invoice and nothing else: no account, no firm, no amount.
    function test_Pay_EventNamesOnlyTheInvoice() public {
        (externalEuint64 h, bytes memory p) = enc(1e6, address(netting), wal(musa, ada));
        vm.recordLogs();
        vm.prank(wal(musa, ada));
        netting.pay(id, 0, 0, h, p);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 ours;
        for (uint256 i; i < logs.length; ++i) {
            assertNotEq(logs[i].emitter, address(token), "a token transfer would name payer and payee");
            if (logs[i].emitter != address(netting)) continue;
            ++ours;
            assertEq(logs[i].topics.length, 2);
            assertEq(logs[i].topics[0], Netting.InvoicePaid.selector);
            assertEq(logs[i].topics[1], bytes32(id));
            assertEq(logs[i].data.length, 0);
        }
        assertEq(ours, 1);
    }

    // ---------------------------------------------------------------- more than one group

    function test_Pay_AcrossTwoGroups() public {
        address[] memory more = firmList(14);
        for (uint256 i; i < 14; ++i) {
            openAccount(more[i]); // accounts 5 to 18: the last two are in the second group
        }
        assertEq(groupOf(more[11]), 0);
        assertEq(groupOf(more[12]), 1);
        uint256 id2 = issueActive(more[13], musa, 700e6);
        pay(musa, more[13], id2, 300e6);
        assertEq(outstanding(id2), 400e6);
        assertEq(balanceOf(musa), 4_700e6);
        assertEq(balanceOf(more[13]), 300e6);
        assertEq(balanceOf(more[12]), 0);
        _othersKeepTheirs();
    }

    /// Looking in the wrong group finds no account, so nothing may leave the payer.
    function test_Pay_WrongGroupMovesNothing() public {
        address[] memory more = firmList(13);
        for (uint256 i; i < 13; ++i) {
            openAccount(more[i]); // 17 accounts: one in the second group
        }
        address me = wal(musa, ada);
        uint256[2][3] memory wrong = [[uint256(0), 1], [uint256(1), 0], [uint256(1), 1]];
        for (uint256 i; i < 3; ++i) {
            (externalEuint64 h, bytes memory p) = enc(400e6, address(netting), me);
            vm.prank(me);
            netting.pay(id, wrong[i][0], wrong[i][1], h, p);
        }
        assertEq(outstanding(id), 1_000e6);
        assertEq(balanceOf(musa), 5_000e6);
        assertEq(balanceOf(ada), 0);
    }

    function test_Pay_RevertsOnUnknownGroup() public {
        (externalEuint64 h, bytes memory p) = enc(1, address(netting), wal(musa, ada));
        vm.prank(wal(musa, ada));
        vm.expectRevert(abi.encodeWithSelector(Netting.UnknownGroup.selector, 1));
        netting.pay(id, 0, 1, h, p);
    }

    /// A creditor that never opened an account cannot be paid yet. The payer must not lose the money.
    function test_Pay_CreditorWithoutAccountMovesNothing() public {
        uint256 id2 = issueActive(outsider, musa, 50e6);
        (externalEuint64 h, bytes memory p) = enc(50e6, address(netting), wal(musa, outsider));
        vm.prank(wal(musa, outsider));
        netting.pay(id2, 0, 0, h, p);
        assertEq(outstanding(id2), 50e6);
        assertEq(balanceOf(musa), 5_000e6);
    }

    // ---------------------------------------------------------------- reverts

    function test_Pay_OnlyDebtor() public {
        address[3] memory others = [wal(ada, musa), outsider, musa];
        for (uint256 i; i < 3; ++i) {
            (externalEuint64 h, bytes memory p) = enc(100e6, address(netting), others[i]);
            vm.prank(others[i]);
            vm.expectRevert(abi.encodeWithSelector(Netting.NotDebtor.selector, id));
            netting.pay(id, 0, 0, h, p);
        }
    }

    function test_Pay_RevertsOnProposed() public {
        uint256 id2 = issueProposed(ada, musa, 10e6);
        _refused(id2, Netting.Status.Proposed);
    }

    function test_Pay_RevertsOnRejected() public {
        uint256 id2 = issueProposed(ada, musa, 10e6);
        vm.prank(wal(musa, ada));
        netting.reject(id2);
        _refused(id2, Netting.Status.Rejected);
    }

    function test_Pay_RevertsOnClosed() public {
        vm.prank(wal(ada, musa));
        netting.close(id);
        _refused(id, Netting.Status.Closed);
    }

    // ---------------------------------------------------------------- helpers

    function _othersKeepTheirs() internal {
        assertEq(balanceOf(bola), 100e6);
        assertEq(balanceOf(chidi), 0);
    }

    function _handle(address who) internal view returns (bytes32) {
        return euint64.unwrap(netting.accountOf(netting.accountIdOf(who)).balance);
    }

    function _refused(uint256 id2, Netting.Status status) internal {
        (externalEuint64 h, bytes memory p) = enc(1e6, address(netting), wal(musa, ada));
        vm.prank(wal(musa, ada));
        vm.expectRevert(abi.encodeWithSelector(Netting.BadStatus.selector, id2, status));
        netting.pay(id2, 0, 0, h, p);
    }
}
