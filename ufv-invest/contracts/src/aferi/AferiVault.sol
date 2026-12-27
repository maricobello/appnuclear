// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControlDefaultAdminRules} from
    "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IIdentityRegistry} from "../interfaces/IIdentityRegistry.sol";
import {UFVOffering} from "../UFVOffering.sol";
import {UFVPlantToken} from "../UFVPlantToken.sol";
import {IAferiFounderLock} from "./interfaces/IAferiFounderLock.sol";
import {IAferiToken} from "./interfaces/IAferiToken.sol";

/**
 * @title AferiVault — o cofre que dá lastro ao AFERI
 * @notice Guarda USDT e cotas de usinas, e diz quanto vale cada token:
 *
 *             VPT = (USDT + cotas de usinas a custo amortizado + receita creditada e não sacada)
 *                   ÷ tokens em circulação
 *
 *         O USDT fica em DOIS CAIXAS, e cada um só tem um destino:
 *         - `capital` (o que os compradores pagaram): só compra cotas de usinas, em ofertas aprovadas e
 *           nas mesmas condições de qualquer investidor. Nunca paga quem já estava dentro.
 *         - `energy` (a receita das usinas): paga os resgates e, no que sobra, compra mais usinas.
 *         Não existe função que mande dinheiro de nenhum dos dois para a Aferi, para o gestor ou para
 *         o administrador. Se ninguém novo comprar tokens, nada muda para quem já tem.
 *
 *         - VENDA NÃO DILUI: cada token novo entra com o VPT do dia, arredondado a favor do cofre.
 *           Ninguém ganha nem perde porque outra pessoa comprou.
 *         - RESGATE: nasce fechado, e o administrador só o abre com um parecer jurídico, sem volta.
 *           Paga o VPT menos a taxa de saída, que fica no cofre para quem continua. Limitado à energia
 *           em caixa e a uma parcela dos tokens por janela.
 *         - DESEMPENHO: o fundador só recebe tokens (na trava) sobre o que o cofre render acima de um
 *           piso anual. Dinheiro novo e taxa de saída não contam como rendimento.
 *
 * @dev PRESSUPOSTOS DE CONFIANÇA:
 *      - `DEFAULT_ADMIN_ROLE` (Safe): aprova ofertas, com atraso público; distribui papéis; devolve
 *        o que foi enviado por engano. Aprovar uma oferta falsa seria o jeito de desviar dinheiro: por
 *        isso o atraso, o limite por usina e a conferência de que a usina é emitida por aquela oferta.
 *      - `MANAGER_ROLE`: escolhe quanto comprar em ofertas JÁ aprovadas, dentro dos limites.
 *      - `AUDITOR_ROLE` (terceiro independente): reduz o valor de uma usina, com o hash do relatório.
 *        Nunca coloca valor acima do custo amortizado.
 *      - A administração dos `UFVPlantToken` pode mover cotas (`recover`). Se tirar cotas do cofre, o
 *        VPT mostra a perda na hora.
 *
 *      ROBUSTEZ DO VPT: o USDT é contado pelos dois caixas, não pelo saldo, e as cotas pelo que o cofre
 *      comprou. Dinheiro ou cotas mandados direto não mexem no preço, e um reembolso pedido por
 *      terceiros (`refundFor`) não some da conta enquanto não é recolhido. A semente, sem dono e
 *      irresgatável, impede que os tokens em circulação cheguem perto de zero e distorçam o VPT.
 */
contract AferiVault is AccessControlDefaultAdminRules, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    // ─── Papéis e constantes ────────────────────────────────────────────────────────────────

    bytes32 public constant MANAGER_ROLE = keccak256("MANAGER_ROLE");
    bytes32 public constant AUDITOR_ROLE = keccak256("AUDITOR_ROLE");

    uint48 public constant ADMIN_TRANSFER_DELAY = 2 days;
    /// @notice Limite de usinas em carteira, para o cálculo do VPT ter custo previsível.
    uint256 public constant MAX_POSITIONS = 40;
    /// @notice Menor semente aceita.
    uint256 public constant MIN_SEED = 100 ether;
    /// @notice Pausa de emergência do resgate: dura no máximo isto…
    uint256 public constant MAX_REDEMPTION_PAUSE = 7 days;
    /// @notice …e não pode ser repetida antes disto.
    uint256 public constant REDEMPTION_PAUSE_COOLDOWN = 30 days;

    uint256 private constant BPS = 10_000;
    uint256 private constant ONE_TOKEN = 1 ether;

    // ─── Regras (imutáveis) ─────────────────────────────────────────────────────────────────

    struct Rules {
        IAferiToken token;
        IERC20 usdt;
        IIdentityRegistry registry;
        address admin;
        /// USDT por 1 AFERI no lançamento
        uint256 initialSharePrice;
        /// duração de um ano, em segundos (365 dias; menor na rede de teste, onde o tempo é acelerado)
        uint64 yearLength;
        /// em quantos anos a cota de uma usina amortiza por completo
        uint16 amortizationYears;
        /// quanto depois do fim da oferta a usina pode começar a operar (e a amortizar)
        uint64 maxConstruction;
        /// atraso entre aprovar uma oferta e poder comprar
        uint64 approvalDelay;
        /// com o resgate aberto, energia que fica em caixa antes de reinvestir, sobre o patrimônio
        uint16 minCashBps;
        /// máximo do patrimônio em uma usina
        uint16 maxPlantBps;
        /// máximo de uma oferta que o cofre pode comprar
        uint16 maxOfferingBps;
        /// taxa de saída do resgate (fica no cofre)
        uint16 exitFeeBps;
        /// parcela dos tokens que pode ser resgatada por janela
        uint16 redemptionCapBps;
        uint64 redemptionWindow;
        /// piso anual de rendimento antes de existir taxa de desempenho
        uint16 hurdleBps;
        /// parte do que passa do piso que vai, em tokens, para a trava do fundador
        uint16 performanceFeeBps;
        uint64 performancePeriod;
        /// máximo de tokens de desempenho em toda a vida do programa
        uint256 performanceCap;
    }

    IAferiToken public immutable token;
    IERC20 public immutable usdt;
    IIdentityRegistry public immutable registry;
    uint256 public immutable initialSharePrice;
    uint256 public immutable yearLength;
    uint256 public immutable amortizationPeriod;
    uint256 public immutable maxConstruction;
    uint256 public immutable approvalDelay;
    uint256 public immutable minCashBps;
    uint256 public immutable maxPlantBps;
    uint256 public immutable maxOfferingBps;
    uint256 public immutable exitFeeBps;
    uint256 public immutable redemptionCapBps;
    uint256 public immutable redemptionWindow;
    uint256 public immutable hurdleBps;
    uint256 public immutable performanceFeeBps;
    uint256 public immutable performancePeriod;
    uint256 public immutable performanceCap;

    // ─── Estado ─────────────────────────────────────────────────────────────────────────────

    /// @notice USDT vindo de compradores (e da semente) que ainda não virou usina.
    uint256 public capital;
    /// @notice USDT vindo de usinas que ainda não foi pago nem reinvestido.
    uint256 public energy;
    /// @notice Toda a receita de usinas já recolhida, desde o lançamento.
    uint256 public totalEnergyReceived;
    /// @notice Todo o USDT já pago em resgates. Nunca passa de `totalEnergyReceived`.
    uint256 public totalRedeemed;

    struct Approval {
        /// quando a compra passa a ser permitida (0 = não aprovada)
        uint64 readyAt;
        uint64 amortizationStart;
    }

    mapping(UFVOffering offering => Approval) public approvals;

    struct Position {
        UFVPlantToken plant;
        uint64 amortizationStart;
        uint16 appraisalBps;
        bool delivered;
        uint128 cotas;
        uint128 cost;
        /// parte do custo paga com energia: se a oferta falhar, é o que volta para esse caixa
        uint128 fromEnergy;
    }

    UFVOffering[] private _offerings;
    mapping(UFVOffering offering => Position) private _positions;
    mapping(address plant => UFVOffering) private _offeringOf;

    /// @notice Tokens de desempenho já emitidos.
    uint256 public performanceMinted;
    /// @notice Última vez em que a taxa de desempenho foi apurada.
    uint256 public lastPerformanceAt;
    uint256 private _hurdleBasis;
    uint256 private _hurdleUpdatedAt;

    uint256 private _windowStart;
    uint256 private _windowCap;
    uint256 private _windowUsed;

    /// @notice Quando o resgate foi aberto (0 = ainda fechado).
    uint256 public redemptionsOpenedAt;
    /// @notice Até quando o resgate está pausado.
    uint256 public redemptionsPausedUntil;
    /// @notice A partir de quando uma nova pausa é possível.
    uint256 public nextPauseAt;

    // ─── Eventos e erros ────────────────────────────────────────────────────────────────────

    event Seeded(uint256 tokens, uint256 amount);
    event Deposited(uint256 amount);
    event OfferingApproved(address indexed offering, uint256 readyAt, uint256 amortizationStart);
    event OfferingRevoked(address indexed offering);
    event Invested(address indexed offering, uint256 cotas, uint256 cost, uint256 fromEnergy);
    event CotasDelivered(address indexed offering, uint256 cotas);
    event EnergyCollected(address indexed offering, uint256 amount);
    event RefundCollected(address indexed offering, uint256 amount, uint256 toEnergy);
    event AppraisalSet(address indexed offering, uint256 bps, bytes32 reportHash);
    event Redeemed(address indexed account, uint256 tokens, uint256 amount, uint256 fee);
    event RedemptionsOpened(bytes32 opinionHash);
    event RedemptionsPausedChanged(uint256 until, address indexed operator);
    event PerformanceMinted(uint256 tokens, uint256 assets, uint256 hurdle);
    event TokensRescued(address indexed asset, address indexed to, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error InvalidRules();
    error SeedTooSmall(uint256 tokens, uint256 minimum);
    error OnlySale();
    error NotAllowed();
    error NotVerified(address account);
    error InvalidOffering();
    error InvalidAmortizationStart(uint256 earliest, uint256 latest);
    error OfferingAlreadyApproved();
    error OfferingNotApproved(uint256 readyAt);
    error OfferingLimitExceeded(uint256 cotas, uint256 maximum);
    error PlantLimitExceeded(uint256 cost, uint256 maximum);
    error InsufficientCash(uint256 requested, uint256 available);
    error PositionImpaired();
    error TooManyPositions();
    error UnknownPosition();
    error NothingToCollect();
    error TransferAmountMismatch(uint256 expected, uint256 received);
    error InvalidAppraisal();
    error MissingReport();
    error OfferingStillOpen();
    error SlippageExceeded(uint256 amount, uint256 minimum);
    error InsufficientEnergy(uint256 requested, uint256 available);
    error RedemptionCapExceeded(uint256 requested, uint256 available);
    error RedemptionsClosed();
    error RedemptionsAlreadyOpen();
    error RedemptionsPaused(uint256 until);
    error PauseNotAvailable(uint256 nextPauseAt);
    error PerformanceTooSoon(uint256 nextAt);
    error PerformanceCapReached();
    error HurdleNotReached(uint256 assets, uint256 hurdle);
    error InsufficientSurplus(uint256 requested, uint256 available);

    constructor(Rules memory r) AccessControlDefaultAdminRules(ADMIN_TRANSFER_DELAY, r.admin) {
        if (address(r.token) == address(0) || address(r.usdt) == address(0) || address(r.registry) == address(0)) {
            revert ZeroAddress();
        }
        if (
            r.initialSharePrice == 0 || r.yearLength == 0 || r.amortizationYears == 0 || r.minCashBps > BPS
                || r.maxPlantBps == 0 || r.maxPlantBps > BPS || r.maxOfferingBps == 0 || r.maxOfferingBps > BPS
                || r.exitFeeBps > 1_000 || r.redemptionCapBps < 100 || r.redemptionCapBps > BPS
                || r.redemptionWindow == 0 || r.performanceFeeBps > 3_000 || r.performancePeriod == 0
        ) revert InvalidRules();
        token = r.token;
        usdt = r.usdt;
        registry = r.registry;
        initialSharePrice = r.initialSharePrice;
        yearLength = r.yearLength;
        amortizationPeriod = uint256(r.yearLength) * r.amortizationYears;
        maxConstruction = r.maxConstruction;
        approvalDelay = r.approvalDelay;
        minCashBps = r.minCashBps;
        maxPlantBps = r.maxPlantBps;
        maxOfferingBps = r.maxOfferingBps;
        exitFeeBps = r.exitFeeBps;
        redemptionCapBps = r.redemptionCapBps;
        redemptionWindow = r.redemptionWindow;
        hurdleBps = r.hurdleBps;
        performanceFeeBps = r.performanceFeeBps;
        performancePeriod = r.performancePeriod;
        performanceCap = r.performanceCap;
        lastPerformanceAt = block.timestamp;
        _hurdleUpdatedAt = block.timestamp;
    }

    // ─── Valor ──────────────────────────────────────────────────────────────────────────────

    /// @notice USDT que pertence aos detentores e está no cofre (não é o saldo: ver `@dev`).
    function cash() public view returns (uint256) {
        return capital + energy;
    }

    /// @notice Patrimônio do cofre em USDT.
    function totalAssets() public view returns (uint256 assets) {
        assets = cash();
        uint256 n = _offerings.length;
        for (uint256 i; i < n; ++i) {
            assets += _positionValue(_offerings[i]);
        }
    }

    /// @notice VPT: USDT por 1 AFERI.
    function sharePrice() external view returns (uint256) {
        uint256 supply = token.totalSupply();
        return supply == 0 ? initialSharePrice : Math.mulDiv(totalAssets(), ONE_TOKEN, supply);
    }

    /// @notice Quanto o cofre precisa receber para emitir `tokens` sem diluir ninguém.
    function costOf(uint256 tokens) public view returns (uint256) {
        uint256 supply = token.totalSupply();
        return supply == 0
            ? Math.mulDiv(tokens, initialSharePrice, ONE_TOKEN, Math.Rounding.Ceil)
            : Math.mulDiv(tokens, totalAssets(), supply, Math.Rounding.Ceil);
    }

    /// @notice Quantos tokens `amount` de USDT paga pelo VPT de agora.
    function tokensFor(uint256 amount) external view returns (uint256) {
        uint256 supply = token.totalSupply();
        return supply == 0
            ? Math.mulDiv(amount, ONE_TOKEN, initialSharePrice)
            : Math.mulDiv(amount, supply, totalAssets());
    }

    // ─── Entrada de dinheiro ────────────────────────────────────────────────────────────────

    /**
     * @notice Primeiro dinheiro do cofre, pago por quem administra. Os tokens nascem num endereço sem
     *         dono e nunca podem ser resgatados. Uma única vez, antes de qualquer venda.
     */
    function seed(uint256 tokens) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (tokens < MIN_SEED) revert SeedTooSmall(tokens, MIN_SEED);
        uint256 amount = Math.mulDiv(tokens, initialSharePrice, ONE_TOKEN, Math.Rounding.Ceil);
        token.mintSeed(tokens);
        _receive(amount);
        emit Seeded(tokens, amount);
    }

    /// @notice Recebe o valor patrimonial de uma compra liquidada. Só o contrato de venda.
    function deposit(uint256 amount) external nonReentrant {
        if (msg.sender != token.sale()) revert OnlySale();
        if (amount == 0) revert ZeroAmount();
        _receive(amount);
        emit Deposited(amount);
    }

    // ─── Usinas ─────────────────────────────────────────────────────────────────────────────

    /**
     * @notice Aprova uma oferta para compra. Só vale depois de `approvalDelay`, à vista de todos.
     * @param amortizationStart Quando a usina começa a operar e as cotas a amortizar: do fim da
     *        oferta até `maxConstruction` depois. Não muda para posições já compradas.
     */
    function approveOffering(UFVOffering offering, uint64 amortizationStart) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (approvals[offering].readyAt != 0) revert OfferingAlreadyApproved();
        UFVPlantToken plant = UFVPlantToken(address(offering.token()));
        if (offering.paymentToken() != usdt || plant.payoutToken() != usdt || plant.minter() != address(offering)) {
            revert InvalidOffering();
        }
        uint256 earliest = offering.endTime();
        uint256 latest = earliest + maxConstruction;
        if (amortizationStart < earliest || amortizationStart > latest) {
            revert InvalidAmortizationStart(earliest, latest);
        }
        uint256 readyAt = block.timestamp + approvalDelay;
        approvals[offering] = Approval({readyAt: readyAt.toUint64(), amortizationStart: amortizationStart});
        emit OfferingApproved(address(offering), readyAt, amortizationStart);
    }

    /// @notice Retira a aprovação: impede compras novas. Posições existentes continuam.
    function revokeOffering(UFVOffering offering) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (approvals[offering].readyAt == 0) revert OfferingNotApproved(0);
        delete approvals[offering];
        emit OfferingRevoked(address(offering));
    }

    /// @notice Compra `cotas` de uma oferta aprovada, pelo mesmo preço de qualquer investidor.
    function invest(UFVOffering offering, uint256 cotas) external onlyRole(MANAGER_ROLE) nonReentrant {
        Approval memory a = approvals[offering];
        if (a.readyAt == 0 || block.timestamp < a.readyAt) revert OfferingNotApproved(a.readyAt);
        if (cotas == 0) revert ZeroAmount();

        Position storage p = _positions[offering];
        // dinheiro novo numa usina baixada pelo auditor perderia valor no mesmo instante
        if (p.cotas != 0 && p.appraisalBps != BPS) revert PositionImpaired();
        uint256 cost = cotas * offering.pricePerCota();
        uint256 newCotas = p.cotas + cotas;
        uint256 newCost = p.cost + cost;
        _checkLimits(offering, newCotas, newCost, cost);
        // o que os compradores pagaram vira usina antes de a energia ser reinvestida
        uint256 fromEnergy = Math.saturatingSub(cost, capital);

        // efeitos
        if (p.cotas == 0) {
            if (_offerings.length == MAX_POSITIONS) revert TooManyPositions();
            _offerings.push(offering);
            p.plant = UFVPlantToken(address(offering.token()));
            p.amortizationStart = a.amortizationStart;
            p.appraisalBps = uint16(BPS);
            _offeringOf[address(p.plant)] = offering;
        }
        p.cotas = newCotas.toUint128();
        p.cost = newCost.toUint128();
        p.fromEnergy += fromEnergy.toUint128();
        capital -= cost - fromEnergy;
        energy -= fromEnergy;

        // interação, conferindo que a oferta cobrou exatamente o que anuncia
        uint256 balanceBefore = usdt.balanceOf(address(this));
        usdt.forceApprove(address(offering), cost);
        offering.commit(cotas);
        uint256 spent = balanceBefore - usdt.balanceOf(address(this));
        if (spent != cost) revert TransferAmountMismatch(cost, spent);
        emit Invested(address(offering), cotas, cost, fromEnergy);
    }

    /**
     * @notice Traz para o cofre o que uma usina deve: cotas a entregar, receita creditada ou, se a
     *         oferta não deu certo, o reembolso. Qualquer um pode acionar; não muda o VPT.
     */
    function collect(UFVOffering offering) external nonReentrant returns (uint256 received) {
        Position storage p = _position(offering);
        if (!offering.finalized()) return _collectRefund(offering, p);

        bool delivering = !p.delivered;
        if (delivering) {
            p.delivered = true;
            (,,, bool settled,) = offering.commitmentOf(address(this));
            if (!settled) offering.claimTokens();
            emit CotasDelivered(address(offering), p.cotas);
        }
        if (p.plant.claimable(address(this)) > 0) {
            uint256 balanceBefore = usdt.balanceOf(address(this));
            p.plant.claim();
            received = usdt.balanceOf(address(this)) - balanceBefore;
            energy += received;
            totalEnergyReceived += received;
            emit EnergyCollected(address(offering), received);
        } else if (!delivering) {
            revert NothingToCollect();
        }
    }

    /**
     * @notice Reconhece que uma usina vale menos que o custo amortizado (0 a 100 % dele).
     * @dev Em 0 a posição sai da conta sem nenhuma chamada à usina: é a saída se um contrato de usina
     *      quebrar. Valor parcial só depois que a oferta é finalizada: antes disso o dinheiro está em
     *      custódia, reembolsável por inteiro, e aceitar a avaliação criaria uma queda de VPT com
     *      hora marcada, da qual os mais atentos fugiriam às custas dos outros.
     * @param reportHash SHA-256 do relatório que justifica o valor.
     */
    function setAppraisal(UFVOffering offering, uint16 bps, bytes32 reportHash) external onlyRole(AUDITOR_ROLE) {
        Position storage p = _position(offering);
        if (bps > BPS) revert InvalidAppraisal();
        if (reportHash == bytes32(0)) revert MissingReport();
        if (bps != 0 && bps != BPS && !offering.finalized()) revert OfferingStillOpen();
        p.appraisalBps = bps;
        emit AppraisalSet(address(offering), bps, reportHash);
    }

    // ─── Resgate ────────────────────────────────────────────────────────────────────────────

    /// @notice Abre o resgate, de uma vez por todas. Daí em diante só a pausa de emergência o para.
    /// @param opinionHash SHA-256 do parecer jurídico que o autoriza.
    function openRedemptions(bytes32 opinionHash) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (redemptionsOpenedAt != 0) revert RedemptionsAlreadyOpen();
        if (opinionHash == bytes32(0)) revert MissingReport();
        redemptionsOpenedAt = block.timestamp;
        emit RedemptionsOpened(opinionHash);
    }

    /// @notice Devolve `tokens` e recebe o VPT deles menos a taxa de saída, no mínimo `minUsdt`. O
    ///         pagamento sai só da receita das usinas.
    function redeem(uint256 tokens, uint256 minUsdt) external nonReentrant returns (uint256 amount) {
        if (!registry.isVerified(msg.sender)) revert NotVerified(msg.sender);
        if (redemptionsOpenedAt == 0) revert RedemptionsClosed();
        if (block.timestamp < redemptionsPausedUntil) revert RedemptionsPaused(redemptionsPausedUntil);
        uint256 supply = token.totalSupply();
        uint256 fee;
        (amount, fee) = previewRedeem(tokens);
        if (amount == 0) revert ZeroAmount();
        if (amount < minUsdt) revert SlippageExceeded(amount, minUsdt);
        if (amount > energy) revert InsufficientEnergy(amount, energy);

        // efeitos
        if (block.timestamp >= _windowStart + redemptionWindow) {
            _windowStart = block.timestamp;
            _windowCap = Math.mulDiv(supply, redemptionCapBps, BPS);
            _windowUsed = 0;
        }
        uint256 available = _windowCap - _windowUsed;
        if (tokens > available) revert RedemptionCapExceeded(tokens, available);
        _windowUsed += tokens;
        // o piso do desempenho sai com os tokens e sobe com a taxa que ficou: ela não vira rendimento
        uint256 hurdle = _accrueHurdle();
        _hurdleBasis = hurdle - Math.mulDiv(hurdle, tokens, supply) + fee;
        energy -= amount;
        totalRedeemed += amount;

        // interações
        token.burn(msg.sender, tokens);
        usdt.safeTransfer(msg.sender, amount);
        emit Redeemed(msg.sender, tokens, amount, fee);
    }

    /// @notice USDT que `redeem(tokens)` paga agora, e a taxa de saída que fica no cofre.
    function previewRedeem(uint256 tokens) public view returns (uint256 amount, uint256 fee) {
        uint256 supply = token.totalSupply();
        if (supply == 0) return (0, 0);
        uint256 gross = Math.mulDiv(tokens, totalAssets(), supply);
        fee = Math.mulDiv(gross, exitFeeBps, BPS, Math.Rounding.Ceil);
        amount = gross - fee;
    }

    /// @notice Máximo de tokens que `redeem` aceita agora: o que cabe na janela e na energia em caixa.
    function redeemableNow() external view returns (uint256) {
        if (redemptionsOpenedAt == 0 || block.timestamp < redemptionsPausedUntil) return 0;
        uint256 supply = token.totalSupply();
        uint256 assets = totalAssets();
        if (assets == 0) return 0;
        uint256 room = block.timestamp >= _windowStart + redemptionWindow
            ? Math.mulDiv(supply, redemptionCapBps, BPS)
            : _windowCap - _windowUsed;
        return Math.min(room, Math.mulDiv(energy, supply * BPS, assets * (BPS - exitFeeBps)));
    }

    /// @notice Quando a janela de resgate atual termina (0 se não há janela aberta).
    function redemptionWindowEndsAt() external view returns (uint256) {
        uint256 end = _windowStart + redemptionWindow;
        return block.timestamp >= end ? 0 : end;
    }

    /// @notice Pausa o resgate numa emergência. Auditor ou administrador; prazo e repetição limitados.
    function pauseRedemptions() external {
        _onlyAuditorOrAdmin();
        if (block.timestamp < nextPauseAt) revert PauseNotAvailable(nextPauseAt);
        nextPauseAt = block.timestamp + REDEMPTION_PAUSE_COOLDOWN;
        redemptionsPausedUntil = block.timestamp + MAX_REDEMPTION_PAUSE;
        emit RedemptionsPausedChanged(redemptionsPausedUntil, msg.sender);
    }

    /// @notice Encerra a pausa antes do prazo.
    function resumeRedemptions() external {
        _onlyAuditorOrAdmin();
        redemptionsPausedUntil = 0;
        emit RedemptionsPausedChanged(0, msg.sender);
    }

    // ─── Desempenho ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Apura a taxa de desempenho: `performanceFeeBps` do que o patrimônio passou do piso vira
     *         tokens novos na trava do fundador. Qualquer um pode acionar, no máximo uma vez por
     *         `performancePeriod`. Sem ganho acima do piso, nada é emitido e o piso segue subindo.
     */
    function crystallize() external nonReentrant returns (uint256 minted) {
        uint256 nextAt = lastPerformanceAt + performancePeriod;
        if (block.timestamp < nextAt) revert PerformanceTooSoon(nextAt);
        uint256 room = performanceCap - performanceMinted;
        if (room == 0) revert PerformanceCapReached();
        uint256 assets = totalAssets();
        uint256 hurdle = _accrueHurdle();
        if (assets <= hurdle) revert HurdleNotReached(assets, hurdle);

        // tokens que, depois de emitidos, valem exatamente a taxa: n ÷ (oferta + n) = taxa ÷ patrimônio
        uint256 fee = Math.mulDiv(assets - hurdle, performanceFeeBps, BPS);
        minted = Math.min(Math.mulDiv(fee, token.totalSupply(), assets - fee), room);
        performanceMinted += minted;
        lastPerformanceAt = block.timestamp;
        _hurdleBasis = assets;
        token.mintPerformance(minted);
        IAferiFounderLock(token.founderLock()).register();
        emit PerformanceMinted(minted, assets, hurdle);
    }

    /// @notice Patrimônio que o cofre precisa passar para existir taxa de desempenho.
    function hurdleAssets() public view returns (uint256) {
        uint256 elapsed = block.timestamp - _hurdleUpdatedAt;
        return _hurdleBasis + Math.mulDiv(_hurdleBasis, hurdleBps * elapsed, BPS * yearLength);
    }

    // ─── Consulta para o site ───────────────────────────────────────────────────────────────

    struct PositionView {
        address offering;
        address plant;
        uint256 cotas;
        uint256 cost;
        uint256 value;
        uint256 claimable;
        uint256 amortizationStart;
        uint256 appraisalBps;
        bool finalized;
    }

    function positionCount() external view returns (uint256) {
        return _offerings.length;
    }

    /// @notice Carteira de usinas. `value` já inclui `claimable`.
    function positions() external view returns (PositionView[] memory list) {
        uint256 n = _offerings.length;
        list = new PositionView[](n);
        for (uint256 i; i < n; ++i) {
            UFVOffering offering = _offerings[i];
            Position storage p = _positions[offering];
            bool alive = p.appraisalBps > 0;
            bool finalized = alive && offering.finalized();
            list[i] = PositionView({
                offering: address(offering),
                plant: address(p.plant),
                cotas: p.cotas,
                cost: p.cost,
                value: _positionValue(offering),
                claimable: finalized ? p.plant.claimable(address(this)) : 0,
                amortizationStart: p.amortizationStart,
                appraisalBps: p.appraisalBps,
                finalized: finalized
            });
        }
    }

    // ─── Administração ──────────────────────────────────────────────────────────────────────

    /**
     * @notice Devolve o que foi enviado por engano: só o que passa do que pertence aos detentores
     *         (USDT do cofre, reembolsos ainda não recolhidos e cotas de usinas).
     */
    function rescueTokens(IERC20 asset, address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        uint256 reserved =
            asset == usdt ? cash() + _uncollectedRefunds() : _positions[_offeringOf[address(asset)]].cotas;
        uint256 surplus = Math.saturatingSub(asset.balanceOf(address(this)), reserved);
        if (amount > surplus) revert InsufficientSurplus(amount, surplus);
        asset.safeTransfer(to, amount);
        emit TokensRescued(address(asset), to, amount);
    }

    // ─── Interno ────────────────────────────────────────────────────────────────────────────

    function _receive(uint256 amount) private {
        _hurdleBasis = _accrueHurdle() + amount;
        capital += amount;
        uint256 balanceBefore = usdt.balanceOf(address(this));
        usdt.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = usdt.balanceOf(address(this)) - balanceBefore;
        if (received != amount) revert TransferAmountMismatch(amount, received);
    }

    /**
     * @dev Quanto a posição vale agora:
     *      - baixada a zero pelo auditor: 0, sem consultar a usina;
     *      - oferta ainda não finalizada: o que foi pago (está em custódia e é reembolsável, ou já foi
     *        reembolsado e só falta recolher);
     *      - finalizada: custo das cotas que o cofre realmente tem, amortizado em linha reta, vezes a
     *        avaliação do auditor, mais a receita já creditada.
     */
    function _positionValue(UFVOffering offering) private view returns (uint256) {
        Position storage p = _positions[offering];
        uint256 appraisal = p.appraisalBps;
        if (appraisal == 0) return 0;
        uint256 cost = p.cost;
        if (!offering.finalized()) return cost;

        uint256 held = p.plant.balanceOf(address(this));
        if (!p.delivered) {
            (uint256 committed,,, bool settled,) = offering.commitmentOf(address(this));
            if (!settled) held += committed;
        }
        uint256 cotas = p.cotas;
        if (held < cotas) cost = Math.mulDiv(cost, held, cotas);

        uint256 elapsed = Math.saturatingSub(block.timestamp, p.amortizationStart);
        uint256 remaining = Math.saturatingSub(amortizationPeriod, elapsed);
        uint256 book = Math.mulDiv(cost, remaining * appraisal, amortizationPeriod * BPS);
        return book + p.plant.claimable(address(this));
    }

    /// @dev Limites por usina, por oferta e de caixa. O capital pode ser usado até o fim; da energia, só o
    ///      que passa da reserva para resgates, que existe quando o resgate está aberto.
    function _checkLimits(UFVOffering offering, uint256 newCotas, uint256 newCost, uint256 cost) private view {
        uint256 assets = totalAssets();
        uint256 maxCost = Math.mulDiv(assets, maxPlantBps, BPS);
        if (newCost > maxCost) revert PlantLimitExceeded(newCost, maxCost);
        uint256 maxCotas = Math.mulDiv(offering.hardCapCotas(), maxOfferingBps, BPS);
        if (newCotas > maxCotas) revert OfferingLimitExceeded(newCotas, maxCotas);
        uint256 reserve = redemptionsOpenedAt == 0 ? 0 : Math.mulDiv(assets, minCashBps, BPS);
        uint256 available = capital + Math.saturatingSub(energy, reserve);
        if (cost > available) revert InsufficientCash(cost, available);
    }

    function _position(UFVOffering offering) private view returns (Position storage p) {
        p = _positions[offering];
        if (p.cotas == 0) revert UnknownPosition();
    }

    /// @dev A oferta falhou ou foi cancelada: cada parte do dinheiro volta para o caixa de onde saiu.
    function _collectRefund(UFVOffering offering, Position storage p) private returns (uint256 received) {
        UFVOffering.State state = offering.state();
        if (state != UFVOffering.State.Failed && state != UFVOffering.State.Cancelled) revert NothingToCollect();
        // alguém pode ter pedido o reembolso em nome do cofre: aí o dinheiro já está aqui
        (, uint256 paid,,,) = offering.commitmentOf(address(this));
        if (paid > 0) offering.refund();
        received = p.cost;
        uint256 toEnergy = p.fromEnergy;
        capital += received - toEnergy;
        energy += toEnergy;
        uint256 balance = usdt.balanceOf(address(this));
        if (balance < cash()) revert TransferAmountMismatch(cash(), balance);

        uint256 last = _offerings.length - 1;
        for (uint256 i; i < last; ++i) {
            if (_offerings[i] == offering) {
                _offerings[i] = _offerings[last];
                break;
            }
        }
        _offerings.pop();
        delete _offeringOf[address(p.plant)];
        delete _positions[offering];
        emit RefundCollected(address(offering), received, toEnergy);
    }

    /// @dev Reembolsos que terceiros já trouxeram (`refundFor`) e `collect` ainda não reconheceu.
    function _uncollectedRefunds() private view returns (uint256 total) {
        uint256 n = _offerings.length;
        for (uint256 i; i < n; ++i) {
            (,,,, bool refunded) = _offerings[i].commitmentOf(address(this));
            if (refunded) total += _positions[_offerings[i]].cost;
        }
    }

    function _accrueHurdle() private returns (uint256 hurdle) {
        hurdle = hurdleAssets();
        _hurdleBasis = hurdle;
        _hurdleUpdatedAt = block.timestamp;
    }

    function _onlyAuditorOrAdmin() private view {
        if (!hasRole(AUDITOR_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAllowed();
    }
}
