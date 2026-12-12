import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { clientIp, getSecurityStore, MemoryStore, memoryStore, rateLimit, setSecurityStore, UpstashRestStore } from "@/lib/rateLimit";
import { relayerGate } from "@/lib/security/relayerGuard";

const req = (headers: Record<string, string>) => new NextRequest("https://aferi.example/api/x", { headers });

describe("rate limit com store trocável", () => {
  beforeEach(() => {
    memoryStore.clear();
    setSecurityStore(null);
  });

  it("memória: bloqueia acima do limite com 429 e Retry-After, por IP", async () => {
    const a = req({ "x-real-ip": "198.51.100.1" });
    for (let i = 0; i < 3; i++) expect(await rateLimit(a, "t", 3, 60_000)).toBeNull();
    const blocked = await rateLimit(a, "t", 3, 60_000);
    expect(blocked?.status).toBe(429);
    expect(Number(blocked?.headers.get("Retry-After"))).toBeGreaterThan(0);
    // outro IP não é afetado
    expect(await rateLimit(req({ "x-real-ip": "198.51.100.2" }), "t", 3, 60_000)).toBeNull();
  });

  it("memória: a janela expira", async () => {
    vi.useFakeTimers();
    try {
      const s = new MemoryStore();
      expect((await s.increment("k", 1000)).count).toBe(1);
      expect((await s.increment("k", 1000)).count).toBe(2);
      vi.advanceTimersByTime(1001);
      expect((await s.increment("k", 1000)).count).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("uso único (setIfAbsent) e exists respeitam o TTL", async () => {
    const s = new MemoryStore();
    expect(await s.setIfAbsent("nonce:a", 50)).toBe(true);
    expect(await s.setIfAbsent("nonce:a", 50)).toBe(false);
    expect(await s.exists("nonce:a")).toBe(true);
    await new Promise((r) => setTimeout(r, 60));
    expect(await s.exists("nonce:a")).toBe(false);
  });

  it("Upstash REST: envia o pipeline certo e interpreta as respostas", async () => {
    const f = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      const cmds = JSON.parse(String(init?.body)) as string[][];
      if (cmds[0][0] === "INCR") return Response.json([{ result: 4 }, { result: 0 }, { result: 30_000 }]);
      if (cmds[0][0] === "SET") return Response.json([{ result: null }]);
      return Response.json([{ result: 1 }]);
    });
    const s = new UpstashRestStore("https://example.upstash.io/", "tok", f as unknown as typeof fetch);
    const r = await s.increment("rl:x", 60_000);
    expect(r.count).toBe(4);
    expect(r.resetAt - Date.now()).toBeGreaterThan(29_000);
    expect(await s.setIfAbsent("n", 1000)).toBe(false);
    expect(await s.exists("n")).toBe(true);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://example.upstash.io/pipeline");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(JSON.parse(String(init?.body))).toEqual([["INCR", "rl:x"], ["PEXPIRE", "rl:x", 60_000, "NX"], ["PTTL", "rl:x"]]);
    expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toEqual([["SET", "n", "1", "PX", 1000, "NX"]]);
  });

  it("Upstash fora do ar: cai para a memória em vez de derrubar a rota", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "tok";
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    try {
      setSecurityStore(null);
      const store = getSecurityStore();
      expect(store.name).toBe("upstash+memory");
      expect((await store.increment("k", 1000)).count).toBe(1);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      setSecurityStore(null);
    }
  });
});

describe("IP do cliente", () => {
  afterEach(() => {
    delete process.env.CLIENT_IP_HEADER;
    delete process.env.ORIGIN_AUTH_SECRET;
  });

  it("padrão (Vercel): x-real-ip, depois o 1º item de x-forwarded-for", () => {
    expect(clientIp(req({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(clientIp(req({ "x-forwarded-for": "2.2.2.2, 10.0.0.1" }))).toBe("2.2.2.2");
    expect(clientIp(req({}))).toBe("anon");
  });

  it("CLIENT_IP_HEADER (atrás da Cloudflare): usa só o cabeçalho configurado", () => {
    process.env.CLIENT_IP_HEADER = "cf-connecting-ip";
    expect(clientIp(req({ "cf-connecting-ip": "3.3.3.3", "x-real-ip": "104.16.0.1" }))).toBe("3.3.3.3");
    expect(clientIp(req({ "x-real-ip": "104.16.0.1" }))).toBe("anon");
  });

  it("com ORIGIN_AUTH_SECRET: só confia no cf-connecting-ip se o pedido veio pela Cloudflare", () => {
    process.env.CLIENT_IP_HEADER = "cf-connecting-ip";
    process.env.ORIGIN_AUTH_SECRET = "s3gredo-da-borda-com-32-caracteres!!";
    // passou pela Cloudflare (Transform Rule injeta o segredo)
    expect(clientIp(req({ "cf-connecting-ip": "3.3.3.3", "x-origin-auth": "s3gredo-da-borda-com-32-caracteres!!", "x-real-ip": "104.16.0.1" }))).toBe("3.3.3.3");
    // acesso direto à origem tentando forjar o IP: usa o IP real visto pela Vercel
    expect(clientIp(req({ "cf-connecting-ip": "9.9.9.9", "x-real-ip": "5.5.5.5" }))).toBe("5.5.5.5");
    expect(clientIp(req({ "cf-connecting-ip": "9.9.9.9", "x-origin-auth": "errado", "x-real-ip": "5.5.5.5" }))).toBe("5.5.5.5");
  });
});

describe("freios do relayer de KYC", () => {
  beforeEach(() => {
    memoryStore.clear();
    setSecurityStore(null);
  });
  afterEach(() => {
    for (const k of ["KYC_RELAYER_MAX_PER_IP_DAY", "KYC_RELAYER_MAX_PER_WALLET_DAY", "KYC_RELAYER_MAX_PER_DAY", "KYC_RELAYER_MIN_BALANCE_WEI"]) delete process.env[k];
  });

  it("variáveis vazias (cópia do .env.example) usam o padrão, não zero", async () => {
    process.env.KYC_RELAYER_MAX_PER_IP_DAY = "";
    process.env.KYC_RELAYER_MIN_BALANCE_WEI = " ";
    const { relayerLimits } = await import("@/lib/security/relayerGuard");
    expect(relayerLimits()).toMatchObject({ perIp: 3, minBalanceWei: 5_000_000_000_000_000n });
  });

  it("saldo abaixo do mínimo: não aprova", async () => {
    expect(await relayerGate({ ip: "1.1.1.1", wallet: "0xA", balanceWei: 10n ** 14n })).toMatchObject({ ok: false });
    expect(await relayerGate({ ip: "1.1.1.1", wallet: "0xA", balanceWei: 10n ** 17n })).toEqual({ ok: true });
  });

  it("cotas por carteira, por IP e global do dia", async () => {
    process.env.KYC_RELAYER_MAX_PER_WALLET_DAY = "1";
    process.env.KYC_RELAYER_MAX_PER_IP_DAY = "2";
    process.env.KYC_RELAYER_MAX_PER_DAY = "3";
    expect((await relayerGate({ ip: "ip1", wallet: "0x1", balanceWei: null })).ok).toBe(true);
    expect(await relayerGate({ ip: "ip1", wallet: "0x1", balanceWei: null })).toMatchObject({ ok: false, reason: expect.stringContaining("carteira") });
    expect((await relayerGate({ ip: "ip1", wallet: "0x2", balanceWei: null })).ok).toBe(true);
    expect(await relayerGate({ ip: "ip1", wallet: "0x3", balanceWei: null })).toMatchObject({ ok: false, reason: expect.stringContaining("rede") });
    expect((await relayerGate({ ip: "ip2", wallet: "0x4", balanceWei: null })).ok).toBe(true);
    expect(await relayerGate({ ip: "ip3", wallet: "0x5", balanceWei: null })).toMatchObject({ ok: false, reason: expect.stringContaining("aprovador") });
  });
});
