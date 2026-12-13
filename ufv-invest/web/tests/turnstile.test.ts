import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { NextRequest } from "next/server";
import { SITEVERIFY_URL, verifyTurnstile, verifyTurnstileRequest } from "@/lib/turnstile";

// chaves de teste oficiais da Cloudflare (https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
const PASS_SECRET = "1x0000000000000000000000000000000AA";
const FAIL_SECRET = "2x0000000000000000000000000000000AA";
const DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
const PROD_SECRET = "0x4AAAAAAA-segredo-de-producao-ficticio";

/** imita o siteverify: chave 1x passa, 2x falha; com outras, devolve `prod` */
function siteverify(prod: Record<string, unknown> = { success: true, hostname: "aferi.example", action: "kyc" }) {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { secret: string };
    if (body.secret === PASS_SECRET) return Response.json({ success: true, "error-codes": [], hostname: "example.com", action: "" });
    if (body.secret === FAIL_SECRET) return Response.json({ success: false, "error-codes": ["invalid-input-response"] });
    return Response.json(prod);
  });
}

describe("Turnstile (servidor)", () => {
  const saved = process.env.TURNSTILE_SECRET_KEY;
  beforeEach(() => {
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_ALLOWED_HOSTNAMES;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = saved;
  });

  it("desligado (sem TURNSTILE_SECRET_KEY): não bloqueia e não chama a rede", async () => {
    const f = siteverify();
    expect(await verifyTurnstile(undefined, { action: "kyc", fetchImpl: f as unknown as typeof fetch })).toEqual({ ok: true, mode: "disabled" });
    expect(f).not.toHaveBeenCalled();
  });

  it("ligado: sem token é recusado sem chamar a rede", async () => {
    process.env.TURNSTILE_SECRET_KEY = PASS_SECRET;
    const f = siteverify();
    expect(await verifyTurnstile(undefined, { action: "kyc", fetchImpl: f as unknown as typeof fetch })).toEqual({ ok: false, reason: "missing" });
    expect(await verifyTurnstile("x".repeat(3000), { action: "kyc", fetchImpl: f as unknown as typeof fetch })).toEqual({ ok: false, reason: "missing" });
    expect(f).not.toHaveBeenCalled();
  });

  it("chave de teste que sempre passa: verificado; corpo com secret, response, remoteip e idempotency_key", async () => {
    process.env.TURNSTILE_SECRET_KEY = PASS_SECRET;
    const f = siteverify();
    const v = await verifyTurnstile(DUMMY_TOKEN, { action: "kyc", remoteip: "203.0.113.7", fetchImpl: f as unknown as typeof fetch });
    expect(v).toEqual({ ok: true, mode: "verified" });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(SITEVERIFY_URL);
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ secret: PASS_SECRET, response: DUMMY_TOKEN, remoteip: "203.0.113.7" });
    expect(body.idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("chave de teste que sempre falha: recusado com os códigos de erro", async () => {
    process.env.TURNSTILE_SECRET_KEY = FAIL_SECRET;
    const v = await verifyTurnstile(DUMMY_TOKEN, { action: "kyc", fetchImpl: siteverify() as unknown as typeof fetch });
    expect(v).toEqual({ ok: false, reason: "invalid", codes: ["invalid-input-response"] });
  });

  it("produção: confere hostname e action (token de outro site ou de outro formulário não vale)", async () => {
    process.env.TURNSTILE_SECRET_KEY = PROD_SECRET;
    const ok = siteverify({ success: true, hostname: "aferi.example", action: "kyc" });
    expect(await verifyTurnstile(DUMMY_TOKEN, { action: "kyc", hostnames: ["aferi.example"], fetchImpl: ok as unknown as typeof fetch })).toEqual({ ok: true, mode: "verified" });

    const otherHost = siteverify({ success: true, hostname: "evil.example", action: "kyc" });
    expect(await verifyTurnstile(DUMMY_TOKEN, { action: "kyc", hostnames: ["aferi.example"], fetchImpl: otherHost as unknown as typeof fetch })).toEqual({ ok: false, reason: "hostname" });

    const otherAction = siteverify({ success: true, hostname: "aferi.example", action: "interesse" });
    expect(await verifyTurnstile(DUMMY_TOKEN, { action: "kyc", hostnames: ["aferi.example"], fetchImpl: otherAction as unknown as typeof fetch })).toEqual({ ok: false, reason: "action" });
  });

  it("hostnames padrão a partir do pedido (origem do site) e de TURNSTILE_ALLOWED_HOSTNAMES", async () => {
    process.env.TURNSTILE_SECRET_KEY = PROD_SECRET;
    const f = siteverify({ success: true, hostname: "aferi.example", action: "interesse" });
    const r = new NextRequest("https://aferi.example/api/interesse", { method: "POST", headers: { "x-real-ip": "198.51.100.4" } });
    expect(await verifyTurnstileRequest(r, DUMMY_TOKEN, { action: "interesse", fetchImpl: f as unknown as typeof fetch })).toEqual({ ok: true, mode: "verified" });
    expect(JSON.parse(String(f.mock.calls[0][1]?.body)).remoteip).toBe("198.51.100.4");

    process.env.TURNSTILE_ALLOWED_HOSTNAMES = "aferi.capital";
    expect(await verifyTurnstileRequest(r, DUMMY_TOKEN, { action: "interesse", fetchImpl: f as unknown as typeof fetch })).toEqual({ ok: false, reason: "hostname" });
  });

  it("timeout/5xx: tenta de novo com a MESMA idempotency_key; persistindo, falha fechado (ou aberto se pedido)", async () => {
    process.env.TURNSTILE_SECRET_KEY = PASS_SECRET;
    const flaky = vi.fn(async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    expect(await verifyTurnstile(DUMMY_TOKEN, { action: "kyc", fetchImpl: flaky as unknown as typeof fetch, idempotencyKey: "fixa" })).toEqual({ ok: false, reason: "unavailable" });
    expect(flaky).toHaveBeenCalledTimes(2);
    const keys = flaky.mock.calls.map((c) => JSON.parse(String((c as unknown as [string, RequestInit])[1].body)).idempotency_key);
    expect(keys).toEqual(["fixa", "fixa"]);

    const down = vi.fn(async () => new Response("bad gateway", { status: 502 }));
    expect(await verifyTurnstile(DUMMY_TOKEN, { action: "interesse", failOpen: true, fetchImpl: down as unknown as typeof fetch })).toEqual({ ok: true, mode: "fail-open" });

    // primeira tentativa cai, a segunda responde: passa
    let n = 0;
    const recovers = vi.fn(async () => (n++ === 0 ? new Response("", { status: 503 }) : Response.json({ success: true, hostname: "example.com", action: "" })));
    expect(await verifyTurnstile(DUMMY_TOKEN, { action: "kyc", fetchImpl: recovers as unknown as typeof fetch })).toEqual({ ok: true, mode: "verified" });
  });
});
