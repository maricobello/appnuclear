import { expect, pularSeLimiteCpu, test } from "./support/fixtures";

/**
 * Regressão ao vivo das respostas HTTP (sem navegador): cabeçalhos de segurança, saúde da
 * integração com a BNB Chain e o PDF de demonstração. Só GET; cada rota é pedida uma vez por
 * execução (o PDF tem limite de 5 pedidos/min por IP).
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
