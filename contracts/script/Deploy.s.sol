// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script, console} from "forge-std/Script.sol";
import {Vm} from "forge-std/Vm.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {NettingToken} from "../src/NettingToken.sol";
import {Netting} from "../src/Netting.sol";
import {GroupBuy} from "../src/GroupBuy.sol";

/// @notice Deploys Netting on BSC testnet (chain 97).
/// @dev Env (forge reads contracts/.env):
///   PRIVATE_KEY          - the deployer key. It becomes Netting's owner (setIssuer once, setClearer).
///   CLEARER_PRIVATE_KEY  - the clearing bot's key. Only its address and public key go on chain.
///   PAY_TOKEN (optional) - an ERC-7984 token address. Zama's cUSDCMock on BSC testnet is
///                          0xbD875FBC6048461f703691793049Da082CeF9e78. If not set, the script
///                          deploys NettingToken (open faucet, easier for the demo).
/// Run:
///   forge script script/Deploy.s.sol --rpc-url bsc_testnet --broadcast
contract Deploy is Script {
    function run() external returns (address token, address netting, address groupBuy) {
        require(block.chainid == 97 || block.chainid == 31337, "Netting: BSC testnet (97) only");
        token = vm.envOr("PAY_TOKEN", address(0));
        Vm.Wallet memory clearer = vm.createWallet(vm.envUint("CLEARER_PRIVATE_KEY"));

        vm.startBroadcast(vm.envUint("PRIVATE_KEY"));
        if (token == address(0)) {
            token = address(new NettingToken("Netting Test Naira", "cNGN"));
        }
        Netting n = new Netting(IERC7984(token));
        GroupBuy g = new GroupBuy(n);
        n.setIssuer(address(g));
        n.setClearer(clearer.addr, bytes32(clearer.publicKeyX));
        vm.stopBroadcast();

        netting = address(n);
        groupBuy = address(g);
        console.log("PAY_TOKEN ", token);
        console.log("NETTING   ", netting);
        console.log("GROUP_BUY ", groupBuy);

        string memory json = "deployment";
        vm.serializeUint(json, "chainId", block.chainid);
        vm.serializeAddress(json, "payToken", token);
        vm.serializeAddress(json, "netting", netting);
        string memory out = vm.serializeAddress(json, "groupBuy", groupBuy);
        vm.writeJson(out, string.concat("deployments/", vm.toString(block.chainid), ".json"));
    }
}
