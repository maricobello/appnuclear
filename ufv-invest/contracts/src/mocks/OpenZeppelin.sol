// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

/// @dev SOMENTE TESTES. Faz o Hardhat compilar o timelock da OpenZeppelin, que na rede principal fica no
///      lugar do administrador (scripts/lib/deploy-aferi-core.ts).
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
