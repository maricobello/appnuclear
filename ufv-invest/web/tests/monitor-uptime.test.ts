import { execFile, execFileSync } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Monitor de disponibilidade (scripts/monitor/uptime.sh, workflow .github/workflows/monitor.yml):
 * roda o script DE VERDADE contra um site falso e uma API do GitHub falsa (servidores HTTP locais
 * nesta máquina). Nada sai para a rede e o GitHub real nunca é chamado.
 *
 * Precisa de bash, curl e jq (presentes nos runners do GitHub); sem eles o bloco é pulado
 * localmente e FALHA na CI (CI=true), como o teste de drift de ABI.
 */
const SCRIPT = path.resolve(__dirname, "../scripts/monitor/uptime.sh");
const tem = (bin: string) => {
  try {
    execFileSync("sh", ["-c", `command -v ${bin}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const ferramentas = ["bash", "curl", "jq"].every(tem);
const exigido = Boolean(process.env.CI);

type Rota = { status: number; type: string; body: string };
type Issue = { number: number; title: string; body: string; state: "open" | "closed"; state_reason?: string; created_at: string; comments: string[] };

const OK_HTML: Rota = { status: 200, type: "text/html; charset=utf-8", body: "<main><h1>ok</h1></main>" };
const SAUDE_OK: Rota = { status: 200, type: "application/json", body: JSON.stringify({ status: "ok", problems: [] }) };
/** /saude da rede de teste, com o robô rodado há tantos segundos */
const redeComRobo = (segundos: number, ok = true): Rota => ({ status: 200, type: "application/json", body: JSON.stringify({ ok: true, agora: 1_800_000_000, robo: { inicio: 1_800_000_000 - segundos, ok, tarefas: [] } }) });

const site = { rotas: new Map<string, Rota>(), acessos: new Map<string, number>() };
const gh = { issues: [] as Issue[], deTerceiros: [] as Issue[], escritas: [] as string[], autorizacoes: [] as string[], negarEscrita: false, proximo: 100 };

function siteServer() {
  return http.createServer((req, res) => {
    const p = (req.url ?? "/").split("?")[0];
    site.acessos.set(p, (site.acessos.get(p) ?? 0) + 1);
    const r = site.rotas.get(p) ?? (p === "/rede/saude" ? redeComRobo(120) : p.endsWith("/saude") ? SAUDE_OK : OK_HTML);
    res.writeHead(r.status, { "Content-Type": r.type });
    res.end(r.body);
  });
}

/** O mínimo da API REST de issues do GitHub que o monitor usa, com estado em memória. */
function githubServer() {
  return http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      gh.autorizacoes.push(String(req.headers.authorization ?? ""));
      const url = new URL(req.url ?? "/", "http://x");
      const json = (status: number, v: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(v));
      };
      if (req.method !== "GET") {
        gh.escritas.push(`${req.method} ${url.pathname}`);
        if (gh.negarEscrita) return json(403, { message: "Resource not accessible by integration" });
      }
      const body = raw ? JSON.parse(raw) : {};
      if (req.method === "GET" && url.pathname === "/repos/o/r/issues") {
        const abertas = gh.issues.filter((i) => i.state === "open").map((i) => ({ ...i, comments: i.comments.length, user: { login: "github-actions[bot]" } }));
        const deTerceiros = gh.deTerceiros.map((i) => ({ ...i, comments: i.comments.length, user: { login: "estranho" } }));
        // distrações: um PR e um issue comum com o mesmo texto não podem ser confundidos com o do monitor
        return json(200, [
          { number: 7, title: "PR qualquer", body: "<!-- monitor-uptime -->", state: "open", pull_request: { url: "x" } },
          { number: 8, title: "Monitor: site fora do ar (outro)", body: "sem a marca", state: "open" },
          ...deTerceiros,
          ...abertas,
        ]);
      }
      if (req.method === "POST" && url.pathname === "/repos/o/r/issues") {
        const i: Issue = { number: gh.proximo++, title: body.title, body: body.body, state: "open", created_at: new Date(Date.now() - 65 * 60_000).toISOString(), comments: [] };
        gh.issues.push(i);
        return json(201, { number: i.number });
      }
      const m = /^\/repos\/o\/r\/issues\/(\d+)(\/comments)?$/.exec(url.pathname);
      const issue = m && [...gh.deTerceiros, ...gh.issues].find((i) => i.number === Number(m[1]));
      if (issue && req.method === "POST" && m?.[2]) {
        issue.comments.push(body.body);
        return json(201, { id: 1 });
      }
      if (issue && req.method === "PATCH") {
        Object.assign(issue, body);
        return json(200, { number: issue.number });
      }
      json(404, { message: "Not Found" });
    });
  });
}

let siteSrv: http.Server;
let apiSrv: http.Server;
let SITE = "";
let API = "";

function monitor(env: Record<string, string> = {}): Promise<{ codigo: number; saida: string }> {
  return new Promise((ok) => {
    execFile(
      "bash",
      [SCRIPT],
      {
        // ambiente mínimo: sem GITHUB_STEP_SUMMARY/GITHUB_ACTIONS da CI real nem proxy
        env: {
          NODE_ENV: "test",
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          HOME: os.tmpdir(),
          TMPDIR: os.tmpdir(),
          MONITOR_ESPELHO: SITE,
          MONITOR_VERCEL: `${SITE}/vercel`,
          MONITOR_REDE: `${SITE}/rede`,
          MONITOR_TENTATIVAS: "2",
          MONITOR_ESPERA: "0",
          MONITOR_TIMEOUT: "5",
          CF_WORKERS_PLANO: "paid", // todas as rotas; o padrão do script (free) tem teste próprio
          GITHUB_REPOSITORY: "o/r",
          GITHUB_API_URL: API,
          GITHUB_SERVER_URL: "https://github.example",
          GITHUB_RUN_ID: "42",
          GH_TOKEN: "token-de-teste",
          ...env,
        },
        timeout: 60_000,
      },
      (err, stdout, stderr) => ok({ codigo: err ? Number((err as { code?: number }).code ?? 1) : 0, saida: `${stdout}\n${stderr}` }),
    );
  });
}

const aberto = () => gh.issues.filter((i) => i.state === "open");

describe("monitor de disponibilidade (uptime.sh)", () => {
  it.runIf(exigido && !ferramentas)("bash, curl e jq instalados (exigido na CI)", () => {
    expect(ferramentas, "instale bash, curl e jq").toBe(true);
  });

  describe.runIf(ferramentas)("contra servidores falsos", () => {
    beforeAll(async () => {
      siteSrv = siteServer().listen(0, "127.0.0.1");
      apiSrv = githubServer().listen(0, "127.0.0.1");
      await Promise.all([siteSrv, apiSrv].map((s) => new Promise((r) => s.once("listening", r))));
      SITE = `http://127.0.0.1:${(siteSrv.address() as AddressInfo).port}`;
      API = `http://127.0.0.1:${(apiSrv.address() as AddressInfo).port}`;
    });
    afterAll(() => {
      siteSrv?.close();
      apiSrv?.close();
    });
    beforeEach(() => {
      site.rotas.clear();
      site.acessos.clear();
      gh.deTerceiros = [];
      gh.escritas = [];
      gh.autorizacoes = [];
      gh.negarEscrita = false;
    });

    it("tudo ok e nenhum issue aberto: só lê, não escreve nada no GitHub", async () => {
      gh.issues = [];
      const r = await monitor();
      expect(r.codigo, r.saida).toBe(0);
      expect(r.saida).toContain("monitor: tudo ok");
      expect(gh.escritas).toEqual([]);
      expect(gh.autorizacoes).toContain("Bearer token-de-teste");
      for (const p of ["/", "/usinas", "/simulador", "/usinas/ufv-horizonte-azul", "/api/interesse/saude", "/api/saude", "/rede/saude", "/vercel/", "/vercel/api/saude"])
        expect(site.acessos.get(p), p).toBe(1);
    });

    it("falha numa página: abre UM issue com a rota e o código; 5xx é repetido", async () => {
      gh.issues = [];
      site.rotas.set("/usinas", { status: 500, type: "text/html", body: "erro" });
      const r = await monitor();
      expect(r.codigo, r.saida).toBe(0);
      expect(gh.escritas).toEqual(["POST /repos/o/r/issues"]);
      const [i] = aberto();
      expect(i.title).toBe("Monitor: site fora do ar");
      expect(i.body).toContain("<!-- monitor-uptime -->");
      expect(i.body).toMatch(/\| \*\*FALHA\*\* \| `\/usinas` \| 500 \|/);
      expect(i.body).toContain("falhas-seguidas: 1");
      expect(i.body).toContain("https://github.example/o/r/actions/runs/42");
      expect(site.acessos.get("/usinas"), "nova tentativa em 5xx").toBe(2);
    });

    it("mesma falha de novo: não duplica nem comenta, só atualiza o corpo", async () => {
      site.rotas.set("/usinas", { status: 502, type: "text/html", body: "erro" });
      const r = await monitor();
      expect(r.codigo, r.saida).toBe(0);
      expect(aberto()).toHaveLength(1);
      expect(gh.escritas).toEqual([`PATCH /repos/o/r/issues/${aberto()[0].number}`]);
      expect(aberto()[0].comments).toHaveLength(0);
      expect(aberto()[0].body).toContain("falhas-seguidas: 2");
      expect(aberto()[0].body).toMatch(/`\/usinas` \| 502 \|/);
    });

    it("o conjunto de rotas com falha mudou: comenta no issue aberto; 4xx não é repetido", async () => {
      site.rotas.set("/usinas", { status: 502, type: "text/html", body: "erro" });
      site.rotas.set("/simulador", { status: 404, type: "text/html", body: "não achei" });
      const r = await monitor();
      expect(r.codigo, r.saida).toBe(0);
      const [i] = aberto();
      expect(gh.escritas).toEqual([`POST /repos/o/r/issues/${i.number}/comments`, `PATCH /repos/o/r/issues/${i.number}`]);
      expect(i.comments.at(-1)).toContain("As rotas com falha mudaram");
      expect(i.comments.at(-1)).toMatch(/`\/simulador` \| 404 \|/);
      expect(i.body).toContain("falhas-seguidas: 3");
      expect(site.acessos.get("/simulador"), "sem nova tentativa em 4xx").toBe(1);
    });

    it("recuperação: comenta com a duração e fecha o issue", async () => {
      const r = await monitor();
      expect(r.codigo, r.saida).toBe(0);
      expect(aberto()).toHaveLength(0);
      const i = gh.issues.at(-1)!;
      expect(i.state).toBe("closed");
      expect(i.state_reason).toBe("completed");
      expect(i.comments.at(-1)).toMatch(/^Site de volta: todas as rotas do espelho responderam/);
      expect(i.comments.at(-1)).toMatch(/cerca de 6\d min/);
      expect(r.saida).toContain(`issue #${i.number} comentado e fechado`);
    });

    it("issue de terceiro com a marca copiada: não é adotado, comentado nem fechado", async () => {
      // repositório público: qualquer pessoa abre um issue com qualquer texto no corpo
      const plantado: Issue = {
        number: 9,
        title: "Monitor: site fora do ar",
        body: "<!-- monitor-uptime -->\n<!-- assinatura: / -->\n<!-- primeira-falha: TEXTO PLANTADO -->",
        state: "open",
        created_at: new Date().toISOString(),
        comments: [],
      };
      gh.issues = [];
      gh.deTerceiros = [plantado];
      const noAr = await monitor();
      expect(noAr.codigo, noAr.saida).toBe(0);
      expect(gh.escritas, "site no ar: nada a fechar").toEqual([]);

      site.rotas.set("/usinas", { status: 500, type: "text/html", body: "erro" });
      const fora = await monitor();
      expect(fora.codigo, fora.saida).toBe(0);
      expect(gh.escritas, "site fora: abre o próprio issue").toEqual(["POST /repos/o/r/issues"]);
      expect(aberto()[0].body).not.toContain("TEXTO PLANTADO");
      gh.issues = [];
    });

    it("rota pesada: no plano free nem é pedida (estourar a CPU derruba páginas de visitantes); no paid é, e 1102 é falha", async () => {
      gh.issues = [];
      site.rotas.set("/api/saude", { status: 503, type: "text/plain", body: "error code: 1102" });
      const free = await monitor({ CF_WORKERS_PLANO: "" }); // sem a variável, vale o plano free
      expect(free.codigo, free.saida).toBe(0);
      expect(gh.escritas).toEqual([]);
      expect(site.acessos.get("/api/saude")).toBeUndefined();
      expect(site.acessos.get("/api/interesse/saude"), "a da captação é leve: vale em qualquer plano").toBe(1);
      expect(free.saida).toMatch(/\| não pedida \| `\/api\/saude` \| - \|.*Workers Free/);

      const paid = await monitor({ CF_WORKERS_PLANO: "paid" });
      expect(paid.codigo, paid.saida).toBe(0);
      expect(aberto()).toHaveLength(1);
      expect(aberto()[0].body).toContain("error code: 1102");
      gh.issues = [];
    });

    it("1102 numa página comum: abre o issue e diz a causa (o plano) e o que fazer", async () => {
      gh.issues = [];
      site.rotas.set("/usinas", { status: 503, type: "text/plain", body: "error code: 1102" });
      const r = await monitor({ CF_WORKERS_PLANO: "free" });
      expect(r.codigo, r.saida).toBe(0);
      expect(aberto()).toHaveLength(1);
      expect(aberto()[0].body).toMatch(/\| \*\*FALHA\*\* \| `\/usinas` \| 503 \|.*error code: 1102 \(limite de CPU do Workers Free: ative o Workers Paid\)/);
      // com o plano pago a causa é outra: não manda contratar o que já está contratado
      gh.issues = [];
      const paid = await monitor({ CF_WORKERS_PLANO: "paid" });
      expect(paid.codigo, paid.saida).toBe(0);
      expect(aberto()[0].body).toContain("error code: 1102");
      expect(aberto()[0].body).not.toContain("ative o Workers Paid");
      gh.issues = [];
    });

    it("/api/saude com status down (RPCs fora) é resposta válida: aviso, sem issue", async () => {
      gh.issues = [];
      site.rotas.set("/api/saude", { status: 503, type: "application/json", body: JSON.stringify({ status: "down", problems: ["RPC fora"] }) });
      const r = await monitor();
      expect(r.codigo, r.saida).toBe(0);
      expect(gh.escritas).toEqual([]);
      expect(r.saida).toContain("status: down");
      expect(r.saida).toContain("integração com a BNB Chain");
    });

    it("base de contatos fora do ar: abre o issue dizendo que os contatos podem estar se perdendo", async () => {
      gh.issues = [];
      site.rotas.set("/api/interesse/saude", { status: 503, type: "application/json", body: JSON.stringify({ status: "down", base: "kv" }) });
      const fora = await monitor({ CF_WORKERS_PLANO: "free" });
      expect(fora.codigo, fora.saida).toBe(0);
      expect(aberto()).toHaveLength(1);
      expect(aberto()[0].body).toMatch(/\| \*\*FALHA\*\* \| `\/api\/interesse\/saude` \| 503 \|.*captação: os contatos de investidores podem estar se perdendo/);

      // sem a base, mas com cópia no CRM: nada se perde, então é só aviso
      gh.issues = [];
      gh.escritas = [];
      site.rotas.set("/api/interesse/saude", { status: 200, type: "application/json", body: JSON.stringify({ status: "degraded", base: "memory" }) });
      const soCrm = await monitor({ CF_WORKERS_PLANO: "free" });
      expect(soCrm.codigo, soCrm.saida).toBe(0);
      expect(gh.escritas).toEqual([]);
      expect(soCrm.saida).toContain("[warning] captação sem base própria");
    });

    it("rede de teste fora do ar ou com o robô parado: abre o issue com o endereço dela", async () => {
      gh.issues = [];
      site.rotas.set("/rede/saude", { status: 503, type: "application/json", body: JSON.stringify({ ok: false }) });
      const fora = await monitor();
      expect(fora.codigo, fora.saida).toBe(0);
      expect(aberto()).toHaveLength(1);
      expect(aberto()[0].body).toContain(`| **FALHA** | \`${SITE}/rede/saude\` | 503 |`);
      expect(fora.saida).toContain(`[error] fora do ar: ${SITE}/rede/saude → 503`);

      // ela responde, mas nada anda: compras sem entrega, usinas sem pagar
      gh.issues = [];
      site.rotas.set("/rede/saude", redeComRobo(3 * 3600 + 60));
      const parada = await monitor();
      expect(parada.codigo, parada.saida).toBe(0);
      expect(aberto()[0].body).toMatch(/\| \*\*FALHA\*\* \| `[^`]+\/rede\/saude` \| 200 \|.*o robô da rede de teste está parado há 3 h/);
      gh.issues = [];
    });

    it("robô com uma tarefa falhando é aviso, sem issue; sem endereço, a rede não é verificada", async () => {
      gh.issues = [];
      site.rotas.set("/rede/saude", redeComRobo(60, false));
      const aviso = await monitor();
      expect(aviso.codigo, aviso.saida).toBe(0);
      expect(gh.escritas).toEqual([]);
      expect(aviso.saida).toContain("[warning] rede de teste");
      site.acessos.clear();
      const sem = await monitor({ MONITOR_REDE: "" });
      expect(sem.codigo, sem.saida).toBe(0);
      expect(site.acessos.get("/rede/saude")).toBeUndefined();
    });

    it("Vercel fora do ar é só informativo: não abre issue", async () => {
      gh.issues = [];
      site.rotas.set("/vercel/", { status: 500, type: "text/html", body: "erro" });
      const r = await monitor();
      expect(r.codigo, r.saida).toBe(0);
      expect(gh.escritas).toEqual([]);
      expect(r.saida).toMatch(/Vercel \(informativo\)/);
    });

    it("dry-run: mostra o que faria e não escreve no GitHub", async () => {
      gh.issues = [];
      site.rotas.set("/", { status: 503, type: "text/html", body: "fora" });
      const r = await monitor({ MONITOR_DRY_RUN: "1" });
      expect(r.codigo, r.saida).toBe(0);
      expect(gh.escritas).toEqual([]);
      expect(r.saida).toContain("[dry-run] POST /repos/o/r/issues");
      expect(r.saida).toContain('"title": "Monitor: site fora do ar"');
    });

    it("sem permissão para escrever no GitHub: termina com código 1", async () => {
      gh.issues = [];
      gh.negarEscrita = true;
      site.rotas.set("/", { status: 503, type: "text/html", body: "fora" });
      const r = await monitor();
      expect(r.codigo).toBe(1);
      expect(r.saida).toContain("monitor sem acesso ao GitHub");
    });

    it("MONITOR_FALHAR_SE_FORA=1: código 2 quando o site está fora", async () => {
      gh.issues = [];
      site.rotas.set("/", { status: 503, type: "text/html", body: "fora" });
      const r = await monitor({ MONITOR_FALHAR_SE_FORA: "1", MONITOR_DRY_RUN: "1" });
      expect(r.codigo, r.saida).toBe(2);
    });
  });
});
