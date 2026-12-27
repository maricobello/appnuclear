// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev SOMENTE TESTES. ERC-20 com lista de bloqueio (como o USDT do emissor Tether): transferências
///      de/para endereços bloqueados revertem. Simula a tesouraria da SPE bloqueada pelo emissor. O
///      emissor também pode ligar uma taxa por transferência (`setFee`), outro poder do USDT original.
contract BlockableERC20 is ERC20 {
    mapping(address account => bool) public blocked;
    uint256 public feeBps;

    error AccountBlocked(address account);

    constructor() ERC20("Blockable USD", "BUSD") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setBlocked(address account, bool value) external {
        blocked[account] = value;
    }

    function setFee(uint256 bps) external {
        feeBps = bps;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (blocked[from]) revert AccountBlocked(from);
        if (blocked[to]) revert AccountBlocked(to);
        uint256 fee = from == address(0) || to == address(0) ? 0 : (value * feeBps) / 10_000;
        super._update(from, to, value - fee);
        if (fee > 0) super._update(from, address(0), fee);
    }
}
