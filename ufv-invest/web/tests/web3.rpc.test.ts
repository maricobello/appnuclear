import { describe, expect, it, vi } from "vitest";
import { createPublicClient, numberToHex } from "viem";
import { bscTestnet } from "viem/chains";
import { buildRpcList, DEFAULT_RPC_URLS, isLoopbackUrl, MULTICALL3_ADDRESS, RPC_URLS, SUPPORTED_CHAIN_IDS, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { rpcTransport } from "@/lib/web3/rpc";

/**
 * Conexão com a BNB Chain: IDs de rede, lista de RPCs e o comportamento do fallback quando um
 * provedor cai, pendura ou responde erro (fetch simulado — sem rede).
 */

type Handler = (url: string, body: { id: number; method: string }[] | { id: number; method: string }) => Promise<Response>;
function fakeFetch(handler: Handler) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    const body = JSON.parse(String(init?.body));
    const signal = init?.signal;
    return await new Promise<Response>((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      handler(url, body).then(resolve, reject);
    });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}
type Req = { id: number; method: string };
const ok = (body: Req | Req[], result: (m: string) => unknown) => {
  const one = (b: Req) => ({ jsonrpc: "2.0", id: b.id, result: result(b.method) });
  return new Response(JSON.stringify(Array.isArray(body) ? body.map(one) : one(body)), { headers: { "content-type": "application/json" } });
};
const chainResult = (m: string) => (m === "eth_chainId" ? numberToHex(97) : m === "eth_blockNumber" ? numberToHex(123n) : null);

describe("redes e RPCs da BNB Chain", () => {
  it("só BSC (56) e BSC testnet (97); rede alvo é uma delas", () => {
    expect(SUPPORTED_CHAIN_IDS).toEqual([56, 97]);
    expect([56, 97]).toContain(TARGET_CHAIN_ID);
    expect(MULTICALL3_ADDRESS).toBe("0xcA11bde05977b3631167028862bE2a173976CA11");
  });

  it("cada rede tem pelo menos 2 RPCs HTTPS públicos (fallback), sem repetição", () => {
    for (const id of SUPPORTED_CHAIN_IDS) {
      expect(RPC_URLS[id].length).toBeGreaterThanOrEqual(2);
      expect(new Set(RPC_URLS[id]).size).toBe(RPC_URLS[id].length);
      for (const u of DEFAULT_RPC_URLS[id]) expect(u.startsWith("https://")).toBe(true);
    }
  });

  it("RPC configurado vem primeiro; inválido é ignorado; loopback é exclusivo (nó local de teste)", () => {
    const d = DEFAULT_RPC_URLS[97];
    expect(buildRpcList("https://meu-rpc.example/v1/chave", d)).toEqual(["https://meu-rpc.example/v1/chave", ...d]);
    expect(buildRpcList(d[0], d)).toEqual([...d]);
    expect(buildRpcList("não é url", d)).toEqual([...d]);
    expect(buildRpcList("ftp://x.example", d)).toEqual([...d]);
    expect(buildRpcList(" ", d)).toEqual([...d]);
    expect(buildRpcList("http://127.0.0.1:18545", d)).toEqual(["http://127.0.0.1:18545"]);
    expect(isLoopbackUrl("http://localhost:8545")).toBe(true);
    expect(isLoopbackUrl("https://bsc-dataseed.bnbchain.org")).toBe(false);
  });
});

describe("fallback de RPC (rpcTransport)", () => {
  const urls = ["https://a.example", "https://b.example"];

  it("provedor recusando conexão → usa o próximo, sem repetir o que caiu", async () => {
    const f = fakeFetch(async (url, body) => {
      if (url.startsWith("https://a.")) throw new TypeError("fetch failed");
      return ok(body, chainResult);
    });
    const client = createPublicClient({ chain: bscTestnet, transport: rpcTransport(97, { urls, fetchFn: f.fn }) });
    expect(await client.getChainId()).toBe(97);
    expect(f.calls.filter((u) => u.startsWith("https://a.")).length).toBe(1);
  });

  it("provedor respondendo 403/500 (ex.: bloqueio do proxy) → próximo", async () => {
    const f = fakeFetch(async (url, body) => (url.startsWith("https://a.") ? new Response("Forbidden", { status: 403 }) : ok(body, chainResult)));
    const client = createPublicClient({ chain: bscTestnet, transport: rpcTransport(97, { urls, fetchFn: f.fn }) });
    expect(await client.getBlockNumber({ cacheTime: 0 })).toBe(123n);
  });

  it("provedor que pendura custa no máximo o timeout configurado", async () => {
    const f = fakeFetch(async (url, body) => {
      if (url.startsWith("https://a.")) return new Promise<Response>(() => {});
      return ok(body, chainResult);
    });
    const client = createPublicClient({ chain: bscTestnet, transport: rpcTransport(97, { urls, timeoutMs: 150, fetchFn: f.fn }) });
    const t0 = Date.now();
    expect(await client.getChainId()).toBe(97);
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it("todos fora do ar → erro em tempo limitado (cadeia repetida 1 vez)", async () => {
    const f = fakeFetch(async () => {
      throw new TypeError("fetch failed");
    });
    const client = createPublicClient({ chain: bscTestnet, transport: rpcTransport(97, { urls, fetchFn: f.fn }) });
    await expect(client.getChainId()).rejects.toThrow();
    // 2 provedores × (1 tentativa + 1 repetição da cadeia)
    expect(f.calls.length).toBe(4);
  });

  it("revert do contrato NÃO é repassado aos outros provedores (erro definitivo)", async () => {
    const f = fakeFetch(async (_url, body) => {
      const b = body as { id: number };
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: b.id, error: { code: 3, message: "execution reverted", data: "0x" } }), { headers: { "content-type": "application/json" } });
    });
    const client = createPublicClient({ chain: bscTestnet, transport: rpcTransport(97, { urls, fetchFn: f.fn }) });
    await expect(client.call({ to: MULTICALL3_ADDRESS, data: "0x12345678" })).rejects.toThrow();
    expect(f.calls.filter((u) => u.startsWith("https://b.")).length).toBe(0);
  });
});
