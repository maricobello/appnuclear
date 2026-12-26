/**
 * Análise publicada (src/lib/publishedAnalysis.ts): calcula cada usina uma vez, com as fontes de agora,
 * e põe o resultado no pacote da Cloudflare (.open-next/assets/analises/) junto com os PDFs. É o último
 * passo do `npm run cf:build`.
 *
 * Usa os mesmos módulos do site (via jiti) e as mesmas variáveis do build: o endereço do site e a rede
 * vão impressos nos PDFs.
 *
 * Fonte fora do ar não impede a publicação nem muda os números: no lugar dela entra a última resposta
 * boa, com a data em que foi buscada. Por isso cada publicação leva também as respostas das fontes, e a
 * seguinte começa lendo as que estão no ar (só no GitHub). Sem resposta guardada, a análise sai com o
 * valor de referência, como no site. O log avisa nos dois casos.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createJiti } from "jiti";

const root = path.resolve(import.meta.dirname, "../..");
process.chdir(root); // as fontes do PDF são lidas a partir de process.cwd()
const jiti = createJiti(import.meta.url, {
  alias: { "@": path.join(root, "src"), "server-only": path.join(root, "scripts/stubs/server-only.mjs") },
});
const { plants } = await jiti.import("@/data/plants");
const { computeAnalysis } = await jiti.import("@/lib/analysis");
const { demoReport } = await jiti.import("@/lib/advisor");
const { PUBLISHED_DATA, PUBLISHED_DIR, PUBLISHED_SOURCES, usableAnswers } = await jiti.import("@/lib/publishedAnalysis");
const { defaultReportId, renderAuditReport } = await jiti.import("@/lib/report");
const { renderPortfolioReport } = await jiti.import("@/lib/report/portfolio");
const { getMarketRates } = await jiti.import("@/lib/sources");
const { siteUrl } = await jiti.import("@/lib/web3/chains");

/** Respostas das fontes na publicação que está no ar */
async function respostasGuardadas() {
  if (!process.env.CI) return {};
  try {
    const r = await fetch(`${siteUrl}/${PUBLISHED_DIR}/${PUBLISHED_SOURCES}`, { signal: AbortSignal.timeout(20_000) });
    if (r.ok) return await r.json();
    console.log(`sem respostas guardadas da publicação anterior (HTTP ${r.status})`);
  } catch (e) {
    console.log(`sem respostas guardadas da publicação anterior (${e.message})`);
  }
  return {};
}

const inicio = Date.now();
const saved = usableAnswers(await respostasGuardadas());
// ninguém está esperando a página: dá mais tempo e mais tentativas do que o site daria
const fontes = { saved, timeoutMs: 30_000, retries: 2, backoffMs: 4_000 };
const taxas = getMarketRates(fontes); // as mesmas para todas as usinas: uma consulta só
const analises = await Promise.all(plants.map((p) => computeAnalysis(p, fontes, taxas)));

const dir = path.join(root, ".open-next/assets", PUBLISHED_DIR);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let bytes = 0;
const gravar = (nome, dados) => {
  writeFileSync(path.join(dir, nome), dados);
  bytes += Buffer.byteLength(dados);
};

gravar(PUBLISHED_DATA, JSON.stringify(analises));
gravar(PUBLISHED_SOURCES, JSON.stringify(Object.fromEntries(saved)));
for (const a of analises) {
  const now = new Date(a.generatedAt);
  const reportId = defaultReportId(a, now);
  for (const variant of ["resumo", "completo"]) gravar(`${reportId}-${variant}.pdf`, await renderAuditReport(a, { siteUrl, reportId, now, variant }));
  console.log(`  ${a.plant.slug.padEnd(24)} P50 ${Math.round(a.generation.annualP50MWh)} MWh · TIR ${a.finance.irrNominalPct.toFixed(1)}% · ${a.dataHash.slice(0, 12)}`);
}
const demo = await renderPortfolioReport(demoReport(analises), { siteUrl });
gravar(`${demo.reportId}.pdf`, demo.bytes);

/** Fontes que não responderam agora e o que entrou no lugar (o juro real é sempre a constante de defaults.ts) */
const faltas = new Map();
for (const a of analises) {
  for (const p of a.provenance) {
    const antiga = p.status === "cache" && Date.parse(p.fetchedAt) < inicio;
    if (p.id === "tesouro-ipca-longo" || p.status === "live" || (p.status === "cache" && !antiga)) continue;
    if (!faltas.has(p.id)) console.log(`  sem resposta (${a.plant.slug}): ${p.id} — ${p.note?.slice(0, 160)}`);
    faltas.set(p.id, antiga ? `resposta de ${p.fetchedAt.slice(0, 10)}` : p.status === "error" ? "campo omitido" : "valor de referência");
  }
  if (!a.pvgis) faltas.set("pvgis", "sem a comparação");
}
if (faltas.size > 0) {
  const lista = [...faltas].map(([id, troca]) => `${id} (${troca})`).join(", ");
  console.log(`${process.env.GITHUB_ACTIONS ? "::warning title=análise publicada::" : "atenção: "}fontes sem resposta agora: ${lista}`);
}
console.log(`análise publicada: ${analises.length} usinas, ${analises.length * 2 + 1} PDFs e ${saved.size} respostas das fontes (${(bytes / 1e6).toFixed(1)} MB) em ${path.relative(root, dir)}`);
