// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title PioneerBonus — bônus em USDT de quem comprou na rodada pioneira e continua com os tokens
 * @notice Cada token comprado na rodada pioneira vale um ponto. Todo depósito de bônus é dividido na
 *         proporção dos pontos daquele momento, e cada pioneiro saca o seu quando quiser.
 *
 *         - Ponto só nasce na compra pioneira: não se compra ponto de outra pessoa.
 *         - Quem vende ou resgata perde os pontos do que saiu, e ponto perdido não volta. Tokens
 *           comprados depois saem primeiro: pontos = menor valor entre os pontos e o saldo.
 *         - O bônus creditado antes da venda continua sendo de quem o ganhou.
 *         - O dinheiro sai da taxa que a própria Aferi cobra sobre a energia vendida
 *           (`AferiRevenueRouter`), nunca do dinheiro de quem compra tokens.
 *
 * @dev Acumulador por ponto: cada depósito soma `valor × 2^128 / pontos`. Tudo arredonda para baixo,
 *      então o que foi sacado mais o que falta sacar nunca passa do que entrou (sobra no máximo 1 wei
 *      por depósito e 1 wei por conta a cada acerto).
 *
 *      Os pontos podem encolher até 1 wei, e aí um depósito faz o acumulador disparar. Isso não trava
 *      compras seguintes porque cada conta só multiplica a DIFERENÇA do acumulador desde o próprio
 *      último acerto (`perPointSeen`), feito a cada mudança de pontos. Como ninguém tem mais pontos
 *      que o total, `pontos × diferença ≤ total depositado × 2^128`, que cabe em 256 bits enquanto o
 *      total depositado for menor que 2^128 (3,4 × 10^20 USDT).
 */
abstract contract PioneerBonus is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Precisão do acumulador de bônus por ponto.
    uint256 public constant BONUS_PRECISION = 2 ** 128;

    /// @notice Moeda do bônus (USDT).
    IERC20 public immutable bonusToken;

    /// @notice Soma dos pontos de todos os pioneiros.
    uint256 public totalPioneerPoints;
    /// @notice Total de bônus já depositado.
    uint256 public totalBonusDistributed;
    /// @notice Total de bônus já sacado.
    uint256 public totalBonusClaimed;

    struct Pioneer {
        uint256 points;
        /// @dev bônus já apurado e ainda não sacado
        uint256 credited;
        uint256 claimed;
        /// @dev valor do acumulador na última apuração desta conta
        uint256 perPointSeen;
    }

    uint256 private _bonusPerPoint;
    mapping(address account => Pioneer) private _pioneers;

    event PioneerPointsGranted(address indexed account, uint256 points);
    event PioneerPointsLost(address indexed account, uint256 points);
    event BonusDistributed(address indexed payer, uint256 amount);
    event BonusClaimed(address indexed account, uint256 amount);

    error NoPioneers();
    error NothingToClaim();
    error TransferAmountMismatch(uint256 expected, uint256 received);
    error ZeroAddress();
    error ZeroAmount();

    constructor(IERC20 bonusToken_) {
        if (address(bonusToken_) == address(0)) revert ZeroAddress();
        bonusToken = bonusToken_;
    }

    /// @notice Pontos de pioneiro de `account`.
    function pioneerPoints(address account) external view returns (uint256) {
        return _pioneers[account].points;
    }

    /// @notice Bônus disponível para saque por `account`.
    function bonusOf(address account) public view returns (uint256) {
        Pioneer storage p = _pioneers[account];
        return p.credited + (p.points * (_bonusPerPoint - p.perPointSeen)) / BONUS_PRECISION;
    }

    /// @notice Bônus já sacado por `account`.
    function bonusClaimed(address account) external view returns (uint256) {
        return _pioneers[account].claimed;
    }

    /**
     * @notice Deposita `amount` de USDT (exige `approve`) para dividir entre os pioneiros atuais.
     *         Qualquer um pode depositar; quem deposita sempre é o `AferiRevenueRouter`.
     */
    function distributeBonus(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 points = totalPioneerPoints;
        if (points == 0) revert NoPioneers();

        uint256 balanceBefore = bonusToken.balanceOf(address(this));
        bonusToken.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = bonusToken.balanceOf(address(this)) - balanceBefore;
        if (received != amount) revert TransferAmountMismatch(amount, received);

        _bonusPerPoint += (amount * BONUS_PRECISION) / points;
        totalBonusDistributed += amount;
        emit BonusDistributed(msg.sender, amount);
    }

    /// @notice Saca todo o bônus disponível de `msg.sender`. Exige cadastro (KYC) vigente.
    function claimBonus() external nonReentrant returns (uint256 amount) {
        _requireVerified(msg.sender);
        amount = _accrue(msg.sender);
        if (amount == 0) revert NothingToClaim();
        Pioneer storage p = _pioneers[msg.sender];
        p.credited = 0;
        p.claimed += amount;
        totalBonusClaimed += amount;
        bonusToken.safeTransfer(msg.sender, amount);
        emit BonusClaimed(msg.sender, amount);
    }

    // ─── Interno ────────────────────────────────────────────────────────────────────────────

    /// @dev Reverte se `account` não tem cadastro vigente.
    function _requireVerified(address account) internal view virtual;

    /// @dev USDT que pertence aos pioneiros e não pode ser resgatado como "envio por engano".
    function _reservedBonus() internal view returns (uint256) {
        return totalBonusDistributed - totalBonusClaimed;
    }

    function _grantPoints(address account, uint256 points) internal {
        _accrue(account);
        _pioneers[account].points += points;
        totalPioneerPoints += points;
        emit PioneerPointsGranted(account, points);
    }

    /// @dev Corta os pontos que passam de `balance` (chamada depois de toda saída de tokens).
    function _trimPoints(address account, uint256 balance) internal {
        Pioneer storage p = _pioneers[account];
        uint256 points = p.points;
        if (points <= balance) return;
        _accrue(account);
        uint256 lost = points - balance;
        p.points = balance;
        totalPioneerPoints -= lost;
        emit PioneerPointsLost(account, lost);
    }

    /// @dev Passa pontos e bônus pendente de `from` para `to` (recuperação de carteira perdida).
    function _movePioneer(address from, address to) internal returns (uint256 points, uint256 bonus) {
        bonus = _accrue(from);
        _accrue(to);
        points = _pioneers[from].points;
        _pioneers[from].points = 0;
        _pioneers[from].credited = 0;
        _pioneers[to].points += points;
        _pioneers[to].credited += bonus;
    }

    /// @dev Acerta a conta de `account` até agora; retorna tudo que ela tem a sacar. Tem que rodar
    ///      ANTES de qualquer mudança nos pontos dela.
    function _accrue(address account) private returns (uint256 credited) {
        credited = bonusOf(account);
        Pioneer storage p = _pioneers[account];
        p.credited = credited;
        p.perPointSeen = _bonusPerPoint;
    }
}
