import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { createTestHarness } from "wrangler";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { PlantAnalysis } from "../src/lib/types";
import { canonicalAnalysisJson } from "../src/lib/report/canonical";

/**
 * Análise publicada (docs/qualidade.md) no pacote que vai ao ar: as páginas abrem sem consultar NASA,
 * PVGIS, IBGE ou Banco Central, e página, arquivo e PDF trazem a mesma impressão digital. O Worker
 * começa frio, como para o primeiro visitante, e nenhum serviço externo responde.
 */
const USINA = "ufv-horizonte-azul";
const externos: string[] = [];
const fetchReal = globalThis.fetch;
const server = createTestHarness({
  root: path.resolve(import.meta.dirname, ".."),
  workers: [{ configPath: "wrangler.jsonc", secrets: { SESSION_SECRET: randomBytes(32).toString("hex") } }],
});
const pedir = (caminho: string) => server.fetch(new URL(caminho, "https://exemplo.workers.dev").href, { headers: { "cf-connecting-ip": "198.51.100.1", "accept-language": "pt-BR" } });

beforeAll(async () => {
  globalThis.fetch = (async (url: string) => {
    externos.push(new URL(String(url)).host);
    return new Response("bloqueado no teste", { status: 503 });
  }) as unknown as typeof fetch;
  await server.listen();
});
afterAll(async () => {
  globalThis.fetch = fetchReal;
  await server.close();
});

test("com o servidor frio, nenhuma página do funil espera um serviço externo", async () => {
  for (const p of ["/", "/usinas", "/simulador", `/usinas/${USINA}`, `/usinas/${USINA}/investir?cotas=10`, "/portfolio"]) {
    expect((await pedir(p)).status, p).toBe(200);
  }
  expect(externos).toEqual([]);
});

test("página, arquivo de dados e os dois PDFs trazem a mesma impressão digital", async () => {
  const pagina = await (await pedir(`/usinas/${USINA}`)).text();
  const analise = (await (await pedir(`/api/usinas/${USINA}/analise`)).json()) as PlantAnalysis;
  // quem baixa o arquivo consegue refazer a conta e chegar ao código que a página mostra
  expect(createHash("sha256").update(canonicalAnalysisJson(analise)).digest("hex")).toBe(analise.dataHash);
  expect(pagina).toContain(analise.dataHash);

  for (const versao of ["resumo", "completa"]) {
    const r = await pedir(`/api/usinas/${USINA}/relatorio?versao=${versao}`);
    expect(r.status, versao).toBe(200);
    const pdf = await PDFDocument.load(new Uint8Array(await r.arrayBuffer()), { updateMetadata: false });
    expect(pdf.getKeywords(), versao).toContain(`sha256:${analise.dataHash}`);
  }
  expect(externos).toEqual([]);
});

test("as respostas das fontes vão junto, com data, para a publicação seguinte recorrer a elas", async () => {
  const guardadas = (await (await pedir("/analises/fontes.json")).json()) as Record<string, { fetchedAt: string; body: unknown }>;
  expect(Object.keys(guardadas).length).toBeGreaterThan(0);
  for (const [fonte, r] of Object.entries(guardadas)) {
    expect(Date.parse(r.fetchedAt), fonte).toBeLessThanOrEqual(Date.now());
    expect(r.body, fonte).toBeTruthy();
  }
});

test("a carteira de demonstração e o relatório dela também saem sem serviço externo", async () => {
  const r = await pedir("/api/usinas/carteira/relatorio?modo=demo");
  expect(r.status).toBe(200);
  expect(r.headers.get("content-type")).toBe("application/pdf");
  expect(externos).toEqual([]);
});
