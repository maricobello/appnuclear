import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// a rota usa os RPCs configurados: aqui cada URL vira um transporte simulado (sem rede)
const transports = new Map<string, import("viem").Transport>();
vi.mock("@/lib/web3/rpc", async (orig) => {
  const real = await orig<typeof import("@/lib/web3/rpc")>();
  return {
    ...real,
    rpcHttp: (url: string) => {
      const t = transports.get(url);
      if (!t) throw new Error(`sem mock para ${url}`);
      return t;
    },
  };
});
const relayerInfo = vi.fn();
vi.mock("@/lib/web3/relayer", async (orig) => {
  const real = await orig<typeof import("@/lib/web3/relayer")>();
  return { ...real, relayerInfo: (...a: unknown[]) => relayerInfo(...a) };
});

import { NextRequest } from "next/server";
import { getAddress, type Address } from "viem";
import { GET } from "@/app/api/saude/route";
import { MULTICALL3_ADDRESS, RPC_URLS, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { checkHealth, MAX_BLOCK_LAG_S, openOfferingSlugs, redactRpcUrl, resetHealthCache } from "@/lib/web3/health";
import { mockRpc } from "./fixtures/mock-rpc";

const A = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`) as Address;
const relayerOk = { enabled: true, address: A(0xbeef), registry: A(1), hasRole: true, balanceWei: (10n ** 18n).toString() };
const relayerOff = { enabled: false, address: null, registry: null, hasRole: null, balanceWei: null };
const nowMs = 1_800_000_000_000;
const now = () => nowMs;
const fresh = Math.floor(nowMs / 1000) - 2;

function deployment(slugs = openOfferingSlugs()) {
  let n = 10;
  return {
    "97": {
      identityRegistry: A(1),
      paymentToken: A(2),
      paymentTokenDecimals: 18,
      plants: Object.fromEntries(slugs.map((s) => [s, { token: A(n++), offering: A(n++) }])),
    },
  };
}
function contractsOf(d: ReturnType<typeof deployment>) {
  const n = d["97"];
  return [
    { name: "identityRegistry", address: n.identityRegistry },
    { name: "paymentToken", address: n.paymentToken },
    ...Object.entries(n.plants).flatMap(([s, p]) => [
      { name: `${s}.token`, address: p.token },
      { name: `${s}.offering`, address: p.offering },
    ]),
  ];
}
const allCode = (d: ReturnType<typeof deployment>) => new Set([MULTICALL3_ADDRESS, ...contractsOf(d).map((c) => c.address)].map((a) => a.toLowerCase()));

describe("checkHealth (transporte do viem simulado)", () => {
  beforeEach(() => relayerInfo.mockReset());

  it("deployments vazio: tudo ok sem contratos, com Multicall3 e RPCs saudáveis", async () => {
    const a = mockRpc({ chainId: TARGET_CHAIN_ID, blockTimestamp: fresh, code: new Set([MULTICALL3_ADDRESS.toLowerCase()]) });
    const b = mockRpc({ chainId: TARGET_CHAIN_ID, blockTimestamp: fresh });
    const r = await checkHealth({
      urls: ["https://rpc-a.example", "https://rpc-b.example"],
      transportFor: (u) => (u.includes("rpc-a") ? a.transport : b.transport),
      now,
      deployments: {},
      contracts: [],
      relayer: async () => relayerOff,
    });
    expect(r.status).toBe("ok");
    expect(r.problems).toEqual([]);
    expect(r.network).toMatchObject({ chainId: TARGET_CHAIN_ID, deployed: false, deploymentsValid: true });
    expect(r.rpcs).toHaveLength(2);
    expect(r.rpcs[0]).toMatchObject({ ok: true, chainId: TARGET_CHAIN_ID, chainIdOk: true, blockNumber: "1000", lagSeconds: 2 });
    expect(r.multicall3).toEqual({ address: MULTICALL3_ADDRESS, present: true });
    expect(r.contracts).toEqual([]);
    expect(r.version.app).toMatch(/^\d+\.\d+\.\d+/);
    // o cliente interno não vaza para o JSON
    expect(JSON.stringify(r)).not.toContain("client");
  });

  it("rede implantada: confere bytecode de cada contrato, Multicall3 e o relayer", async () => {
    const d = deployment();
    const rpc = mockRpc({ chainId: TARGET_CHAIN_ID, blockTimestamp: fresh, code: allCode(d) });
    const r = await checkHealth({ urls: ["https://rpc.example"], transportFor: () => rpc.transport, now, deployments: d, contracts: contractsOf(d), relayer: async () => relayerOk });
    expect(r.status).toBe("ok");
    expect(r.network.deployed).toBe(true);
    expect(r.contracts.every((c) => c.hasCode === true)).toBe(true);
    expect(r.contracts).toHaveLength(2 + 2 * openOfferingSlugs().length);
    if (TARGET_CHAIN_ID === 97) expect(r.relayer).toMatchObject({ enabled: true, hasRole: true, lowBalance: false });
  });

  it("contrato sem bytecode, Multicall3 ausente e relayer sem papel/saldo → degraded", async () => {
    const d = deployment();
    const code = allCode(d);
    code.delete(MULTICALL3_ADDRESS.toLowerCase());
    code.delete(d["97"].identityRegistry.toLowerCase());
    const rpc = mockRpc({ chainId: TARGET_CHAIN_ID, blockTimestamp: fresh, code });
    const r = await checkHealth({
      urls: ["https://rpc.example"],
      transportFor: () => rpc.transport,
      now,
      deployments: d,
      contracts: contractsOf(d),
      relayer: async () => ({ ...relayerOk, hasRole: false, balanceWei: "1" }),
    });
    expect(r.status).toBe("degraded");
    expect(r.multicall3.present).toBe(false);
    expect(r.contracts.find((c) => c.name === "identityRegistry")?.hasCode).toBe(false);
    expect(r.problems.join("\n")).toMatch(/Multicall3 ausente/);
    expect(r.problems.join("\n")).toMatch(/sem bytecode: identityRegistry/);
    if (TARGET_CHAIN_ID === 97) {
      expect(r.problems.join("\n")).toMatch(/COMPLIANCE_ROLE/);
      expect(r.problems.join("\n")).toMatch(/saldo baixo/);
    }
  });

  it("um RPC fora do ar não derruba o diagnóstico (degraded), e as checagens usam o RPC vivo", async () => {
    const dead = mockRpc({ fail: "fetch failed: ECONNREFUSED" });
    const live = mockRpc({ chainId: TARGET_CHAIN_ID, blockTimestamp: fresh, code: new Set([MULTICALL3_ADDRESS.toLowerCase()]) });
    const r = await checkHealth({
      urls: ["https://dead.example", "https://live.example"],
      transportFor: (u) => (u.includes("dead") ? dead.transport : live.transport),
      now,
      deployments: {},
      contracts: [],
      relayer: async () => relayerOff,
    });
    expect(r.status).toBe("degraded");
    expect(r.rpcs[0]).toMatchObject({ ok: false, chainId: null });
    expect(r.rpcs[0].error).toMatch(/ECONNREFUSED/);
    expect(r.rpcs[1].ok).toBe(true);
    expect(r.multicall3.present).toBe(true);
    expect(dead.calls.some((c) => c.method === "eth_getCode")).toBe(false);
  });

  it("RPC que pendura é cortado pelo timeout curto", async () => {
    const slow = mockRpc({ chainId: TARGET_CHAIN_ID, delayMs: 2_000 });
    const t0 = Date.now();
    const r = await checkHealth({ urls: ["https://slow.example"], transportFor: () => slow.transport, timeoutMs: 100, deployments: {}, contracts: [], relayer: async () => relayerOff });
    expect(Date.now() - t0).toBeLessThan(1_500);
    expect(r.status).toBe("down");
    expect(r.rpcs[0].error).toMatch(/tempo esgotado/);
  });

  it("chainId errado e bloco atrasado são apontados", async () => {
    const wrong = mockRpc({ chainId: 1, blockTimestamp: fresh });
    const stale = mockRpc({ chainId: TARGET_CHAIN_ID, blockTimestamp: fresh - MAX_BLOCK_LAG_S - 100 });
    const r = await checkHealth({
      urls: ["https://wrong.example", "https://stale.example"],
      transportFor: (u) => (u.includes("wrong") ? wrong.transport : stale.transport),
      now,
      deployments: {},
      contracts: [],
      relayer: async () => relayerOff,
    });
    expect(r.rpcs[0]).toMatchObject({ ok: false, chainId: 1, chainIdOk: false });
    expect(r.rpcs[1]).toMatchObject({ ok: false, chainIdOk: true });
    expect(r.rpcs[1].error).toMatch(/atrasado/);
    expect(r.status).toBe("down");
  });

  it("deployments.json inválido aparece nos problemas", async () => {
    const rpc = mockRpc({ chainId: TARGET_CHAIN_ID, blockTimestamp: fresh, code: new Set([MULTICALL3_ADDRESS.toLowerCase()]) });
    const r = await checkHealth({
      urls: ["https://rpc.example"],
      transportFor: () => rpc.transport,
      now,
      deployments: { "97": { identityRegistry: "0x52908400098527886e0f7030069857d2e4169ee7" } },
      contracts: [],
      relayer: async () => relayerOff,
    });
    expect(r.network.deploymentsValid).toBe(false);
    expect(r.status).toBe("degraded");
  });

  it("URLs de RPC aparecem só pela origem (chave de API no caminho/query fica oculta)", () => {
    expect(redactRpcUrl("https://bsc-testnet.nodereal.io/v1/abcdef0123456789")).toBe("https://bsc-testnet.nodereal.io/…");
    expect(redactRpcUrl("https://user:senha@rpc.example:8545/?key=segredo")).toBe("https://rpc.example:8545/…");
    expect(redactRpcUrl("https://bsc-dataseed.bnbchain.org")).toBe("https://bsc-dataseed.bnbchain.org");
    expect(redactRpcUrl("nada")).toBe("(url inválida)");
  });
});

describe("GET /api/saude", () => {
  beforeEach(() => {
    resetHealthCache();
    transports.clear();
    relayerInfo.mockReset();
    relayerInfo.mockResolvedValue(relayerOff);
  });
  const req = (ip: string) => new NextRequest("http://localhost/api/saude", { headers: { "x-real-ip": ip } });

  it("responde 200 com o relatório, usa cache curto e não expõe segredos", async () => {
    const urls = RPC_URLS[TARGET_CHAIN_ID];
    const mocks = urls.map(() => mockRpc({ chainId: TARGET_CHAIN_ID, code: new Set([MULTICALL3_ADDRESS.toLowerCase()]) }));
    urls.forEach((u, i) => transports.set(u, mocks[i].transport));
    process.env.SESSION_SECRET = "s".repeat(40);
    const res = await GET(req("10.0.0.1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.cached).toBe(false);
    expect(body.rpcs).toHaveLength(urls.length);
    expect(JSON.stringify(body)).not.toContain(process.env.SESSION_SECRET);
    const calls = mocks[0].calls.length;
    const again = await (await GET(req("10.0.0.1"))).json();
    expect(again.cached).toBe(true);
    expect(mocks[0].calls.length).toBe(calls); // não bateu no RPC de novo
  });

  it("503 quando nenhum RPC responde na rede certa", async () => {
    for (const u of RPC_URLS[TARGET_CHAIN_ID]) transports.set(u, mockRpc({ fail: "403 Forbidden" }).transport);
    const res = await GET(req("10.0.0.2"));
    expect(res.status).toBe(503);
    expect((await res.json()).status).toBe("down");
  });

  it("limita a taxa por IP", async () => {
    for (const u of RPC_URLS[TARGET_CHAIN_ID]) transports.set(u, mockRpc({ chainId: TARGET_CHAIN_ID }).transport);
    let last = 200;
    for (let i = 0; i < 31; i++) last = (await GET(req("10.0.0.3"))).status;
    expect(last).toBe(429);
  });
});
