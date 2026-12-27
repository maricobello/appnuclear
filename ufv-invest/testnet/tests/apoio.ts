import { existsSync, readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, defineChain, http, parseEther, type Abi, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { BancoNode } from "../scripts/banco-node.ts";
import { CHAIN_ID, MULTICALL3 } from "../src/constantes.ts";
import type { DadosDaRede } from "../src/dados.ts";
import type { Genese } from "../src/genese.ts";
import { Servico } from "../src/servico.ts";

export const URL_DE_TESTE = "http://rede.teste";
/** 2027-01-15T12:00:00Z: horário inicial das redes de teste (o relógio anda só quando o teste manda). */
export const INICIO = 1_800_014_400;

export const rede = defineChain({
  id: CHAIN_ID,
  name: "Rede de teste",
  nativeCurrency: { name: "Gás", symbol: "TGAS", decimals: 18 },
  rpcUrls: { default: { http: [URL_DE_TESTE] } },
  contracts: { multicall3: { address: MULTICALL3 } },
});

/** Contrato compilado pelo Hardhat em ../contracts (rode `npx hardhat compile` lá se faltar). */
export function artefato(caminho: string): { abi: Abi; bytecode: Hex } {
  const nome = caminho.split("/").at(-1)!;
  const arquivo = new URL(`../../contracts/artifacts/src/${caminho}.sol/${nome}.json`, import.meta.url);
  if (!existsSync(arquivo)) throw new Error(`falta ${arquivo.pathname}: rode "npx hardhat compile" em ufv-invest/contracts`);
  return JSON.parse(readFileSync(arquivo, "utf8"));
}

/** Gênese mínima: só contas com saldo. */
export function geneseVazia(saldos: Record<Address, bigint> = {}, versao = "teste"): Genese {
  return {
    versao,
    horario: INICIO,
    contas: Object.fromEntries(Object.entries(saldos).map(([e, s]) => [e.toLowerCase(), [0, s.toString()]])),
    armazenamento: {},
    blocos: [],
    bytes: [],
    tamanhos: [],
  };
}

export const novaCarteira = (): PrivateKeyAccount => privateKeyToAccount(generatePrivateKey());

/** Rede nova em memória, com relógio controlado pelo teste e clientes do viem falando HTTP com ela. */
export function montarRede(opcoes: { genese?: Genese; dados?: DadosDaRede; banco?: BancoNode; contas?: PrivateKeyAccount[] } = {}) {
  const contas = opcoes.contas ?? [novaCarteira(), novaCarteira(), novaCarteira()];
  const genese = opcoes.genese ?? geneseVazia(Object.fromEntries(contas.map((c) => [c.address, parseEther("1000")])));
  const banco = opcoes.banco ?? new BancoNode();
  const relogio = { agora: INICIO + 10 };
  const servico = new Servico(banco, opcoes.dados ?? { genese, contratos: {}, abis: {} }, () => relogio.agora);
  // uma rede com história começa no instante do último bloco dela
  const { ultimo } = servico.cadeia.registro;
  if (ultimo.numero > 0) relogio.agora = ultimo.horario;
  const pedir = (caminho: string, init: RequestInit = {}, ip = "192.0.2.1") => servico.atender(new Request(URL_DE_TESTE + caminho, init), ip);
  const transporte = (lote = false) => http(URL_DE_TESTE, { batch: lote, retryCount: 0, fetchFn: (url, init) => servico.atender(new Request(url as string, init), "192.0.2.1") });
  const cliente = createPublicClient({ chain: rede, transport: transporte(), pollingInterval: 1 });
  const carteira = (conta: PrivateKeyAccount) => createWalletClient({ account: conta, chain: rede, transport: transporte(), pollingInterval: 1 });
  /** pedido JSON-RPC cru, sem o tratamento do viem */
  const rpc = async (method: string, params: unknown[] = []) => {
    const r = await pedir("/", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return (await r.json()) as { id: unknown; result?: any; error?: { code: number; message: string; data?: Hex } };
  };
  return { servico, cadeia: servico.cadeia, banco, relogio, genese, contas, cliente, carteira, transporte, pedir, rpc };
}
export type Rede = ReturnType<typeof montarRede>;

/** Envia uma implantação e devolve o endereço do contrato. */
export async function implantar(r: Rede, conta: PrivateKeyAccount, { abi, bytecode }: { abi: Abi; bytecode: Hex }, args: unknown[] = []): Promise<Address> {
  const hash = await r.carteira(conta).deployContract({ abi, bytecode, args });
  const recibo = await r.cliente.getTransactionReceipt({ hash });
  if (recibo.status !== "success") throw new Error("a implantação reverteu");
  return recibo.contractAddress!;
}

// ─── contratos mínimos em bytecode, para os casos que os contratos da plataforma não cobrem ──

const OPCODES: Record<string, number> = {
  STOP: 0x00, ADD: 0x01, MUL: 0x02, SUB: 0x03, LT: 0x10, GT: 0x11, EQ: 0x14, ISZERO: 0x15, ADDRESS: 0x30, BALANCE: 0x31, CALLER: 0x33, CALLVALUE: 0x34,
  CALLDATALOAD: 0x35, CALLDATASIZE: 0x36, CALLDATACOPY: 0x37, CODECOPY: 0x39, GASPRICE: 0x3a, BLOCKHASH: 0x40, COINBASE: 0x41, TIMESTAMP: 0x42, NUMBER: 0x43,
  PREVRANDAO: 0x44, GASLIMIT: 0x45, CHAINID: 0x46, SELFBALANCE: 0x47, BASEFEE: 0x48, POP: 0x50, MLOAD: 0x51, MSTORE: 0x52, SLOAD: 0x54, SSTORE: 0x55, JUMP: 0x56, JUMPI: 0x57,
  GAS: 0x5a, JUMPDEST: 0x5b, TLOAD: 0x5c, TSTORE: 0x5d, PUSH0: 0x5f, DUP1: 0x80, DUP2: 0x81, SWAP1: 0x90, LOG0: 0xa0, LOG1: 0xa1, CREATE: 0xf0, CALL: 0xf1, RETURN: 0xf3, STATICCALL: 0xfa, REVERT: 0xfd,
  INVALID: 0xfe, SELFDESTRUCT: 0xff,
};

/** Montador mínimo: `"0x20"` empilha o número, `":nome"` marca um destino e `"@nome"` empilha o endereço dele. */
export function montar(programa: string): Hex {
  const bytes: number[] = [];
  const marcas = new Map<string, number>();
  const pendentes: [posicao: number, nome: string][] = [];
  for (const p of programa.trim().split(/\s+/)) {
    if (p.startsWith(":")) {
      marcas.set(p.slice(1), bytes.length);
      bytes.push(OPCODES.JUMPDEST);
    } else if (p.startsWith("@")) {
      pendentes.push([bytes.length + 1, p.slice(1)]);
      bytes.push(0x60, 0);
    } else if (p.startsWith("0x")) {
      const valor = Buffer.from(p.length % 2 ? `0${p.slice(2)}` : p.slice(2), "hex");
      bytes.push(0x5f + valor.length, ...valor);
    } else {
      if (OPCODES[p] === undefined) throw new Error(`instrução desconhecida: ${p}`);
      bytes.push(OPCODES[p]);
    }
  }
  for (const [posicao, nome] of pendentes) bytes[posicao] = marcas.get(nome)!;
  return `0x${Buffer.from(bytes).toString("hex")}`;
}

/** Código de criação que devolve `codigo` como o contrato (com `antes` executado na criação). */
export function criacaoDe(codigo: Hex, antes = ""): Hex {
  const tamanho = (codigo.length - 2) / 2;
  const montarCom = (inicio: number) => montar(`${antes} 0x${tamanho.toString(16).padStart(4, "0")} DUP1 0x${inicio.toString(16).padStart(4, "0")} PUSH0 CODECOPY PUSH0 RETURN`);
  const prefixo = montarCom((montarCom(0).length - 2) / 2);
  return `${prefixo}${codigo.slice(2)}` as Hex;
}
