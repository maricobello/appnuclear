import { execFile, execFileSync } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * O despertador da regressão e da publicação (scripts/monitor/agenda.sh, chamado a cada volta do monitor):
 * roda o script DE VERDADE contra uma API do GitHub falsa. Nada sai para a rede.
 *
 * Precisa de bash, curl e jq (presentes nos runners do GitHub); sem eles o bloco é pulado localmente e
 * FALHA na CI (CI=true).
 */
const SCRIPT = path.resolve(__dirname, "../scripts/monitor/agenda.sh");
const RAMO = "ramo-publicado";
const ferramentas = ["bash", "curl", "jq"].every((bin) => {
  try {
    execFileSync("sh", ["-c", `command -v ${bin}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
});

type Execucao = { event: string; head_branch: string; conclusion: string | null; created_at: string };
type Arquivo = "regressao.yml" | "cloudflare.yml";
const gh = { execucoes: {} as Record<Arquivo, Execucao[]>, disparos: [] as { arquivo: string; ref: string; inputs?: Record<string, string> }[], negar: false };

// quarta-feira, 12h UTC
const QUARTA = Date.UTC(2026, 11, 30, 12);
const DOMINGO = Date.UTC(2026, 11, 27, 12);
let agora = QUARTA;
const ha = (horas: number, extra: Partial<Execucao> = {}): Execucao => ({ event: "schedule", head_branch: "main", conclusion: "success", created_at: new Date(agora - horas * 3_600_000).toISOString().replace(/\.\d+Z$/, "Z"), ...extra });

const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const json = (status: number, v?: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(v === undefined ? undefined : JSON.stringify(v));
    };
    const [, arquivo, acao] = /^\/repos\/o\/r\/actions\/workflows\/([a-z]+\.yml)\/(runs|dispatches)/.exec(req.url ?? "") ?? [];
    if (req.headers.authorization !== "Bearer token-de-teste") return json(401, { message: "Bad credentials" });
    if (req.method === "GET" && acao === "runs") return json(200, { workflow_runs: gh.execucoes[arquivo as Arquivo] });
    if (req.method === "POST" && acao === "dispatches") {
      if (gh.negar) return json(403, { message: "Resource not accessible by integration" });
      gh.disparos.push({ arquivo, ...JSON.parse(raw) });
      return json(204);
    }
    json(404, { message: "Not Found" });
  });
});
let API = "";

function agenda(env: Record<string, string> = {}): Promise<{ codigo: number; saida: string }> {
  return new Promise((ok) => {
    execFile(
      "bash",
      [SCRIPT],
      { env: { NODE_ENV: "test", PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: os.tmpdir(), GITHUB_REPOSITORY: "o/r", GITHUB_API_URL: API, GH_TOKEN: "token-de-teste", AGENDA_RAMO: RAMO, AGENDA_AGORA: String(agora / 1000), ...env }, timeout: 30_000 },
      (err, stdout, stderr) => ok({ codigo: err ? Number((err as { code?: number }).code ?? 1) : 0, saida: `${stdout}\n${stderr}` }),
    );
  });
}

describe.skipIf(!ferramentas && !process.env.CI)("agendamentos em dia (agenda.sh)", () => {
  beforeAll(async () => {
    await new Promise<void>((ok) => api.listen(0, "127.0.0.1", ok));
    API = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((ok) => api.close(ok)));
  beforeEach(() => {
    agora = QUARTA;
    gh.execucoes = { "regressao.yml": [ha(6)], "cloudflare.yml": [ha(50)] };
    gh.disparos = [];
    gh.negar = false;
  });

  it("tudo em dia: não dispara nada", async () => {
    const r = await agenda();
    expect(r.codigo, r.saida).toBe(0);
    expect(gh.disparos).toEqual([]);
  });

  it("o GitHub pulou a regressão do dia: dispara uma, no branch publicado", async () => {
    gh.execucoes["regressao.yml"] = [ha(30)];
    const r = await agenda();
    expect(r.codigo, r.saida).toBe(0);
    expect(gh.disparos).toEqual([{ arquivo: "regressao.yml", ref: RAMO, inputs: { completa: "false" } }]);
  });

  it("nunca rodou: dispara; no domingo, a completa", async () => {
    agora = DOMINGO;
    gh.execucoes = { "regressao.yml": [], "cloudflare.yml": [ha(50)] };
    await agenda();
    expect(gh.disparos).toEqual([{ arquivo: "regressao.yml", ref: RAMO, inputs: { completa: "true" } }]);
  });

  it("uma semana sem publicar: dispara a publicação; push no branch publicado conta como publicação", async () => {
    gh.execucoes["cloudflare.yml"] = [ha(172)];
    await agenda();
    expect(gh.disparos).toEqual([{ arquivo: "cloudflare.yml", ref: RAMO, inputs: { modo: "producao" } }]);

    gh.disparos = [];
    gh.execucoes["cloudflare.yml"] = [ha(40, { event: "push", head_branch: RAMO }), ha(172)];
    await agenda();
    expect(gh.disparos).toEqual([]);
  });

  it("execução de outro branch ou cancelada não conta", async () => {
    gh.execucoes["regressao.yml"] = [ha(1, { event: "workflow_dispatch", head_branch: "outro" }), ha(2, { conclusion: "cancelled" }), ha(30)];
    await agenda();
    expect(gh.disparos.map((d) => d.arquivo)).toEqual(["regressao.yml"]);
  });

  it("não insiste: com uma em andamento, ou que falhou há pouco, espera", async () => {
    gh.execucoes = { "regressao.yml": [ha(0.2, { conclusion: null }), ha(30)], "cloudflare.yml": [ha(5, { conclusion: "failure" }), ha(200)] };
    await agenda();
    expect(gh.disparos).toEqual([]);

    // a publicação que falhou é tentada de novo no dia seguinte
    gh.execucoes["cloudflare.yml"] = [ha(21, { conclusion: "failure" }), ha(200)];
    await agenda();
    expect(gh.disparos.map((d) => d.arquivo)).toEqual(["cloudflare.yml"]);
  });

  it("dry-run só mostra; sem permissão, termina em erro e diz qual não saiu", async () => {
    gh.execucoes["regressao.yml"] = [ha(30)];
    const seco = await agenda({ MONITOR_DRY_RUN: "1" });
    expect(seco.codigo, seco.saida).toBe(0);
    expect(seco.saida).toMatch(/dry-run/);
    expect(gh.disparos).toEqual([]);

    gh.negar = true;
    const r = await agenda();
    expect(r.codigo).toBe(1);
    expect(r.saida).toMatch(/regressao\.yml.*403/);
  });
});
