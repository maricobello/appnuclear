import { beforeEach, describe, expect, it, vi } from "vitest";

// teste hermético: o host esperado na mensagem SIWE vem do próprio pedido (localhost), não do
// domínio de um deploy (o job da Cloudflare define NEXT_PUBLIC_SITE_URL antes de rodar os testes)
vi.hoisted(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
  delete process.env.ALLOWED_ORIGINS;
});

// rotas de API importam "server-only" e cookies() do Next: simulados aqui
vi.mock("server-only", () => ({}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

import { NextRequest } from "next/server";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { GET as getNonce } from "@/app/api/auth/nonce/route";
import { POST as verify } from "@/app/api/auth/verify/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as sessionRoute } from "@/app/api/auth/session/route";
import { signToken } from "@/lib/auth/token";
import { NONCE_COOKIE, SESSION_COOKIE } from "@/lib/auth/session";
import { TARGET_CHAIN_ID } from "@/lib/web3/chains";

const HOST = "localhost:3000";
let ip = 0;

function siwe(account: PrivateKeyAccount, nonce: string, domain = HOST, opts: { uri?: string; ttlMs?: number } = {}) {
  const now = new Date();
  return createSiweMessage({
    domain,
    address: account.address,
    statement: "Entrar na Aferi Capital.",
    uri: opts.uri ?? `http://${domain}`,
    version: "1",
    chainId: TARGET_CHAIN_ID,
    nonce,
    issuedAt: now,
    expirationTime: new Date(now.getTime() + (opts.ttlMs ?? 10 * 60_000)),
  });
}

function nonceReq() {
  return new NextRequest(`http://${HOST}/api/auth/nonce`, { headers: { host: HOST, "x-real-ip": `10.1.0.${++ip}` } });
}

function post(body: unknown, cookie: string, extra: Record<string, string> = {}) {
  return verify(
    new NextRequest(`http://${HOST}/api/auth/verify`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", host: HOST, cookie, "x-real-ip": `10.0.0.${++ip}`, ...extra },
    }),
  );
}

async function freshNonce() {
  const res = await getNonce(nonceReq());
  return { cookie: res.cookies.get(NONCE_COOKIE)!.value, nonce: ((await res.json()) as { nonce: string }).nonce };
}

/** login legítimo completo: nonce do servidor → assinatura → verify */
async function login(account: PrivateKeyAccount) {
  const res = await getNonce(nonceReq());
  const nonceCookie = res.cookies.get(NONCE_COOKIE)!.value;
  const { nonce } = (await res.json()) as { nonce: string };
  const message = siwe(account, nonce);
  const signature = await account.signMessage({ message });
  return { nonceCookie, message, signature, res: await post({ message, signature }, `${NONCE_COOKIE}=${nonceCookie}`) };
}

describe("tokens HMAC com separação de propósito", () => {
  it("token de sessão não vale como nonce e vice-versa", async () => {
    const { signToken, verifyToken } = await import("@/lib/auth/token");
    const exp = Math.floor(Date.now() / 1000) + 60;
    const session = signToken({ address: "0xabc", exp }, "session");
    const nonce = signToken({ nonce: "a".repeat(32), exp }, "siwe-nonce");
    expect(verifyToken(session, "session")).not.toBeNull();
    expect(verifyToken(session, "siwe-nonce")).toBeNull();
    expect(verifyToken(nonce, "siwe-nonce")).not.toBeNull();
    expect(verifyToken(nonce, "session")).toBeNull();
  });
});

describe("SIWE /api/auth/nonce", () => {
  it("devolve a hora do servidor para o cliente montar a mensagem (relógio local errado não derruba o login)", async () => {
    const before = Date.now();
    const body = (await (await getNonce(nonceReq())).json()) as { nonce: string; now: string };
    const t = new Date(body.now).getTime();
    expect(t).toBeGreaterThanOrEqual(before - 1000);
    expect(t).toBeLessThanOrEqual(Date.now() + 1000);
  });
});

describe("SIWE /api/auth/verify", () => {
  beforeEach(() => jar.clear());

  it("login legítimo cria a sessão da carteira que assinou", async () => {
    const alice = privateKeyToAccount(generatePrivateKey());
    const { res } = await login(alice);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { address: string }).address).toBe(alice.address);
    expect(jar.get(SESSION_COOKIE)).toBeTruthy();
  });

  it("o mesmo nonce não serve duas vezes (replay)", async () => {
    const alice = privateKeyToAccount(generatePrivateKey());
    const first = await login(alice);
    expect(first.res.status).toBe(200);
    const again = await post({ message: first.message, signature: first.signature }, `${NONCE_COOKIE}=${first.nonceCookie}`);
    expect(again.status).toBe(401);
  });

  it("rejeita mensagem assinada para outro domínio (phishing)", async () => {
    const alice = privateKeyToAccount(generatePrivateKey());
    const res = await getNonce(nonceReq());
    const nonceCookie = res.cookies.get(NONCE_COOKIE)!.value;
    const { nonce } = (await res.json()) as { nonce: string };
    const message = siwe(alice, nonce, "ufv-invest.evil.com");
    const r = await post({ message, signature: await alice.signMessage({ message }) }, `${NONCE_COOKIE}=${nonceCookie}`);
    expect(r.status).toBe(401);
  });

  it("[auditoria] o cookie de SESSÃO não pode ser usado como cookie de nonce (replay de assinatura capturada)", async () => {
    // atacante faz login normal com a própria carteira e guarda o cookie de sessão
    const attacker = privateKeyToAccount(generatePrivateKey());
    expect((await login(attacker)).res.status).toBe(200);
    const attackerSession = jar.get(SESSION_COOKIE)!;
    jar.clear();

    // assinatura SIWE da vítima para este domínio, com um nonce qualquer (capturada de um login
    // anterior, de log/HAR/extensão, ou obtida por phishing com validade longa)
    const victim = privateKeyToAccount(generatePrivateKey());
    const message = siwe(victim, "nonceantigo12345");
    const signature = await victim.signMessage({ message });

    // o token de sessão (mesma chave HMAC, mesmo formato) entra no lugar do token de nonce:
    // sem separação de domínio, nonceToken.nonce === undefined e o viem pula a checagem do nonce
    const res = await post({ message, signature }, `${NONCE_COOKIE}=${attackerSession}`);
    expect(res.status).toBe(401);
    expect(jar.get(SESSION_COOKIE)).toBeUndefined();
  });
});

describe("SIWE — endurecimento (auditoria do squad de segurança)", () => {
  beforeEach(() => jar.clear());

  it("URI com o host do site como PREFIXO (site.evil.com / site@evil.com) é recusada", async () => {
    const alice = privateKeyToAccount(generatePrivateKey());
    for (const uri of [`http://${HOST}.evil.com`, `http://${HOST}@evil.com`]) {
      const { cookie, nonce } = await freshNonce();
      const message = siwe(alice, nonce, HOST, { uri });
      const r = await post({ message, signature: await alice.signMessage({ message }) }, `${NONCE_COOKIE}=${cookie}`);
      expect(r.status).toBe(401);
    }
  });

  it("mensagem com validade longa (cheque em branco) é recusada", async () => {
    const alice = privateKeyToAccount(generatePrivateKey());
    const { cookie, nonce } = await freshNonce();
    const message = siwe(alice, nonce, HOST, { ttlMs: 7 * 24 * 3600_000 });
    const r = await post({ message, signature: await alice.signMessage({ message }) }, `${NONCE_COOKIE}=${cookie}`);
    expect(r.status).toBe(401);
    expect(((await r.json()) as { error: string }).error).toMatch(/validade/);
  });

  it("CSRF de login: verify vindo de outro site é recusado", async () => {
    const alice = privateKeyToAccount(generatePrivateKey());
    const { cookie, nonce } = await freshNonce();
    const message = siwe(alice, nonce);
    const r = await post({ message, signature: await alice.signMessage({ message }) }, `${NONCE_COOKIE}=${cookie}`, { "sec-fetch-site": "cross-site" });
    expect(r.status).toBe(403);
  });

  it("corrida: o mesmo nonce em dois verify simultâneos abre no máximo UMA sessão", async () => {
    const alice = privateKeyToAccount(generatePrivateKey());
    const { cookie, nonce } = await freshNonce();
    const message = siwe(alice, nonce);
    const signature = await alice.signMessage({ message });
    const results = await Promise.all([post({ message, signature }, `${NONCE_COOKIE}=${cookie}`), post({ message, signature }, `${NONCE_COOKIE}=${cookie}`)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it("logout revoga a sessão: o cookie antigo (capturado antes) deixa de valer", async () => {
    const alice = privateKeyToAccount(generatePrivateKey());
    expect((await login(alice)).res.status).toBe(200);
    const stolen = jar.get(SESSION_COOKIE)!;
    expect(((await (await sessionRoute()).json()) as { address: string | null }).address).toBe(alice.address);

    const out = await logout(new NextRequest(`http://${HOST}/api/auth/logout`, { method: "POST", headers: { host: HOST } }));
    expect(out.status).toBe(200);
    jar.set(SESSION_COOKIE, stolen); // atacante reapresenta o cookie copiado
    expect(((await (await sessionRoute()).json()) as { address: string | null }).address).toBeNull();
  });

  it("logout vindo de outro site é recusado", async () => {
    const out = await logout(new NextRequest(`http://${HOST}/api/auth/logout`, { method: "POST", headers: { host: HOST, "sec-fetch-site": "cross-site" } }));
    expect(out.status).toBe(403);
  });

  it("sessão emitida para outra rede (troca de NEXT_PUBLIC_CHAIN_ID) não é aceita", async () => {
    const now = Math.floor(Date.now() / 1000);
    jar.set(SESSION_COOKIE, signToken({ address: "0x1111111111111111111111111111111111111111", chainId: TARGET_CHAIN_ID === 97 ? 56 : 97, iat: now, exp: now + 600 }, "session"));
    expect(((await (await sessionRoute()).json()) as { address: string | null }).address).toBeNull();
  });
});
