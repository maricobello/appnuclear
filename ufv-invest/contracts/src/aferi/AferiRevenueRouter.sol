// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControlDefaultAdminRules} from
    "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {UFVPlantToken} from "../UFVPlantToken.sol";
import {IAferiToken} from "./interfaces/IAferiToken.sol";

/**
 * @title AferiRevenueRouter — repasse da receita de energia
 * @notice Recebe o resultado do período de uma usina e divide na mesma transação, à vista de todos:
 *
 *         - líquido: vai para os donos das cotas (`UFVPlantToken.distribute`), o cofre entre eles;
 *         - taxa da Aferi: `feeBps` da receita bruta;
 *         - bônus dos pioneiros: `pioneerBps` da receita bruta, tirado DE DENTRO da taxa da Aferi,
 *           até `pioneerEnd`. Sem pioneiros ou depois do prazo, a taxa inteira fica com a Aferi.
 *
 *         Os percentuais e o prazo não mudam depois de publicados.
 *
 * @dev Os `UFVPlantToken` precisam dar `DISTRIBUTOR_ROLE` a este contrato. O `OPERATOR_ROLE` (a
 *      carteira da SPE) informa bruto e líquido: o contrato garante a divisão, mas não tem como saber
 *      se os valores informados conferem com a energia vendida. Isso é trabalho da auditoria.
 */
contract AferiRevenueRouter is AccessControlDefaultAdminRules, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    uint48 public constant ADMIN_TRANSFER_DELAY = 2 days;
    /// @notice Maior taxa possível sobre a receita bruta (20 %).
    uint256 public constant MAX_FEE_BPS = 2_000;
    uint256 private constant BPS = 10_000;

    IAferiToken public immutable token;
    IERC20 public immutable usdt;
    address public immutable treasury;
    uint256 public immutable feeBps;
    uint256 public immutable pioneerBps;
    /// @notice Fim do bônus dos pioneiros.
    uint256 public immutable pioneerEnd;

    uint256 public totalGross;
    uint256 public totalNet;
    /// @notice Taxa da Aferi acumulada, já contando a parte que ela repassou aos pioneiros.
    uint256 public totalFees;
    uint256 public totalToPioneers;

    event RevenueRouted(
        address indexed plant, bytes32 indexed periodRef, uint256 gross, uint256 net, uint256 fee, uint256 toPioneers
    );
    event TokensRescued(address indexed asset, address indexed to, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error InvalidFees();
    error InvalidPlant();
    error NetExceedsGross(uint256 needed, uint256 gross);

    constructor(
        IAferiToken token_,
        IERC20 usdt_,
        address treasury_,
        uint16 feeBps_,
        uint16 pioneerBps_,
        uint64 pioneerEnd_,
        address admin_
    ) AccessControlDefaultAdminRules(ADMIN_TRANSFER_DELAY, admin_) {
        if (address(token_) == address(0) || address(usdt_) == address(0) || treasury_ == address(0)) {
            revert ZeroAddress();
        }
        if (feeBps_ > MAX_FEE_BPS || pioneerBps_ > feeBps_) revert InvalidFees();
        token = token_;
        usdt = usdt_;
        treasury = treasury_;
        feeBps = feeBps_;
        pioneerBps = pioneerBps_;
        pioneerEnd = pioneerEnd_;
    }

    /// @notice Taxa da Aferi sobre `gross` e quanto dela iria aos pioneiros agora.
    function preview(uint256 gross) public view returns (uint256 fee, uint256 toPioneers) {
        fee = (gross * feeBps) / BPS;
        if (block.timestamp < pioneerEnd && token.totalPioneerPoints() > 0) toPioneers = (gross * pioneerBps) / BPS;
    }

    /**
     * @notice Repassa o resultado de uma usina. Puxa `net` mais a taxa de quem chama (exige `approve`).
     * @param gross Receita bruta do período, em USDT.
     * @param net O que sobrou para os donos das cotas, depois de custos, impostos e da taxa.
     * @param periodRef Referência do período (ex.: `bytes32("2027-03")`).
     */
    function route(UFVPlantToken plant, uint256 gross, uint256 net, bytes32 periodRef)
        external
        onlyRole(OPERATOR_ROLE)
        nonReentrant
    {
        if (gross == 0) revert ZeroAmount();
        if (plant.payoutToken() != usdt) revert InvalidPlant();
        (uint256 fee, uint256 toPioneers) = preview(gross);
        if (net + fee > gross) revert NetExceedsGross(net + fee, gross);

        totalGross += gross;
        totalNet += net;
        totalFees += fee;
        totalToPioneers += toPioneers;

        usdt.safeTransferFrom(msg.sender, address(this), net + fee);
        if (toPioneers > 0) {
            usdt.forceApprove(address(token), toPioneers);
            token.distributeBonus(toPioneers);
        }
        if (fee > toPioneers) usdt.safeTransfer(treasury, fee - toPioneers);
        if (net > 0) {
            usdt.forceApprove(address(plant), net);
            plant.distribute(net, periodRef);
        }
        emit RevenueRouted(address(plant), periodRef, gross, net, fee, toPioneers);
    }

    /// @notice Devolve o que foi enviado por engano (este contrato não guarda dinheiro de ninguém).
    function rescueTokens(IERC20 asset, address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        asset.safeTransfer(to, amount);
        emit TokensRescued(address(asset), to, amount);
    }
}
