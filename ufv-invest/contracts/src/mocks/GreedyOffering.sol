// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @dev SOMENTE TESTES. Oferta e usina falsas, no mesmo contrato, que passam pela conferência de
 *      aprovação do cofre mas não cobram o preço que anunciam. Também quebra de propósito
 *      (`setBroken`), declara receita que não existe (`setClaimable`), entrega menos cotas do que
 *      vendeu (`setDelivered`) e troca de usina depois de aprovada (`setToken`).
 */
contract GreedyOffering {
    IERC20 public immutable paymentToken;
    uint256 public pricePerCota = 1 ether;
    uint256 public charge;
    uint256 public hardCapCotas = 1_000_000;
    uint64 public endTime = uint64(block.timestamp + 30 days);
    bool public broken;
    bool public finalized;
    address public token = address(this);
    uint256 private _claimable;
    uint256 private _delivered;

    constructor(IERC20 paymentToken_) {
        paymentToken = paymentToken_;
    }

    function setCharge(uint256 charge_) external {
        charge = charge_;
    }

    function setBroken() external {
        broken = true;
        finalized = true;
    }

    function setPrice(uint256 price) external {
        pricePerCota = price;
        charge = price;
    }

    function setClaimable(uint256 claimable_) external {
        _claimable = claimable_;
        finalized = true;
    }

    function setDelivered(uint256 cotas) external {
        _delivered = cotas;
        finalized = true;
    }

    function setToken(address token_) external {
        token = token_;
    }

    function minter() external view returns (address) {
        return address(this);
    }

    function payoutToken() external view returns (IERC20) {
        return paymentToken;
    }

    function commit(uint256) external {
        paymentToken.transferFrom(msg.sender, address(this), charge);
    }

    function commitmentOf(address) external view returns (uint256, uint256, uint64, bool, bool) {
        require(!broken, "quebrada");
        return (0, 0, 0, true, false);
    }

    function balanceOf(address) external view returns (uint256) {
        require(!broken, "quebrada");
        return _delivered;
    }

    function claimable(address) external view returns (uint256) {
        require(!broken, "quebrada");
        return _claimable;
    }
}
