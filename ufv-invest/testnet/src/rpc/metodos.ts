import { keccak256, numberToHex, type Hex } from "viem";
import { CHAIN_ID, TAXA_BASE, VERSAO_DO_CLIENTE } from "../constantes.ts";
import type { Cadeia, Chamada } from "../cadeia/cadeia.ts";
import { ERRO, ErroRpc } from "../cadeia/erros.ts";
import type { Bloco, ListaDeAcesso } from "../cadeia/registro.ts";
import { formatarBloco, formatarLog, formatarRecibo, formatarTx } from "./formato.ts";

export type Metodo = (cadeia: Cadeia, params: unknown[]) => unknown;

// ─── leitura dos parâmetros ─────────────────────────────────────────────────────────────────

const invalido = (mensagem: string) => new ErroRpc(ERRO.parametros, `invalid argument: ${mensagem}`);
const vazio = (v: unknown): v is null | undefined => v === undefined || v === null;

export function lerObjeto(v: unknown, nome: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw invalido(`${nome} deve ser um objeto`);
  return v as Record<string, unknown>;
}
export function lerEndereco(v: unknown, nome = "address"): Hex {
  if (typeof v !== "string" || !/^0x[0-9a-f]{40}$/i.test(v)) throw invalido(`${nome} deve ser um endereço de 20 bytes em hexadecimal`);
  return v.toLowerCase() as Hex;
}
export function lerDados(v: unknown, nome = "data"): Hex {
  if (typeof v !== "string" || !/^0x([0-9a-f]{2})*$/i.test(v)) throw invalido(`${nome} deve ser uma sequência de bytes em hexadecimal`);
  return v.toLowerCase() as Hex;
}
export function lerQuantidade(v: unknown, nome: string): bigint {
  if (typeof v !== "string" || !/^0x[0-9a-f]{1,64}$/i.test(v)) throw invalido(`${nome} deve ser uma quantidade em hexadecimal`);
  return BigInt(v);
}
function lerHash(v: unknown): Hex {
  const h = lerDados(v, "hash");
  if (h.length !== 66) throw invalido("hash deve ter 32 bytes");
  return h;
}

/** Número pedido por tag ou quantidade; `latest`, `pending`, `safe` e `finalized` são o mesmo bloco aqui. */
function lerNumero(cadeia: Cadeia, v: unknown): number {
  if (vazio(v) || ["latest", "pending", "safe", "finalized"].includes(v as string)) return cadeia.registro.ultimo.numero;
  if (v === "earliest") return 0;
  const n = lerQuantidade(v, "block number");
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw invalido("block number grande demais");
  return Number(n);
}

/**
 * Bloco de uma consulta de estado (tag, número ou objeto da EIP-1898). A rede guarda só o estado atual:
 * o bloco precisa existir, mas a resposta é sempre a de agora.
 */
function conferirBloco(cadeia: Cadeia, v: unknown) {
  let existe: boolean;
  if (typeof v === "object" && v !== null && "blockHash" in v) existe = cadeia.registro.porHash(lerHash(v.blockHash)) !== undefined;
  else existe = lerNumero(cadeia, typeof v === "object" && v !== null && "blockNumber" in v ? v.blockNumber : v) <= cadeia.registro.ultimo.numero;
  if (!existe) throw new ErroRpc(ERRO.recusado, "header not found");
}

function lerAcessos(v: unknown): ListaDeAcesso | undefined {
  if (vazio(v)) return undefined;
  if (!Array.isArray(v)) throw invalido("accessList deve ser uma lista");
  return v.map((item) => {
    const { address, storageKeys } = lerObjeto(item, "accessList");
    if (!Array.isArray(storageKeys)) throw invalido("accessList: storageKeys deve ser uma lista");
    return { address: lerEndereco(address), storageKeys: storageKeys.map(lerHash) };
  });
}

export function lerChamada(v: unknown, alteracoes?: unknown): Chamada {
  const t = lerObjeto(v, "transaction");
  const quantidade = (nome: string) => (vazio(t[nome]) ? undefined : lerQuantidade(t[nome], nome));
  const maximo = quantidade("maxFeePerGas");
  const gorjeta = quantidade("maxPriorityFeePerGas") ?? 0n;
  const fixo = quantidade("gasPrice");
  const dados = t.input ?? t.data;
  return {
    de: vazio(t.from) ? "0x0000000000000000000000000000000000000000" : lerEndereco(t.from, "from"),
    para: vazio(t.to) ? null : lerEndereco(t.to, "to"),
    dados: vazio(dados) ? "0x" : lerDados(dados),
    valor: quantidade("value") ?? 0n,
    gas: quantidade("gas"),
    preco: fixo ?? (maximo === undefined ? undefined : maximo < TAXA_BASE + gorjeta ? maximo : TAXA_BASE + gorjeta),
    precoMaximo: fixo ?? maximo,
    acessos: lerAcessos(t.accessList),
    alteracoes: vazio(alteracoes) ? undefined : alteracoes,
  };
}

function lerFiltro(cadeia: Cadeia, v: unknown) {
  const f = lerObjeto(v, "filter");
  const lista = <T>(x: unknown, ler: (y: unknown) => T): T[] => (Array.isArray(x) ? x.map(ler) : vazio(x) ? [] : [ler(x)]);
  const topicos = vazio(f.topics) ? [] : f.topics;
  if (!Array.isArray(topicos) || topicos.length > 4) throw invalido("topics deve ser uma lista de até 4 itens");
  let de: number, ate: number;
  if (!vazio(f.blockHash)) {
    if (!vazio(f.fromBlock) || !vazio(f.toBlock)) throw invalido("use blockHash ou fromBlock/toBlock, não os dois");
    const bloco = cadeia.registro.porHash(lerHash(f.blockHash));
    if (!bloco) throw new ErroRpc(ERRO.recusado, "unknown block");
    de = ate = bloco.numero;
  } else [de, ate] = [lerNumero(cadeia, f.fromBlock), lerNumero(cadeia, f.toBlock)];
  // "do último que vi + 1 até o mais novo" ainda não tem nada: é assim que indexadores perguntam
  if (de > ate && ate !== cadeia.registro.ultimo.numero) throw invalido("invalid block range params: fromBlock é maior que toBlock");
  return {
    de,
    ate,
    enderecos: lista(f.address, (e) => lerEndereco(e)),
    topicos: topicos.map((t) => {
      const aceitos = lista(t, lerHash);
      return aceitos.length ? aceitos : null;
    }),
  };
}

// ─── métodos ────────────────────────────────────────────────────────────────────────────────

const porNumero = (c: Cadeia, v: unknown): Bloco | undefined => c.registro.bloco(lerNumero(c, v));
const porHash = (c: Cadeia, v: unknown): Bloco | undefined => {
  const hash = lerHash(v);
  const bloco = c.registro.porHash(hash);
  return bloco?.hash === hash ? bloco : undefined;
};
const daTransacao = (c: Cadeia, v: unknown): Bloco | undefined => {
  const hash = lerHash(v);
  const bloco = c.registro.porHash(hash);
  return bloco?.tx?.hash === hash ? bloco : undefined;
};
const contagem = (b: Bloco | undefined) => (b ? numberToHex(b.tx ? 1 : 0) : null);
const naPosicao = (b: Bloco | undefined, i: unknown) => (b && lerQuantidade(i, "index") === 0n ? formatarTx(b) : null);

/** Leituras de estado: método com o bloco no parâmetro `posicao`. */
const deEstado =
  (posicao: number, ler: Metodo): Metodo =>
  (c, p) => {
    conferirBloco(c, p[posicao]);
    return ler(c, p);
  };

/** Tudo o que a rede pública atende. O que não está aqui responde "método inexistente". */
export const METODOS: Record<string, Metodo> = {
  web3_clientVersion: () => VERSAO_DO_CLIENTE,
  web3_sha3: (_, p) => keccak256(lerDados(p[0])),
  net_version: () => String(CHAIN_ID),
  net_listening: () => true,
  net_peerCount: () => "0x0",
  eth_chainId: () => numberToHex(CHAIN_ID),
  eth_syncing: () => false,
  eth_accounts: () => [],
  eth_blockNumber: (c) => numberToHex(c.registro.ultimo.numero),

  eth_gasPrice: () => numberToHex(TAXA_BASE),
  eth_maxPriorityFeePerGas: () => "0x0",
  eth_feeHistory: (c, p) => {
    const newest = lerNumero(c, p[1]);
    if (newest > c.registro.ultimo.numero) throw new ErroRpc(ERRO.recusado, "request beyond head block");
    // o viem manda a quantidade em hexadecimal; outras bibliotecas, como número
    const pedidos = typeof p[0] === "number" ? p[0] : Number(lerQuantidade(p[0], "blockCount"));
    const quantos = Math.min(Math.max(Math.trunc(pedidos), 0), newest + 1, 100);
    const percentis = Array.isArray(p[2]) ? p[2] : [];
    const blocos = Array.from({ length: quantos }, (_, i) => c.registro.bloco(newest - quantos + 1 + i)!);
    return {
      oldestBlock: numberToHex(newest - quantos + 1),
      baseFeePerGas: Array.from({ length: quantos + 1 }, () => numberToHex(TAXA_BASE)),
      gasUsedRatio: blocos.map((b) => b.gasUsado / 30_000_000),
      baseFeePerBlobGas: Array.from({ length: quantos + 1 }, () => "0x1"),
      blobGasUsedRatio: blocos.map(() => 0),
      ...(percentis.length && { reward: blocos.map(() => percentis.map(() => "0x0")) }),
    };
  },

  eth_getBlockByNumber: (c, p) => {
    const b = porNumero(c, p[0]);
    return b ? formatarBloco(b, p[1] === true) : null;
  },
  eth_getBlockByHash: (c, p) => {
    const b = porHash(c, p[0]);
    return b ? formatarBloco(b, p[1] === true) : null;
  },
  eth_getBlockTransactionCountByNumber: (c, p) => contagem(porNumero(c, p[0])),
  eth_getBlockTransactionCountByHash: (c, p) => contagem(porHash(c, p[0])),
  eth_getBlockReceipts: (c, p) => {
    const b = typeof p[0] === "string" && p[0].length === 66 ? porHash(c, p[0]) : porNumero(c, p[0]);
    return b ? (b.tx ? [formatarRecibo(b)] : []) : null;
  },

  eth_getTransactionByHash: (c, p) => {
    const b = daTransacao(c, p[0]);
    return b ? formatarTx(b) : null;
  },
  eth_getTransactionByBlockNumberAndIndex: (c, p) => naPosicao(porNumero(c, p[0]), p[1]),
  eth_getTransactionByBlockHashAndIndex: (c, p) => naPosicao(porHash(c, p[0]), p[1]),
  eth_getTransactionReceipt: (c, p) => {
    const b = daTransacao(c, p[0]);
    return b ? formatarRecibo(b) : null;
  },
  eth_getLogs: (c, p) => c.registro.logs(lerFiltro(c, p[0])).map(formatarLog),

  eth_getBalance: deEstado(1, async (c, p) => numberToHex(await c.saldo(lerEndereco(p[0])))),
  eth_getTransactionCount: deEstado(1, async (c, p) => numberToHex(await c.nonce(lerEndereco(p[0])))),
  eth_getCode: deEstado(1, (c, p) => c.codigo(lerEndereco(p[0]))),
  eth_getStorageAt: deEstado(2, (c, p) => c.posicao(lerEndereco(p[0]), numberToHex(lerQuantidade(p[1], "slot")))),
  eth_call: deEstado(1, (c, p) => c.chamar(lerChamada(p[0], p[2]))),
  eth_estimateGas: deEstado(1, async (c, p) => numberToHex(await c.estimar(lerChamada(p[0], p[2])))),

  eth_sendRawTransaction: async (c, p) => (await c.enviar(lerDados(p[0], "transaction"))).tx!.hash,
};
