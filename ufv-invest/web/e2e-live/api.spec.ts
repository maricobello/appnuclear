import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { canonicalAnalysisJson } from "../src/lib/report/canonical";
import type { PlantAnalysis } from "../src/lib/types";
import { alvo } from "./support/alvo";
import { expect, pularSeLimiteCpu, test } from "./support/fixtures";

/**
 * Regressão ao vivo das respostas HTTP (sem navegador): cabeçalhos de segurança, saúde da
 * integração com a BNB Chain, a base de contatos, a impressão digital da análise e o PDF de
 * demonstração. Só GET; cada rota é pedida uma vez por execução (o PDF tem limite de 5 pedidos/min
 * por IP).
 */

const nonce = (csp: string) => /'nonce-([^']+)'/.exec(csp)?.[1] ?? null;

test("cabeçalhos de segurança: CSP com nonce por resposta, HSTS e anti-clickjacking", async ({ request }) => {
  const a = await request.get("/");
  expect(a.status(), "HTTP de /").toBe(200);
  const h = a.headers();
  const csp = h["content-security-policy"] ?? "";
  expect(csp, "Content-Security-Policy").toContain("default-src 'self'");
  expect(csp).toMatch(/script-src [^;]*'nonce-[^']+'[^;]*'strict-dynamic'/);
  expect(csp, "script-src sem 'unsafe-inline'").not.toMatch(/script-src [^;]*'unsafe-inline'/);
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("base-uri 'self'");
  const hsts = h["strict-transport-security"] ?? "";
  expect(Number(/max-age=(\d+)/.exec(hsts)?.[1] ?? 0), `Strict-Transport-Security: "${hsts}"`).toBeGreaterThanOrEqual(31_536_000);
  expect(h["x-frame-options"], "X-Frame-Options").toBe("DENY");
  expect(h["x-content-type-options"], "X-Content-Type-Options").toBe("nosniff");
  expect(h["referrer-policy"], "Referrer-Policy").toBe("strict-origin-when-cross-origin");
  expect(h["permissions-policy"] ?? "", "Permissions-Policy").toContain("camera=()");
  expect(h["x-powered-by"], "X-Powered-By não deve aparecer").toBeUndefined();

  // o nonce muda a cada resposta (um nonce fixo anularia a proteção da CSP)
  const b = await request.get("/");
  expect(b.status(), "HTTP de / (2º pedido)").toBe(200);
  const [n1, n2] = [nonce(csp), nonce(b.headers()["content-security-policy"] ?? "")];
  expect(n1).toBeTruthy();
  expect(n2, "nonce repetido entre respostas").not.toBe(n1);
});

test("arquivos estáticos: o navegador guarda por um ano, sem reconferir a cada página", async ({ request }) => {
  const res = await request.get("/");
  await pularSeLimiteCpu(res, "/");
  const html = await res.text();
  for (const tipo of ["js", "css", "woff2", "avif"]) {
    const arquivo = new RegExp(`/_next/static/[^"'\\\\ ]+\\.${tipo}`).exec(html)?.[0];
    expect(arquivo, `um arquivo .${tipo} na página inicial`).toBeTruthy();
    const h = (await request.get(arquivo!)).headers();
    expect(h["cache-control"] ?? "", `Cache-Control de ${arquivo}`).toMatch(/max-age=31536000.*immutable/);
    expect(h["x-content-type-options"], `X-Content-Type-Options de ${arquivo}`).toBe("nosniff");
  }
});

test("/api/saude responde o diagnóstico em JSON", async ({ request }) => {
  const res = await request.get("/api/saude");
  await pularSeLimiteCpu(res, "/api/saude");
  // 503 = nenhum RPC respondeu (status "down"): ainda é uma resposta válida da rota
  expect([200, 503], `HTTP de /api/saude: ${res.status()}`).toContain(res.status());
  expect(res.headers()["content-type"] ?? "").toContain("application/json");
  expect(res.headers()["cache-control"] ?? "").toContain("no-store");
  expect(res.headers()["x-robots-tag"], "API fora dos buscadores").toBe("noindex");
  const j = (await res.json()) as { status?: string; problems?: string[] };
  expect(["ok", "degraded", "down"]).toContain(j.status);
  expect(Array.isArray(j.problems)).toBe(true);
  test.info().annotations.push({ type: j.status === "ok" ? "saude" : "aviso", description: `/api/saude: ${j.status}${j.problems?.length ? ` — ${j.problems.slice(0, 5).join("; ")}` : ""}` });
});

test("usina que não existe responde 404 (não uma página de erro com 200)", async ({ request }) => {
  const res = await request.get("/usinas/usina-que-nao-existe");
  await pularSeLimiteCpu(res, "/usinas/[slug]");
  expect(res.status()).toBe(404);
});

test("captação: a base de contatos responde (só leitura)", async ({ request }) => {
  const res = await request.get("/api/interesse/saude");
  expect(res.headers()["content-type"] ?? "").toContain("application/json");
  expect(res.headers()["cache-control"] ?? "").toContain("no-store");
  const j = (await res.json()) as { status?: string; base?: string };
  if (res.headers()["cf-ray"]) {
    // publicado na Cloudflare: os contatos têm de ficar no KV
    expect(j, "contatos guardados no KV").toEqual({ status: "ok", base: "kv" });
    expect(res.status()).toBe(200);
  } else {
    // `next start` e Vercel sem KV só têm a memória do servidor: a rota diz isso com 503
    expect(res.status(), JSON.stringify(j)).toBe(j.status === "down" ? 503 : 200);
    if (!alvo.local && j.status !== "ok") test.info().annotations.push({ type: "aviso", description: `/api/interesse/saude: ${j.status} (base: ${j.base})` });
  }
});

/** A promessa da página da usina: o código que ela mostra é o do arquivo e o do PDF que a pessoa baixa. */
test("página, arquivo de dados e PDF da usina trazem a mesma impressão digital", async ({ request }) => {
  const pagina = await request.get(`/usinas/${alvo.usina}`);
  await pularSeLimiteCpu(pagina, "/usinas/[slug]");
  const arquivo = await request.get(`/api/usinas/${alvo.usina}/analise`);
  await pularSeLimiteCpu(arquivo, "/api/usinas/[slug]/analise");
  const analise = (await arquivo.json()) as PlantAnalysis;
  expect(createHash("sha256").update(canonicalAnalysisJson(analise)).digest("hex"), "SHA-256 recalculado do arquivo").toBe(analise.dataHash);
  expect(await pagina.text(), "código mostrado na página").toContain(analise.dataHash);

  const pdf = await request.get(`/api/usinas/${alvo.usina}/relatorio`, { timeout: 90_000 });
  await pularSeLimiteCpu(pdf, "PDF da usina");
  expect(pdf.status(), "HTTP do PDF").toBe(200);
  const doc = await PDFDocument.load(await pdf.body(), { updateMetadata: false });
  expect(doc.getKeywords(), "código dentro do PDF").toContain(`sha256:${analise.dataHash}`);

  // a análise publicada vence em 30 dias (src/lib/publishedAnalysis.ts): avisa a tempo de republicar
  const dias = Math.floor((Date.now() - Date.parse(analise.generatedAt)) / 86_400_000);
  if (dias >= 15) test.info().annotations.push({ type: "aviso", description: `análise das usinas com ${dias} dias; publique o site de novo antes dos 30` });
});

test("PDF de demonstração da carteira", async ({ request }) => {
  const res = await request.get("/api/usinas/carteira/relatorio?modo=demo", { timeout: 90_000 });
  await pularSeLimiteCpu(res, "PDF de demonstração");
  expect(res.status(), "HTTP do PDF").toBe(200);
  expect(res.headers()["content-type"] ?? "").toContain("application/pdf");
  expect(res.headers()["x-report-mode"], "modo do relatório").toBe("demo");
  expect(res.headers()["cache-control"] ?? "").toContain("no-store");
  const pdf = await res.body();
  expect(pdf.subarray(0, 5).toString("latin1"), "assinatura %PDF-").toBe("%PDF-");
  expect(pdf.length, "tamanho do PDF").toBeGreaterThan(20_000);
  expect(pdf.subarray(-1024).toString("latin1"), "PDF completo (marcador %%EOF)").toContain("%%EOF");
});
