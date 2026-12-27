import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Conferência do site logo depois de publicar (scripts/cloudflare/conferir-no-ar.sh, chamada pelo
 * cloudflare.yml): roda o script DE VERDADE contra um site falso nesta máquina. Precisa de bash, curl e jq;
 * sem eles o bloco é pulado no computador e FALHA na CI.
 */
const SCRIPT = path.resolve(__dirname, "../scripts/cloudflare/conferir-no-ar.sh");
const tem = (bin: string) => {
  try {
    execFileSync("sh", ["-c", `command -v ${bin}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const ferramentas = ["bash", "curl", "jq"].every(tem);

type Rota = { status?: number; type?: string; body?: string; headers?: Record<string, string> };
const HASH = "ab12".repeat(16);
const OUTRO = "cd34".repeat(16);
const SEGURANCA = { "Content-Security-Policy": "default-src 'self'", "Strict-Transport-Security": "max-age=63072000", "X-Frame-Options": "DENY" };
const USINA = "ufv-horizonte-azul";
const CPU: Rota = { status: 503, type: "text/plain", body: "error code: 1102" };
const bom = (): Record<string, Rota> => ({
  "/": { headers: SEGURANCA },
  "/usinas": {},
  "/simulador": {},
  "/torneira": {},
  "/token": { body: "<h1>Demonstração fechada</h1>" },
  "/api/interesse/saude": { type: "application/json", body: '{"base":"kv"}' },
  "/api/saude": { type: "application/json", body: '{"status":"ok"}' },
  "/report-fonts/Geist-Regular.ttf": { type: "font/ttf" },
  "/analises/dados.json": { type: "application/json", body: '{"versao":"nova"}' },
  [`/api/usinas/${USINA}/relatorio`]: { type: "application/pdf", headers: { "X-Data-Hash": HASH } },
  [`/api/usinas/${USINA}/analise`]: { type: "application/json", body: JSON.stringify({ dataHash: HASH }) },
  [`/usinas/${USINA}`]: { body: `<code>${HASH}</code>` },
});

let rotas = bom();
let base = "";
const pacote = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "conferir-")), "dados.json");
const servidor = http.createServer((req, res) => {
  const r = rotas[(req.url ?? "/").split("?")[0]];
  res.writeHead(r ? (r.status ?? 200) : 404, { "Content-Type": r?.type ?? "text/html; charset=utf-8", ...r?.headers });
  res.end(r?.body ?? "ok");
});

const conferir = (env: Record<string, string> = {}) =>
  new Promise<{ codigo: number; saida: string }>((resolve) =>
    execFile("bash", [SCRIPT, base], { env: { ...process.env, ANALISE_DO_PACOTE: pacote, PAUSA: "0.01", ...env } }, (erro, stdout, stderr) =>
      resolve({ codigo: erro ? Number(erro.code) : 0, saida: stdout + stderr }),
    ),
  );

(ferramentas || process.env.CI ? describe : describe.skip)("conferência do site no ar (conferir-no-ar.sh)", () => {
  beforeAll(async () => {
    fs.writeFileSync(pacote, '{"versao":"nova"}');
    await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    servidor.close();
    fs.rmSync(path.dirname(pacote), { recursive: true, force: true });
  });
  beforeEach(() => {
    rotas = bom();
  });

  it("site em ordem: aprova sem nenhum erro", async () => {
    const { codigo, saida } = await conferir();
    expect(saida).not.toContain("::error");
    expect(saida).toContain(`mesmo SHA-256 (${HASH.slice(0, 12)}…)`);
    expect(codigo).toBe(0);
  });

  it("versão anterior ainda no ar: reprova", async () => {
    rotas["/analises/dados.json"].body = '{"versao":"velha"}';
    const { codigo, saida } = await conferir();
    expect(saida).toContain("o site ainda responde com a versão anterior");
    expect(codigo).toBe(1);
  });

  it.each([
    ["página que sumiu", { "/simulador": { status: 404 } }, "/simulador → 404"],
    ["página do token aberta para qualquer um", { "/token": { body: "<h1>Um token</h1>" } }, "/token abriu para quem não tem o link de acesso"],
    ["contatos sem base de dados", { "/api/interesse/saude": { type: "application/json", body: '{"base":"memoria"}' } }, "não guarda os contatos"],
    ["PDF com código diferente do da página", { [`/api/usinas/${USINA}/relatorio`]: { type: "application/pdf", headers: { "X-Data-Hash": OUTRO } } }, `do PDF (${OUTRO.slice(0, 12)}) não é o mesmo`],
    ["cabeçalho de segurança faltando", { "/": { headers: { ...SEGURANCA, "X-Frame-Options": "" } } }, "::error title=cabeçalho ausente::x-frame-options"],
  ] as [string, Record<string, Rota>, string][])("%s: reprova e diz o que foi", async (_, trocas, motivo) => {
    rotas = { ...rotas, ...trocas };
    if (trocas["/"]) delete rotas["/"].headers!["X-Frame-Options"];
    const { codigo, saida } = await conferir();
    expect(saida).toContain(motivo);
    expect(codigo).toBe(1);
  });

  it("limite de CPU do plano grátis: avisa no grátis e reprova no pago", async () => {
    rotas[`/usinas/${USINA}`] = CPU;
    const gratis = await conferir({ CF_WORKERS_PLANO: "free" });
    expect(gratis.saida).toContain("::warning title=limite do Workers Free");
    expect(gratis.saida).toContain("impressão digital::não conferida");
    expect(gratis.codigo).toBe(0);
    const pago = await conferir({ CF_WORKERS_PLANO: "paid" });
    expect(pago.saida).toContain(`/usinas/${USINA} → 503`);
    expect(pago.codigo).toBe(1);
  });
});
