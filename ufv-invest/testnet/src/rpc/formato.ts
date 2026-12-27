import { numberToHex, type Hex } from "viem";
import { TAXA_BASE, TETO_DE_GAS, TORNEIRA } from "../constantes.ts";
import { bloomDoBloco, HASH_ZERO, RAIZ_VAZIA, sorteioDoBloco, type Bloco, type EventoNoBloco } from "../cadeia/registro.ts";

/** Da linha gravada para o formato do JSON-RPC (nomes de campo do padrão Ethereum). */

const SEM_TIOS = "0x1dcc4de8dec75d7aab85b567b6ccd41ad312451b948a7413f0a142fd40d49347";
const coinbase = TORNEIRA.toLowerCase();

export function formatarBloco(b: Bloco, comTransacoes: boolean) {
  return {
    number: numberToHex(b.numero),
    hash: b.hash,
    parentHash: b.pai,
    nonce: "0x0000000000000000",
    sha3Uncles: SEM_TIOS,
    logsBloom: bloomDoBloco(b),
    transactionsRoot: b.raizTransacoes,
    // a rede guarda só o estado atual, sem árvore de Merkle: não há raiz para mostrar
    stateRoot: HASH_ZERO,
    receiptsRoot: b.raizRecibos,
    miner: coinbase,
    difficulty: "0x0",
    totalDifficulty: "0x0",
    extraData: "0x",
    size: numberToHex(b.tamanho),
    gasLimit: numberToHex(TETO_DE_GAS),
    gasUsed: numberToHex(b.gasUsado),
    timestamp: numberToHex(b.horario),
    baseFeePerGas: numberToHex(TAXA_BASE),
    mixHash: sorteioDoBloco(b.pai),
    withdrawals: [],
    withdrawalsRoot: RAIZ_VAZIA,
    blobGasUsed: "0x0",
    excessBlobGas: "0x0",
    parentBeaconBlockRoot: HASH_ZERO,
    uncles: [],
    transactions: b.tx ? [comTransacoes ? formatarTx(b) : b.tx.hash] : [],
  };
}

export function formatarTx(b: Bloco) {
  return b.tx && { ...b.tx, blockHash: b.hash, blockNumber: numberToHex(b.numero), transactionIndex: "0x0" };
}

export function formatarRecibo(b: Bloco) {
  if (!b.tx || !b.recibo) return null;
  return {
    transactionHash: b.tx.hash,
    transactionIndex: "0x0",
    blockHash: b.hash,
    blockNumber: numberToHex(b.numero),
    from: b.tx.from,
    to: b.tx.to,
    contractAddress: b.recibo.contrato,
    cumulativeGasUsed: numberToHex(b.gasUsado),
    gasUsed: numberToHex(b.gasUsado),
    effectiveGasPrice: b.recibo.preco,
    logs: b.recibo.logs.map((l, indice) => formatarLog({ ...l, bloco: b, indice })),
    logsBloom: bloomDoBloco(b),
    status: numberToHex(b.recibo.status),
    type: b.tx.type,
  };
}

export function formatarLog({ bloco, indice, address, topics, data }: EventoNoBloco) {
  return {
    address,
    topics,
    data,
    blockNumber: numberToHex(bloco.numero),
    blockHash: bloco.hash,
    blockTimestamp: numberToHex(bloco.horario),
    transactionHash: bloco.tx!.hash as Hex,
    transactionIndex: "0x0",
    logIndex: numberToHex(indice),
    removed: false,
  };
}
