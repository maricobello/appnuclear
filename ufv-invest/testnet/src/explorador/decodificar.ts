import { decodeAbiParameters, decodeEventLog, getAddress, keccak256, parseAbi, stringToBytes, toEventSelector, toFunctionSelector, type AbiEvent, type AbiFunction, type AbiParameter, type Hex } from "viem";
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
      ] as const
    ).map(([papel, pt, en]) => [keccak256(stringToBytes(papel)), { pt, en }]),
  ),
};

/** Erros comuns dos contratos, em linguagem simples; os outros aparecem pelo nome. */
const ERROS: Record<string, Record<Idioma, string>> = {
  NotVerified: { pt: "a carteira não está no cadastro de verificadas", en: "the wallet is not registered as verified" },
  InvalidState: { pt: "a oferta não está na fase que permite isto", en: "the offering is not in a phase that allows this" },
  BelowMinimum: { pt: "menos cotas do que o mínimo", en: "fewer shares than the minimum" },
  ExceedsInvestorCap: { pt: "passa do limite de cotas por investidor", en: "exceeds the per-investor share limit" },
  ExceedsHardCap: { pt: "não há tantas cotas disponíveis", en: "not enough shares left" },
  NoCommitment: { pt: "a carteira não tem aporte nesta oferta", en: "the wallet has no investment in this offering" },
  WithdrawalWindowClosed: { pt: "o prazo de desistência acabou", en: "the withdrawal period is over" },
  WithdrawalPeriodOpen: { pt: "ainda há aporte no prazo de desistência", en: "some investments are still in the withdrawal period" },
  RecommitAfterWithdrawal: { pt: "quem desistiu não pode aportar de novo", en: "after withdrawing, the wallet cannot invest again" },
  NothingToClaim: { pt: "não há rendimento a sacar", en: "no income to claim" },
  NothingToRefund: { pt: "não há valor a devolver", en: "nothing to refund" },
  ZeroAmount: { pt: "a quantidade não pode ser zero", en: "the amount cannot be zero" },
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
  "MockUSDT.mint": { pt: ({ args }, t) => `Torneira: ${t.usdt(args[1])} para ${t.quem(args[0])}`, en: ({ args }, t) => `Faucet: ${t.usdt(args[1])} to ${t.quem(args[0])}` },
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
  "*.grantRole": {
    pt: ({ args, para }, t) => `Permissão de ${t.papel(args[0])} em ${t.quem(para)} para ${t.quem(args[1])}`,
    en: ({ args, para }, t) => `Permission for ${t.papel(args[0])} on ${t.quem(para)} granted to ${t.quem(args[1])}`,
  },
};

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
    if (rotulo) return pt ? rotulo : rotulo.replace("operador da rede", "network operator").replace("torneira", "faucet").replace("investidor simulado", "simulated investor");
    const c = this.dados.contratos[e];
    if (!c) return undefined;
    if (c.contrato === "IdentityRegistry") return pt ? "Cadastro de carteiras" : "Wallet registry";
    if (c.contrato === "MockUSDT") return pt ? "tUSDT (dólar de teste)" : "tUSDT (test dollar)";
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
  limite = (v: bigint): string => (v > 2n ** 200n ? (this.idioma === "pt" ? "tUSDT, sem limite" : "tUSDT, without limit") : this.usdt(v));
  por = (v: bigint | undefined): string => (v === undefined ? "" : ` ${this.idioma === "pt" ? "por" : "for"} ${this.usdt(v)}`);
  devolvidos = (v: bigint | undefined): string => (v === undefined ? "" : `: ${this.usdt(v)} ${this.idioma === "pt" ? "de volta" : "returned"}`);
  papel = (p: Hex): string => PAPEIS[p]?.[this.idioma] ?? encurtar(p);
  dia = (s: bigint): string => data(Number(s), this.idioma);
  moeda = (v: bigint): string => `${numero(v, 18, this.idioma)} ${MOEDA.simbolo}`;

  /** Valor de um argumento, escrito conforme o contrato e o nome do campo. */
  argumento({ nome, tipo, valor }: Argumento, contrato: string): string {
    if (typeof valor === "bigint" || typeof valor === "number") {
      const v = BigInt(valor);
      if (contrato !== GENERICO) {
        if (["amount", "totalPaid", "expected", "received"].includes(nome)) return this.usdt(v);
        if (nome === "value") return contrato === "MockUSDT" ? this.limite(v) : contrato === "UFVPlantToken" ? this.cotas(v) : numero(v, 0, this.idioma);
        if (/(At|Time|deadline)$/.test(nome) && v > 1_000_000_000n && v < 100_000_000_000n) return dataHora(Number(v), this.idioma);
      }
      return numero(v, 0, this.idioma);
    }
    if (tipo === "bytes32" && nome === "role") return this.papel(valor as Hex);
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
      const tecnico = [erro.nome, erro.args.map((a) => this.argumento(a, contrato)).join(", ")].filter(Boolean).join(": ");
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
