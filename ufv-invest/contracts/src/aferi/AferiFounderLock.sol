// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IAferiFounderLock} from "./interfaces/IAferiFounderLock.sol";
import {IAferiToken} from "./interfaces/IAferiToken.sol";

/**
 * @title AferiFounderLock — trava dos tokens de desempenho do fundador
 * @notice Cada emissão da taxa de desempenho vira um LOTE com prazo próprio: nada sai durante a
 *         carência e, depois dela, o lote sai em linha reta até o fim do prazo, contado do dia em que
 *         ele nasceu. Token emitido no ano 10 espera o mesmo que o emitido no ano 1.
 *
 *         Os tokens só saem daqui para o beneficiário, e só se a carteira dele tiver cadastro (KYC)
 *         vigente, como em toda transferência. O administrador do `AferiToken` não alcança a trava
 *         (`recover` a recusa).
 *
 * @dev A trava não tem dono nem configuração. Só o cofre registra lotes, então o número deles é
 *      limitado pelo intervalo mínimo entre apurações, e o custo de liberar também.
 */
contract AferiFounderLock is IAferiFounderLock {
    using SafeERC20 for IAferiToken;
    using SafeCast for uint256;

    struct Batch {
        uint128 tokens;
        uint64 start;
    }

    IAferiToken public immutable token;
    address public immutable beneficiary;
    /// @notice Tempo, desde o início do lote, em que nada sai.
    uint256 public immutable cliff;
    /// @notice Tempo, desde o início do lote, até ele sair por inteiro.
    uint256 public immutable duration;

    /// @notice Total já entregue ao beneficiário.
    uint256 public released;
    uint256 private _registered;
    Batch[] private _batches;

    event BatchRegistered(uint256 indexed batch, uint256 tokens);
    event Released(uint256 amount);

    error ZeroAddress();
    error InvalidSchedule();
    error NothingToRelease();
    error OnlyVault();

    constructor(IAferiToken token_, address beneficiary_, uint64 cliff_, uint64 duration_) {
        if (address(token_) == address(0) || beneficiary_ == address(0)) revert ZeroAddress();
        if (duration_ == 0 || cliff_ > duration_) revert InvalidSchedule();
        token = token_;
        beneficiary = beneficiary_;
        cliff = cliff_;
        duration = duration_;
    }

    /// @notice Transforma em lote o que chegou desde o último registro. Só o cofre, a cada emissão.
    function register() external {
        if (msg.sender != token.vault()) revert OnlyVault();
        uint256 arrived = token.balanceOf(address(this)) + released - _registered;
        if (arrived == 0) return;
        _registered += arrived;
        _batches.push(Batch({tokens: arrived.toUint128(), start: uint64(block.timestamp)}));
        emit BatchRegistered(_batches.length - 1, arrived);
    }

    /// @notice Entrega ao beneficiário tudo que já venceu. Qualquer um pode acionar.
    function release() external {
        uint256 amount = releasable();
        if (amount == 0) revert NothingToRelease();
        released += amount;
        emit Released(amount);
        token.safeTransfer(beneficiary, amount);
    }

    /// @notice Tokens que `release` entregaria agora.
    function releasable() public view returns (uint256 amount) {
        for (uint256 i; i < _batches.length; ++i) {
            Batch storage b = _batches[i];
            uint256 elapsed = block.timestamp - b.start;
            if (elapsed >= duration) amount += b.tokens;
            else if (elapsed >= cliff) amount += (b.tokens * elapsed) / duration;
        }
        amount -= released;
    }

    function batches() external view returns (Batch[] memory) {
        return _batches;
    }
}
