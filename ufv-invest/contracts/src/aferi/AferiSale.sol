// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControlDefaultAdminRules} from
    "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IIdentityRegistry} from "../interfaces/IIdentityRegistry.sol";
import {IAferiToken} from "./interfaces/IAferiToken.sol";
import {IAferiVault} from "./interfaces/IAferiVault.sol";

/**
 * @title AferiSale — as rodadas de venda do AFERI
 * @notice A tabela de rodadas é fixa e pública: quantidade, ágio e o VPT que o cofre precisa ter
 *         alcançado para a rodada abrir. Quem chega antes paga menos ágio, e uma rodada nova só abre
 *         depois que as usinas do cofre entregaram resultado. A primeira rodada é a dos pioneiros
 *         (ver `PioneerBonus`). O que não for vendido numa rodada é cancelado para sempre.
 *
 *         Preço = VPT × (1 + ágio). O VPT vai para o cofre; o ágio é a receita da Aferi.
 *
 *         1. `buy`: o USDT fica retido aqui, sem ir para ninguém.
 *         2. `cancel`: dentro do prazo de desistência, devolve 100 %.
 *         3. `settle`: passado o prazo, qualquer um liquida. O cofre recebe SEMPRE o VPT do dia por
 *            token emitido, então a venda nunca dilui quem já está dentro. O comprador paga o menor
 *            preço entre o dia da compra e o da liquidação.
 *
 * @dev PRESSUPOSTOS DE CONFIANÇA:
 *      - `MANAGER_ROLE` abre rodadas (na ordem, respeitando intervalo e VPT mínimo) e pode encerrar
 *        a atual antes da hora. Não muda preço, quantidade nem ordem.
 *      - `PAUSER_ROLE` pausa só compras novas: desistir e liquidar nunca param.
 *      - Se ninguém liquidar uma compra em `SETTLEMENT_GRACE` depois do prazo, o comprador pode
 *        cancelar e receber tudo de volta. Nenhum defeito em outro contrato prende o dinheiro.
 */
contract AferiSale is AccessControlDefaultAdminRules, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    bytes32 public constant MANAGER_ROLE = keccak256("MANAGER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    uint48 public constant ADMIN_TRANSFER_DELAY = 2 days;
    /// @notice Maior ágio possível em qualquer rodada (30 %).
    uint256 public constant MAX_PREMIUM_BPS = 3_000;
    uint256 public constant MAX_ROUNDS = 20;
    /// @notice Depois do prazo de desistência mais isto, compra não liquidada pode ser cancelada.
    uint256 public constant SETTLEMENT_GRACE = 30 days;

    uint256 private constant BPS = 10_000;

    struct Round {
        /// tokens à venda na rodada
        uint128 tokens;
        /// VPT que o cofre precisa ter para a rodada abrir
        uint112 minSharePrice;
        uint16 premiumBps;
    }

    struct Config {
        IAferiToken token;
        IAferiVault vault;
        IERC20 usdt;
        IIdentityRegistry registry;
        /// recebe o ágio
        address treasury;
        address admin;
        uint256 minPurchase;
        /// limite de tokens por carteira em cada rodada, sobre a quantidade da rodada
        uint16 maxWalletBps;
        uint64 withdrawalWindow;
        uint64 maxRoundDuration;
        uint64 minRoundInterval;
    }

    enum Status {
        Pending,
        Settled,
        Cancelled
    }

    struct Purchase {
        address buyer;
        uint64 boughtAt;
        uint8 round;
        Status status;
        uint128 tokens;
        uint128 paid;
    }

    IAferiToken public immutable token;
    IAferiVault public immutable vault;
    IERC20 public immutable usdt;
    IIdentityRegistry public immutable registry;
    address public immutable treasury;
    uint256 public immutable minPurchase;
    uint256 public immutable maxWalletBps;
    uint256 public immutable withdrawalWindow;
    uint256 public immutable maxRoundDuration;
    uint256 public immutable minRoundInterval;

    Round[] private _rounds;

    /// @notice Rodada aberta ou, se nenhuma está aberta, a próxima a abrir.
    uint256 public currentRound;
    bool public isOpen;
    uint256 public openedAt;
    uint256 public closedAt;
    /// @notice Tokens vendidos por rodada, contando as compras ainda no prazo de desistência.
    mapping(uint256 round => uint256) public soldIn;
    /// @notice Tokens entregues por rodada.
    mapping(uint256 round => uint256) public deliveredIn;

    /// @notice USDT de compradores ainda retido no contrato.
    uint256 public escrowed;

    Purchase[] private _purchases;
    mapping(address buyer => uint256[]) private _purchasesOf;
    mapping(uint256 round => mapping(address buyer => uint256)) private _walletTokens;
    mapping(uint256 round => mapping(address buyer => bool)) private _cancelledIn;

    event RoundOpened(uint256 indexed round, uint256 tokens, uint256 premiumBps, uint256 closesAt);
    event RoundClosed(uint256 indexed round, uint256 sold, uint256 cancelled);
    event Purchased(uint256 indexed id, address indexed buyer, uint256 indexed round, uint256 tokens, uint256 paid);
    event PurchaseCancelled(uint256 indexed id, address indexed buyer, uint256 refunded);
    event PurchaseSettled(
        uint256 indexed id, address indexed buyer, uint256 tokens, uint256 toVault, uint256 premium, uint256 refunded
    );
    event TokensRescued(address indexed asset, address indexed to, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error InvalidRules();
    error InvalidSchedule();
    error NotSeeded();
    error NotTheProgramSale();
    error ScheduleExceedsCap(uint256 needed, uint256 available);
    error SaleFinished();
    error RoundAlreadyOpen();
    error RoundNotOpen();
    error RoundStillRunning();
    error RoundTooSoon(uint256 opensAt);
    error SharePriceTooLow(uint256 sharePrice, uint256 minimum);
    error NotVerified(address account);
    error CancelledThisRound();
    error BelowMinimum(uint256 tokens, uint256 minimum);
    error NotEnoughTokens(uint256 tokens, uint256 available);
    error WalletLimitExceeded(uint256 tokens, uint256 maximum);
    error SlippageExceeded(uint256 cost, uint256 maximum);
    error TransferAmountMismatch(uint256 expected, uint256 received);
    error NotYourPurchase();
    error NotPending();
    error CancelWindowClosed(uint256 closedAt);
    error StillCancellable(uint256 until);
    error InsufficientSurplus(uint256 requested, uint256 available);

    constructor(Config memory c, Round[] memory rounds_) AccessControlDefaultAdminRules(ADMIN_TRANSFER_DELAY, c.admin) {
        if (
            address(c.token) == address(0) || address(c.vault) == address(0) || address(c.usdt) == address(0)
                || address(c.registry) == address(0) || c.treasury == address(0)
        ) revert ZeroAddress();
        if (c.minPurchase == 0 || c.maxWalletBps == 0 || c.maxWalletBps > BPS || c.maxRoundDuration == 0) {
            revert InvalidRules();
        }
        if (rounds_.length == 0 || rounds_.length > MAX_ROUNDS) revert InvalidSchedule();
        for (uint256 i; i < rounds_.length; ++i) {
            Round memory r = rounds_[i];
            if (r.tokens == 0 || r.premiumBps > MAX_PREMIUM_BPS) revert InvalidSchedule();
            // quem chega depois nunca paga menos ágio nem entra com exigência menor
            if (i > 0 && (r.premiumBps < rounds_[i - 1].premiumBps || r.minSharePrice < rounds_[i - 1].minSharePrice)) {
                revert InvalidSchedule();
            }
            _rounds.push(r);
        }
        token = c.token;
        vault = c.vault;
        usdt = c.usdt;
        registry = c.registry;
        treasury = c.treasury;
        minPurchase = c.minPurchase;
        maxWalletBps = c.maxWalletBps;
        withdrawalWindow = c.withdrawalWindow;
        maxRoundDuration = c.maxRoundDuration;
        minRoundInterval = c.minRoundInterval;
    }

    // ─── Rodadas ────────────────────────────────────────────────────────────────────────────

    /// @notice Abre a próxima rodada da tabela.
    function openRound() external onlyRole(MANAGER_ROLE) {
        if (isOpen) revert RoundAlreadyOpen();
        uint256 index = currentRound;
        if (index == _rounds.length) revert SaleFinished();
        if (index == 0) {
            _checkProgram();
        } else {
            uint256 opensAt = closedAt + minRoundInterval;
            if (block.timestamp < opensAt) revert RoundTooSoon(opensAt);
        }
        Round storage r = _rounds[index];
        uint256 price = vault.sharePrice();
        if (price < r.minSharePrice) revert SharePriceTooLow(price, r.minSharePrice);
        isOpen = true;
        openedAt = block.timestamp;
        emit RoundOpened(index, r.tokens, r.premiumBps, block.timestamp + maxRoundDuration);
    }

    /**
     * @notice Encerra a rodada e cancela a sobra para sempre. O gestor, quando quiser; qualquer um, se
     *         o prazo venceu ou se tudo já foi ENTREGUE. Compras em aberto seguem valendo.
     * @dev "Entregue", e não "vendido": senão alguém compraria o resto, encerraria a rodada e
     *      desistiria com reembolso, cancelando a sobra de graça.
     */
    function closeRound() external {
        if (!isOpen) revert RoundNotOpen();
        uint256 index = currentRound;
        uint256 total = _rounds[index].tokens;
        if (!_expired() && deliveredIn[index] < total && !hasRole(MANAGER_ROLE, msg.sender)) {
            revert RoundStillRunning();
        }
        isOpen = false;
        closedAt = block.timestamp;
        currentRound = index + 1;
        emit RoundClosed(index, soldIn[index], total - soldIn[index]);
    }

    function roundCount() external view returns (uint256) {
        return _rounds.length;
    }

    function round(uint256 index) external view returns (Round memory) {
        return _rounds[index];
    }

    /// @notice `true` enquanto a rodada atual (aberta ou por abrir) é a dos pioneiros.
    function isPioneerRound() public view returns (bool) {
        return currentRound == 0;
    }

    /// @notice Tokens ainda à venda na rodada aberta.
    function remaining() public view returns (uint256) {
        return isOpen && !_expired() ? _rounds[currentRound].tokens - soldIn[currentRound] : 0;
    }

    /// @notice Quantos tokens `buyer` ainda pode comprar na rodada aberta, pelo limite por carteira.
    ///         Zero para quem já desistiu nela.
    function walletRoom(address buyer) public view returns (uint256) {
        if (!isOpen || _cancelledIn[currentRound][buyer]) return 0;
        uint256 limit = Math.mulDiv(_rounds[currentRound].tokens, maxWalletBps, BPS);
        return Math.saturatingSub(limit, _walletTokens[currentRound][buyer]);
    }

    // ─── Compra ─────────────────────────────────────────────────────────────────────────────

    /// @notice Preço de `tokens` agora: total a pagar, e quanto disso vai para o cofre.
    function quote(uint256 tokens) public view returns (uint256 total, uint256 toVault) {
        if (!isOpen) revert RoundNotOpen();
        toVault = vault.costOf(tokens);
        total = _withPremium(toVault, currentRound);
    }

    /**
     * @notice Compra `tokens`, pagando no máximo `maxCost` de USDT (exige `approve`). O dinheiro fica
     *         retido até o fim do prazo de desistência.
     * @return id Número da compra, usado para desistir ou liquidar.
     */
    function buy(uint256 tokens, uint256 maxCost) external nonReentrant whenNotPaused returns (uint256 id) {
        if (!isOpen || _expired()) revert RoundNotOpen();
        if (!registry.isVerified(msg.sender)) revert NotVerified(msg.sender);
        uint256 index = currentRound;
        if (_cancelledIn[index][msg.sender]) revert CancelledThisRound();

        uint256 available = remaining();
        if (tokens > available) revert NotEnoughTokens(tokens, available);
        if (tokens < minPurchase && tokens != available) revert BelowMinimum(tokens, minPurchase);
        uint256 room = walletRoom(msg.sender);
        if (tokens > room) revert WalletLimitExceeded(tokens, room);
        (uint256 cost,) = quote(tokens);
        if (cost == 0) revert ZeroAmount();
        if (cost > maxCost) revert SlippageExceeded(cost, maxCost);

        // efeitos
        id = _purchases.length;
        _purchases.push(
            Purchase({
                buyer: msg.sender,
                boughtAt: uint64(block.timestamp),
                round: uint8(index),
                status: Status.Pending,
                tokens: tokens.toUint128(),
                paid: cost.toUint128()
            })
        );
        _purchasesOf[msg.sender].push(id);
        _walletTokens[index][msg.sender] += tokens;
        soldIn[index] += tokens;
        escrowed += cost;

        // interação
        uint256 balanceBefore = usdt.balanceOf(address(this));
        usdt.safeTransferFrom(msg.sender, address(this), cost);
        uint256 received = usdt.balanceOf(address(this)) - balanceBefore;
        if (received != cost) revert TransferAmountMismatch(cost, received);
        emit Purchased(id, msg.sender, index, tokens, cost);
    }

    /**
     * @notice Desiste da compra `id` e recebe 100 % de volta. Vale até o fim do prazo de desistência
     *         ou, como proteção, se ninguém liquidou a compra em `SETTLEMENT_GRACE` depois dele. Quem
     *         desiste não compra de novo na mesma rodada.
     */
    function cancel(uint256 id) external nonReentrant {
        Purchase storage p = _purchases[id];
        if (p.buyer != msg.sender) revert NotYourPurchase();
        if (p.status != Status.Pending) revert NotPending();
        uint256 until = uint256(p.boughtAt) + withdrawalWindow;
        if (block.timestamp > until && block.timestamp <= until + SETTLEMENT_GRACE) revert CancelWindowClosed(until);

        uint256 refunded = p.paid;
        p.status = Status.Cancelled;
        soldIn[p.round] -= p.tokens;
        _cancelledIn[p.round][msg.sender] = true;
        escrowed -= refunded;
        usdt.safeTransfer(msg.sender, refunded);
        emit PurchaseCancelled(id, msg.sender, refunded);
    }

    /// @notice Liquida a compra `id`, passado o prazo de desistência. Qualquer um pode chamar.
    function settle(uint256 id) external nonReentrant {
        _settle(id);
    }

    /// @notice Liquida várias compras (ver `settleable`).
    function settleMany(uint256[] calldata ids) external nonReentrant {
        for (uint256 i; i < ids.length; ++i) {
            _settle(ids[i]);
        }
    }

    // ─── Consulta ───────────────────────────────────────────────────────────────────────────

    function purchaseCount() external view returns (uint256) {
        return _purchases.length;
    }

    function purchase(uint256 id) external view returns (Purchase memory) {
        return _purchases[id];
    }

    /// @notice Números das compras de `buyer`, da mais antiga à mais nova.
    function purchasesOf(address buyer) external view returns (uint256[] memory) {
        return _purchasesOf[buyer];
    }

    /// @notice Até `max` compras prontas para liquidar, procurando a partir do número `from`.
    function settleable(uint256 from, uint256 max) external view returns (uint256[] memory ids) {
        uint256 length = _purchases.length;
        ids = new uint256[](max);
        uint256 found;
        for (uint256 id = from; id < length && found < max; ++id) {
            Purchase storage p = _purchases[id];
            // as compras são cronológicas: a primeira ainda no prazo encerra a busca
            if (block.timestamp <= uint256(p.boughtAt) + withdrawalWindow) break;
            if (p.status == Status.Pending) ids[found++] = id;
        }
        assembly ("memory-safe") {
            mstore(ids, found)
        }
    }

    // ─── Administração ──────────────────────────────────────────────────────────────────────

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @notice Devolve o que foi enviado por engano. Em USDT, só o que passa do que está retido.
    function rescueTokens(IERC20 asset, address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (asset == usdt) {
            uint256 surplus = usdt.balanceOf(address(this)) - escrowed;
            if (amount > surplus) revert InsufficientSurplus(amount, surplus);
        }
        asset.safeTransfer(to, amount);
        emit TokensRescued(address(asset), to, amount);
    }

    // ─── Interno ────────────────────────────────────────────────────────────────────────────

    /**
     * @dev O cofre recebe o VPT de agora por token, arredondado para cima. O ágio da Aferi é o que
     *      sobra do que o comprador pagou, limitado ao da rodada; o resto volta para o comprador. Se
     *      o VPT subiu tanto que o valor pago não cobre os tokens, o cofre fica com tudo e o
     *      comprador recebe os tokens que aquele dinheiro compra, sem ágio.
     */
    function _settle(uint256 id) private {
        Purchase storage p = _purchases[id];
        if (p.status != Status.Pending) revert NotPending();
        uint256 until = uint256(p.boughtAt) + withdrawalWindow;
        if (block.timestamp <= until) revert StillCancellable(until);

        (address buyer, uint256 index, uint256 tokens, uint256 paid) = (p.buyer, p.round, p.tokens, p.paid);
        uint256 toVault = vault.costOf(tokens);
        uint256 premium;
        uint256 refunded;
        if (toVault > paid) {
            toVault = paid;
            uint256 affordable = vault.tokensFor(paid);
            soldIn[index] -= tokens - affordable;
            tokens = affordable;
        } else {
            uint256 due = Math.min(paid, _withPremium(toVault, index));
            premium = due - toVault;
            refunded = paid - due;
        }

        // efeitos
        p.status = Status.Settled;
        p.tokens = uint128(tokens); // nunca maior que o valor já guardado
        deliveredIn[index] += tokens;
        escrowed -= paid;

        // interações
        usdt.forceApprove(address(vault), toVault);
        vault.deposit(toVault);
        token.mint(buyer, tokens, index == 0);
        if (premium > 0) usdt.safeTransfer(treasury, premium);
        if (refunded > 0) usdt.safeTransfer(buyer, refunded);
        emit PurchaseSettled(id, buyer, tokens, toVault, premium, refunded);
    }

    function _withPremium(uint256 value, uint256 index) private view returns (uint256) {
        return Math.mulDiv(value, BPS + _rounds[index].premiumBps, BPS, Math.Rounding.Ceil);
    }

    function _expired() private view returns (bool) {
        return block.timestamp > openedAt + maxRoundDuration;
    }

    /// @dev Conferências feitas uma vez, ao abrir a primeira rodada.
    function _checkProgram() private view {
        if (token.sale() != address(this)) revert NotTheProgramSale();
        uint256 needed = token.totalMinted();
        if (needed == 0) revert NotSeeded();
        needed += vault.performanceCap();
        for (uint256 i; i < _rounds.length; ++i) {
            needed += _rounds[i].tokens;
        }
        if (needed > token.maxSupply()) revert ScheduleExceedsCap(needed, token.maxSupply());
    }
}
