// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControlDefaultAdminRules} from
    "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {IIdentityRegistry} from "../interfaces/IIdentityRegistry.sol";
import {PioneerBonus} from "./PioneerBonus.sol";

/**
 * @title AferiToken (AFERI) — o token único da Aferi Capital
 * @notice Cada token é uma fração do cofre (`AferiVault`), que guarda USDT e cotas de usinas.
 *
 *         - ESCASSO: `maxSupply` limita tudo que JÁ FOI emitido desde sempre. O que é queimado num
 *           resgate não volta a existir.
 *         - CONTROLADO: só dois contratos emitem, e cada um só pela sua regra. A venda (`AferiSale`)
 *           entrega o que foi comprado e pago; o cofre emite a semente (uma vez) e a taxa de
 *           desempenho, que cai sempre na trava do fundador. Não existe emissão por decisão de
 *           alguém, nem do administrador.
 *         - RESTRITO: só circula entre carteiras com cadastro (KYC) vigente no `IdentityRegistry`.
 *         - PIONEIROS: quem compra na primeira rodada e mantém os tokens divide um bônus em USDT
 *           (ver `PioneerBonus`).
 *
 * @dev PRESSUPOSTOS DE CONFIANÇA:
 *      - `DEFAULT_ADMIN_ROLE` define venda, cofre e trava UMA única vez, pode `recover` (mover saldo,
 *        pontos e bônus de uma carteira perdida para outra verificada, exigência de valor mobiliário) e
 *        devolver tokens enviados por engano. Recuperar é poder de custódia, por isso precisa de duas
 *        chaves e de tempo: aviso público 7 dias antes, e a carteira perdida já fora do cadastro, que é
 *        de outro papel. NÃO emite, não queima, não pausa e não alcança a trava do fundador nem a semente.
 *      - Quem controla o `COMPLIANCE_ROLE` do `IdentityRegistry` decide quem transfere e saca bônus.
 *      - Emissão pela venda não exige cadastro vigente: ele foi conferido na compra, e a liquidação
 *        não pode travar porque o cadastro venceu no meio do caminho.
 *      - Sem proxy: as regras não mudam depois de publicadas.
 */
contract AferiToken is ERC20, AccessControlDefaultAdminRules, PioneerBonus {
    using SafeERC20 for IERC20;

    /// @notice Atraso para trocar o administrador.
    uint48 public constant ADMIN_TRANSFER_DELAY = 2 days;
    /// @notice Endereço sem dono que guarda a semente do cofre. Ninguém move nem resgata esses tokens.
    address public constant SEED_HOLDER = 0x000000000000000000000000000000000000dEaD;
    /// @notice Tempo entre anunciar e fazer uma recuperação de carteira…
    uint256 public constant RECOVERY_DELAY = 7 days;
    /// @notice …e prazo para fazê-la depois disso. Aviso velho não vale: é preciso anunciar de novo.
    uint256 public constant RECOVERY_WINDOW = 30 days;

    /// @notice Máximo de tokens que podem ser emitidos em toda a vida do programa.
    uint256 public immutable maxSupply;
    /// @notice Cadastro (KYC) consultado em toda transferência.
    IIdentityRegistry public immutable identityRegistry;

    /// @notice Total já emitido desde sempre. Nunca diminui.
    uint256 public totalMinted;
    /// @notice Contrato das rodadas de venda.
    address public sale;
    /// @notice Contrato do cofre.
    address public vault;
    /// @notice Trava que recebe os tokens da taxa de desempenho.
    address public founderLock;

    struct Recovery {
        address newWallet;
        uint64 readyAt;
    }

    /// @notice Recuperações anunciadas e ainda não feitas.
    mapping(address lostWallet => Recovery) public recoveries;

    event ProgramSet(address indexed sale, address indexed vault, address indexed founderLock);
    event RecoveryAnnounced(
        address indexed lostWallet, address indexed newWallet, uint256 readyAt, address indexed operator
    );
    event WalletRecovered(
        address indexed lostWallet,
        address indexed newWallet,
        uint256 balance,
        uint256 points,
        uint256 bonus,
        address indexed operator
    );
    event TokensRescued(address indexed asset, address indexed to, uint256 amount);

    error InvalidMaxSupply();
    error InvalidProgram();
    error ProgramAlreadySet();
    error OnlySale();
    error OnlyVault();
    error AlreadySeeded();
    error MaxSupplyExceeded(uint256 requested, uint256 maxSupply);
    error NotVerified(address account);
    error InvalidRecovery();
    error RecoveryNotReady(uint256 readyAt);
    error RecoveryExpired(uint256 expiredAt);
    error StillVerified(address account);
    error NothingToRecover();
    error InsufficientSurplus(uint256 requested, uint256 available);

    modifier onlySale() {
        if (msg.sender != sale) revert OnlySale();
        _;
    }

    modifier onlyVault() {
        if (msg.sender != vault) revert OnlyVault();
        _;
    }

    /**
     * @param maxSupply_ Teto de emissão (rodadas + desempenho + semente).
     * @param registry_ `IdentityRegistry` (KYC).
     * @param usdt_ Moeda do bônus pioneiro.
     * @param admin_ Administrador inicial (Safe multisig na rede principal).
     */
    constructor(uint256 maxSupply_, IIdentityRegistry registry_, IERC20 usdt_, address admin_)
        ERC20("Aferi Capital", "AFERI")
        AccessControlDefaultAdminRules(ADMIN_TRANSFER_DELAY, admin_)
        PioneerBonus(usdt_)
    {
        if (maxSupply_ == 0) revert InvalidMaxSupply();
        if (address(registry_) == address(0)) revert ZeroAddress();
        maxSupply = maxSupply_;
        identityRegistry = registry_;
    }

    // ─── Emissão e queima ───────────────────────────────────────────────────────────────────

    /// @notice Liga o token à venda, ao cofre e à trava do fundador. Uma única vez, sem volta.
    function setProgram(address sale_, address vault_, address founderLock_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (sale != address(0)) revert ProgramAlreadySet();
        if (sale_ == address(0) || vault_ == address(0) || founderLock_ == address(0)) revert ZeroAddress();
        if (sale_ == vault_ || sale_ == founderLock_ || vault_ == founderLock_) revert InvalidProgram();
        sale = sale_;
        vault = vault_;
        founderLock = founderLock_;
        emit ProgramSet(sale_, vault_, founderLock_);
    }

    /// @notice Entrega tokens comprados. Só a venda. `pioneer` dá também os pontos do bônus.
    function mint(address to, uint256 amount, bool pioneer) external onlySale {
        _mintWithinCap(to, amount);
        if (pioneer) _grantPoints(to, amount);
    }

    /// @notice Emite a semente do cofre, antes de qualquer outra emissão, para um endereço sem dono.
    function mintSeed(uint256 amount) external onlyVault {
        if (totalMinted != 0) revert AlreadySeeded();
        _mintWithinCap(SEED_HOLDER, amount);
    }

    /// @notice Emite a taxa de desempenho. Só o cofre, e o destino é sempre a trava do fundador.
    function mintPerformance(uint256 amount) external onlyVault {
        _mintWithinCap(founderLock, amount);
    }

    /// @notice Queima os tokens de um resgate. Só o cofre.
    function burn(address from, uint256 amount) external onlyVault {
        if (amount == 0) revert ZeroAmount();
        _burn(from, amount);
    }

    // ─── Administração ──────────────────────────────────────────────────────────────────────

    /**
     * @notice Anuncia que os tokens de `lostWallet` vão passar para `newWallet`. Só depois de conferir a
     *         identidade do investidor fora da rede. Anunciar de novo troca o destino e reinicia o prazo.
     */
    function announceRecovery(address lostWallet, address newWallet) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (lostWallet == address(0) || newWallet == address(0)) revert ZeroAddress();
        if (lostWallet == newWallet || lostWallet == founderLock || lostWallet == SEED_HOLDER) {
            revert InvalidRecovery();
        }
        uint256 readyAt = block.timestamp + RECOVERY_DELAY;
        recoveries[lostWallet] = Recovery({newWallet: newWallet, readyAt: uint64(readyAt)});
        emit RecoveryAnnounced(lostWallet, newWallet, readyAt, msg.sender);
    }

    /**
     * @notice Passa saldo, pontos e bônus pendente de uma carteira perdida para a carteira anunciada.
     * @dev Exige que `lostWallet` já tenha saído do cadastro, por quem cuida dele. É uma segunda chave
     *      contra abuso do administrador, e impede quem roubou a carteira de transferir enquanto o prazo
     *      corre. Quem ainda controla a carteira tem esse prazo para reclamar e voltar ao cadastro.
     */
    function recover(address lostWallet) external onlyRole(DEFAULT_ADMIN_ROLE) {
        (address newWallet, uint256 readyAt) = (recoveries[lostWallet].newWallet, recoveries[lostWallet].readyAt);
        if (readyAt == 0 || block.timestamp < readyAt) revert RecoveryNotReady(readyAt);
        if (block.timestamp > readyAt + RECOVERY_WINDOW) revert RecoveryExpired(readyAt + RECOVERY_WINDOW);
        if (identityRegistry.isVerified(lostWallet)) revert StillVerified(lostWallet);
        _requireVerified(newWallet);
        delete recoveries[lostWallet];

        uint256 balance = balanceOf(lostWallet);
        if (balance == 0 && bonusOf(lostWallet) == 0) revert NothingToRecover();
        // os pontos vão junto com o saldo: a carteira nova continua com pontos ≤ saldo
        (uint256 points, uint256 bonus) = _movePioneer(lostWallet, newWallet);
        if (balance > 0) super._update(lostWallet, newWallet, balance);
        emit WalletRecovered(lostWallet, newWallet, balance, points, bonus, msg.sender);
    }

    /// @notice Devolve tokens enviados por engano. Em USDT, só o que passa do bônus dos pioneiros.
    function rescueTokens(IERC20 asset, address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (asset == bonusToken) {
            uint256 surplus = asset.balanceOf(address(this)) - _reservedBonus();
            if (amount > surplus) revert InsufficientSurplus(amount, surplus);
        }
        asset.safeTransfer(to, amount);
        emit TokensRescued(address(asset), to, amount);
    }

    // ─── Interno ────────────────────────────────────────────────────────────────────────────

    function _mintWithinCap(address to, uint256 amount) private {
        if (amount == 0) revert ZeroAmount();
        uint256 minted = totalMinted + amount;
        if (minted > maxSupply) revert MaxSupplyExceeded(minted, maxSupply);
        totalMinted = minted;
        _mint(to, amount);
    }

    /**
     * @dev Transferências exigem cadastro vigente nas duas pontas. A trava do fundador é a única
     *      exceção, e só como origem: ela precisa conseguir liberar tokens sem depender do cadastro.
     */
    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            if (from != founderLock) _requireVerified(from);
            _requireVerified(to);
        }
        super._update(from, to, value);
        if (from != address(0)) _trimPoints(from, balanceOf(from));
    }

    function _requireVerified(address account) internal view override {
        if (!identityRegistry.isVerified(account)) revert NotVerified(account);
    }
}
