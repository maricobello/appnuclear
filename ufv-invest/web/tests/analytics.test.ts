import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { NextRequest } from "next/server";
import { POST as evento } from "@/app/api/evento/route";
import { POST as interesse } from "@/app/api/interesse/route";
import { buildPayload, FUNNEL_EVENTS, privacyOptOut, sanitizeProps } from "@/lib/analytics";
import { eventCounts, EventSchema, recentEvents, recordEvent, resetEvents } from "@/lib/analyticsStore";
import { validateLead } from "@/lib/leadValidation";

const SID = "0123456789abcdef";
let ipSeq = 0;
/** IP distinto por teste: o limite de taxa é por IP e em memória */
const freshIp = () => `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

function post(path: string, body: unknown, ip = freshIp(), raw?: string) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-real-ip": ip },
    body: raw ?? JSON.stringify(body),
  });
}

describe("analytics (cliente): payload sem dados pessoais", () => {
  it("mantém só propriedades permitidas e bem formadas", () => {
    expect(
      sanitizeProps({ slug: "ufv-vale-verde", cotas: 10, source: "landing-hero", tipo: "interesse", mode: "demo", email: "a@b.com", nome: "Fulano" } as never),
    ).toEqual({ slug: "ufv-vale-verde", cotas: 10, source: "landing-hero", tipo: "interesse", mode: "demo" });
    expect(sanitizeProps({ slug: "Ufv Vale", cotas: 1.5, source: "x y", mode: "outro" as never })).toBeUndefined();
    expect(sanitizeProps({ cotas: -1 })).toBeUndefined();
    expect(sanitizeProps(undefined)).toBeUndefined();
  });

  it("remove query string e fragmento do caminho (podem conter e-mail, tokens etc.)", () => {
    const p = buildPayload("simulate", "/simulador?usina=x&email=a@b.com#top", SID, { slug: "ufv-x", cotas: 3 });
    expect(p).toEqual({ v: 1, e: "simulate", p: "/simulador", sid: SID, props: { slug: "ufv-x", cotas: 3 } });
    expect(buildPayload("view_plant", "/usinas/<script>", SID).p).toBe("/");
    expect(EventSchema.safeParse(p).success).toBe(true);
  });

  it("respeita Do Not Track e Global Privacy Control", () => {
    expect(privacyOptOut({ doNotTrack: "1" })).toBe(true);
    expect(privacyOptOut({ globalPrivacyControl: true })).toBe(true);
    expect(privacyOptOut({ doNotTrack: "0" })).toBe(false);
    expect(privacyOptOut({})).toBe(false);
  });

  it("cobre todos os eventos do funil pedidos", () => {
    for (const e of ["view_plant", "simulate", "lead_submit", "wallet_connect", "invest_start", "invest_success"]) expect(FUNNEL_EVENTS).toContain(e);
  });
});

describe("analyticsStore", () => {
  beforeEach(() => resetEvents());

  it("trunca o horário ao minuto e conta por evento", () => {
    const s = recordEvent({ v: 1, e: "view_plant", p: "/usinas/x", sid: SID }, new Date("2026-12-12T10:11:12.345Z"));
    expect(s.at).toBe("2026-12-12T10:11:00.000Z");
    recordEvent({ v: 1, e: "view_plant", p: "/usinas/y", sid: SID });
    expect(eventCounts()).toMatchObject({ view_plant: 2 });
  });

  it("guarda no máximo 2000 eventos (buffer circular)", () => {
    for (let i = 0; i < 2100; i++) recordEvent({ v: 1, e: "simulate", p: "/simulador", sid: SID });
    expect(recentEvents().length).toBe(2000);
  });
});

describe("POST /api/evento", () => {
  const ok = { v: 1, e: "lead_submit", p: "/simulador", sid: SID, props: { tipo: "simulacao", slug: "ufv-vale-verde", source: "simulador" } };
  beforeEach(() => resetEvents());
  afterEach(() => vi.unstubAllEnvs());

  it("aceita evento válido com 204 e o registra sem IP", async () => {
    const res = await evento(post("/api/evento", ok, "203.0.113.7"));
    expect(res.status).toBe(204);
    const [stored] = recentEvents();
    expect(stored).toMatchObject(ok);
    expect(JSON.stringify(stored)).not.toContain("203.0.113.7");
    expect(Object.keys(stored).sort()).toEqual(["at", "e", "p", "props", "sid", "v"]);
  });

  it("rejeita campos extras (ex.: e-mail), evento desconhecido e JSON inválido com 400", async () => {
    for (const body of [
      { ...ok, email: "a@b.com" },
      { ...ok, props: { ...ok.props, email: "a@b.com" } },
      { ...ok, e: "page_view" },
      { ...ok, sid: "123" },
      { ...ok, p: "https://outro.site/x" },
    ]) {
      expect((await evento(post("/api/evento", body))).status).toBe(400);
    }
    expect((await evento(post("/api/evento", null, freshIp(), "{nao-json"))).status).toBe(400);
    expect(recentEvents()).toEqual([]);
  });

  it("rejeita corpo acima de 2 KB com 413", async () => {
    const res = await evento(post("/api/evento", null, freshIp(), JSON.stringify({ ...ok, pad: "x".repeat(3000) })));
    expect(res.status).toBe(413);
  });

  it("limita a 60 eventos por minuto por IP (429)", async () => {
    const ip = freshIp();
    for (let i = 0; i < 60; i++) expect((await evento(post("/api/evento", ok, ip))).status).toBe(204);
    const res = await evento(post("/api/evento", ok, ip));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    // outro IP não é afetado
    expect((await evento(post("/api/evento", ok))).status).toBe(204);
  });

  it("encaminha ao webhook opcional, com token, sem bloquear a resposta", async () => {
    vi.stubEnv("ANALYTICS_WEBHOOK_URL", "https://coletor.example/eventos");
    vi.stubEnv("ANALYTICS_WEBHOOK_TOKEN", "token-de-teste");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 202 }));
    try {
      expect((await evento(post("/api/evento", ok))).status).toBe(204);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://coletor.example/eventos");
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-de-teste");
      expect(JSON.parse(String(init.body))).toMatchObject({ e: "lead_submit", sid: SID });
    } finally {
      fetchMock.mockRestore();
    }
  });
});

describe("formulário de interesse com menos atrito", () => {
  it("validação do cliente: só e-mail e autorização são obrigatórios", () => {
    expect(validateLead({ email: "ana@exemplo.com.br", aceite: true })).toEqual([]);
    expect(validateLead({ email: "", aceite: false })).toEqual(["email", "aceite"]);
    expect(validateLead({ nome: "A", email: "ana@exemplo.com", aceite: true })).toEqual(["nome"]);
    expect(validateLead({ email: "ana@exemplo", aceite: true })).toEqual(["email"]);
    expect(validateLead({ email: "ana@exemplo.com", telefone: "abc", aceite: true })).toEqual(["telefone"]);
    expect(validateLead({ email: "ana@exemplo.com", cotas: "0", aceite: true }, true)).toEqual(["cotas"]);
    expect(validateLead({ email: "ana@exemplo.com", cotas: "", aceite: true }, true)).toEqual([]);
  });

  it("a rota aceita contato sem nome e o pedido de simulação por e-mail", async () => {
    const res = await interesse(post("/api/interesse", { tipo: "simulacao", email: "ana@exemplo.com", usina: "ufv-vale-verde", cotas: 10, aceite: true, idioma: "pt", origem: "simulador" }));
    expect(res.status).toBe(200);
    expect((await res.json()).protocolo).toMatch(/^AF-[A-F0-9]{8}$/);
  });

  it("a rota continua exigindo e-mail válido e autorização", async () => {
    const res = await interesse(post("/api/interesse", { email: "nao-e-email", aceite: false }));
    expect(res.status).toBe(400);
    expect((await res.json()).issues).toEqual(expect.arrayContaining(["email", "aceite"]));
    expect((await interesse(post("/api/interesse", { email: "ana@exemplo.com", aceite: true, origem: "Origem Livre!" }))).status).toBe(400);
  });
});
