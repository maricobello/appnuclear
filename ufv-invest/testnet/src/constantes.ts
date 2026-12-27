import { getAddress, keccak256, stringToBytes, type Address } from "viem";

/** Identidade da rede: o que as carteiras e o site precisam saber para falar com ela. */
export const CHAIN_ID = 202612;
export const NOME_DA_REDE = "Aferi Testnet";
export const MOEDA = { nome: "Gás de teste (sem valor)", simbolo: "TGAS", casas: 18 } as const;
export const URL_PUBLICA = "https://aferi-testnet.matheusricobello.workers.dev";
export const VERSAO_DO_CLIENTE = "AferiTestnet/0.1.0";

/** Taxa base fixa (1 gwei) e gorjeta sugerida zero: o gás aqui não tem valor nem disputa. */
export const TAXA_BASE = 1_000_000_000n;
/** Teto de gás por transação, por leitura e por estimativa. É também o limite do bloco (uma transação cada). */
export const TETO_DE_GAS = 30_000_000n;

/** Multicall3 no endereço canônico, o mesmo em quase toda rede EVM: o viem/wagmi agrega as leituras nele. */
export const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";

/**
 * Contas do sistema, conhecidas pelo rótulo. O endereço são os últimos 20 bytes do keccak do rótulo:
 * ninguém conhece a chave de um endereço assim (seria preciso inverter o hash), então só o próprio nó age
 * em nome delas, por dentro.
 */
export type Rotulo = "operador da rede" | "torneira" | "tesouraria da Aferi" | "caixa das usinas" | "fundador" | "auditor" | `investidor simulado ${number}`;
export function contaDeRotulo(rotulo: Rotulo): Address {
  return getAddress(`0x${keccak256(stringToBytes(`aferi-testnet:${rotulo}`)).slice(-40)}`);
}
/** Administra os contratos: implantou tudo na gênese, emite o tUSDT de teste e cadastra carteiras. */
export const OPERADOR = contaDeRotulo("operador da rede");
/** Paga o gás de teste da torneira e recebe as gorjetas (é o `coinbase` dos blocos). */
export const TORNEIRA = contaDeRotulo("torneira");

/** Investidores simulados que o robô movimenta (src/vida.ts). */
export const SIMULADOS = 40;

/** Os rótulos que o explorador sabe reconhecer: do endereço não dá para voltar ao rótulo. */
const ROTULOS: Rotulo[] = [
  "operador da rede", "torneira", "tesouraria da Aferi", "caixa das usinas", "fundador", "auditor",
  ...Array.from({ length: SIMULADOS }, (_, i): Rotulo => `investidor simulado ${i + 1}`),
];
let porEndereco: Map<string, Rotulo> | undefined;
/** Rótulo da conta do sistema que fica neste endereço, se for uma delas. */
export function rotuloDe(endereco: string): Rotulo | undefined {
  porEndereco ??= new Map(ROTULOS.map((r) => [contaDeRotulo(r).toLowerCase(), r]));
  return porEndereco.get(endereco.toLowerCase());
}
