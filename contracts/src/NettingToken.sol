// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @title NettingToken
/// @notice Test-only ERC-7984 confidential token with an open faucet, for local tests and the
///         BSC testnet demo. Anyone can mint. Do not deploy on mainnet.
contract NettingToken is ERC7984, ZamaBscConfig {
    uint64 public constant FAUCET_MAX = 1_000_000_000e6; // 1bn units with 6 decimals

    error FaucetLimit(uint64 requested, uint64 max);

    constructor(string memory name_, string memory symbol_) ERC7984(name_, symbol_, "") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Mint a clear amount to `to`. The resulting balance stays encrypted.
    function faucet(address to, uint64 amount) external {
        if (amount > FAUCET_MAX) revert FaucetLimit(amount, FAUCET_MAX);
        _mint(to, FHE.asEuint64(amount));
    }

    /// @notice Mint an encrypted amount to `to`. Nobody sees the minted amount on-chain.
    function confidentialFaucet(address to, externalEuint64 amount, bytes calldata proof) external {
        _mint(to, FHE.fromExternal(amount, proof));
    }
}
