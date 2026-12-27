import { decodeFunctionResult, encodeFunctionData, formatEther, getAddress, isAddress, parseAbi, parseEther, type Address, type Hex } from "viem";
import { OPERADOR, rotuloDe } from "./constantes.ts";
import { gravarMeta, lerMeta, type Banco } from "./cadeia/banco.ts";
import { LINHAS_PUBLICAS_POR_DIA, type Cadeia } from "./cadeia/cadeia.ts";
import type { DadosDaRede } from "./dados.ts";
import { agrupar } from "./limites.ts";

/** Gás de teste: completa até aqui, para dezenas de transações. */
const GAS = parseEther("1");
/** tUSDT por uso. */
const TUSDT = parseEther("10000");
/** Cadastro (KYC de teste): Brasil, por 180 dias. */
const PAIS = 76;
const VALIDADE = 180 * 86_400;

export const INTERVALO_POR_CARTEIRA = 12 * 3_600;
export const USOS_POR_IP_POR_HORA = 10;
export const USOS_POR_DIA = 500;

const ABI = parseAbi([
  "function mint(address to, uint256 amount)",
  "function balanceOf(address account) view returns (uint256)",
  "function isVerified(address wallet) view returns (bool)",
  "function setInvestor(address wallet, uint16 country, uint64 expiresAt)",
]);

/** Recusa da torneira: `codigo` é estável (o site traduz por ele), a mensagem é para pessoas. */
export class Recusa extends Error {
  readonly codigo: "endereco_invalido" | "carteira_em_espera" | "ip_em_espera" | "limite_do_dia" | "indisponivel";
  readonly status: number;
  /** quando dá para tentar de novo (segundos desde 1970) */
  readonly podeEm?: number;
  constructor(codigo: Recusa["codigo"], mensagem: string, status: number, podeEm?: number) {
    super(mensagem);
    this.codigo = codigo;
    this.status = status;
    this.podeEm = podeEm;
  }
}

export interface UsoDaTorneira {
  endereco: Address;
  transacoes: { etapa: "gas" | "tusdt" | "cadastro"; hash: Hex }[];
  /** em unidades inteiras, como texto decimal */
  saldos: { gas: string; tusdt: string };
  verificada: boolean;
  proximoUso: number;
}

/**
 * Torneira: em um pedido, deixa a carteira pronta para investir na rede de teste (gás, tUSDT e cadastro).
 * São transações da própria rede; quem pede só informa o endereço, nunca o remetente ou os valores.
 */
export class Torneira {
  private readonly banco: Banco;
  private readonly cadeia: Cadeia;
  private readonly dados: DadosDaRede;
  /** usos recentes por IP, só em memória */
  private readonly porIp = new Map<string, number[]>();

  constructor(banco: Banco, cadeia: Cadeia, dados: DadosDaRede) {
    this.banco = banco;
    this.cadeia = cadeia;
    this.dados = dados;
  }

  /** Quando esta carteira pode usar de novo (0 = agora). */
  proximoUso(endereco: Address): number {
    const quando = this.banco.exec<{ quando: number }>("SELECT quando FROM torneira WHERE endereco = ?", endereco.toLowerCase())[0]?.quando;
    return quando !== undefined && quando + INTERVALO_POR_CARTEIRA > this.cadeia.agora() ? quando + INTERVALO_POR_CARTEIRA : 0;
  }

  async usar(pedido: unknown, ip: string): Promise<UsoDaTorneira> {
    const { usdt, registro } = this.dados;
    if (!usdt || !registro) throw new Recusa("indisponivel", "A torneira não está disponível nesta rede.", 503);
    const endereco = await this.conferirEndereco(pedido);

    // daqui até anotar o uso não há espera: dois pedidos ao mesmo tempo não passam os dois
    const agora = this.cadeia.agora();
    const quem = agrupar(ip);
    const recentes = (this.porIp.get(quem) ?? []).filter((t) => t > agora - 3_600);
    const dia = Math.floor(agora / 86_400);
    const hoje = JSON.parse(lerMeta(this.banco, "torneira") ?? "{}") as { dia?: number; usos?: number };
    const usos = hoje.dia === dia ? hoje.usos! : 0;
    const proximo = this.proximoUso(endereco);
    if (proximo) throw new Recusa("carteira_em_espera", `Esta carteira já usou a torneira. Ela pode usar de novo em ${duracao(proximo - agora)}.`, 429, proximo);
    if (recentes.length >= USOS_POR_IP_POR_HORA) {
      const podeEm = recentes[0] + 3_600;
      throw new Recusa("ip_em_espera", `Muitos pedidos da sua conexão na última hora. Tente de novo em ${duracao(podeEm - agora)}.`, 429, podeEm);
    }
    if (usos >= USOS_POR_DIA || this.cadeia.linhasHoje() >= LINHAS_PUBLICAS_POR_DIA) {
      const podeEm = (dia + 1) * 86_400;
      throw new Recusa("limite_do_dia", `A torneira chegou ao limite de hoje. Ela volta em ${duracao(podeEm - agora)}.`, 429, podeEm);
    }
    this.porIp.set(quem, [...recentes, agora]);
    this.cadeia.contarLinhas(2);
    this.banco.transacao(() => {
      this.banco.exec("INSERT INTO torneira (endereco, quando) VALUES (?, ?) ON CONFLICT (endereco) DO UPDATE SET quando = excluded.quando", endereco.toLowerCase(), agora);
      gravarMeta(this.banco, "torneira", JSON.stringify({ dia, usos: usos + 1 }));
    });

    try {
      const transacoes: UsoDaTorneira["transacoes"] = [];
      const enviar = async (etapa: UsoDaTorneira["transacoes"][number]["etapa"], t: Parameters<Cadeia["enviarDoSistema"]>[0]) => {
        const { tx, recibo } = await this.cadeia.enviarDoSistema(t);
        if (!recibo?.status) throw new Error(`a transação "${etapa}" da torneira reverteu`);
        transacoes.push({ etapa, hash: tx!.hash });
      };
      const saldo = await this.cadeia.saldo(endereco);
      if (saldo < GAS) await enviar("gas", { de: "torneira", para: endereco, valor: GAS - saldo });
      await enviar("tusdt", { de: "operador da rede", para: usdt, dados: encodeFunctionData({ abi: ABI, functionName: "mint", args: [endereco, TUSDT] }) });
      if (!(await this.ler(registro, "isVerified", endereco))) {
        const ate = BigInt(this.cadeia.agora() + VALIDADE);
        await enviar("cadastro", { de: "operador da rede", para: registro, dados: encodeFunctionData({ abi: ABI, functionName: "setInvestor", args: [endereco, PAIS, ate] }) });
      }
      return {
        endereco,
        transacoes,
        saldos: { gas: formatEther(await this.cadeia.saldo(endereco)), tusdt: formatEther((await this.ler(usdt, "balanceOf", endereco)) as bigint) },
        verificada: (await this.ler(registro, "isVerified", endereco)) as boolean,
        proximoUso: agora + INTERVALO_POR_CARTEIRA,
      };
    } catch (e) {
      // não deu certo: a carteira não perde a vez
      this.banco.exec("DELETE FROM torneira WHERE endereco = ?", endereco.toLowerCase());
      throw e;
    }
  }

  private async conferirEndereco(pedido: unknown): Promise<Address> {
    const valor = typeof pedido === "object" && pedido !== null && "endereco" in pedido ? pedido.endereco : undefined;
    const endereco = lerCarteira(valor);
    if (rotuloDe(endereco) || (await this.cadeia.codigo(endereco)) !== "0x") {
      throw new Recusa("endereco_invalido", "Este endereço é de um contrato ou da própria rede. Informe o endereço da sua carteira.", 400);
    }
    return endereco;
  }

  private async ler(para: Hex, functionName: "isVerified" | "balanceOf", endereco: Address) {
    const data = await this.cadeia.chamar({ de: OPERADOR, para, dados: encodeFunctionData({ abi: ABI, functionName, args: [endereco] }), valor: 0n });
    return decodeFunctionResult({ abi: ABI, functionName, data });
  }
}

/** Endereço de carteira escrito por uma pessoa; com maiúsculas e minúsculas misturadas, confere a soma. */
export function lerCarteira(valor: unknown): Address {
  if (typeof valor === "string" && isAddress(valor.trim()) && BigInt(valor.trim()) > 0xffffn) return getAddress(valor.trim());
  throw new Recusa("endereco_invalido", "Endereço inválido. Copie o endereço inteiro da carteira: 0x seguido de 40 caracteres.", 400);
}

/** "5 h 20 min", "3 min", "menos de 1 min" */
export function duracao(segundos: number): string {
  const minutos = Math.ceil(segundos / 60);
  if (minutos <= 1) return "menos de 1 min";
  const [h, m] = [Math.floor(minutos / 60), minutos % 60];
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(" ");
}
