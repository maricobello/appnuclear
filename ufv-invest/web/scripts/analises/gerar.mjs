/**
 * Análise publicada (src/lib/publishedAnalysis.ts): calcula cada usina uma vez, com as fontes de agora,
 * e põe o resultado no pacote da Cloudflare (.open-next/assets/analises/) junto com os PDFs. É o último
 * passo do `npm run cf:build`.
 *
 * Usa os mesmos módulos do site (via jiti) e as mesmas variáveis do build: o endereço do site e a rede
 * vão impressos nos PDFs. Fonte fora do ar não impede a publicação: a análise sai com o valor de
 * referência daquela fonte, como no site, e o log avisa. No GitHub, tenta mais uma vez antes.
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
const { PUBLISHED_DATA, PUBLISHED_DIR } = await jiti.import("@/lib/publishedAnalysis");
const { defaultReportId, renderAuditReport } = await jiti.import("@/lib/report");
const { renderPortfolioReport } = await jiti.import("@/lib/report/portfolio");
const { siteUrl } = await jiti.import("@/lib/web3/chains");

/** Fontes que ficaram de fora; a do juro real é sempre a constante revisada à mão (defaults.ts). */
const semResposta = (a) => [
  ...a.provenance.filter((p) => !["live", "cache"].includes(p.status) && p.id !== "tesouro-ipca-longo").map((p) => p.id),
  ...(a.pvgis ? [] : ["pvgis"]),
];
const faltas = () => [...new Set(analises.flatMap(semResposta))];

let analises = await Promise.all(plants.map(computeAnalysis));
if (process.env.CI && faltas().length > 0) {
  const espera = 65_000; // as fontes guardam uma falha por 60 s (lib/sources/http.ts)
  console.log(`fontes sem resposta (${faltas().join(", ")}): nova tentativa em ${espera / 1000} s`);
  await new Promise((r) => setTimeout(r, espera));
  analises = await Promise.all(plants.map(computeAnalysis));
}

const dir = path.join(root, ".open-next/assets", PUBLISHED_DIR);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let bytes = 0;
const gravar = (nome, dados) => {
  writeFileSync(path.join(dir, nome), dados);
  bytes += Buffer.byteLength(dados);
};

gravar(PUBLISHED_DATA, JSON.stringify(analises));
for (const a of analises) {
  const now = new Date(a.generatedAt);
  const reportId = defaultReportId(a, now);
  for (const variant of ["resumo", "completo"]) gravar(`${reportId}-${variant}.pdf`, await renderAuditReport(a, { siteUrl, reportId, now, variant }));
  console.log(`  ${a.plant.slug.padEnd(24)} P50 ${Math.round(a.generation.annualP50MWh)} MWh · TIR ${a.finance.irrNominalPct.toFixed(1)}% · ${a.dataHash.slice(0, 12)}`);
}
const demo = await renderPortfolioReport(demoReport(analises), { siteUrl });
gravar(`${demo.reportId}.pdf`, demo.bytes);

if (faltas().length > 0) console.log(`${process.env.GITHUB_ACTIONS ? "::warning title=análise publicada::" : "atenção: "}sem resposta de ${faltas().join(", ")}; saiu com o valor de referência ou sem o item`);
console.log(`análise publicada: ${analises.length} usinas e ${analises.length * 2 + 1} PDFs (${(bytes / 1e6).toFixed(1)} MB) em ${path.relative(root, dir)}`);
