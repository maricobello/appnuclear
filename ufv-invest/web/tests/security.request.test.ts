import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { checkSameOrigin, guardJsonPost, readJson, takeTurnstileToken } from "@/lib/security/request";

const URL_ = "https://aferi.example/api/interesse";

function req(headers: Record<string, string> = {}, body?: BodyInit) {
  const init = { method: "POST", headers, body, ...(body ? { duplex: "half" } : {}) };
  return new NextRequest(URL_, init as ConstructorParameters<typeof NextRequest>[1]);
}

describe("CSRF: checagem de mesma origem (Fetch Metadata + Origin)", () => {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const extra = process.env.ALLOWED_ORIGINS;
  afterEach(() => {
    if (site === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = site;
    if (extra === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = extra;
  });

  it("aceita same-origin e pedidos sem cabeçalhos de navegador (curl/servidor)", () => {
    expect(checkSameOrigin(req({ "sec-fetch-site": "same-origin", origin: "https://aferi.example" }))).toBeNull();
    expect(checkSameOrigin(req())).toBeNull();
  });

  it("recusa cross-site e same-site (subdomínio) pelo Sec-Fetch-Site", () => {
    expect(checkSameOrigin(req({ "sec-fetch-site": "cross-site" }))?.status).toBe(403);
    expect(checkSameOrigin(req({ "sec-fetch-site": "same-site" }))?.code).toBe("csrf");
  });

  it("sem Fetch Metadata, recusa Origin de outro site, Origin 'null' (iframe sandbox) e sufixo enganoso", () => {
    expect(checkSameOrigin(req({ origin: "https://evil.example" }))?.status).toBe(403);
    expect(checkSameOrigin(req({ origin: "null" }))?.status).toBe(403);
    expect(checkSameOrigin(req({ origin: "https://aferi.example.evil.com" }))?.status).toBe(403);
    expect(checkSameOrigin(req({ origin: "http://aferi.example" }))?.status).toBe(403); // esquema diferente
  });

  it("aceita NEXT_PUBLIC_SITE_URL e ALLOWED_ORIGINS (espelho na Cloudflare)", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://aferi.capital";
    process.env.ALLOWED_ORIGINS = "https://aferi-capital.workers.dev, lixo-invalido";
    expect(checkSameOrigin(req({ origin: "https://aferi.capital" }))).toBeNull();
    expect(checkSameOrigin(req({ origin: "https://aferi-capital.workers.dev" }))).toBeNull();
    expect(checkSameOrigin(req({ origin: "https://outro.workers.dev" }))?.status).toBe(403);
  });
});

describe("leitura de JSON com limite de tamanho", () => {
  it("exige application/json (415): um <form> de outro site não envia JSON sem preflight", async () => {
    const r = await readJson(req({ "content-type": "application/x-www-form-urlencoded" }, "a=1"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.status).toBe(415);
  });

  it("recusa Content-Length acima do limite sem ler o corpo (413)", async () => {
    const r = await readJson(req({ "content-type": "application/json", "content-length": "999999" }, "{}"), 1024);
    expect(!r.ok && r.failure.status).toBe(413);
  });

  it("recusa corpo grande em streaming mesmo sem Content-Length (413)", async () => {
    const big = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 20; i++) c.enqueue(new TextEncoder().encode("x".repeat(1024)));
        c.close();
      },
    });
    const r = await readJson(req({ "content-type": "application/json" }, big), 4096);
    expect(!r.ok && r.failure.status).toBe(413);
  });

  it("JSON inválido vira 400; válido é devolvido", async () => {
    const bad = await readJson(req({ "content-type": "application/json" }, "{nope"));
    expect(!bad.ok && bad.failure.status).toBe(400);
    const ok = await readJson(req({ "content-type": "application/json; charset=utf-8" }, JSON.stringify({ a: 1 })));
    expect(ok).toEqual({ ok: true, data: { a: 1 } });
  });

  it("guardJsonPost aplica CSRF antes de ler o corpo", async () => {
    const r = await guardJsonPost(req({ "content-type": "application/json", "sec-fetch-site": "cross-site" }, "{}"));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(403);
      expect(await r.response.json()).toEqual({ error: "origem não permitida", issues: ["csrf"] });
    }
  });

  it("separa o token do Turnstile do restante do corpo", () => {
    expect(takeTurnstileToken({ a: 1, turnstileToken: "tok" })).toEqual({ token: "tok", rest: { a: 1 } });
    expect(takeTurnstileToken({ a: 1, turnstileToken: 42 })).toEqual({ token: undefined, rest: { a: 1 } });
    expect(takeTurnstileToken(null)).toEqual({ token: undefined, rest: null });
  });
});
