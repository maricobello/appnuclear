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
 * @title AferiSale — a venda do AFERI, em faixas de preço e rodadas
 * @notice A tabela de FAIXAS é fixa e pública: quantidade de tokens, ágio e o VPT que o cofre precisa ter
 *         alcançado. A primeira faixa é a dos pioneiros (ver `PioneerBonus`).
 *
 *         RODADA é uma oferta de tokens da faixa atual. A quantidade acompanha a procura: a faixa sai
 *         inteira ou em pedaços, nenhum menor que `minOfferBps` dela. Sem isso, uma faixa maior que a
 *         procura nunca bateria a meta e travaria a tabela para sempre.
 *
 *         PREÇO: VPT do cofre no dia da abertura × (1 + ágio da faixa), igual para todos do começo
 *         ao fim da rodada. Na entrega o cofre recebe o VPT daquele dia por token emitido, então a
 *         venda nunca dilui quem já está dentro: se o cofre rendeu durante a rodada, a diferença sai
 *         do ágio, que é a receita da Aferi.
 *
 *         META: ou a rodada vale para todos, ou todos recebem tudo de volta.
 *         1. `buy`: o USDT fica retido aqui, sem ir para ninguém.
 *         2. `cancel`: dentro do prazo de desistência, devolve 100 %.
 *         3. `closeRound`: fecha a rodada. Se ela ficou abaixo da meta mínima, falhou.
 *         4. `settle`: qualquer um conclui cada compra, passado o último prazo de desistência. Com a
 *            meta, entrega os tokens; sem ela, devolve 100 % do que foi pago.
 *
 *         QUEDA DO COFRE: se o VPT cair mais de 3 % depois da abertura, a entrega para. Quem comprou
 *         pode desistir na hora; se o valor não voltar até o fim do prazo de entrega, o dinheiro é
 *         devolvido. Sem isso, baixar uma usina por um instante entregaria tokens baratos às custas
 *         de quem já está dentro.
 *
 *         Rodada que valeu: o que sobrou dela é cancelado para sempre. Rodada que falhou: nada foi
 *         emitido, e a quantidade pode ser oferecida de novo depois do intervalo.
 *
 * @dev PRESSUPOSTOS DE CONFIANÇA:
 *      - `MANAGER_ROLE` abre rodadas (na ordem da tabela, respeitando intervalo e VPT mínimo), escolhe
 *        quanto da faixa cada uma oferece e pode fechar a atual antes da hora. Não muda preço, meta,
 *        ordem nem o total de cada faixa.
 *      - `PAUSER_ROLE` pausa só compras novas: desistir e liquidar nunca param.
 *      - Se uma compra não for concluída em `SETTLEMENT_GRACE` depois do fim da rodada, o comprador
 *        pode cancelar e receber tudo de volta. Nenhum defeito em outro contrato prende o dinheiro.
 *      - `deliverOnTarget` existe para a rede de teste, onde quem compra quer ver os tokens em
 *        minutos: a entrega começa com a rodada ainda aberta, assim que a meta é atingida.
 */
contract AferiSale is AccessControlDefaultAdminRules, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    bytes32 public constant MANAGER_ROLE = keccak256("MANAGER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    uint48 public constant ADMIN_TRANSFER_DELAY = 2 days;
    /// @notice Maior ágio possível em qualquer faixa (30 %).
    uint256 public constant MAX_PREMIUM_BPS = 3_000;
    uint256 public constant MAX_TIERS = 20;
    /// @notice Depois do fim da rodada e do último prazo de desistência, mais isto, compra não
    ///         concluída pode ser cancelada.
    uint256 public constant SETTLEMENT_GRACE = 30 days;
    /// @notice Queda do VPT, desde a abertura da rodada, que a entrega aceita (3 %). Cobre a amortização
    ///         das usinas numa rodada de 180 dias sem nenhuma receita.
    uint256 public constant MAX_PRICE_DROP_BPS = 300;

    uint256 private constant BPS = 10_000;
    uint256 private constant ONE_TOKEN = 1 ether;

    struct Tier {
        /// tokens da faixa, somando todas as rodadas dela
        uint128 tokens;
        /// VPT que o cofre precisa ter para uma rodada da faixa abrir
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
        /// parte da rodada que precisa ser vendida para ela valer
        uint16 minTargetBps;
        /// menor pedaço da faixa que uma rodada pode oferecer
        uint16 minOfferBps;
        uint64 withdrawalWindow;
        uint64 maxRoundDuration;
        uint64 minRoundInterval;
        /// só na rede de teste: entrega durante a rodada, assim que a meta é atingida
        bool deliverOnTarget;
    }

    /// Uma rodada: parte (ou toda) de uma faixa posta à venda.
    struct Opening {
        uint8 tier;
        /// já houve entrega (ou a rodada seguinte abriu): o resultado não muda mais
        bool confirmed;
        uint64 openedAt;
        /// 0 enquanto aberta
        uint64 closedAt;
        /// USDT por 1 AFERI, fixado na abertura
        uint128 price;
        /// tokens vendidos, contando compras que ainda podem ser desfeitas
        uint128 sold;
        /// tokens à venda nesta rodada
        uint128 tokens;
        /// tokens da faixa já oferecidos, antes desta, em rodadas que valeram
        uint128 offeredBefore;
    }

    enum OpeningState {
        /// recebendo compras (ou com o prazo vencido, à espera de `closeRound`)
        Open,
        /// fechada com a meta, à espera do último prazo de desistência
        Confirming,
        /// vale: as compras são entregues
        Succeeded,
        /// não atingiu a meta: as compras são devolvidas
        Failed
    }

    enum Status {
        Pending,
        Settled,
        Cancelled,
        Refunded
    }

    struct Purchase {
        address buyer;
        uint64 boughtAt;
        uint16 opening;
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
    uint256 public immutable minTargetBps;
    uint256 public immutable minOfferBps;
    uint256 public immutable withdrawalWindow;
    uint256 public immutable maxRoundDuration;
    uint256 public immutable minRoundInterval;
    bool public immutable deliverOnTarget;

    Tier[] private _tiers;
    Opening[] private _openings;
    Purchase[] private _purchases;
    mapping(address buyer => uint256[]) private _purchasesOf;
    mapping(uint256 opening => mapping(address buyer => uint256)) private _walletTokens;
    mapping(uint256 opening => mapping(address buyer => bool)) private _cancelledIn;

    /// @notice USDT de compradores ainda retido no contrato.
    uint256 public escrowed;
    /// @notice Ágio que a tesouraria não conseguiu receber (por exemplo, conta bloqueada pelo emissor do
    ///         USDT). Fica guardado aqui, sem parar a entrega dos tokens.
    uint256 public premiumOwed;

    event RoundOpened(
        uint256 indexed opening, uint256 indexed tier, uint256 price, uint256 tokens, uint256 target, uint256 closesAt
    );
    event RoundClosed(uint256 indexed opening, uint256 sold, bool targetReached);
    event Purchased(uint256 indexed id, address indexed buyer, uint256 indexed opening, uint256 tokens, uint256 paid);
    event PurchaseRefunded(uint256 indexed id, address indexed buyer, uint256 amount, Status reason);
    event PurchaseSettled(
        uint256 indexed id, address indexed buyer, uint256 tokens, uint256 toVault, uint256 premium, uint256 refunded
    );
    event PremiumWithdrawn(address indexed to, uint256 amount);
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
    error RoundNotConfirmed();
    error SharePriceDropped();
    error RoundTooSoon(uint256 opensAt);
    error InvalidOffer(uint256 tokens, uint256 minimum, uint256 left);
    error SharePriceTooLow(uint256 sharePrice, uint256 minimum);
    error PriceOutdated();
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

    constructor(Config memory c, Tier[] memory tiers_) AccessControlDefaultAdminRules(ADMIN_TRANSFER_DELAY, c.admin) {
        if (
            address(c.token) == address(0) || address(c.vault) == address(0) || address(c.usdt) == address(0)
                || address(c.registry) == address(0) || c.treasury == address(0)
        ) revert ZeroAddress();
        if (
            c.minPurchase == 0 || c.maxWalletBps == 0 || c.maxWalletBps > BPS || c.minTargetBps == 0
                || c.minTargetBps > BPS || c.minOfferBps == 0 || c.minOfferBps > BPS || c.maxRoundDuration == 0
                || c.minRoundInterval <= c.withdrawalWindow
        ) revert InvalidRules();
        if (tiers_.length == 0 || tiers_.length > MAX_TIERS) revert InvalidSchedule();
        for (uint256 i; i < tiers_.length; ++i) {
            Tier memory t = tiers_[i];
            if (t.tokens == 0 || t.premiumBps > MAX_PREMIUM_BPS) revert InvalidSchedule();
            // quem chega depois nunca paga menos ágio nem entra com exigência menor
            if (i > 0 && (t.premiumBps < tiers_[i - 1].premiumBps || t.minSharePrice < tiers_[i - 1].minSharePrice)) {
                revert InvalidSchedule();
            }
            _tiers.push(t);
        }
        token = c.token;
        vault = c.vault;
        usdt = c.usdt;
        registry = c.registry;
        treasury = c.treasury;
        minPurchase = c.minPurchase;
        maxWalletBps = c.maxWalletBps;
        minTargetBps = c.minTargetBps;
        minOfferBps = c.minOfferBps;
        withdrawalWindow = c.withdrawalWindow;
        maxRoundDuration = c.maxRoundDuration;
        minRoundInterval = c.minRoundInterval;
        deliverOnTarget = c.deliverOnTarget;
    }

    // ─── Rodadas ────────────────────────────────────────────────────────────────────────────

    /**
     * @notice Abre uma rodada com `tokens` da faixa atual, com o preço fixado pelo VPT de agora. Vale a
     *         faixa inteira (`tierLeft`) ou um pedaço, desde que ele e o resto deem, cada um, pelo menos
     *         `minOfferBps` da faixa.
     */
    function openRound(uint256 tokens) external onlyRole(MANAGER_ROLE) returns (uint256 id) {
        id = _openings.length;
        (uint256 index, uint256 offered) = _position();
        if (id == 0) {
            _checkProgram();
        } else {
            Opening storage last = _openings[id - 1];
            if (last.closedAt == 0) revert RoundAlreadyOpen();
            if (index == _tiers.length) revert SaleFinished();
            // o intervalo é sempre maior que o prazo de desistência: o resultado anterior já é definitivo
            uint256 opensAt = last.closedAt + minRoundInterval;
            if (block.timestamp < opensAt) revert RoundTooSoon(opensAt);
            if (index != last.tier || offered != last.offeredBefore) last.confirmed = true;
        }
        Tier storage t = _tiers[index];
        uint256 left = t.tokens - offered;
        uint256 minimum = (t.tokens * minOfferBps) / BPS;
        // o que fica também precisa dar uma rodada: um resto pequeno demais travaria a tabela
        if (tokens != left && (tokens < minimum || tokens > left || left - tokens < minimum)) {
            revert InvalidOffer(tokens, minimum, left);
        }
        uint256 sharePrice = vault.sharePrice();
        if (sharePrice < t.minSharePrice) revert SharePriceTooLow(sharePrice, t.minSharePrice);
        uint256 price = _withPremium(vault.costOf(ONE_TOKEN), index);
        _openings.push(
            Opening({
                tier: uint8(index),
                confirmed: false,
                openedAt: uint64(block.timestamp),
                closedAt: 0,
                price: price.toUint128(),
                sold: 0,
                tokens: tokens.toUint128(),
                offeredBefore: offered.toUint128()
            })
        );
        emit RoundOpened(id, index, price, tokens, targetOf(id), block.timestamp + maxRoundDuration);
    }

    /// @notice Fecha a rodada aberta: o gestor, quando quiser; qualquer um, depois do prazo.
    function closeRound() external {
        uint256 id = _openings.length;
        if (id == 0 || _openings[--id].closedAt != 0) revert RoundNotOpen();
        Opening storage o = _openings[id];
        uint256 deadline = o.openedAt + maxRoundDuration;
        if (block.timestamp <= deadline && !hasRole(MANAGER_ROLE, msg.sender)) revert RoundStillRunning();
        o.closedAt = uint64(Math.min(block.timestamp, deadline));
        emit RoundClosed(id, o.sold, stateOf(id) != OpeningState.Failed);
    }

    function tierCount() external view returns (uint256) {
        return _tiers.length;
    }

    function tier(uint256 index) external view returns (Tier memory) {
        return _tiers[index];
    }

    /// @notice Faixa que está em venda ou que será a próxima a abrir. Igual a `tierCount` quando a tabela
    ///         acabou.
    function currentTier() public view returns (uint256 index) {
        (index,) = _position();
    }

    /// @notice Tokens de `currentTier` que ainda não foram oferecidos numa rodada que valeu. A rodada em
    ///         andamento só é descontada quando o resultado dela é definitivo.
    function tierLeft() external view returns (uint256) {
        (uint256 index, uint256 offered) = _position();
        return index == _tiers.length ? 0 : _tiers[index].tokens - offered;
    }

    /// @notice Tokens que a rodada `id` precisa vender para valer.
    function targetOf(uint256 id) public view returns (uint256) {
        return (_openings[id].tokens * minTargetBps) / BPS;
    }

    /// @notice Rodadas abertas até hoje; a mais recente é a última.
    function openingCount() external view returns (uint256) {
        return _openings.length;
    }

    function opening(uint256 id) external view returns (Opening memory) {
        return _openings[id];
    }

    function stateOf(uint256 id) public view returns (OpeningState) {
        Opening storage o = _openings[id];
        if (o.confirmed) return OpeningState.Succeeded;
        bool reached = o.sold >= targetOf(id);
        if (deliverOnTarget && reached) return OpeningState.Succeeded;
        uint256 end = _endedAt(o);
        if (end == 0) return OpeningState.Open;
        if (!reached) return OpeningState.Failed;
        return block.timestamp > end + withdrawalWindow ? OpeningState.Succeeded : OpeningState.Confirming;
    }

    /// @notice `true` se dá para comprar agora.
    function isOpen() public view returns (bool) {
        uint256 n = _openings.length;
        return n > 0 && _endedAt(_openings[n - 1]) == 0;
    }

    /// @notice Tokens ainda à venda na rodada aberta.
    function remaining() public view returns (uint256) {
        if (!isOpen()) return 0;
        Opening storage o = _openings[_openings.length - 1];
        return o.tokens - o.sold;
    }

    /// @notice Quantos tokens `buyer` ainda pode comprar na rodada aberta, pelo limite por carteira.
    ///         Zero para quem já desistiu nela.
    function walletRoom(address buyer) public view returns (uint256) {
        if (!isOpen()) return 0;
        uint256 id = _openings.length - 1;
        if (_cancelledIn[id][buyer]) return 0;
        uint256 limit = Math.mulDiv(_openings[id].tokens, maxWalletBps, BPS);
        return Math.saturatingSub(limit, _walletTokens[id][buyer]);
    }

    // ─── Compra ─────────────────────────────────────────────────────────────────────────────

    /// @notice Custo de `tokens` na rodada aberta, e quanto disso iria para o cofre se a entrega
    ///         fosse agora.
    function quote(uint256 tokens) public view returns (uint256 total, uint256 toVault) {
        if (!isOpen()) revert RoundNotOpen();
        total = _cost(tokens, _openings[_openings.length - 1].price);
        toVault = vault.costOf(tokens);
    }

    /**
     * @notice Compra `tokens`, pagando no máximo `maxCost` de USDT (exige `approve`). O dinheiro fica
     *         retido até a rodada ser confirmada.
     * @return id Número da compra, usado para desistir ou liquidar.
     */
    function buy(uint256 tokens, uint256 maxCost) external nonReentrant whenNotPaused returns (uint256 id) {
        if (!isOpen()) revert RoundNotOpen();
        if (!registry.isVerified(msg.sender)) revert NotVerified(msg.sender);
        uint256 current = _openings.length - 1;
        if (_cancelledIn[current][msg.sender]) revert CancelledThisRound();

        uint256 available = remaining();
        if (tokens > available) revert NotEnoughTokens(tokens, available);
        if (tokens < minPurchase && tokens != available) revert BelowMinimum(tokens, minPurchase);
        uint256 room = walletRoom(msg.sender);
        if (tokens > room) revert WalletLimitExceeded(tokens, room);
        (uint256 cost, uint256 toVault) = quote(tokens);
        if (cost == 0) revert ZeroAmount();
        if (cost > maxCost) revert SlippageExceeded(cost, maxCost);
        // o cofre já vale mais que o preço da rodada: a entrega teria menos tokens que o pedido
        if (toVault > cost) revert PriceOutdated();

        // efeitos
        id = _purchases.length;
        _purchases.push(
            Purchase({
                buyer: msg.sender,
                boughtAt: uint64(block.timestamp),
                opening: current.toUint16(),
                status: Status.Pending,
                tokens: tokens.toUint128(),
                paid: cost.toUint128()
            })
        );
        _purchasesOf[msg.sender].push(id);
        _walletTokens[current][msg.sender] += tokens;
        _openings[current].sold += tokens.toUint128();
        escrowed += cost;

        // interação
        uint256 balanceBefore = usdt.balanceOf(address(this));
        usdt.safeTransferFrom(msg.sender, address(this), cost);
        uint256 received = usdt.balanceOf(address(this)) - balanceBefore;
        if (received != cost) revert TransferAmountMismatch(cost, received);
        emit Purchased(id, msg.sender, current, tokens, cost);
    }

    /**
     * @notice Desiste da compra `id` e recebe 100 % de volta. Vale até o fim do prazo de desistência
     *         ou, como proteção, enquanto a entrega estiver parada por queda do VPT e se a compra não foi
     *         concluída em `SETTLEMENT_GRACE` depois do fim da rodada. Quem desiste não compra de novo na
     *         mesma abertura.
     */
    function cancel(uint256 id) external nonReentrant {
        Purchase storage p = _purchases[id];
        if (p.buyer != msg.sender) revert NotYourPurchase();
        if (p.status != Status.Pending) revert NotPending();
        uint256 until = p.boughtAt + withdrawalWindow;
        if (block.timestamp > until && block.timestamp <= _lastDelivery(p.opening) && !deliveryPaused(p.opening)) {
            revert CancelWindowClosed(until);
        }
        _cancelledIn[p.opening][msg.sender] = true;
        _refund(id, p, Status.Cancelled);
    }

    /// @notice Conclui a compra `id`: entrega os tokens se a rodada valeu, devolve 100 % se falhou ou se o
    ///         VPT caiu e não voltou até o fim do prazo de entrega. Qualquer um pode acionar.
    function settle(uint256 id) external nonReentrant {
        _settle(id);
    }

    /// @notice Conclui várias compras (ver `settleable`). Pula as que alguém já concluiu.
    function settleMany(uint256[] calldata ids) external nonReentrant {
        for (uint256 i; i < ids.length; ++i) {
            if (_purchases[ids[i]].status == Status.Pending) _settle(ids[i]);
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

    /// @notice `true` enquanto a entrega da abertura `id` está parada porque o VPT caiu mais que
    ///         `MAX_PRICE_DROP_BPS`. Quem comprou pode desistir nesse meio-tempo.
    function deliveryPaused(uint256 id) public view returns (bool) {
        return _priceDropped(id, vault.costOf(ONE_TOKEN));
    }

    /// @notice Até `max` compras prontas para `settle`, procurando a partir do número `from`.
    function settleable(uint256 from, uint256 max) external view returns (uint256[] memory ids) {
        uint256 length = _purchases.length;
        ids = new uint256[](max);
        uint256 found;
        uint256 unit; // VPT de agora, consultado uma vez e só se alguma compra depender dele
        for (uint256 id = from; id < length && found < max; ++id) {
            Purchase storage p = _purchases[id];
            if (p.status != Status.Pending) continue;
            OpeningState state = stateOf(p.opening);
            if (state != OpeningState.Failed) {
                // as compras são cronológicas: a primeira no prazo de desistência encerra a busca
                if (state != OpeningState.Succeeded || block.timestamp <= p.boughtAt + withdrawalWindow) break;
                if (unit == 0) unit = vault.costOf(ONE_TOKEN);
                if (_priceDropped(p.opening, unit) && block.timestamp <= _lastDelivery(p.opening)) continue;
            }
            ids[found++] = id;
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

    /// @notice Manda para outro endereço da Aferi o ágio que a tesouraria não conseguiu receber.
    function withdrawPremium(address to) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        uint256 amount = premiumOwed;
        if (amount == 0) revert ZeroAmount();
        premiumOwed = 0;
        usdt.safeTransfer(to, amount);
        emit PremiumWithdrawn(to, amount);
    }

    /// @notice Devolve o que foi enviado por engano. Em USDT, só o que passa do que está retido.
    function rescueTokens(IERC20 asset, address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (asset == usdt) {
            uint256 surplus = usdt.balanceOf(address(this)) - escrowed - premiumOwed;
            if (amount > surplus) revert InsufficientSurplus(amount, surplus);
        }
        asset.safeTransfer(to, amount);
        emit TokensRescued(address(asset), to, amount);
    }

    // ─── Interno ────────────────────────────────────────────────────────────────────────────

    /**
     * @dev O cofre recebe o VPT de agora por token, arredondado para cima. O comprador paga o preço da
     *      rodada ou, se o VPT caiu desde a abertura, o que ela custaria hoje. O que sobra é o ágio da
     *      Aferi. Se o VPT subiu tanto que o valor pago não cobre os tokens, o cofre fica com tudo e o
     *      comprador recebe os tokens que aquele dinheiro compra, sem ágio.
     */
    function _settle(uint256 id) private {
        Purchase storage p = _purchases[id];
        if (p.status != Status.Pending) revert NotPending();
        OpeningState state = stateOf(p.opening);
        if (state == OpeningState.Failed) return _refund(id, p, Status.Refunded);
        if (state != OpeningState.Succeeded) revert RoundNotConfirmed();
        uint256 until = p.boughtAt + withdrawalWindow;
        if (block.timestamp <= until) revert StillCancellable(until);

        uint256 unit = vault.costOf(ONE_TOKEN);
        if (_priceDropped(p.opening, unit)) {
            if (block.timestamp <= _lastDelivery(p.opening)) revert SharePriceDropped();
            return _refund(id, p, Status.Refunded);
        }

        Opening storage o = _openings[p.opening];
        (address buyer, uint256 tokens, uint256 paid) = (p.buyer, p.tokens, p.paid);
        uint256 toVault = vault.costOf(tokens);
        uint256 premium;
        uint256 refunded;
        if (toVault > paid) {
            toVault = paid;
            uint256 affordable = vault.tokensFor(paid);
            o.sold -= uint128(tokens - affordable);
            tokens = affordable;
        } else {
            uint256 due = Math.min(paid, _cost(tokens, _withPremium(unit, o.tier)));
            premium = due - toVault;
            refunded = paid - due;
        }

        // efeitos
        o.confirmed = true;
        p.status = Status.Settled;
        p.tokens = uint128(tokens); // nunca maior que o valor já guardado
        escrowed -= paid;

        // interações
        usdt.forceApprove(address(vault), toVault);
        vault.deposit(toVault);
        token.mint(buyer, tokens, o.tier == 0);
        if (premium > 0 && !usdt.trySafeTransfer(treasury, premium)) premiumOwed += premium;
        if (refunded > 0) usdt.safeTransfer(buyer, refunded);
        emit PurchaseSettled(id, buyer, tokens, toVault, premium, refunded);
    }

    function _refund(uint256 id, Purchase storage p, Status reason) private {
        uint256 amount = p.paid;
        p.status = reason;
        _openings[p.opening].sold -= p.tokens;
        escrowed -= amount;
        usdt.safeTransfer(p.buyer, amount);
        emit PurchaseRefunded(id, p.buyer, amount, reason);
    }

    /// @dev Em que ponto da tabela a venda está: a faixa e quanto dela já foi oferecido em rodadas que
    ///      valeram. A última rodada só conta depois de encerrada e com o resultado definitivo.
    function _position() private view returns (uint256 index, uint256 offered) {
        uint256 n = _openings.length;
        if (n == 0) return (0, 0);
        Opening storage last = _openings[n - 1];
        (index, offered) = (last.tier, last.offeredBefore);
        if (_endedAt(last) == 0 || stateOf(n - 1) != OpeningState.Succeeded) return (index, offered);
        offered += last.tokens;
        if (offered == _tiers[index].tokens) return (index + 1, 0);
    }

    /// @dev Preço de 1 AFERI na faixa `index` com o VPT `unit`.
    function _withPremium(uint256 unit, uint256 index) private view returns (uint256) {
        return (unit * (BPS + _tiers[index].premiumBps)) / BPS;
    }

    /// @dev O VPT `unit` está mais de `MAX_PRICE_DROP_BPS` abaixo do que a abertura `id` usou? Compara os
    ///      preços, porque o ágio é o mesmo dos dois lados.
    function _priceDropped(uint256 id, uint256 unit) private view returns (bool) {
        Opening storage o = _openings[id];
        return _withPremium(unit, o.tier) * BPS < o.price * (BPS - MAX_PRICE_DROP_BPS);
    }

    function _cost(uint256 tokens, uint256 price) private pure returns (uint256) {
        return Math.mulDiv(tokens, price, ONE_TOKEN, Math.Rounding.Ceil);
    }

    /// @dev Quando a venda desta abertura terminou, ou zero enquanto corre. Rodada que passou do prazo está
    ///      encerrada mesmo que ninguém a tenha fechado: entrega e devolução não esperam por esse clique.
    function _endedAt(Opening storage o) private view returns (uint256) {
        if (o.closedAt != 0) return o.closedAt;
        uint256 deadline = o.openedAt + maxRoundDuration;
        return block.timestamp > deadline ? deadline : 0;
    }

    /// @dev Até quando a compra pode ser concluída sem que o comprador possa pedir o dinheiro de volta.
    function _lastDelivery(uint256 id) private view returns (uint256) {
        Opening storage o = _openings[id];
        uint256 end = o.closedAt == 0 ? o.openedAt + maxRoundDuration : o.closedAt;
        return end + withdrawalWindow + SETTLEMENT_GRACE;
    }

    /// @dev Conferências feitas uma vez, ao abrir a primeira rodada.
    function _checkProgram() private view {
        if (token.sale() != address(this)) revert NotTheProgramSale();
        uint256 needed = token.totalMinted();
        if (needed == 0) revert NotSeeded();
        needed += vault.performanceCap();
        for (uint256 i; i < _tiers.length; ++i) {
            needed += _tiers[i].tokens;
        }
        if (needed > token.maxSupply()) revert ScheduleExceedsCap(needed, token.maxSupply());
    }
}
