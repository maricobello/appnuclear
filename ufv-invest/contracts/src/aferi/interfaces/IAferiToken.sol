// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice O que o cofre, a venda e o repasse de receita usam do `AferiToken`.
interface IAferiToken is IERC20 {
    function maxSupply() external view returns (uint256);
    function totalMinted() external view returns (uint256);
    function sale() external view returns (address);
    function vault() external view returns (address);
    function founderLock() external view returns (address);
    function totalPioneerPoints() external view returns (uint256);

    function mint(address to, uint256 amount, bool pioneer) external;
    function mintSeed(uint256 amount) external;
    function mintPerformance(uint256 amount) external;
    function burn(address from, uint256 amount) external;
    function distributeBonus(uint256 amount) external;
}
