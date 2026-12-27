import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// rotas importam "server-only", cookies() do Next e (via admin) o relayer on-chain: simulados aqui
vi.mock("server-only", () => ({}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) && jar.get(name) !== "" ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("@/lib/web3/relayer", () => ({
  relayerAccount: () => null,
  relayerInfo: async () => ({ enabled: false, address: null, registry: null, hasRole: false, balanceWei: null }),
  approveInvestorOnChain: async () => ({ status: "unavailable", reason: "teste" }),
}));

import { NextRequest } from "next/server";
import { POST as interesse } from "@/app/api/interesse/route";
import { GET as confirmar } from "@/app/api/interesse/confirmar/route";
import { GET as sairGet, POST as sairPost } from "@/app/api/interesse/sair/route";
import { GET as saude } from "@/app/api/interesse/saude/route";
import { GET as csv } from "@/app/api/admin/leads.csv/route";
import { POST as oferta } from "@/app/api/admin/leads/oferta/route";
import { POST as excluir } from "@/app/api/admin/leads/excluir/route";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { signToken } from "@/lib/auth/token";
import { memoryStore, setSecurityStore } from "@/lib/rateLimit";
import { KvLeadStore, memoryLeadStore, MemoryLeadStore, setLeadStore, type KVNamespaceLike } from "@/lib/leads/store";
import { leadId, leadToken } from "@/lib/leads/tokens";
import type { LeadRecord } from "@/lib/leads/types";
import { TARGET_CHAIN_ID } from "@/lib/web3/chains";

const ADMIN = "0x00000000000000000000000000000000000000A1";
const OTHER = "0x00000000000000000000000000000000000000B2";
const OPEN_PLANT = "ufv-serra-dourada"; // oferta de 20/09/2026 a 28/02/2027 no catálogo
let ip = 0;

function req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const raw = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  return new NextRequest(`https://aferi.example${path}`, {
    method,
    body: raw,
    headers: {
      ...(raw !== undefined ? { "content-type": "application/json" } : {}),
      "x-real-ip": `203.0.113.${++ip % 250}`,
      "sec-fetch-site": "same-origin",
      origin: "https://aferi.example",
      ...headers,
    },
  });
}
const post = (path: string, body: unknown, headers?: Record<string, string>) => req("POST", path, body, headers);
const get = (path: string) => req("GET", path, undefined, { "sec-fetch-site": "none", origin: "" });

function login(address: string) {
  const now = Math.floor(Date.now() / 1000);
  jar.set(SESSION_COOKIE, signToken({ address, chainId: TARGET_CHAIN_ID, iat: now, exp: now + 3600, jti: `j${address.slice(-4)}` }, "session"));
}

/** Resend e webhook simulados (nenhuma chamada sai do processo). */
function mockFetch(status = 200) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url).startsWith("https://api.resend.com")) return new Response(JSON.stringify({ id: "x" }), { status });
    return new Response("{}", { status: 200 });
  });
}
const resendCalls = (f: ReturnType<typeof mockFetch>) => f.mock.calls.filter(([u]) => String(u).startsWith("https://api.resend.com"));
const batchCalls = (f: ReturnType<typeof mockFetch>) => f.mock.calls.filter(([u]) => String(u) === "https://api.resend.com/emails/batch");
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown> & { to: string[]; text: string };

const lead = { tipo: "interesse", email: "investidora@example.com", usina: OPEN_PLANT, cotas: 10, aceite: true, idioma: "pt", origem: "usina" };

async function saved(email: string): Promise<LeadRecord | null> {
  return memoryLeadStore.get(leadId(email));
}

function enableMail() {
  process.env.RESEND_API_KEY = "re_test_dummy";
  process.env.LEADS_FROM_EMAIL = "avisos@example.com";
}

beforeEach(() => {
  memoryStore.clear();
  memoryLeadStore.clear();
  setSecurityStore(null);
  setLeadStore(null);
  jar.clear();
  for (const k of ["TURNSTILE_SECRET_KEY", "LEADS_WEBHOOK_URL", "RESEND_API_KEY", "LEADS_FROM_EMAIL", "LEADS_TEAM_EMAIL", "ADMIN_WALLETS"]) delete process.env[k];
  // nenhuma chamada de rede de verdade: quem precisa simula com mockFetch()
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("rede bloqueada no teste"));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("/api/interesse — captação", () => {
  it("guarda o lead, deduplica pelo e-mail e mantém o primeiro toque", async () => {
    const r1 = await interesse(post("/api/interesse", { ...lead, utm_source: "newsletter", utm_campaign: "verao-2027", referrer: "mail.example.com" }));
    expect(r1.status).toBe(200);
    const j1 = (await r1.json()) as { protocolo: string; confirmar: boolean };
    expect(j1.protocolo).toMatch(/^AF-[0-9A-F]{8}$/);
    expect(j1.confirmar).toBe(false); // e-mail desligado
    expect(r1.headers.get("cache-control")).toBe("no-store");

    const r2 = await interesse(post("/api/interesse", { tipo: "suporte", email: "Investidora@Example.COM", mensagem: "Dúvida", aceite: true, utm_source: "google" }));
    expect(r2.status).toBe(200);
    const j2 = (await r2.json()) as { protocolo: string };
    expect(j2.protocolo).toMatch(/^AF-[0-9A-F]{8}$/);
    expect(j2.protocolo).not.toBe(j1.protocolo);

    expect((await memoryLeadStore.list()).length).toBe(1);
    const rec = (await saved("investidora@example.com"))!;
    expect(rec.email).toBe("investidora@example.com");
    expect(rec.pedidos.map((p) => p.protocolo)).toEqual([j1.protocolo, j2.protocolo]);
    expect(rec.totalPedidos).toBe(2);
    expect(rec.tipos).toEqual(["interesse", "suporte"]);
    expect(rec.usinas).toEqual([OPEN_PLANT]);
    expect(rec.atribuicao).toEqual({ utm_source: "newsletter", utm_campaign: "verao-2027", referrer: "mail.example.com" });
    expect(rec.origem).toBe("usina");
    expect(rec.confirmacao.estado).toBe("pendente");
  });

  it("atribuição fora do formato é descartada sem recusar o lead", async () => {
    const res = await interesse(post("/api/interesse", { ...lead, utm_source: "<script>alert(1)</script>", referrer: "http://10.0.0.1/x", utm_medium: 42 }));
    expect(res.status).toBe(200);
    expect((await saved(lead.email))!.atribuicao).toBeUndefined();
  });

  it("e-mail ligado: confirmação com link assinado sai pela Resend; aviso à equipe com reply-to do lead", async () => {
    enableMail();
    process.env.LEADS_TEAM_EMAIL = "equipe@example.com";
    const f = mockFetch();
    const res = await interesse(post("/api/interesse", { ...lead, nome: "Ana <b>Exemplo</b>", mensagem: "texto livre" }));
    expect(((await res.json()) as { confirmar: boolean }).confirmar).toBe(true);
    const calls = resendCalls(f);
    expect(calls).toHaveLength(2);
    const toLead = calls.map(bodyOf).find((b) => b.to[0] === lead.email)!;
    const toTeam = calls.map(bodyOf).find((b) => b.to[0] === "equipe@example.com")!;
    expect(toLead.text).toMatch(/\/api\/interesse\/confirmar\?t=[\w.-]+/);
    expect(toLead.text).toMatch(/\/api\/interesse\/sair\?t=[\w.-]+&l=pt/);
    // o e-mail ao lead não repete texto livre do formulário
    expect(toLead.text).not.toContain("Ana");
    expect(toLead.text).not.toContain("texto livre");
    expect(toTeam.reply_to).toEqual([lead.email]);
    expect(toTeam.text).toContain("texto livre");
    expect((await saved(lead.email))!.confirmacao).toMatchObject({ estado: "enviado", envios: 1 });
  });

  it("Resend fora do ar: protocolo sai igual e a confirmação fica pendente", async () => {
    enableMail();
    mockFetch(500);
    const res = await interesse(post("/api/interesse", lead));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { protocolo: string }).protocolo).toMatch(/^AF-/);
    expect((await saved(lead.email))!.confirmacao.estado).toBe("pendente");
  });

  it("store quebrado: protocolo sai e o webhook do CRM ainda recebe o pedido", async () => {
    const broken = new MemoryLeadStore();
    broken.save = async () => {
      throw new Error("falhou");
    };
    setLeadStore(broken);
    process.env.LEADS_WEBHOOK_URL = "https://crm.example.com/hook";
    const f = mockFetch();
    const res = await interesse(post("/api/interesse", lead));
    expect(res.status).toBe(200);
    const hook = f.mock.calls.find(([u]) => String(u).startsWith("https://crm.example.com"));
    expect(hook).toBeTruthy();
    const payload = JSON.parse(String(hook![1]?.body));
    expect(payload).toMatchObject({ evento: "lead_novo", email: lead.email, usina: OPEN_PLANT, id: leadId(lead.email) });
  });

  it("no máximo 3 e-mails por endereço em 24 h (quem digita o e-mail alheio não vira spammer)", async () => {
    enableMail();
    const f = mockFetch();
    for (let i = 0; i < 5; i++) expect((await interesse(post("/api/interesse", lead))).status).toBe(200);
    expect(resendCalls(f)).toHaveLength(3);
  });

  it("simulação pedida por quem já confirmou: recibo com os links, sem novo pedido de confirmação", async () => {
    enableMail();
    const f = mockFetch();
    await interesse(post("/api/interesse", lead));
    await memoryLeadStore.markConfirmed(leadId(lead.email), new Date().toISOString());
    f.mockClear();
    const res = await interesse(post("/api/interesse", { tipo: "simulacao", email: lead.email, usina: OPEN_PLANT, cotas: 20, aceite: true, origem: "simulador" }));
    expect(((await res.json()) as { confirmar: boolean }).confirmar).toBe(false);
    const [mail] = resendCalls(f).map(bodyOf);
    expect(mail.text).toContain(`/simulador?usina=${OPEN_PLANT}&cotas=20`);
    expect(mail.text).not.toContain("/api/interesse/confirmar");
  });
});

describe("/api/interesse/saude — a captação está guardando os contatos?", () => {
  const kvLeitura = (get: KVNamespaceLike["get"]) => new KvLeadStore({ get } as unknown as KVNamespaceLike);

  it("base persistente respondendo: ok, só com leitura e sem revelar mais nada", async () => {
    const leitura = vi.fn(async () => null);
    setLeadStore(kvLeitura(leitura)); // sem put/delete/list: qualquer escrita ou listagem quebraria o teste
    enableMail();
    const res = await saude(get("/api/interesse/saude"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", base: "kv" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(leitura).toHaveBeenCalledTimes(1);
  });

  it("base persistente com erro ou sem resposta: 503", async () => {
    setLeadStore(kvLeitura(async () => Promise.reject(new Error("KV fora do ar"))));
    const erro = await saude(get("/api/interesse/saude"));
    expect(erro.status).toBe(503);
    expect(await erro.json()).toEqual({ status: "down", base: "kv" });

    vi.useFakeTimers();
    setLeadStore(kvLeitura(() => new Promise(() => {})));
    const pendente = saude(get("/api/interesse/saude"));
    await vi.advanceTimersByTimeAsync(3_000);
    expect((await pendente).status).toBe(503);
  });

  it("sem base persistente: 503, a não ser que o CRM receba uma cópia de cada contato", async () => {
    const semCrm = await saude(get("/api/interesse/saude"));
    expect(semCrm.status).toBe(503);
    expect(await semCrm.json()).toEqual({ status: "down", base: "memory" });

    process.env.LEADS_WEBHOOK_URL = "https://crm.example.com/hook";
    const comCrm = await saude(get("/api/interesse/saude"));
    expect(comCrm.status).toBe(200);
    expect(await comCrm.json()).toEqual({ status: "degraded", base: "memory" });

    // endereço que o envio recusaria (rede interna) não conta como cópia
    process.env.LEADS_WEBHOOK_URL = "http://10.0.0.1/hook";
    expect((await saude(get("/api/interesse/saude"))).status).toBe(503);
  });
});

describe("/api/interesse/confirmar — dupla confirmação", () => {
  it("link válido confirma e leva à página no idioma do lead", async () => {
    await interesse(post("/api/interesse", { ...lead, idioma: "en" }));
    const id = leadId(lead.email);
    process.env.LEADS_WEBHOOK_URL = "https://crm.example.com/hook";
    const f = mockFetch();
    const res = await confirmar(get(`/api/interesse/confirmar?t=${leadToken("confirmar", id)}`));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/interesse/confirmacao?s=ok&l=en");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await memoryLeadStore.get(id))!.confirmadoEm).toBeTruthy();
    const hook = f.mock.calls.find(([u]) => String(u).startsWith("https://crm.example.com"));
    expect(JSON.parse(String(hook![1]?.body))).toMatchObject({ evento: "lead_confirmado", id });
  });

  it("adulterado, vencido, de outro propósito ou de lead excluído", async () => {
    const id = leadId(lead.email);
    const loc = async (t: string) => (await confirmar(get(`/api/interesse/confirmar?t=${t}`))).headers.get("location");
    expect(await loc("abc.def")).toBe("/interesse/confirmacao?s=invalido");
    expect(await loc(leadToken("sair", id))).toBe("/interesse/confirmacao?s=invalido");
    expect(await loc(leadToken("confirmar", id, Date.now() - 31 * 86_400_000))).toBe("/interesse/confirmacao?s=expirado");
    expect(await loc(leadToken("confirmar", id, Date.now() - 10 * 60_000))).toBe("/interesse/confirmacao?s=removido");
  });

  it("link recém-enviado cujo cadastro ainda não aparece (o KV leva até 60 s entre regiões) → tente de novo, não 'removido'", async () => {
    const id = leadId("recem@example.com");
    const loc = async (idade: number) => (await confirmar(get(`/api/interesse/confirmar?t=${leadToken("confirmar", id, Date.now() - idade)}`))).headers.get("location");
    expect(await loc(0)).toBe("/interesse/confirmacao?s=erro");
    expect(await loc(90_000)).toBe("/interesse/confirmacao?s=erro");
    expect(await loc(3 * 60_000)).toBe("/interesse/confirmacao?s=removido");
  });
});

describe("/api/interesse/sair — exclusão dos dados", () => {
  it("GET não apaga: leva à página com o token no fragmento", async () => {
    await interesse(post("/api/interesse", lead));
    const id = leadId(lead.email);
    const t = leadToken("sair", id);
    const res = await sairGet(get(`/api/interesse/sair?t=${t}&l=es`));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/interesse/sair?l=es#t=${t}`);
    expect(await memoryLeadStore.get(id)).not.toBeNull();
    expect((await sairGet(get(`/api/interesse/sair?t=lixo&l=es`))).headers.get("location")).toBe("/interesse/sair?l=es&s=invalido");
    expect((await sairGet(get(`/api/interesse/sair?t=lixo`))).headers.get("location")).toBe("/interesse/sair?s=invalido");
  });

  it("POST da página exclui o registro (idempotente) e avisa o CRM", async () => {
    await interesse(post("/api/interesse", lead));
    const id = leadId(lead.email);
    process.env.LEADS_WEBHOOK_URL = "https://crm.example.com/hook";
    const f = mockFetch();
    const res = await sairPost(post("/api/interesse/sair", { t: leadToken("sair", id) }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await memoryLeadStore.get(id)).toBeNull();
    expect(await memoryLeadStore.list()).toEqual([]);
    const hook = f.mock.calls.find(([u]) => String(u).startsWith("https://crm.example.com"));
    expect(JSON.parse(String(hook![1]?.body))).toMatchObject({ evento: "lead_excluido", id });
    expect((await sairPost(post("/api/interesse/sair", { t: leadToken("sair", id) }))).status).toBe(200);
  });

  it("token inválido ou de confirmação → 400; outro site → 403", async () => {
    const id = leadId(lead.email);
    const bad = await sairPost(post("/api/interesse/sair", { t: leadToken("confirmar", id) }));
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { issues: string[] }).issues).toEqual(["token"]);
    const csrf = await sairPost(post("/api/interesse/sair", { t: leadToken("sair", id) }, { "sec-fetch-site": "cross-site", origin: "https://evil.example" }));
    expect(csrf.status).toBe(403);
  });

  it("descadastro com um clique dos provedores de e-mail (RFC 8058)", async () => {
    await interesse(post("/api/interesse", lead));
    const id = leadId(lead.email);
    const t = leadToken("sair", id);
    const form = (body: string) =>
      new NextRequest(`https://aferi.example/api/interesse/sair?t=${t}`, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", "x-real-ip": "198.51.100.9" } });
    expect((await sairPost(form("outra=coisa"))).status).toBe(400);
    expect(await memoryLeadStore.get(id)).not.toBeNull();
    expect((await sairPost(form("List-Unsubscribe=One-Click"))).status).toBe(200);
    expect(await memoryLeadStore.get(id)).toBeNull();
    expect((await sairPost(form("List-Unsubscribe=One-Click&x=" + "y".repeat(2000)))).status).toBe(413);
  });
});

describe("/api/admin/leads.csv — autorização e exportação", () => {
  it("sem sessão 401; carteira comum 403; carteira em ADMIN_WALLETS baixa o CSV", async () => {
    await interesse(post("/api/interesse", { ...lead, nome: "=1+1" }));
    await interesse(post("/api/interesse", { tipo: "suporte", email: "outra@example.com", mensagem: "oi", aceite: true }));
    expect((await csv(get("/api/admin/leads.csv"))).status).toBe(401);

    login(OTHER);
    process.env.ADMIN_WALLETS = ADMIN;
    expect((await csv(get("/api/admin/leads.csv"))).status).toBe(403);

    login(ADMIN);
    const res = await csv(get("/api/admin/leads.csv"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="aferi-leads-\d{8}\.csv"$/);
    const text = await res.text();
    expect(text).toContain("investidora@example.com");
    expect(text).toContain("outra@example.com");
    expect(text).toContain("'=1+1");

    const filtered = await (await csv(get("/api/admin/leads.csv?tipo=suporte"))).text();
    expect(filtered).toContain("outra@example.com");
    expect(filtered).not.toContain("investidora@example.com");
  });

  it("ADMIN_WALLETS aceita lista com espaços e caixa diferente", async () => {
    login(ADMIN);
    process.env.ADMIN_WALLETS = ` ${OTHER} , ${ADMIN.toLowerCase()} `;
    expect((await csv(get("/api/admin/leads.csv"))).status).toBe(200);
  });
});

describe("/api/admin/leads/oferta — aviso de abertura (lote, idempotente)", () => {
  async function confirmedLead(email: string, usina = OPEN_PLANT) {
    await interesse(post("/api/interesse", { ...lead, email, usina }));
    await memoryLeadStore.markConfirmed(leadId(email), new Date().toISOString());
  }
  const act = (body: unknown, headers?: Record<string, string>) => oferta(post("/api/admin/leads/oferta", body, headers));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-26T12:00:00Z"));
    process.env.ADMIN_WALLETS = ADMIN;
  });

  it("CSRF antes de tudo; depois sessão e papel", async () => {
    login(ADMIN);
    expect((await act({ usina: OPEN_PLANT, confirmo: true }, { "sec-fetch-site": "cross-site", origin: "https://evil.example" })).status).toBe(403);
    jar.clear();
    expect((await act({ usina: OPEN_PLANT, confirmo: true })).status).toBe(401);
    login(OTHER);
    expect((await act({ usina: OPEN_PLANT, confirmo: true })).status).toBe(403);
    login(ADMIN);
    expect((await act({ usina: OPEN_PLANT })).status).toBe(400);
  });

  it("oferta fechada pelo calendário: recusa (publicidade só com a oferta aberta)", async () => {
    vi.setSystemTime(new Date("2027-03-01T12:00:00Z")); // a oferta terminou em 28/02
    login(ADMIN);
    enableMail();
    const res = await act({ usina: OPEN_PLANT, confirmo: true });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, motivo: "oferta-nao-aberta", gate: { fase: "closed", fonte: "calendario" } });
  });

  it("e-mail desligado: não envia nem marca ninguém", async () => {
    login(ADMIN);
    await confirmedLead("a@example.com");
    const res = await act({ usina: OPEN_PLANT, confirmo: true });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, motivo: "mailer-desligado", candidatos: 1, restantes: 1, enviados: 0 });
    expect((await memoryLeadStore.noticesSent(OPEN_PLANT)).size).toBe(0);
  });

  it("só confirmados daquela usina, num lote; clicar de novo não reenvia", async () => {
    login(ADMIN);
    enableMail();
    const f = mockFetch();
    await confirmedLead("a@example.com");
    await confirmedLead("b@example.com");
    await confirmedLead("c@example.com", "ufv-horizonte-azul"); // outra usina
    await interesse(post("/api/interesse", { ...lead, email: "sem-confirmar@example.com" }));

    const first = await act({ usina: OPEN_PLANT, confirmo: true });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ ok: true, candidatos: 2, jaAvisados: 0, enviados: 2, restantes: 0 });
    const batch = batchCalls(f);
    expect(batch).toHaveLength(1);
    expect(String(batch[0][0])).toBe("https://api.resend.com/emails/batch");
    const msgs = JSON.parse(String((batch[0][1] as RequestInit).body)) as { to: string[]; subject: string; headers: Record<string, string> }[];
    expect(msgs.map((m) => m.to[0]).sort()).toEqual(["a@example.com", "b@example.com"]);
    expect(msgs[0].subject).toBe("Oferta aberta: Usina Serra Dourada");
    expect(msgs[0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(((batch[0][1] as RequestInit).headers as Record<string, string>)["idempotency-key"]).toMatch(/^oferta-ufv-serra-dourada-[a-f0-9]{40}$/);

    const again = await act({ usina: OPEN_PLANT, confirmo: true });
    expect(await again.json()).toMatchObject({ ok: true, candidatos: 2, jaAvisados: 2, enviados: 0 });
    expect(batchCalls(f)).toHaveLength(1);

    // quem confirma depois recebe no próximo lote, só ele
    await confirmedLead("d@example.com");
    const third = await act({ usina: OPEN_PLANT, confirmo: true });
    expect(await third.json()).toMatchObject({ ok: true, enviados: 1, jaAvisados: 2 });
    const last = JSON.parse(String((batchCalls(f)[1][1] as RequestInit).body)) as { to: string[] }[];
    expect(last.map((m) => m.to[0])).toEqual(["d@example.com"]);
  });

  it("Resend recusou: nada é marcado e dá para tentar de novo", async () => {
    login(ADMIN);
    enableMail();
    mockFetch(500);
    await confirmedLead("a@example.com");
    const res = await act({ usina: OPEN_PLANT, confirmo: true });
    expect(res.status).toBe(502);
    expect((await memoryLeadStore.noticesSent(OPEN_PLANT)).size).toBe(0);
  });
});

describe("/api/admin/leads/excluir — pedido do titular por outro canal", () => {
  it("CSRF, sessão e papel antes; depois exclui e avisa o CRM", async () => {
    await interesse(post("/api/interesse", lead));
    const id = leadId(lead.email);
    process.env.ADMIN_WALLETS = ADMIN;
    const act = (body: unknown, headers?: Record<string, string>) => excluir(post("/api/admin/leads/excluir", body, headers));

    login(ADMIN);
    expect((await act({ id, confirmo: true }, { "sec-fetch-site": "cross-site", origin: "https://evil.example" })).status).toBe(403);
    jar.clear();
    expect((await act({ id, confirmo: true })).status).toBe(401);
    login(OTHER);
    expect((await act({ id, confirmo: true })).status).toBe(403);
    login(ADMIN);
    expect((await act({ id })).status).toBe(400);
    expect((await act({ id: "../lead:x", confirmo: true })).status).toBe(400);
    expect(await memoryLeadStore.get(id)).not.toBeNull();

    process.env.LEADS_WEBHOOK_URL = "https://crm.example.com/hook";
    const f = mockFetch();
    const res = await act({ id, confirmo: true });
    expect(res.status).toBe(200);
    expect(await memoryLeadStore.get(id)).toBeNull();
    const hook = f.mock.calls.find(([u]) => String(u).startsWith("https://crm.example.com"));
    expect(JSON.parse(String(hook![1]?.body))).toMatchObject({ evento: "lead_excluido", id });
  });
});
