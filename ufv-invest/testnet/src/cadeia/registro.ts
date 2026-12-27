import { createBlockHeader } from "@ethereumjs/block";
import { Common, Hardfork, Mainnet, createCustomCommon } from "@ethereumjs/common";
import { bytesToHex, hexToBytes } from "@ethereumjs/util";
import { Bloom } from "@ethereumjs/vm";
import { concatHex, keccak256, numberToHex, toRlp, type Hex } from "viem";
import { CHAIN_ID, NOME_DA_REDE, TAXA_BASE, TETO_DE_GAS, TORNEIRA } from "../constantes.ts";
import type { Banco } from "./banco.ts";
import { ERRO, ErroRpc } from "./erros.ts";

export const REGRAS: Common = createCustomCommon({ chainId: CHAIN_ID, name: NOME_DA_REDE }, Mainnet, { hardfork: Hardfork.Cancun });
export const HASH_ZERO: Hex = `0x${"0".repeat(64)}`;
const BLOOM_VAZIO: Hex = `0x${"0".repeat(512)}`;
/** keccak do RLP de uma lista vazia (raiz de uma árvore sem itens) */
export const RAIZ_VAZIA: Hex = "0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421";
/** Tipo das transações da rede: o mesmo número das deposit transactions da OP Stack, que também não têm assinatura. */
export const TIPO_DO_SISTEMA: Hex = "0x7e";

export type ListaDeAcesso = { address: Hex; storageKeys: Hex[] }[];
/** Transação como o JSON-RPC a mostra, sem os campos do bloco. */
export interface Transacao {
  type: Hex;
  hash: Hex;
  chainId: Hex;
  nonce: Hex;
  from: Hex;
  to: Hex | null;
  value: Hex;
  gas: Hex;
  input: Hex;
  gasPrice?: Hex;
  maxFeePerGas?: Hex;
  maxPriorityFeePerGas?: Hex;
  accessList?: ListaDeAcesso;
  yParity?: Hex;
  v: Hex;
  r: Hex;
  s: Hex;
}
export interface Evento {
  address: Hex;
  topics: Hex[];
  data: Hex;
}
export interface Recibo {
  status: 0 | 1;
  contrato: Hex | null;
  /** preço pago por unidade de gás */
  preco: Hex;
  logs: Evento[];
  /** bytes devolvidos por uma transação que reverteu (o explorador mostra o motivo) */
  erro?: Hex;
}
export interface Bloco {
  numero: number;
  hash: Hex;
  pai: Hex;
  horario: number;
  gasUsado: number;
  bloom: Hex | null;
  raizTransacoes: Hex;
  raizRecibos: Hex;
  tamanho: number;
  tx: Transacao | null;
  recibo: Recibo | null;
  /** linhas gravadas no banco hoje (dia UTC), este bloco incluído: o plano grátis tem cota diária */
  linhas: number;
}

export interface FiltroDeLogs {
  de: number;
  ate: number;
  enderecos: Hex[];
  /** por posição: `null` = qualquer; lista = qualquer um destes */
  topicos: (Hex[] | null)[];
}
export interface EventoNoBloco extends Evento {
  bloco: Bloco;
  indice: number;
}

export const MAX_EVENTOS = 10_000;
/** Blocos que uma única consulta de eventos pode percorrer. */
export const MAX_BLOCOS_POR_CONSULTA = 20_000;
/** Bloco com mais endereços distintos do que isto entra no índice só pela marca abaixo (linhas são caras). */
const MAX_PRESENCAS = 40;
const DENSO = "*";
const BLOCOS_EM_MEMORIA = 400;

/** Endereço dentro de um tópico de evento (12 bytes zerados na frente); números pequenos não contam. */
export function enderecoNoTopico(topico: Hex): Hex | null {
  return /^0x0{24}(?!0{8})/.test(topico) ? `0x${topico.slice(26)}` : null;
}

/** "Sorteio" do bloco (PREVRANDAO): previsível, como convém a uma rede de teste. */
export const sorteioDoBloco = (pai: Hex): Hex => keccak256(concatHex(["0x01", pai]));

/** Raiz de Merkle-Patricia de uma lista com um item só: uma folha cuja chave é o RLP do índice 0. */
const raizDeUm = (item: Hex): Hex => keccak256(toRlp(["0x2080", item]));

const semZeros = (h: Hex): Hex => (h === "0x0" || h === "0x00" ? "0x" : h.length % 2 ? `0x0${h.slice(2)}` : h);

/** Bytes de uma transação da rede: tipo 0x7e seguido do RLP dos campos. O hash dela é o keccak disto. */
export function codificarTxDoSistema(t: Pick<Transacao, "nonce" | "from" | "to" | "value" | "gas" | "input">): Hex {
  return concatHex([TIPO_DO_SISTEMA, toRlp([numberToHex(CHAIN_ID, { size: 3 }), semZeros(t.nonce), t.from, t.to ?? "0x", semZeros(t.value), semZeros(t.gas), t.input])]);
}

export function txDoSistema(t: { nonce: bigint; de: Hex; para: Hex | null; valor: bigint; gas: bigint; dados: Hex }): { tx: Transacao; bruta: Hex } {
  const campos = { nonce: numberToHex(t.nonce), from: t.de, to: t.para, value: numberToHex(t.valor), gas: numberToHex(t.gas), input: t.dados };
  const bruta = codificarTxDoSistema(campos);
  return { bruta, tx: { type: TIPO_DO_SISTEMA, hash: keccak256(bruta), chainId: numberToHex(CHAIN_ID), ...campos, gasPrice: numberToHex(TAXA_BASE), v: "0x0", r: "0x0", s: "0x0" } };
}

/** Calcula o que depende do conteúdo (filtro, raízes, hash) e devolve o bloco pronto para gravar. */
export function fecharBloco(p: Pick<Bloco, "numero" | "pai" | "horario" | "gasUsado" | "linhas"> & { transacao?: { tx: Transacao; bruta: Hex; recibo: Recibo } }): Bloco {
  const { tx = null, bruta = "0x", recibo = null } = p.transacao ?? {};
  let bloom: Hex | null = null;
  if (recibo?.logs.length) {
    const b = new Bloom(undefined, REGRAS);
    for (const l of recibo.logs) for (const item of [l.address, ...l.topics]) b.add(hexToBytes(item));
    bloom = bytesToHex(b.bitvector);
  }
  const raizTransacoes = tx ? raizDeUm(bruta) : RAIZ_VAZIA;
  const raizRecibos = tx && recibo ? raizDeUm(codificarRecibo(tx.type, recibo, p.gasUsado, bloom)) : RAIZ_VAZIA;
  const cabecalho = createBlockHeader(
    {
      parentHash: p.pai,
      coinbase: TORNEIRA,
      number: p.numero,
      timestamp: p.horario,
      gasLimit: TETO_DE_GAS,
      gasUsed: p.gasUsado,
      baseFeePerGas: TAXA_BASE,
      mixHash: sorteioDoBloco(p.pai),
      stateRoot: HASH_ZERO,
      transactionsTrie: raizTransacoes,
      receiptTrie: raizRecibos,
      ...(bloom && { logsBloom: bloom }),
    },
    { common: REGRAS, skipConsensusFormatValidation: true },
  );
  const { numero, pai, horario, gasUsado, linhas } = p;
  return { numero, hash: bytesToHex(cabecalho.hash()), pai, horario, gasUsado, bloom, raizTransacoes, raizRecibos, tamanho: cabecalho.serialize().length + bruta.length / 2 - 1, tx, recibo, linhas };
}

function codificarRecibo(tipo: Hex, r: Recibo, gas: number, bloom: Hex | null): Hex {
  const corpo = toRlp([r.status ? "0x01" : "0x", semZeros(numberToHex(gas)), bloom ?? BLOOM_VAZIO, r.logs.map((l) => [l.address, l.topics, l.data])]);
  return tipo === "0x0" ? corpo : concatHex([numberToHex(Number(tipo), { size: 1 }), corpo]);
}

export const bloomDoBloco = (b: Bloco): Hex => b.bloom ?? BLOOM_VAZIO;

/** Endereços pelos quais o bloco pode ser achado (no explorador e na busca de eventos). */
export function presencasDoBloco(b: Bloco): string[] {
  if (!b.tx || !b.recibo) return [];
  const principais = [b.tx.from, b.tx.to, b.recibo.contrato].filter((e) => e !== null);
  const todos = new Set<string>(principais);
  for (const l of b.recibo.logs) {
    todos.add(l.address);
    for (const t of l.topics) {
      const e = enderecoNoTopico(t);
      if (e) todos.add(e);
    }
  }
  return todos.size <= MAX_PRESENCAS ? [...todos] : [...new Set([...principais, DENSO])];
}

/** Grava o bloco e as entradas que o localizam (dentro da transação de quem chama). */
export function gravarBloco(banco: Banco, b: Bloco) {
  banco.exec("INSERT INTO blocos (numero, dados) VALUES (?, ?)", b.numero, JSON.stringify(b));
  for (const hash of [b.hash, b.tx?.hash]) if (hash) banco.exec("INSERT INTO hashes (hash, bloco) VALUES (?, ?)", hash, b.numero);
  for (const endereco of presencasDoBloco(b)) banco.exec("INSERT INTO presencas (endereco, bloco) VALUES (?, ?)", endereco, b.numero);
}

/** História da rede: um bloco por transação, com recibo e eventos na mesma linha. */
export class Registro {
  private readonly banco: Banco;
  private readonly memoria = new Map<number, Bloco>();
  ultimo: Bloco;
  linhasLidas = 0;

  constructor(banco: Banco) {
    this.banco = banco;
    const linha = banco.exec<{ dados: string }>("SELECT dados FROM blocos ORDER BY numero DESC LIMIT 1")[0];
    if (!linha) throw new Error("rede sem gênese: carregue-a antes de abrir");
    this.ultimo = JSON.parse(linha.dados) as Bloco;
  }

  bloco(numero: number): Bloco | undefined {
    if (numero === this.ultimo.numero) return this.ultimo;
    if (numero > this.ultimo.numero || numero < 0) return undefined;
    let b = this.memoria.get(numero);
    if (!b) {
      const linha = this.banco.exec<{ dados: string }>("SELECT dados FROM blocos WHERE numero = ?", numero)[0];
      this.linhasLidas++;
      if (!linha) return undefined;
      b = JSON.parse(linha.dados) as Bloco;
      this.memoria.set(numero, b);
      if (this.memoria.size > BLOCOS_EM_MEMORIA) this.memoria.delete(this.memoria.keys().next().value!);
    }
    return b;
  }

  /** Bloco com este hash, ou o bloco que contém a transação com este hash. */
  porHash(hash: Hex): Bloco | undefined {
    const linha = this.banco.exec<{ bloco: number }>("SELECT bloco FROM hashes WHERE hash = ?", hash.toLowerCase())[0];
    this.linhasLidas++;
    return linha && this.bloco(linha.bloco);
  }

  /** Blocos em que o endereço aparece, do mais novo para o mais antigo. */
  blocosDe(endereco: Hex, antesDe: number, limite: number): Bloco[] {
    const linhas = this.banco.exec<{ bloco: number }>("SELECT bloco FROM presencas WHERE endereco = ? AND bloco < ? ORDER BY bloco DESC LIMIT ?", endereco.toLowerCase(), antesDe, limite);
    this.linhasLidas += linhas.length;
    return linhas.map((l) => this.bloco(l.bloco)!);
  }

  logs(f: FiltroDeLogs): EventoNoBloco[] {
    const ate = Math.min(f.ate, this.ultimo.numero);
    const achados: EventoNoBloco[] = [];
    for (const numero of this.candidatos(f, ate)) {
      const bloco = this.bloco(numero)!;
      bloco.recibo?.logs.forEach((l, indice) => {
        if (f.enderecos.length && !f.enderecos.includes(l.address)) return;
        if (!f.topicos.every((aceitos, i) => aceitos === null || (l.topics[i] !== undefined && aceitos.includes(l.topics[i])))) return;
        achados.push({ ...l, bloco, indice });
      });
      if (achados.length > MAX_EVENTOS) throw new ErroRpc(ERRO.limite, `query returned more than ${MAX_EVENTOS} results: reduza a faixa de blocos ou filtre mais`);
    }
    return achados;
  }

  /** Blocos que podem ter eventos do filtro: pelo índice, preferindo a carteira no tópico ao contrato que emitiu. */
  private candidatos(f: FiltroDeLogs, ate: number): number[] {
    const grande = () => new ErroRpc(ERRO.limite, `block range too large: a consulta passa por mais de ${MAX_BLOCOS_POR_CONSULTA} blocos; reduza a faixa`);
    const porTopico = f.topicos.map((aceitos) => aceitos?.map(enderecoNoTopico)).find((e) => e?.length && e.every((x) => x !== null));
    const chaves = porTopico ?? f.enderecos;
    if (!chaves.length) {
      const total = ate - f.de + 1;
      if (total > MAX_BLOCOS_POR_CONSULTA) throw grande();
      return Array.from({ length: Math.max(0, total) }, (_, i) => f.de + i);
    }
    const blocos = new Set<number>();
    for (const chave of [...new Set<string>([...(chaves as Hex[]), DENSO])]) {
      const linhas = this.banco.exec<{ bloco: number }>("SELECT bloco FROM presencas WHERE endereco = ? AND bloco BETWEEN ? AND ? LIMIT ?", chave, f.de, ate, MAX_BLOCOS_POR_CONSULTA + 1);
      this.linhasLidas += linhas.length;
      for (const l of linhas) blocos.add(l.bloco);
      if (blocos.size > MAX_BLOCOS_POR_CONSULTA) throw grande();
    }
    return [...blocos].sort((a, b) => a - b);
  }
}
