import { decodeErrorResult, decodeFunctionResult, encodeFunctionData, parseAbi, type Abi, type ContractFunctionArgs, type ContractFunctionName, type ContractFunctionReturnType, type Hex } from "viem";
import type { Cadeia } from "./cadeia/cadeia.ts";
import { ErroRpc } from "./cadeia/erros.ts";
import { contaDeRotulo, OPERADOR, type Rotulo } from "./constantes.ts";
import type { DadosDaRede } from "./dados.ts";

/** Só o que o robô usa de cada contrato. Se um deles mudar, os testes da vida da rede acusam. */
export const ABI = {
  usdt: parseAbi([
    "function balanceOf(address account) view returns (uint256)",
    "function allowance(address owner, address spender) view returns (uint256)",
    "function approve(address spender, uint256 value)",
    "function mint(address to, uint256 amount)",
  ]),
  registro: parseAbi(["function setInvestors(address[] wallets, uint16[] countries, uint64[] expiries)"]),
  oferta: parseAbi([
    "function state() view returns (uint8)",
    "function endTime() view returns (uint64)",
    "function cotasSold() view returns (uint256)",
    "function remainingCotas() view returns (uint256)",
    "function hardCapCotas() view returns (uint256)",
    "function maxCotasPerInvestor() view returns (uint256)",
    "function pricePerCota() view returns (uint256)",
    "function totalRaised() view returns (uint256)",
    "function withdrawalsCloseAt() view returns (uint256)",
    "function settlementCompleted() view returns (bool)",
    "function commit(uint256 cotas)",
    "function finalize()",
    "function settle(uint256 maxInvestors)",
  ]),
  cota: parseAbi(["function mintingFinished() view returns (bool)", "function revenueByPeriod(bytes32 periodRef) view returns (uint256)"]),
  aferi: parseAbi(["function balanceOf(address account) view returns (uint256)"]),
  venda: parseAbi([
    "struct Opening { uint8 tier; bool confirmed; uint64 openedAt; uint64 closedAt; uint128 price; uint128 sold; uint128 tokens; uint128 offeredBefore; }",
    "struct Tier { uint128 tokens; uint112 minSharePrice; uint16 premiumBps; }",
    "struct Purchase { address buyer; uint64 boughtAt; uint16 opening; uint8 status; uint128 tokens; uint128 paid; }",
    "function openingCount() view returns (uint256)",
    "function opening(uint256 id) view returns (Opening)",
    "function currentTier() view returns (uint256)",
    "function tierLeft() view returns (uint256)",
    "function tier(uint256 index) view returns (Tier)",
    "function targetOf(uint256 id) view returns (uint256)",
    "function remaining() view returns (uint256)",
    "function maxWalletBps() view returns (uint256)",
    "function walletRoom(address buyer) view returns (uint256)",
    "function quote(uint256 tokens) view returns (uint256 total, uint256 toVault)",
    "function purchaseCount() view returns (uint256)",
    "function purchase(uint256 id) view returns (Purchase)",
    "function settleable(uint256 from, uint256 max) view returns (uint256[])",
    "function openRound(uint256 tokens)",
    "function closeRound()",
    "function buy(uint256 tokens, uint256 maxCost)",
    "function settleMany(uint256[] ids)",
  ]),
  cofre: parseAbi([
    "struct PositionView { address offering; address plant; uint256 cotas; uint256 cost; uint256 value; uint256 claimable; uint256 amortizationStart; uint256 appraisalBps; bool finalized; }",
    "function approvals(address offering) view returns (uint64 readyAt, uint64 amortizationStart, address plant)",
    "function capitalUsedAt() view returns (uint256)",
    "function redemptionsOpenedAt() view returns (uint256)",
    "function capital() view returns (uint256)",
    "function energy() view returns (uint256)",
    "function totalAssets() view returns (uint256)",
    "function minCashBps() view returns (uint256)",
    "function maxPlantBps() view returns (uint256)",
    "function maxOfferingBps() view returns (uint256)",
    "function positions() view returns (PositionView[])",
    "function previewRedeem(uint256 tokens) view returns (uint256 amount, uint256 fee)",
    "function approveOffering(address offering, uint64 amortizationStart)",
    "function openRedemptions(bytes32 opinionHash)",
    "function invest(address offering, uint256 cotas)",
    "function collect(address offering)",
    "function redeem(uint256 tokens, uint256 minUsdt)",
    "function crystallize()",
  ]),
  repasse: parseAbi(["function preview(uint256 gross) view returns (uint256 fee, uint256 toPioneers)", "function route(address plant, uint256 gross, uint256 net, bytes32 periodRef)"]),
};

type Leitura = "view" | "pure";
type Acao = "nonpayable";

/** Leituras e ações nos contratos, em nome das contas da rede. */
export class Contratos {
  private readonly cadeia: Cadeia;
  private readonly erros: Abi;

  constructor(cadeia: Cadeia, abis: DadosDaRede["abis"]) {
    this.cadeia = cadeia;
    this.erros = (Object.values(abis).flat() as Abi[number][]).filter((i) => i.type === "error");
  }

  async ler<const A extends Abi, F extends ContractFunctionName<A, Leitura>>(abi: A, para: Hex, functionName: F, args: ContractFunctionArgs<A, Leitura, F>): Promise<ContractFunctionReturnType<A, Leitura, F>> {
    const chamada = { abi, functionName, args } as unknown as Parameters<typeof encodeFunctionData>[0];
    const data = await this.cadeia.chamar({ de: OPERADOR, para, dados: encodeFunctionData(chamada), valor: 0n });
    return decodeFunctionResult({ ...chamada, data } as Parameters<typeof decodeFunctionResult>[0]) as ContractFunctionReturnType<A, Leitura, F>;
  }

  /** Por que o contrato recusaria esta ação agora; `undefined` se aceitaria. Não envia nada. */
  async recusa<const A extends Abi, F extends ContractFunctionName<A, Acao>>(de: Rotulo, abi: A, para: Hex, functionName: F, args: ContractFunctionArgs<A, Acao, F>): Promise<string | undefined> {
    const dados = encodeFunctionData({ abi, functionName, args } as unknown as Parameters<typeof encodeFunctionData>[0]);
    try {
      await this.cadeia.chamar({ de: contaDeRotulo(de), para, dados, valor: 0n });
      return undefined;
    } catch (e) {
      if (e instanceof ErroRpc) return this.motivo(e);
      throw e;
    }
  }

  /** Envia a transação. Se ela reverteria, lança o motivo e nada entra na história da rede. */
  async agir<const A extends Abi, F extends ContractFunctionName<A, Acao>>(de: Rotulo, abi: A, para: Hex, functionName: F, args: ContractFunctionArgs<A, Acao, F>): Promise<void> {
    const recusa = await this.recusa(de, abi, para, functionName, args);
    if (recusa) throw new Error(`${functionName}: ${recusa}`);
    const dados = encodeFunctionData({ abi, functionName, args } as unknown as Parameters<typeof encodeFunctionData>[0]);
    const { recibo } = await this.cadeia.enviarDoSistema({ de, para, dados });
    if (!recibo?.status) throw new Error(`${functionName} reverteu`);
  }

  private motivo(e: ErroRpc): string {
    if (!e.dados || e.dados === "0x") return e.message;
    try {
      const { errorName, args = [] } = decodeErrorResult({ abi: this.erros, data: e.dados }) as { errorName: string; args?: readonly unknown[] };
      return `${errorName}(${args.join(", ")})`;
    } catch {
      return e.message;
    }
  }
}
