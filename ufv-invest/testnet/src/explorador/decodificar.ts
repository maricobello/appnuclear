import { decodeAbiParameters, decodeEventLog, getAddress, hexToString, keccak256, parseAbi, stringToBytes, toEventSelector, toFunctionSelector, type AbiEvent, type AbiFunction, type AbiParameter, type Hex } from "viem";
import { motivoDaReversao } from "../cadeia/cadeia.ts";
import type { Bloco, Evento } from "../cadeia/registro.ts";
import { MOEDA, rotuloDe } from "../constantes.ts";
import type { DadosDaRede } from "../dados.ts";
import { data, dataHora, encurtar, numero, type Idioma } from "./idioma.ts";

export interface Argumento {
  nome: string;
  tipo: string;
  valor: unknown;
}
/** Função, evento ou erro reconhecido. */
export interface Decodificado {
  contrato: string;
  nome: string;
  args: Argumento[];
}

type Item = { type: string; name: string; inputs: AbiParameter[] };

/** O padrão ERC-20, para tokens de terceiros: dá para dizer o que houve, não em que unidade. */
const ERC20 = parseAbi([
  "function transfer(address to, uint256 value)",
  "function transferFrom(address from, address to, uint256 value)",
  "function approve(address spender, uint256 value)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event Approval(address indexed owner, address indexed spender, uint256 value)",
]) as unknown as Item[];
const GENERICO = "ERC-20";

/** Contas e contratos da rede, por rótulo (src/constantes.ts) ou por contrato. */
const NOMES: Record<string, Record<Idioma, string>> = {
  "operador da rede": { pt: "operador da rede", en: "network operator" },
  torneira: { pt: "torneira", en: "faucet" },
  "tesouraria da Aferi": { pt: "tesouraria da Aferi", en: "Aferi treasury" },
  "caixa das usinas": { pt: "caixa das usinas", en: "plants' treasury" },
  fundador: { pt: "fundador", en: "founder" },
  auditor: { pt: "auditor", en: "auditor" },
  IdentityRegistry: { pt: "Cadastro de carteiras", en: "Wallet registry" },
  MockUSDT: { pt: "tUSDT (dólar de teste)", en: "tUSDT (test dollar)" },
  AferiToken: { pt: "AFERI (token da Aferi)", en: "AFERI (Aferi's token)" },
  AferiVault: { pt: "Cofre da Aferi", en: "Aferi vault" },
  AferiSale: { pt: "Venda do AFERI", en: "AFERI sale" },
  AferiRevenueRouter: { pt: "Repasse da receita", en: "Revenue router" },
  AferiFounderLock: { pt: "Trava do fundador", en: "Founder lock" },
};

const PAPEIS: Record<string, Record<Idioma, string>> = {
  [`0x${"0".repeat(64)}`]: { pt: "administração", en: "administration" },
  ...Object.fromEntries(
    (
      [
        ["COMPLIANCE_ROLE", "cadastro de carteiras", "wallet registration"],
        ["DISTRIBUTOR_ROLE", "distribuição de rendimentos", "income distribution"],
        ["PAUSER_ROLE", "pausa de emergência", "emergency pause"],
        ["DOCUMENT_ROLE", "documentos", "documents"],
        ["MINTER_ROLE", "emissão de cotas", "share issuance"],
        ["MANAGER_ROLE", "gestão do programa AFERI", "AFERI program management"],
        ["AUDITOR_ROLE", "avaliação das usinas", "plant appraisal"],
        ["OPERATOR_ROLE", "repasse da receita", "revenue routing"],
      ] as const
    ).map(([papel, pt, en]) => [keccak256(stringToBytes(papel)), { pt, en }]),
  ),
};

/** Erros comuns dos contratos, em linguagem simples; os outros aparecem pelo nome. */
const ERROS: Record<string, Record<Idioma, string>> = {
  NotVerified: { pt: "a carteira não está no cadastro de verificadas", en: "the wallet is not registered as verified" },
  InvalidState: { pt: "a oferta não está na fase que permite isto", en: "the offering is not in a phase that allows this" },
  BelowMinimum: { pt: "menos do que a compra mínima", en: "less than the minimum purchase" },
  ExceedsInvestorCap: { pt: "passa do limite de cotas por investidor", en: "exceeds the per-investor share limit" },
  ExceedsHardCap: { pt: "não há tantas cotas disponíveis", en: "not enough shares left" },
  NoCommitment: { pt: "a carteira não tem aporte nesta oferta", en: "the wallet has no investment in this offering" },
  WithdrawalWindowClosed: { pt: "o prazo de desistência acabou", en: "the withdrawal period is over" },
  WithdrawalPeriodOpen: { pt: "ainda há aporte no prazo de desistência", en: "some investments are still in the withdrawal period" },
  RecommitAfterWithdrawal: { pt: "quem desistiu não pode aportar de novo", en: "after withdrawing, the wallet cannot invest again" },
  NothingToClaim: { pt: "não há rendimento a sacar", en: "no income to claim" },
  NothingToRefund: { pt: "não há valor a devolver", en: "nothing to refund" },
  ZeroAmount: { pt: "a quantidade não pode ser zero", en: "the amount cannot be zero" },
  RoundNotOpen: { pt: "não há rodada aberta", en: "no round is open" },
  RoundNotConfirmed: { pt: "a rodada ainda não atingiu a meta", en: "the round has not reached its target yet" },
  RoundStillRunning: { pt: "a rodada ainda está no prazo", en: "the round is still running" },
  RoundTooSoon: { pt: "ainda não passou o intervalo entre rodadas", en: "the interval between rounds is not over" },
  InvalidOffer: { pt: "a rodada não pode oferecer essa quantidade da faixa", en: "the round cannot offer that amount of the tier" },
  SharePriceTooLow: { pt: "o token ainda não vale o mínimo da próxima rodada", en: "the token is not worth the next round's minimum yet" },
  PriceOutdated: { pt: "o cofre já vale mais que o preço desta rodada", en: "the vault is already worth more than this round's price" },
  CancelledThisRound: { pt: "quem desistiu não compra de novo na mesma rodada", en: "after cancelling, the wallet cannot buy again in the same round" },
  NotEnoughTokens: { pt: "não há tantos tokens à venda na rodada", en: "the round does not have that many tokens left" },
  WalletLimitExceeded: { pt: "passa do limite por carteira nesta rodada", en: "exceeds this round's per-wallet limit" },
  SlippageExceeded: { pt: "o preço passou do limite que a carteira aceitou", en: "the price went past the limit the wallet accepted" },
  NotYourPurchase: { pt: "a compra é de outra carteira", en: "the purchase belongs to another wallet" },
  NotPending: { pt: "a compra já foi concluída ou devolvida", en: "the purchase was already delivered or refunded" },
  CancelWindowClosed: { pt: "o prazo de desistência acabou", en: "the cancellation period is over" },
  SharePriceDropped: { pt: "o cofre vale menos do que na abertura da rodada: a entrega espera, e dá para desistir", en: "the vault is worth less than when the round opened: delivery waits, and the purchase can be cancelled" },
  StillCancellable: { pt: "a compra ainda está no prazo de desistência", en: "the purchase can still be cancelled" },
  RedemptionsClosed: { pt: "o resgate ainda não foi aberto", en: "redemptions are not open yet" },
  RedemptionsPaused: { pt: "o resgate está pausado", en: "redemptions are paused" },
  RedemptionCapExceeded: { pt: "passa do limite de resgates do período", en: "exceeds the redemption limit for this period" },
  InsufficientEnergy: { pt: "o cofre não tem tanta energia em caixa", en: "the vault does not hold that much energy income" },
  NothingSoldYet: { pt: "o cofre ainda não recebeu nenhuma compra", en: "the vault has not received any purchase yet" },
  CapitalNotIdle: { pt: "o dinheiro do cofre ainda não ficou parado pelo tempo exigido", en: "the vault's money has not been idle for long enough" },
  RecoveryNotReady: { pt: "falta cumprir o aviso prévio desta recuperação", en: "the notice period for this recovery is not over" },
  RecoveryExpired: { pt: "o aviso desta recuperação venceu", en: "the notice for this recovery has expired" },
  StillVerified: { pt: "a carteira ainda está no cadastro de verificadas", en: "the wallet is still registered as verified" },
  NothingToCollect: { pt: "não há nada a receber desta usina agora", en: "nothing to collect from this plant now" },
  HurdleNotReached: { pt: "o cofre ainda não rendeu o mínimo", en: "the vault has not earned the minimum yet" },
  NothingToRelease: { pt: "nada venceu ainda", en: "nothing has vested yet" },
  FaucetCooldown: { pt: "a carteira já pegou tUSDT há pouco tempo", en: "the wallet got tUSDT recently" },
  EnforcedPause: { pt: "o contrato está pausado", en: "the contract is paused" },
  ERC20InsufficientBalance: { pt: "saldo insuficiente do token", en: "insufficient token balance" },
  ERC20InsufficientAllowance: { pt: "falta autorizar o contrato a movimentar o token", en: "the contract is not approved to move the token" },
  AccessControlUnauthorizedAccount: { pt: "a carteira não tem permissão para isto", en: "the wallet is not allowed to do this" },
  OwnableUnauthorizedAccount: { pt: "a carteira não tem permissão para isto", en: "the wallet is not allowed to do this" },
};

interface Frase {
  args: any[];
  /** contrato chamado */
  para: Hex;
  /** argumentos do primeiro evento com este nome */
  evento: (nome: string) => Record<string, any> | undefined;
}
type Escrita = (f: Frase, t: Leitor) => string;

/** O que cada função faz, em uma frase, por "Contrato.função". */
const FRASES: Record<string, Record<Idioma, Escrita>> = {
  "MockUSDT.mint": {
    pt: ({ args }, t) => (rotuloDe(args[0]) ? `Emissão de ${t.usdt(args[1])} de teste para ${t.quem(args[0])}` : `Torneira: ${t.usdt(args[1])} para ${t.quem(args[0])}`),
    en: ({ args }, t) => (rotuloDe(args[0]) ? `${t.usdt(args[1])} of test money issued to ${t.quem(args[0])}` : `Faucet: ${t.usdt(args[1])} to ${t.quem(args[0])}`),
  },
  "MockUSDT.faucet": {
    pt: ({ evento }, t) => `Retirada de ${t.usdt(evento("FaucetUsed")?.amount)} de teste`,
    en: ({ evento }, t) => `Test withdrawal of ${t.usdt(evento("FaucetUsed")?.amount)}`,
  },
  "MockUSDT.approve": {
    pt: ({ args }, t) => (args[1] === 0n ? `Autorização retirada: ${t.quem(args[0])}` : `Autorização para ${t.quem(args[0])} movimentar ${t.limite(args[1])}`),
    en: ({ args }, t) => (args[1] === 0n ? `Approval removed: ${t.quem(args[0])}` : `Approval for ${t.quem(args[0])} to move ${t.limite(args[1])}`),
  },
  "MockUSDT.transfer": { pt: ({ args }, t) => `Envio de ${t.usdt(args[1])} para ${t.quem(args[0])}`, en: ({ args }, t) => `Transfer of ${t.usdt(args[1])} to ${t.quem(args[0])}` },
  "IdentityRegistry.setInvestor": {
    pt: ({ args }, t) => `Cadastro de teste de ${t.quem(args[0])}, válido até ${t.dia(args[2])}`,
    en: ({ args }, t) => `Test registration of ${t.quem(args[0])}, valid until ${t.dia(args[2])}`,
  },
  "IdentityRegistry.setInvestors": { pt: ({ args }) => `Cadastro de teste de ${args[0].length} carteiras`, en: ({ args }) => `Test registration of ${args[0].length} wallets` },
  "IdentityRegistry.removeInvestor": { pt: ({ args }, t) => `Cadastro de ${t.quem(args[0])} removido`, en: ({ args }, t) => `Registration of ${t.quem(args[0])} removed` },
  "UFVOffering.commit": {
    pt: ({ args, para, evento }, t) => `Aporte de ${t.cotas(args[0])} na ${t.usina(para)}${t.por(evento("Committed")?.amount)}`,
    en: ({ args, para, evento }, t) => `Investment in ${t.cotas(args[0])} of ${t.usina(para)}${t.por(evento("Committed")?.amount)}`,
  },
  "UFVOffering.withdraw": {
    pt: ({ para, evento }, t) => `Desistência do aporte na ${t.usina(para)}${t.devolvidos(evento("Withdrawn")?.amount)}`,
    en: ({ para, evento }, t) => `Withdrawal of the investment in ${t.usina(para)}${t.devolvidos(evento("Withdrawn")?.amount)}`,
  },
  "UFVOffering.refund": {
    pt: ({ para, evento }, t) => `Reembolso do aporte na ${t.usina(para)}${t.devolvidos(evento("Refunded")?.amount)}`,
    en: ({ para, evento }, t) => `Refund of the investment in ${t.usina(para)}${t.devolvidos(evento("Refunded")?.amount)}`,
  },
  "UFVOffering.claimTokens": {
    pt: ({ para, evento }, t) => `Recebimento de ${t.cotas(evento("TokensDelivered")?.cotas)} da ${t.usina(para)}`,
    en: ({ para, evento }, t) => `Delivery of ${t.cotas(evento("TokensDelivered")?.cotas)} of ${t.usina(para)}`,
  },
  "UFVOffering.settle": { pt: ({ para }, t) => `Entrega das cotas da ${t.usina(para)} aos investidores`, en: ({ para }, t) => `Delivery of ${t.usina(para)} shares to investors` },
  "UFVOffering.finalize": {
    pt: ({ para, evento }, t) => `Oferta da ${t.usina(para)} encerrada: ${t.cotas(evento("OfferingFinalized")?.cotasSold)} vendidas`,
    en: ({ para, evento }, t) => `${t.usina(para)} offering closed: ${t.cotas(evento("OfferingFinalized")?.cotasSold)} sold`,
  },
  "UFVOffering.cancel": { pt: ({ para }, t) => `Oferta da ${t.usina(para)} cancelada`, en: ({ para }, t) => `${t.usina(para)} offering cancelled` },
  "UFVPlantToken.claim": {
    pt: ({ para, evento }, t) => `Saque de ${t.usdt(evento("RevenueClaimed")?.amount)} de rendimentos da ${t.usina(para)}`,
    en: ({ para, evento }, t) => `Withdrawal of ${t.usdt(evento("RevenueClaimed")?.amount)} of income from ${t.usina(para)}`,
  },
  "UFVPlantToken.distribute": {
    pt: ({ args, para }, t) => `Distribuição de ${t.usdt(args[0])} aos cotistas da ${t.usina(para)}`,
    en: ({ args, para }, t) => `Distribution of ${t.usdt(args[0])} to ${t.usina(para)} shareholders`,
  },
  "UFVPlantToken.transfer": {
    pt: ({ args, para }, t) => `Envio de ${t.cotas(args[1])} da ${t.usina(para)} para ${t.quem(args[0])}`,
    en: ({ args, para }, t) => `Transfer of ${t.cotas(args[1])} of ${t.usina(para)} to ${t.quem(args[0])}`,
  },
  "UFVPlantToken.setMinter": { pt: ({ args }, t) => `Emissão das cotas entregue a ${t.quem(args[0])}`, en: ({ args }, t) => `Share issuance assigned to ${t.quem(args[0])}` },
  "UFVPlantToken.finishMinting": { pt: ({ para }, t) => `Emissão de cotas da ${t.usina(para)} encerrada`, en: ({ para }, t) => `${t.usina(para)} share issuance closed` },
  "AferiToken.setProgram": { pt: () => "Venda, cofre e trava do fundador ligados ao AFERI", en: () => "Sale, vault and founder lock connected to AFERI" },
  "AferiToken.transfer": { pt: ({ args }, t) => `Envio de ${t.aferi(args[1])} para ${t.quem(args[0])}`, en: ({ args }, t) => `Transfer of ${t.aferi(args[1])} to ${t.quem(args[0])}` },
  "AferiToken.claimBonus": {
    pt: ({ evento }, t) => `Saque de ${t.usdt(evento("BonusClaimed")?.amount)} de bônus de pioneiro`,
    en: ({ evento }, t) => `Withdrawal of ${t.usdt(evento("BonusClaimed")?.amount)} of pioneer bonus`,
  },
  "AferiToken.announceRecovery": {
    pt: ({ args }, t) => `Aviso: em 7 dias, os tokens de ${t.quem(args[0])} poderão ir para ${t.quem(args[1])}`,
    en: ({ args }, t) => `Notice: in 7 days, the tokens of ${t.quem(args[0])} may move to ${t.quem(args[1])}`,
  },
  "AferiToken.recover": {
    pt: ({ args }, t) => `Tokens da carteira perdida ${t.quem(args[0])} levados para a nova`,
    en: ({ args }, t) => `Tokens of the lost wallet ${t.quem(args[0])} moved to the new one`,
  },
  "AferiSale.withdrawPremium": {
    pt: ({ args }, t) => `Ágio que a venda guardava, enviado para ${t.quem(args[0])}`,
    en: ({ args }, t) => `Premium the sale was holding, sent to ${t.quem(args[0])}`,
  },
  "AferiSale.openRound": {
    pt: ({ evento }, t) => t.abertura(evento("RoundOpened")),
    en: ({ evento }, t) => t.abertura(evento("RoundOpened")),
  },
  "AferiSale.closeRound": {
    pt: ({ evento }, t) => `Rodada do AFERI fechada com ${t.aferi(evento("RoundClosed")?.sold)} vendidos: ${evento("RoundClosed")?.targetReached ? "meta atingida" : "sem a meta, as compras são devolvidas"}`,
    en: ({ evento }, t) => `AFERI round closed with ${t.aferi(evento("RoundClosed")?.sold)} sold: ${evento("RoundClosed")?.targetReached ? "target reached" : "target missed, purchases are refunded"}`,
  },
  "AferiSale.buy": {
    pt: ({ args, evento }, t) => `Compra de ${t.aferi(args[0])}${t.por(evento("Purchased")?.paid)}`,
    en: ({ args, evento }, t) => `Purchase of ${t.aferi(args[0])}${t.por(evento("Purchased")?.paid)}`,
  },
  "AferiSale.cancel": {
    pt: ({ evento }, t) => `Desistência da compra de AFERI${t.devolvidos(evento("PurchaseRefunded")?.amount)}`,
    en: ({ evento }, t) => `AFERI purchase cancelled${t.devolvidos(evento("PurchaseRefunded")?.amount)}`,
  },
  "AferiSale.settle": { pt: ({ evento }, t) => t.conclusao(1, evento("PurchaseRefunded") !== undefined), en: ({ evento }, t) => t.conclusao(1, evento("PurchaseRefunded") !== undefined) },
  "AferiSale.settleMany": {
    pt: ({ args, evento }, t) => t.conclusao(args[0].length, evento("PurchaseRefunded") !== undefined),
    en: ({ args, evento }, t) => t.conclusao(args[0].length, evento("PurchaseRefunded") !== undefined),
  },
  "AferiVault.seed": {
    pt: ({ evento }, t) => `Reserva inicial do cofre da Aferi: ${t.usdt(evento("Seeded")?.amount)}`,
    en: ({ evento }, t) => `Initial reserve of the Aferi vault: ${t.usdt(evento("Seeded")?.amount)}`,
  },
  "AferiVault.approveOffering": { pt: ({ args }, t) => `${t.usina(args[0])} aprovada para o cofre da Aferi`, en: ({ args }, t) => `${t.usina(args[0])} approved for the Aferi vault` },
  "AferiVault.revokeOffering": { pt: ({ args }, t) => `${t.usina(args[0])} retirada das compras do cofre da Aferi`, en: ({ args }, t) => `${t.usina(args[0])} removed from the Aferi vault's purchases` },
  "AferiVault.invest": {
    pt: ({ args, evento }, t) => `O cofre da Aferi comprou ${t.cotas(args[1])} da ${t.usina(args[0])}${t.por(evento("Invested")?.cost)}`,
    en: ({ args, evento }, t) => `The Aferi vault bought ${t.cotas(args[1])} of ${t.usina(args[0])}${t.por(evento("Invested")?.cost)}`,
  },
  "AferiVault.collect": {
    pt: ({ args, evento }, t) => `O cofre da Aferi recebeu ${t.recebido(evento)} da ${t.usina(args[0])}`,
    en: ({ args, evento }, t) => `The Aferi vault received ${t.recebido(evento)} from ${t.usina(args[0])}`,
  },
  "AferiVault.setAppraisal": {
    pt: ({ args }, t) => `Avaliação da ${t.usina(args[0])}: ${numero(args[1], 2, "pt")} % do valor contábil`,
    en: ({ args }, t) => `Appraisal of ${t.usina(args[0])}: ${numero(args[1], 2, "en")}% of book value`,
  },
  "AferiVault.releaseIdleCapital": { pt: () => "Dinheiro parado no cofre da Aferi liberado para resgates", en: () => "Idle money in the Aferi vault released for redemptions" },
  "AferiVault.openRedemptions": { pt: () => "Resgate do AFERI aberto", en: () => "AFERI redemptions opened" },
  "AferiVault.pauseRedemptions": { pt: () => "Resgate do AFERI pausado", en: () => "AFERI redemptions paused" },
  "AferiVault.resumeRedemptions": { pt: () => "Resgate do AFERI retomado", en: () => "AFERI redemptions resumed" },
  "AferiVault.redeem": {
    pt: ({ args, evento }, t) => `Resgate de ${t.aferi(args[0])}${t.por(evento("Redeemed")?.amount)}`,
    en: ({ args, evento }, t) => `Redemption of ${t.aferi(args[0])}${t.por(evento("Redeemed")?.amount)}`,
  },
  "AferiVault.crystallize": {
    pt: ({ evento }, t) => `Taxa de desempenho: ${t.aferi(evento("PerformanceMinted")?.tokens)} para a trava do fundador`,
    en: ({ evento }, t) => `Performance fee: ${t.aferi(evento("PerformanceMinted")?.tokens)} to the founder lock`,
  },
  "AferiRevenueRouter.route": {
    pt: ({ args, evento }, t) => `Energia da ${t.usina(args[0])}: ${t.usdt(evento("RevenueRouted")?.net)} aos cotistas`,
    en: ({ args, evento }, t) => `Energy from ${t.usina(args[0])}: ${t.usdt(evento("RevenueRouted")?.net)} to shareholders`,
  },
  "AferiFounderLock.release": {
    pt: ({ evento }, t) => `Trava do fundador: ${t.aferi(evento("Released")?.amount)} liberados`,
    en: ({ evento }, t) => `Founder lock: ${t.aferi(evento("Released")?.amount)} released`,
  },
  "*.grantRole": {
    pt: ({ args, para }, t) => `Permissão de ${t.papel(args[0])} em ${t.quem(para)} para ${t.quem(args[1])}`,
    en: ({ args, para }, t) => `Permission for ${t.papel(args[0])} on ${t.quem(para)} granted to ${t.quem(args[1])}`,
  },
  "*.revokeRole": {
    pt: ({ args, para }, t) => `Permissão de ${t.papel(args[0])} em ${t.quem(para)} retirada de ${t.quem(args[1])}`,
    en: ({ args, para }, t) => `Permission for ${t.papel(args[0])} on ${t.quem(para)} removed from ${t.quem(args[1])}`,
  },
};

/** Em que unidade está um valor, pelo contrato e pelo nome do campo; `undefined` quando é só um número. */
function unidadeDe(nome: string, { contrato, nome: item, args }: Decodificado): "usdt" | "limite" | "cotas" | "aferi" | undefined {
  if (nome === "value") return ({ MockUSDT: "limite", UFVPlantToken: "cotas", AferiToken: "aferi" } as const)[contrato];
  if (!contrato.startsWith("Aferi")) return ["amount", "totalPaid", "expected", "received"].includes(nome) ? "usdt" : undefined;
  if (contrato === "AferiFounderLock" || item === "RedemptionCapExceeded") return nome === "batch" ? undefined : "aferi";
  // limite de um erro: na mesma unidade do que passou dele
  const campo = /^(available|maximum|minimum|left)$/.test(nome) ? args[0].nome : nome;
  if (/^(tokens|sold|target|points)$/.test(campo)) return "aferi";
  return /^(amount|price|sharePrice|paid|premium|refunded|cost|maxCost|minUsdt|fee|assets|hurdle|gross|net|needed|requested|expected|received|(to|from)(Vault|Energy|Pioneers))$/.test(campo) ? "usdt" : undefined;
}

/** Traduz a cadeia para gente, num idioma: nomes, valores e frases (sempre texto puro, sem HTML). */
export class Leitor {
  readonly idioma: Idioma;
  private readonly dados: DadosDaRede;
  private static indices = new WeakMap<DadosDaRede, Map<string, Item>>();

  constructor(dados: DadosDaRede, idioma: Idioma) {
    this.dados = dados;
    this.idioma = idioma;
  }

  // ─── nomes e valores ──────────────────────────────────────────────────────────────────────

  /** Nome de um contrato ou conta do sistema; `undefined` para o resto. */
  nome(endereco: Hex): string | undefined {
    const e = endereco.toLowerCase() as Hex;
    const pt = this.idioma === "pt";
    const rotulo = rotuloDe(e);
    if (rotulo) return NOMES[rotulo]?.[this.idioma] ?? (pt ? rotulo : rotulo.replace("investidor simulado", "simulated investor"));
    const c = this.dados.contratos[e];
    if (!c) return undefined;
    if (NOMES[c.contrato]) return NOMES[c.contrato][this.idioma];
    if (c.contrato === "UFVPlantToken") return pt ? `Cotas da ${this.usina(e)}` : `${this.usina(e)} shares`;
    if (c.contrato === "UFVOffering") return pt ? `Oferta da ${this.usina(e)}` : `${this.usina(e)} offering`;
    return c.nome ?? c.contrato;
  }
  /** Nome ou, sem nome, o endereço abreviado (sempre com as maiúsculas do padrão EIP-55). */
  quem = (e: Hex): string => this.nome(e) ?? encurtar(getAddress(e));
  /** Nome da usina a partir da cota ou da oferta. */
  usina = (e: Hex): string => {
    const c = this.dados.contratos[e.toLowerCase() as Hex];
    const cota = c?.cota ? this.dados.contratos[c.cota] : c;
    return (cota?.nome ?? encurtar(getAddress(e))).replace(/^Cota /, "");
  };
  cotas = (n: bigint | undefined): string => {
    if (n === undefined) return this.idioma === "pt" ? "cotas" : "shares";
    const uma = n === 1n;
    return `${numero(n, 0, this.idioma)} ${this.idioma === "pt" ? (uma ? "cota" : "cotas") : uma ? "share" : "shares"}`;
  };
  usdt = (v: bigint | undefined): string => (v === undefined ? "tUSDT" : `${numero(v, 18, this.idioma)} tUSDT`);
  aferi = (v: bigint | undefined): string => (v === undefined ? "AFERI" : `${numero(v, 18, this.idioma)} AFERI`);
  limite = (v: bigint): string => (v > 2n ** 200n ? (this.idioma === "pt" ? "tUSDT, sem limite" : "tUSDT, without limit") : this.usdt(v));
  por = (v: bigint | undefined): string => (v === undefined ? "" : ` ${this.idioma === "pt" ? "por" : "for"} ${this.usdt(v)}`);
  devolvidos = (v: bigint | undefined): string => (v === undefined ? "" : `: ${this.usdt(v)} ${this.idioma === "pt" ? "de volta" : "returned"}`);
  abertura = (e: Record<string, any> | undefined): string => {
    const pt = this.idioma === "pt";
    if (!e) return pt ? "Rodada do AFERI aberta" : "AFERI round opened";
    const [rodada, faixa, quantos, preco] = [e.opening + 1n, e.tier + 1n, this.aferi(e.tokens), this.usdt(e.price)];
    return pt ? `Rodada ${rodada} do AFERI aberta, na faixa ${faixa}: ${quantos} a ${preco} cada` : `AFERI round ${rodada} opened, in tier ${faixa}: ${quantos} at ${preco} each`;
  };
  conclusao = (compras: number, devolvidas: boolean): string => {
    const uma = compras === 1;
    if (this.idioma === "pt") return `${devolvidas ? "Devolução" : "Entrega"} de ${compras} ${uma ? "compra" : "compras"} de AFERI`;
    return `${compras} AFERI ${uma ? "purchase" : "purchases"} ${devolvidas ? "refunded" : "delivered"}`;
  };
  /** O que o cofre recebeu de uma usina: energia, dinheiro de volta ou as cotas. */
  recebido = (evento: Frase["evento"]): string => {
    const dinheiro = evento("EnergyCollected") ?? evento("RefundCollected");
    return dinheiro ? this.usdt(dinheiro.amount) : this.cotas(evento("CotasDelivered")?.cotas);
  };
  papel = (p: Hex): string => PAPEIS[p]?.[this.idioma] ?? encurtar(p);
  dia = (s: bigint): string => data(Number(s), this.idioma);
  moeda = (v: bigint): string => `${numero(v, 18, this.idioma)} ${MOEDA.simbolo}`;

  /** Valor de um argumento, escrito conforme o contrato e o nome do campo. */
  argumento({ nome, tipo, valor }: Argumento, dono: Decodificado): string {
    if (typeof valor === "bigint" || typeof valor === "number") {
      const v = BigInt(valor);
      if (dono.contrato !== GENERICO) {
        const unidade = unidadeDe(nome, dono);
        if (unidade) return this[unidade](v);
        if (/(At|Time|Start|deadline)$/.test(nome) && v > 1_000_000_000n && v < 100_000_000_000n) return dataHora(Number(v), this.idioma);
      }
      return numero(v, 0, this.idioma);
    }
    if (tipo === "bytes32" && nome === "role") return this.papel(valor as Hex);
    if (tipo === "bytes32" && nome === "periodRef") {
      const texto = hexToString(valor as Hex, { size: 32 });
      if (/^[\x20-\x7e]+$/.test(texto)) return texto;
    }
    const texto = typeof valor === "string" ? valor : JSON.stringify(valor, (_, v) => (typeof v === "bigint" ? v.toString() : v));
    return texto.length > 300 ? `${texto.slice(0, 300)}…` : texto;
  }

  // ─── decodificação ────────────────────────────────────────────────────────────────────────

  private item(contrato: string, tipo: string, seletor: Hex): Item | undefined {
    let indice = Leitor.indices.get(this.dados);
    if (!indice) {
      indice = new Map();
      for (const [nome, abi] of [...Object.entries(this.dados.abis), [GENERICO, ERC20] as const]) {
        for (const i of abi as Item[]) {
          const s = i.type === "event" ? toEventSelector(i as unknown as AbiEvent) : toFunctionSelector({ ...i, type: "function", outputs: [], stateMutability: "nonpayable" } as AbiFunction);
          indice.set(`${nome}/${i.type}/${s}`, i);
        }
      }
      Leitor.indices.set(this.dados, indice);
    }
    return indice.get(`${contrato}/${tipo}/${seletor}`);
  }

  private abrir(contrato: string, tipo: "function" | "error", dados: Hex): Decodificado | undefined {
    const i = this.item(contrato, tipo, dados.slice(0, 10) as Hex);
    if (!i) return undefined;
    try {
      const valores = i.inputs.length ? decodeAbiParameters(i.inputs, `0x${dados.slice(10)}`) : [];
      return { contrato, nome: i.name, args: i.inputs.map((p, n) => ({ nome: p.name ?? String(n), tipo: p.type, valor: valores[n] })) };
    } catch {
      return undefined; // dados que não seguem a ABI
    }
  }

  chamada({ tx }: Bloco): Decodificado | undefined {
    if (!tx?.to || tx.input.length < 10) return undefined;
    return this.abrir(this.dados.contratos[tx.to]?.contrato ?? GENERICO, "function", tx.input);
  }

  evento(e: Evento): Decodificado | undefined {
    const contrato = this.dados.contratos[e.address]?.contrato ?? GENERICO;
    const i = e.topics.length ? this.item(contrato, "event", e.topics[0]) : undefined;
    if (!i) return undefined;
    try {
      const { args } = decodeEventLog({ abi: [i] as unknown as AbiEvent[], data: e.data, topics: e.topics as [Hex, ...Hex[]] });
      return { contrato, nome: i.name, args: i.inputs.map((p) => ({ nome: p.name!, tipo: p.type, valor: (args as unknown as Record<string, unknown>)[p.name!] })) };
    } catch {
      return undefined;
    }
  }

  /** Por que a transação reverteu, quando o contrato disse. */
  motivo({ tx, recibo }: Bloco): string | undefined {
    if (!recibo?.erro) return undefined;
    const texto = motivoDaReversao(recibo.erro);
    if (texto) return texto;
    // o erro pode ter vindo de outro contrato chamado por dentro (o token de pagamento, por exemplo)
    const contratos = [this.dados.contratos[tx?.to ?? "0x"]?.contrato, ...Object.keys(this.dados.abis)].filter((c) => c !== undefined);
    for (const contrato of contratos) {
      const erro = this.abrir(contrato, "error", recibo.erro);
      if (!erro) continue;
      const tecnico = [erro.nome, erro.args.map((a) => this.argumento(a, erro)).join(", ")].filter(Boolean).join(": ");
      const simples = ERROS[erro.nome]?.[this.idioma];
      return simples ? `${simples} (${tecnico})` : tecnico;
    }
    return `0x${recibo.erro.slice(2, 10)}`;
  }

  /** Uma frase com o que a transação fez. */
  frase(b: Bloco): string {
    const { tx, recibo } = b;
    const pt = this.idioma === "pt";
    if (!tx || !recibo) return pt ? "Bloco sem transação" : "Block without a transaction";
    if (!tx.to) {
      const criado = recibo.contrato && this.nome(recibo.contrato);
      return `${pt ? "Criação de contrato" : "Contract creation"}${criado ? `: ${criado}` : ""}`;
    }
    if (tx.input === "0x") {
      const valor = this.moeda(BigInt(tx.value));
      if (rotuloDe(tx.from) === "torneira") return pt ? `Torneira: ${valor} para ${this.quem(tx.to)}` : `Faucet: ${valor} to ${this.quem(tx.to)}`;
      return pt ? `Envio de ${valor} para ${this.quem(tx.to)}` : `Transfer of ${valor} to ${this.quem(tx.to)}`;
    }
    const chamada = this.chamada(b);
    if (!chamada) return pt ? `Chamada a ${this.quem(tx.to)}` : `Call to ${this.quem(tx.to)}`;
    const escrever = FRASES[`${chamada.contrato}.${chamada.nome}`] ?? FRASES[`*.${chamada.nome}`];
    if (!escrever || chamada.contrato === GENERICO) return `${chamada.nome} · ${this.quem(tx.to)}`;
    return escrever[this.idioma](
      {
        args: chamada.args.map((a) => a.valor),
        para: tx.to,
        evento: (nome) => {
          for (const l of recibo.logs) {
            const e = this.evento(l);
            if (e?.nome === nome) return Object.fromEntries(e.args.map((a) => [a.nome, a.valor]));
          }
          return undefined;
        },
      },
      this,
    );
  }
}
