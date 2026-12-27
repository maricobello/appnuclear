import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createTestHarness } from "wrangler";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { LeadMeta } from "../src/lib/leads/store";
import type { LeadRecord } from "../src/lib/leads/types";

/**
 * Captação de investidores (docs/captacao.md) no pacote que vai ao ar: o Worker de .open-next/ no
 * workerd, com uma base KV local e vazia. Cobre o que o E2E (Node, sem KV) não prova: gravação e
 * prazo de expiração no KV, e-mails que saem DEPOIS da resposta (waitUntil), login do admin e logs.
 *
 * Nada sai para a internet: toda requisição externa do Worker cai em `externo`, que guarda os
 * e-mails (Resend) e os eventos do CRM para conferência e recusa o resto. Os segredos são
 * aleatórios, só desta execução. Os testes de cada bloco seguem em ordem, com o mesmo contato.
 */
const WEB = path.resolve(import.meta.dirname, "..");
/** Domínio publicado: o mesmo valor do build (NEXT_PUBLIC_SITE_URL); sem ele, o do espelho. */
const SITE = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://aferi-capital.matheusricobello.workers.dev");
const USINA = "ufv-horizonte-azul";
const DIA = 86_400;
const pessoa = { email: "pessoa.teste@example.com", nome: "Pessoa de Teste", telefone: "+55 11 90000-0000" };

interface Kv {
  list(o: { prefix: string }): Promise<{ keys: { name: string; expiration?: number; metadata?: LeadMeta }[] }>;
  get(k: string, o: { type: "json" }): Promise<LeadRecord | null>;
}
interface Saida {
  url: string;
  cabecalhos: Headers;
  corpo: Record<string, unknown>;
}

const enviados: Saida[] = [];
let statusResend = 200;
const externo = async (url: string, req: Request) => {
  enviados.push({ url: String(url), cabecalhos: new Headers(Object.fromEntries(req.headers)), corpo: JSON.parse((await req.text()) || "{}") as Record<string, unknown> });
  if (String(url).startsWith("https://api.resend.com/")) return Response.json({ id: "teste" }, { status: statusResend });
  if (String(url).startsWith("https://crm.example.com/")) return new Response(null, { status: 204 });
  return new Response("bloqueado no teste", { status: 503 });
};
const fetchReal = globalThis.fetch;

function abrir(segredos: Record<string, string>) {
  const server = createTestHarness({
    root: WEB,
    workers: [
      {
        configPath: "wrangler.jsonc",
        // os vazios neutralizam um .env/.dev.vars da máquina de quem roda
        secrets: { TURNSTILE_SECRET_KEY: "", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", RESEND_API_KEY: "", LEADS_WEBHOOK_URL: "", SESSION_SECRET: randomBytes(32).toString("hex"), ...segredos },
      },
    ],
  });
  beforeAll(async () => {
    if (!fs.existsSync(path.join(WEB, ".open-next/worker.js"))) throw new Error("não há Worker em .open-next/: rode `npm run cf:build` antes.");
    enviados.length = 0;
    statusResend = 200;
    // o workerd repassa cada fetch externo do Worker para o fetch global deste processo
    globalThis.fetch = externo as unknown as typeof fetch;
    await server.listen();
  });
  afterAll(async () => {
    globalThis.fetch = fetchReal;
    await server.close();
  });

  const pedir = (caminho: string, o: { metodo?: string; json?: unknown; corpo?: string; cabecalhos?: Record<string, string>; ip?: string } = {}) =>
    server.fetch(new URL(caminho, SITE).href, {
      method: o.metodo ?? (o.json || o.corpo ? "POST" : "GET"),
      redirect: "manual",
      headers: { origin: SITE.origin, "sec-fetch-site": "same-origin", "cf-connecting-ip": o.ip ?? "198.51.100.1", ...(o.json ? { "content-type": "application/json" } : {}), ...o.cabecalhos },
      body: o.json ? JSON.stringify(o.json) : o.corpo,
    });
  const kv = async () => ((await server.getWorker().getEnv()) as { LEADS: Kv }).LEADS;
  return {
    server,
    pedir,
    enviar: (extra: Record<string, unknown> = {}, ip?: string) => pedir("/api/interesse", { json: { tipo: "interesse", ...pessoa, usina: USINA, cotas: 10, aceite: true, idioma: "pt", origem: "usina", ...extra }, ip }),
    contatos: async () => (await (await kv()).list({ prefix: "lead:" })).keys,
    registro: async (chave: string) => (await kv()).get(chave, { type: "json" }),
    /** login com carteira (SIWE), como o site faz; devolve o cookie da sessão */
    entrar: async (conta: PrivateKeyAccount) => {
      const cookie = (r: { headers: { getSetCookie(): string[] } }, nome: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nome}=`))?.split(";")[0] ?? "";
      const n = await pedir("/api/auth/nonce");
      const { nonce, now } = (await n.json()) as { nonce: string; now: string };
      const emitida = new Date(now);
      const message = createSiweMessage({
        address: conta.address,
        // a do wrangler.jsonc: se o pacote tivesse sido montado para outra rede, o login seria recusado
        chainId: Number(((await server.getWorker().getEnv()) as { NEXT_PUBLIC_CHAIN_ID: string }).NEXT_PUBLIC_CHAIN_ID),
        domain: SITE.host,
        uri: SITE.origin,
        nonce,
        version: "1",
        issuedAt: emitida,
        expirationTime: new Date(emitida.getTime() + 10 * 60_000),
      });
      const r = await pedir("/api/auth/verify", { json: { message, signature: await conta.signMessage({ message }) }, cabecalhos: { cookie: cookie(n, "__Host-ufv_nonce") } });
      expect(r.status, await r.clone().text()).toBe(200);
      return cookie(r, "__Host-ufv_session");
    },
  };
}

/** Os e-mails e o CRM saem depois da resposta: espera chegarem `n` envios que passem no filtro. */
async function aguardar(n: number, filtro: (s: Saida) => boolean): Promise<Saida[]> {
  await expect.poll(() => enviados.filter(filtro).length, { timeout: 15_000 }).toBe(n);
  return enviados.filter(filtro);
}
const paraA = (endereco: string) => (s: Saida) => s.url === "https://api.resend.com/emails" && (s.corpo.to as string[])[0] === endereco;
const doCrm = (evento: string) => (s: Saida) => s.url.startsWith("https://crm.example.com/") && s.corpo.evento === evento;
const agora = () => Math.floor(Date.now() / 1000);
/** Link de um e-mail (texto puro), pelo caminho. */
const link = (s: Saida, caminho: string) => {
  const url = (String(s.corpo.text).match(/https?:\/\/\S+/g) ?? []).map((u) => new URL(u)).find((u) => u.pathname === caminho);
  if (!url) throw new Error(`o e-mail não traz o link ${caminho}`);
  return url;
};

describe("sem e-mail configurado (só o SESSION_SECRET, como na primeira publicação)", () => {
  const w = abrir({});

  test("o contato fica guardado no KV por 90 dias e o visitante recebe o protocolo", async () => {
    const r = await w.enviar();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ protocolo: expect.stringMatching(/^AF-[0-9A-F]{8}$/), confirmar: false });

    const [c, ...outros] = await w.contatos();
    expect(outros).toEqual([]);
    expect(c.name).toMatch(/^lead:[0-9a-f]{32}$/); // o e-mail nunca aparece na chave
    expect(c.metadata).toMatchObject({ e: pessoa.email, s: [USINA], m: 0 });
    expect(Math.abs(c.expiration! - agora() - 90 * DIA)).toBeLessThan(120);
    expect(await w.registro(c.name)).toMatchObject({ ...pessoa, confirmacao: { estado: "pendente", envios: 0 } });
    expect(enviados).toEqual([]);
  });

  test("a verificação usada depois de publicar enxerga a base", async () => {
    const r = await w.pedir("/api/interesse/saude");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: "ok", base: "kv" });
  });
});

describe("com e-mail, CRM e painel ligados", () => {
  const admin = privateKeyToAccount(generatePrivateKey());
  const w = abrir({
    RESEND_API_KEY: "re_chave_de_teste",
    LEADS_FROM_EMAIL: "Aferi Capital <avisos@example.com>",
    LEADS_TEAM_EMAIL: "equipe@example.com",
    LEADS_WEBHOOK_URL: "https://crm.example.com/leads",
    LEADS_WEBHOOK_TOKEN: "token-do-crm",
    ADMIN_WALLETS: admin.address,
  });
  let confirmacao: Saida;

  test("um envio grava o contato, pede a confirmação e avisa a equipe e o CRM", async () => {
    const r = await w.enviar({ utm_source: "newsletter", utm_medium: "email", utm_campaign: "verao-2027" });
    expect(r.status).toBe(200);
    const { protocolo, confirmar } = (await r.json()) as { protocolo: string; confirmar: boolean };
    expect(confirmar).toBe(true);

    [confirmacao] = await aguardar(1, paraA(pessoa.email));
    expect(confirmacao.corpo).toMatchObject({ from: "Aferi Capital <avisos@example.com>", subject: "Confirme seu e-mail · Aferi Capital" });
    expect(confirmacao.corpo.text).toContain(protocolo);
    expect(confirmacao.cabecalhos.get("authorization")).toBe("Bearer re_chave_de_teste");
    // descadastro com um clique, exigido por Gmail e Yahoo
    expect(confirmacao.corpo.headers).toMatchObject({ "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });

    const [equipe] = await aguardar(1, paraA("equipe@example.com"));
    expect(equipe.corpo).toMatchObject({ reply_to: [pessoa.email], subject: `Novo contato (Interesse) · ${protocolo}` });
    const [crm] = await aguardar(1, doCrm("lead_novo"));
    expect(crm.corpo).toMatchObject({ protocolo, novo: true, atribuicao: { utm_source: "newsletter", utm_medium: "email", utm_campaign: "verao-2027" } });
    expect(crm.cabecalhos.get("authorization")).toBe("Bearer token-do-crm");

    const [c] = await w.contatos();
    expect(c.metadata).toMatchObject({ e: pessoa.email, us: "newsletter", uc: "verao-2027", m: 1 });
  });

  test("os links dos e-mails apontam para o endereço publicado", () => {
    // sem a variável no build os links levariam a localhost: no workflow ela existe nas duas etapas
    const origem = process.env.NEXT_PUBLIC_SITE_URL ? SITE.origin : "http://localhost:3000";
    expect(link(confirmacao, "/api/interesse/confirmar").origin).toBe(origem);
    expect(link(confirmacao, "/api/interesse/sair").origin).toBe(origem);
  });

  test("o mesmo e-mail de novo (em maiúsculas) atualiza o contato, sem duplicar", async () => {
    expect((await w.enviar({ email: pessoa.email.toUpperCase(), cotas: 25 })).status).toBe(200);
    const lista = await w.contatos();
    expect(lista).toHaveLength(1);
    expect(lista[0].metadata).toMatchObject({ k: 2, q: 25, us: "newsletter" }); // a origem do primeiro toque continua
  });

  test("o link do e-mail confirma o endereço e guarda o contato por 2 anos", async () => {
    const { pathname, search } = link(confirmacao, "/api/interesse/confirmar");
    const r = await w.pedir(pathname + search);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/interesse/confirmacao?s=ok&l=pt");
    const pagina = await w.pedir("/interesse/confirmacao?s=ok&l=pt");
    expect(pagina.status).toBe(200);
    expect(await pagina.text()).toContain("E-mail confirmado");

    const [c] = await w.contatos();
    expect(c.metadata?.c).toBeGreaterThan(0);
    expect(Math.abs(c.expiration! - agora() - 730 * DIA)).toBeLessThan(120);
    const [crm] = await aguardar(1, doCrm("lead_confirmado"));
    expect(Object.keys(crm.corpo).sort()).toEqual(["confirmadoEm", "evento", "id"]); // sem dado pessoal
  });

  test("só a carteira de administração vê e exporta os contatos", async () => {
    expect((await w.pedir("/api/admin/leads.csv")).status).toBe(401);
    const estranho = await w.entrar(privateKeyToAccount(generatePrivateKey()));
    expect((await w.pedir("/api/admin/leads.csv", { cabecalhos: { cookie: estranho } })).status).toBe(403);
    expect(await (await w.pedir("/admin/leads", { cabecalhos: { cookie: estranho } })).text()).not.toContain(pessoa.email);

    const cookie = await w.entrar(admin);
    const painel = await (await w.pedir("/admin/leads", { cabecalhos: { cookie } })).text();
    for (const texto of [pessoa.email, "Base: Cloudflare KV", "E-mail: ligado (Resend)", "newsletter"]) expect(painel).toContain(texto);
    const csv = await w.pedir("/api/admin/leads.csv?fonte=newsletter", { cabecalhos: { cookie } });
    expect(csv.status).toBe(200);
    expect(await csv.text()).toContain(pessoa.email);
  });

  test("abrir o link de exclusão não apaga nada; o descadastro com um clique apaga tudo", async () => {
    const { pathname, search, searchParams } = link(confirmacao, "/api/interesse/sair");
    const r = await w.pedir(pathname + search);
    expect(r.status).toBe(303);
    // o token vai no fragmento, que não chega ao servidor nem ao Referer
    expect(r.headers.get("location")).toBe(`/interesse/sair?l=pt#t=${encodeURIComponent(searchParams.get("t")!)}`);
    expect(await w.contatos()).toHaveLength(1);

    // como o Gmail faz: POST de fora do site, sem Origin
    const clique = await w.server.fetch(new URL(pathname + search, SITE).href, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": "198.51.100.2" },
      body: "List-Unsubscribe=One-Click",
    });
    expect(clique.status).toBe(200);
    expect(await w.contatos()).toEqual([]);
    await aguardar(1, doCrm("lead_excluido"));

    // o link de confirmação antigo não traz o cadastro de volta
    const { pathname: p, search: s } = link(confirmacao, "/api/interesse/confirmar");
    expect((await w.pedir(p + s)).headers.get("location")).toMatch(/s=(erro|removido)/);
    expect(await w.contatos()).toEqual([]);
  });

  test("com o provedor de e-mail fora do ar, o contato não se perde", async () => {
    statusResend = 500;
    const r = await w.enviar({ email: "outra.pessoa@example.com" }, "198.51.100.3");
    expect(r.status).toBe(200);
    // volta para "pendente": aparece no painel como confirmação por enviar
    await expect.poll(async () => (await w.contatos())[0]?.metadata?.m, { timeout: 15_000 }).toBe(0);
    statusResend = 200;
  });

  test("outro site não envia o formulário, e a sexta tentativa no mesmo minuto é barrada", async () => {
    const antes = (await w.contatos()).length;
    const deFora = await w.pedir("/api/interesse", { json: { ...pessoa, aceite: true }, cabecalhos: { origin: "https://site-falso.example", "sec-fetch-site": "cross-site" }, ip: "198.51.100.4" });
    expect(deFora.status).toBe(403);
    const respostas: [number, unknown][] = [];
    for (let i = 0; i < 6; i++) {
      const r = await w.enviar({ email: "robo@example.com" }, "198.51.100.5");
      respostas.push([r.status, ((await r.json()) as { confirmar?: boolean }).confirmar]);
    }
    expect(respostas.map(([status]) => status)).toEqual([200, 200, 200, 200, 200, 429]);
    // no máximo 3 e-mails por dia ao mesmo endereço: quem digita o e-mail de outra pessoa não vira spammer
    expect(respostas.map(([, confirmar]) => confirmar)).toEqual([true, true, true, false, false, undefined]);
    expect(await w.contatos()).toHaveLength(antes + 1);
  });

  test("os logs do Worker não levam nome, e-mail, telefone nem token", () => {
    const logs = w.server.getLogs().map((l) => l.message).join("\n");
    expect(logs).toContain('"sec":"mail_failed"'); // a falha do teste acima foi registrada: a captura funciona
    const token = link(confirmacao, "/api/interesse/sair").searchParams.get("t")!;
    for (const dado of ["@example.com", pessoa.nome, pessoa.telefone, "90000", token, "198.51.100"]) expect(logs).not.toContain(dado);
  });
});
