import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// rotas importam "server-only", cookies() do Next e o relayer on-chain: simulados aqui
vi.mock("server-only", () => ({}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) && jar.get(name) !== "" ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
const relayer = vi.hoisted(() => ({
  account: true as boolean,
  balanceWei: "1000000000000000000" as string | null,
  approve: vi.fn(async () => ({ status: "approved" as const, txHash: "0xabc" as `0x${string}` })),
}));
vi.mock("@/lib/web3/relayer", () => ({
  relayerAccount: () => (relayer.account ? { address: "0x00000000000000000000000000000000000000aa" } : null),
  relayerInfo: async () => ({ enabled: relayer.account, address: null, registry: null, hasRole: true, balanceWei: relayer.balanceWei }),
  approveInvestorOnChain: relayer.approve,
}));

import { NextRequest } from "next/server";
import { POST as interesse } from "@/app/api/interesse/route";
import { POST as kyc } from "@/app/api/kyc/route";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { signToken } from "@/lib/auth/token";
import { memoryStore, setSecurityStore } from "@/lib/rateLimit";
import { resetRelayerBalanceCache } from "@/lib/security/relayerGuard";
import { TARGET_CHAIN_ID } from "@/lib/web3/chains";

const PASS_SECRET = "1x0000000000000000000000000000000AA";
const FAIL_SECRET = "2x0000000000000000000000000000000AA";
const DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
let ip = 0;

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return new NextRequest(`https://aferi.example${path}`, {
    method: "POST",
    body: raw,
    headers: { "content-type": "application/json", "x-real-ip": `203.0.113.${++ip % 250}`, "sec-fetch-site": "same-origin", origin: "https://aferi.example", ...headers },
  });
}

/** siteverify da Cloudflare simulado: chave 1x passa, 2x falha */
function mockFetch() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (String(url).includes("challenges.cloudflare.com")) {
      const { secret } = JSON.parse(String(init?.body)) as { secret: string };
      return secret === PASS_SECRET ? Response.json({ success: true, hostname: "example.com", action: "" }) : Response.json({ success: false, "error-codes": ["invalid-input-response"] });
    }
    return new Response("{}", { status: 200 }); // webhooks
  });
}

const lead = { tipo: "suporte", nome: "Maria Teste", email: "maria@example.com", mensagem: "Olá", aceite: true };

beforeEach(() => {
  memoryStore.clear();
  setSecurityStore(null);
  jar.clear();
  delete process.env.TURNSTILE_SECRET_KEY;
  delete process.env.LEADS_WEBHOOK_URL;
  delete process.env.KYC_WEBHOOK_URL;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("/api/interesse — proteções", () => {
  it("Turnstile desligado: o formulário funciona como antes (contrato mantido)", async () => {
    const res = await interesse(post("/api/interesse", lead));
    expect(res.status).toBe(200);
    expect((await res.json()) as { protocolo: string }).toMatchObject({ protocolo: expect.stringMatching(/^AF-[0-9A-F]{8}$/) });
  });

  it("CSRF: pedido cross-site é recusado (403) antes de ler o corpo", async () => {
    const res = await interesse(post("/api/interesse", lead, { "sec-fetch-site": "cross-site", origin: "https://evil.example" }));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { issues: string[] }).issues).toEqual(["csrf"]);
  });

  it("corpo que não é JSON (415) e grande demais (413)", async () => {
    expect((await interesse(post("/api/interesse", "nome=x", { "content-type": "application/x-www-form-urlencoded" }))).status).toBe(415);
    expect((await interesse(post("/api/interesse", { ...lead, mensagem: "x".repeat(20_000) }))).status).toBe(413);
  });

  it("Turnstile ligado: sem token → 403 'turnstile'; chave que falha → 403; chave que passa → 200", async () => {
    const f = mockFetch();
    process.env.TURNSTILE_SECRET_KEY = PASS_SECRET;
    const missing = await interesse(post("/api/interesse", lead));
    expect(missing.status).toBe(403);
    expect(((await missing.json()) as { issues: string[] }).issues).toEqual(["turnstile"]);

    expect((await interesse(post("/api/interesse", { ...lead, turnstileToken: DUMMY_TOKEN }))).status).toBe(200);

    process.env.TURNSTILE_SECRET_KEY = FAIL_SECRET;
    expect((await interesse(post("/api/interesse", { ...lead, turnstileToken: DUMMY_TOKEN }))).status).toBe(403);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("campos inválidos não queimam o token (validação antes do siteverify)", async () => {
    const f = mockFetch();
    process.env.TURNSTILE_SECRET_KEY = PASS_SECRET;
    const res = await interesse(post("/api/interesse", { ...lead, email: "nao-e-email", turnstileToken: DUMMY_TOKEN }));
    expect(res.status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });

  it("o token do Turnstile não vai para o CRM; webhook interno (SSRF) não é chamado", async () => {
    const f = mockFetch();
    process.env.TURNSTILE_SECRET_KEY = PASS_SECRET;
    process.env.LEADS_WEBHOOK_URL = "https://crm.example.com/hook";
    expect((await interesse(post("/api/interesse", { ...lead, turnstileToken: DUMMY_TOKEN }))).status).toBe(200);
    const hookCall = f.mock.calls.find(([u]) => String(u).startsWith("https://crm.example.com"));
    expect(hookCall).toBeTruthy();
    expect(String(hookCall![1]?.body)).not.toContain(DUMMY_TOKEN);
    expect(hookCall![1]?.redirect).toBe("manual");

    f.mockClear();
    process.env.LEADS_WEBHOOK_URL = "http://169.254.169.254/latest/meta-data/";
    expect((await interesse(post("/api/interesse", { ...lead, turnstileToken: DUMMY_TOKEN }))).status).toBe(200);
    expect(f.mock.calls.some(([u]) => String(u).includes("169.254"))).toBe(false);
  });

  it("rate limit por IP (5/min)", async () => {
    const fixed = { "x-real-ip": "198.51.100.77" };
    for (let i = 0; i < 5; i++) expect((await interesse(post("/api/interesse", lead, fixed))).status).toBe(200);
    expect((await interesse(post("/api/interesse", lead, fixed))).status).toBe(429);
  });
});

describe("/api/kyc — proteções do relayer da testnet", () => {
  const body = { nome: "Maria Teste", cpf: "529.982.247-25", email: "maria@example.com", pais: "BR", aceite: true };

  function login(address: string) {
    const now = Math.floor(Date.now() / 1000);
    jar.set(SESSION_COOKIE, signToken({ address, chainId: TARGET_CHAIN_ID, iat: now, exp: now + 3600, jti: `j${address.slice(-4)}` }, "session"));
  }

  beforeEach(() => {
    relayer.account = true;
    relayer.balanceWei = "1000000000000000000";
    relayer.approve.mockClear();
    resetRelayerBalanceCache();
    for (const k of ["KYC_RELAYER_MAX_PER_IP_DAY", "KYC_RELAYER_MAX_PER_WALLET_DAY", "KYC_RELAYER_MAX_PER_DAY"]) delete process.env[k];
  });

  it("sem sessão SIWE → 401 e nada é gasto", async () => {
    expect((await kyc(post("/api/kyc", body))).status).toBe(401);
    expect(relayer.approve).not.toHaveBeenCalled();
  });

  it("Turnstile ligado e token inválido: 403 e o relayer NÃO envia transação", async () => {
    mockFetch();
    process.env.TURNSTILE_SECRET_KEY = FAIL_SECRET;
    login("0x1111111111111111111111111111111111111111");
    const res = await kyc(post("/api/kyc", { ...body, turnstileToken: DUMMY_TOKEN }));
    expect(res.status).toBe(403);
    expect(relayer.approve).not.toHaveBeenCalled();
  });

  it("Turnstile ligado e válido: aprova pelo relayer (contrato da resposta mantido)", async () => {
    mockFetch();
    process.env.TURNSTILE_SECRET_KEY = PASS_SECRET;
    login("0x2222222222222222222222222222222222222222");
    const res = await kyc(post("/api/kyc", { ...body, turnstileToken: DUMMY_TOKEN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "aprovado", txHash: "0xabc", onchain: "approved" });
    expect(relayer.approve).toHaveBeenCalledTimes(1);
  });

  it("cota diária por IP: depois do limite o pedido fica pendente e o relayer não é chamado", async () => {
    process.env.KYC_RELAYER_MAX_PER_IP_DAY = "2";
    const sameIp = { "x-real-ip": "198.51.100.200" };
    const wallets = ["0x3333333333333333333333333333333333333331", "0x3333333333333333333333333333333333333332", "0x3333333333333333333333333333333333333333"];
    const results = [];
    for (const w of wallets) {
      login(w);
      results.push((await (await kyc(post("/api/kyc", body, sameIp))).json()) as { status: string; onchain: string; reason?: string });
    }
    expect(results.map((r) => r.status)).toEqual(["aprovado", "aprovado", "pendente"]);
    expect(results[2]).toMatchObject({ onchain: "unavailable", reason: expect.stringContaining("limite diário") });
    expect(relayer.approve).toHaveBeenCalledTimes(2);
  });

  it("relayer com saldo abaixo do mínimo: não tenta transação (pendente para aprovação manual)", async () => {
    relayer.balanceWei = "1000"; // quase zero
    login("0x4444444444444444444444444444444444444444");
    const res = (await (await kyc(post("/api/kyc", body))).json()) as { status: string; reason: string };
    expect(res).toMatchObject({ status: "pendente", reason: expect.stringContaining("saldo") });
    expect(relayer.approve).not.toHaveBeenCalled();
  });

  it("CSRF: cross-site é recusado mesmo com sessão válida", async () => {
    login("0x5555555555555555555555555555555555555555");
    expect((await kyc(post("/api/kyc", body, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect(relayer.approve).not.toHaveBeenCalled();
  });
});
