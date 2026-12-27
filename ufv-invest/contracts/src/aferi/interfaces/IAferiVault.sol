// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

/// @notice O que a venda usa do `AferiVault`.
interface IAferiVault {
    function sharePrice() external view returns (uint256);
    function costOf(uint256 tokens) external view returns (uint256);
    function tokensFor(uint256 amount) external view returns (uint256);
    function performanceCap() external view returns (uint256);
    function deposit(uint256 amount) external;
}
