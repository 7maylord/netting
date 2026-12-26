// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {NettingBase} from "./Base.t.sol";
import {Netting} from "../src/Netting.sol";
import {euint64, externalEuint64, externalEuint128} from "encrypted-types/EncryptedTypes.sol";

/// @dev ACC-1 to ACC-3: opening an account, and money in and out of it.
contract AccountTest is NettingBase {
    // ---------------------------------------------------------------- opening

    function test_Open_ListsTheFirm() public {
        (, bytes32 x) = appKey(ada);
        address wallet = app(ada);
        bytes memory sig = signOpening(ada, wallet);
        (externalEuint128 h, bytes memory p) = encryptUint128(numberOf(ada), address(netting), wallet);
        vm.expectEmit(true, true, true, true);
        emit Netting.AccountOpened(1, ada, wallet);
        vm.prank(wallet);
        uint256 id = netting.openAccount(ada, x, h, p, sig);
        assertEq(id, 1);
        assertEq(netting.accountCount(), 1);
        assertEq(netting.accountIdOf(ada), 1);
        assertEq(netting.accountIdOf(wallet), 1);
        Netting.Account memory a = netting.accountOf(id);
        assertEq(a.owner, ada);
        assertEq(a.wallet, wallet);
        assertEq(a.key, x); // partners derive their shared wallets from it
        assertEq(balanceOf(ada), 0);
    }

    /// Without the owner's signature anyone could pose as ada: her partners would bill the poser's
    /// wallets, and the poser would read those invoices.
    function test_Open_RevertsWithoutTheOwnersSignature() public {
        (, bytes32 x) = appKey(outsider);
        address wallet = app(outsider);
        bytes memory sig = signOpening(outsider, wallet);
        (externalEuint128 h, bytes memory p) = encryptUint128(1, address(netting), wallet);
        vm.prank(wallet);
        vm.expectRevert(Netting.BadSignature.selector);
        netting.openAccount(ada, x, h, p, sig);
    }

    /// Ada's signature names her app wallet, so it is no use to anyone who copies it.
    function test_Open_RevertsOnASignatureForAnotherWallet() public {
        (, bytes32 x) = appKey(outsider);
        address wallet = app(outsider);
        bytes memory sig = signOpening(ada, app(ada));
        (externalEuint128 h, bytes memory p) = encryptUint128(1, address(netting), wallet);
        vm.prank(wallet);
        vm.expectRevert(Netting.BadSignature.selector);
        netting.openAccount(ada, x, h, p, sig);
    }

    /// The listed public key must be the sender's own.
    function test_Open_RevertsOnSomeoneElsesKey() public {
        (, bytes32 x) = appKey(musa);
        address wallet = app(ada);
        bytes memory sig = signOpening(ada, wallet);
        (externalEuint128 h, bytes memory p) = encryptUint128(1, address(netting), wallet);
        vm.prank(wallet);
        vm.expectRevert(Netting.WrongKey.selector);
        netting.openAccount(ada, x, h, p, sig);
    }

    function test_Open_OncePerFirm() public {
        openAccount(ada);
        (, bytes32 x) = appKey(ada);
        address wallet = app(ada);
        bytes memory sig = signOpening(ada, wallet);
        (externalEuint128 h, bytes memory p) = encryptUint128(1, address(netting), wallet);
        vm.prank(wallet);
        vm.expectRevert(Netting.HasAccount.selector);
        netting.openAccount(ada, x, h, p, sig);
    }

    /// ACC-3. Two accounts of a group with one number would both be credited by one payment, and
    /// money would appear from nowhere. The second account gets another number instead.
    function test_Open_ANumberTakenInTheGroupIsReplaced() public {
        fund(chidi, 1_000);
        openAccount(ada);
        openAccountWith(outsider, numberOf(ada)); // it learned ada's number somehow
        assertNotEq(
            plaintextOf(netting.accountOf(netting.accountIdOf(outsider)).number),
            plaintextOf(netting.accountOf(netting.accountIdOf(ada)).number)
        );
        uint256 id = issueActive(ada, chidi, 400);
        pay(chidi, ada, id, 400);
        assertEq(balanceOf(ada), 400);
        assertEq(balanceOf(outsider), 0);
        assertEq(balanceOf(chidi), 600);
    }

    // ---------------------------------------------------------------- money in

    function test_Deposit_CreditsTheAccount() public {
        openAccount(ada);
        openAccount(musa);
        deposit(ada, 500);
        deposit(ada, 200);
        assertEq(balanceOf(ada), 700);
        assertEq(balanceOf(musa), 0);
        assertEq(tokensOf(ada), 0);
        assertEq(tokensOf(address(netting)), 700);
    }

    /// The app wallet can pay in for the firm, so test money needs no wallet pop-up.
    function test_Deposit_FromAnyWallet() public {
        uint256 id = openAccount(ada);
        token.faucet(outsider, 90);
        (externalEuint64 h, bytes memory p) = enc(90, address(token), outsider);
        vm.expectEmit(true, false, false, false);
        emit Netting.Deposited(id);
        vm.prank(outsider);
        token.confidentialTransferAndCall(address(netting), h, p, abi.encode(id));
        assertEq(balanceOf(ada), 90);
    }

    /// A transfer the sender cannot afford moves nothing, and credits nothing.
    function test_Deposit_MoreThanTheSenderHasCreditsNothing() public {
        uint256 id = openAccount(ada);
        token.faucet(ada, 50);
        (externalEuint64 h, bytes memory p) = enc(51, address(token), ada);
        vm.prank(ada);
        token.confidentialTransferAndCall(address(netting), h, p, abi.encode(id));
        assertEq(balanceOf(ada), 0);
        assertEq(tokensOf(ada), 50);
    }

    function test_Deposit_RevertsOnUnknownAccount() public {
        token.faucet(ada, 50);
        (externalEuint64 h, bytes memory p) = enc(50, address(token), ada);
        vm.prank(ada);
        vm.expectRevert(abi.encodeWithSelector(Netting.UnknownAccount.selector, 7));
        token.confidentialTransferAndCall(address(netting), h, p, abi.encode(uint256(7)));
    }

    /// Only the real token may say that money arrived.
    function test_Deposit_OnlyTheTokenCanReportIt() public {
        uint256 id = openAccount(ada);
        euint64 h = netting.accountOf(id).balance;
        vm.prank(ada);
        vm.expectRevert(Netting.NotToken.selector);
        netting.onConfidentialTransferReceived(ada, ada, h, abi.encode(id));
    }

    // ---------------------------------------------------------------- money out

    function test_Withdraw_PaysOnlyTheOwner() public {
        fund(ada, 1_000);
        _withdraw(app(ada), 300); // the app wallet asks, the firm's own wallet gets it
        assertEq(balanceOf(ada), 700);
        assertEq(tokensOf(ada), 300);
        assertEq(tokensOf(app(ada)), 0);
    }

    /// A firm that lost its app key can still take its money out with its own wallet.
    function test_Withdraw_ByTheOwnersWallet() public {
        fund(ada, 1_000);
        _withdraw(ada, 1_000);
        assertEq(balanceOf(ada), 0);
        assertEq(tokensOf(ada), 1_000);
    }

    function test_Withdraw_AtMostTheBalance() public {
        fund(ada, 1_000);
        fund(musa, 5_000);
        _withdraw(app(ada), type(uint64).max);
        assertEq(balanceOf(ada), 0);
        assertEq(tokensOf(ada), 1_000);
        assertEq(balanceOf(musa), 5_000);
        assertEq(tokensOf(address(netting)), 5_000);
    }

    function test_Withdraw_RevertsWithoutAnAccount() public {
        fund(ada, 1_000);
        (externalEuint64 h, bytes memory p) = enc(1, address(netting), outsider);
        vm.prank(outsider);
        vm.expectRevert(Netting.NoAccount.selector);
        netting.withdraw(h, p);
    }

    // ---------------------------------------------------------------- who can read a balance

    function test_ACL_BalanceOnlyTheFirm() public {
        openAccount(ada);
        openAccount(musa);
        skip(3); // a later block; the same sum in the same block would have the same handle
        deposit(ada, 1_000);
        euint64 h = netting.accountOf(netting.accountIdOf(ada)).balance;
        assertTrue(canDecrypt(h, app(ada)));
        assertTrue(canDecrypt(h, address(netting)));
        address[5] memory others = [app(musa), musa, outsider, clearer, address(token)];
        for (uint256 i; i < 5; ++i) {
            assertFalse(canDecrypt(h, others[i]));
        }
    }

    function _withdraw(address from, uint64 amount) internal {
        (externalEuint64 h, bytes memory p) = enc(amount, address(netting), from);
        uint256 id = netting.accountIdOf(from);
        vm.expectEmit(true, false, false, false);
        emit Netting.Withdrawn(id);
        vm.prank(from);
        netting.withdraw(h, p);
    }
}
