import { createConfig, custom, type Transport } from "wagmi";
import { connect, disconnect, getConnection, reconnect, sendTransaction, signMessage, simulateContract, writeContract } from "wagmi/actions";
import { defineChain, erc20Abi, keccak256, parseEther, parseTransaction, recoverTransactionAddress, verifyMessage, type Address, type Hex } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { testWallet, TEST_WALLET_ID } from "@/lib/web3/testWallet";

/** Carteira criada no navegador, só para a rede de teste: assina localmente e manda a transação pronta. */
const rede = defineChain({ id: 202612, name: "Rede", nativeCurrency: { name: "Gás", symbol: "TGAS", decimals: 18 }, rpcUrls: { default: { http: ["http://rede.example"] } } });
const DESTINO: Address = "0x00000000000000000000000000000000000000aa";

const guardado = new Map<string, string>();
const memoria = { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v), removeItem: (k: string) => void guardado.delete(k) };
let enviadas: Hex[] = [];

function transporte(): Transport {
  return custom({
    async request({ method, params }: { method: string; params?: unknown[] }) {
      switch (method) {
        case "eth_chainId": return "0x31774";
        case "eth_getTransactionCount": return "0x3";
        case "eth_estimateGas": return "0x5208";
        case "eth_gasPrice": case "eth_maxPriorityFeePerGas": return "0x3b9aca00";
        case "eth_getBlockByNumber": return { number: "0x1", timestamp: "0x1", baseFeePerGas: "0x3b9aca00", gasLimit: "0x1c9c380", gasUsed: "0x0", transactions: [], uncles: [] };
        case "eth_call": return `0x${"1".padStart(64, "0")}`;
        case "eth_sendRawTransaction": enviadas.push(params![0] as Hex); return keccak256(params![0] as Hex);
        default: throw new Error(`método inesperado: ${method}`);
      }
    },
  }) as unknown as Transport;
}
/** Um carregamento da página: configuração nova, com o que ficou guardado no navegador. */
const abrir = () => createConfig({ chains: [rede], connectors: [testWallet()], transports: { [rede.id]: transporte() }, multiInjectedProviderDiscovery: false, storage: null });
const carteira = (c: ReturnType<typeof abrir>) => c.connectors.find((x) => x.id === TEST_WALLET_ID)!;
async function conectar(c = abrir()) {
  const { accounts } = await connect(c, { connector: carteira(c) });
  return { c, endereco: accounts[0] };
}

beforeEach(() => {
  guardado.clear();
  enviadas = [];
  vi.stubGlobal("localStorage", memoria);
});

describe("carteira de teste do navegador", () => {
  it("cria uma carteira, já na rede certa, e ela continua a mesma ao recarregar a página", async () => {
    const { c, endereco } = await conectar();
    expect(endereco).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(getConnection(c)).toMatchObject({ isConnected: true, chainId: 202612 });
    const recarregada = abrir();
    await reconnect(recarregada);
    expect(getConnection(recarregada)).toMatchObject({ isConnected: true, address: endereco });
  });

  it("quem sai continua fora ao recarregar, e volta com a mesma carteira", async () => {
    const { c, endereco } = await conectar();
    await disconnect(c);
    const recarregada = abrir();
    await reconnect(recarregada);
    expect(getConnection(recarregada).isConnected).toBe(false);
    expect((await conectar(recarregada)).endereco).toBe(endereco);
  });

  it("cada navegador tem a sua", async () => {
    const { endereco } = await conectar();
    guardado.clear();
    expect((await conectar()).endereco).not.toBe(endereco);
  });

  it("guardado estragado vira carteira nova, sem quebrar a tela", async () => {
    for (const lixo of ["{", "null", '{"key":"0x12"}', '{"key":5}']) {
      guardado.clear();
      await conectar();
      const [chave] = guardado.keys();
      guardado.set(chave, lixo);
      expect((await conectar()).endereco, lixo).toMatch(/^0x/);
    }
  });

  it("assina a transação aqui e manda pronta para a rede", async () => {
    const { c, endereco } = await conectar();
    await sendTransaction(c, { to: DESTINO, value: parseEther("0.5") });
    const { request } = await simulateContract(c, { address: DESTINO, abi: erc20Abi, functionName: "transfer", args: [DESTINO, 7n], account: endereco });
    await writeContract(c, request);
    expect(enviadas).toHaveLength(2);
    for (const tx of enviadas) expect(await recoverTransactionAddress({ serializedTransaction: tx as never })).toBe(endereco);
    expect(parseTransaction(enviadas[0])).toMatchObject({ chainId: 202612, nonce: 3, value: parseEther("0.5"), to: DESTINO });
    expect(parseTransaction(enviadas[1]).data).toContain("a9059cbb");
  });

  it("assina a mensagem de login", async () => {
    const { c, endereco } = await conectar();
    const signature = await signMessage(c, { message: "entrar" });
    expect(await verifyMessage({ address: endereco, message: "entrar", signature })).toBe(true);
  });
});
