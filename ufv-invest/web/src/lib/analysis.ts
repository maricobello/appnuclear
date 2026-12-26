import "server-only";
import { createHash } from "node:crypto";
import { getPlant, plants } from "@/data/plants";
import { analyzeFinance } from "@/lib/finance";
import { canonicalAnalysisJson } from "@/lib/report/canonical";
import { instantPower, simulateGeneration } from "@/lib/solar";
import { publishedAnalysis } from "@/lib/publishedAnalysis";
import { getLocationInfo, getMarketRates, getPvgisCrossCheck, getSolarResource, type LiveWeather, type SourceOptions } from "@/lib/sources";
import type { LiveConditions, Plant, PlantAnalysis, Provenance } from "@/lib/types";

/**
 * Orquestrador: busca as fontes em paralelo (cada uma com fallback próprio), roda o modelo de
 * geração e o econômico e carimba a análise com o SHA-256 do JSON canônico.
 *
 * No site publicado a conta já vem pronta (lib/publishedAnalysis.ts). Sem ela, calcula na hora e guarda
 * por usina (15 min), com deduplicação de chamadas simultâneas.
 */

const TTL_MS = 15 * 60_000;
type Cache = Map<string, { at: number; value: Promise<PlantAnalysis> }>;
/**
 * O Next carrega este módulo uma vez por rota: com um cache em cada uma, a página mostraria um SHA-256
 * e o arquivo baixado traria outro. Por isso o cache é do processo; em desenvolvimento, não, para uma
 * mudança no modelo aparecer logo.
 */
const shared = globalThis as { __plantAnalyses?: Cache };
const cache: Cache = process.env.NODE_ENV === "production" ? (shared.__plantAnalyses ??= new Map()) : new Map();

export function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

/** Monta as condições ao vivo e a previsão diária de energia a partir do tempo horário. */
export function buildLive(plant: Plant, weather: LiveWeather): LiveConditions {
  // irradiância horária do Open-Meteo é média da hora anterior (carimbo = fim do intervalo) →
  // posição do sol no meio do intervalo; o bloco "current" é média de 15 min (centro = −7,5 min)
  const mid = (iso: string, minutes = 30) => new Date(new Date(iso).getTime() - minutes * 60_000);
  const now = instantPower(plant, { time: mid(weather.time, 7.5), ghiWm2: weather.ghiWm2, dhiWm2: weather.dhiWm2, dniWm2: weather.dniWm2, tempC: weather.tempC, windMs: weather.windMs });

  const byDay = new Map<string, { kwh: number; poa: number }>();
  for (const h of weather.hourly) {
    const day = h.time.slice(0, 10);
    const p = h.ghiWm2 > 0 ? instantPower(plant, { time: mid(h.time), ghiWm2: h.ghiWm2, dhiWm2: h.dhiWm2, dniWm2: h.dniWm2, tempC: h.tempC, windMs: h.windMs }) : { acKW: 0, poaWm2: 0 };
    const acc = byDay.get(day) ?? { kwh: 0, poa: 0 };
    acc.kwh += p.acKW;
    acc.poa += p.poaWm2 / 1000;
    byDay.set(day, acc);
  }

  return {
    time: weather.time,
    ghiWm2: weather.ghiWm2,
    poaWm2: now.poaWm2,
    tempC: weather.tempC,
    cloudCoverPct: weather.cloudCoverPct,
    isDay: weather.isDay,
    estimatedPowerKW: Math.max(0, now.acKW),
    forecast: weather.daily.map((d) => {
      const e = byDay.get(d.date);
      return { date: d.date, ghiKWhM2: d.ghiKWhM2, poaKWhM2: e?.poa ?? 0, energyMWh: (e?.kwh ?? 0) / 1000, tempMaxC: d.tempMaxC, cloudCoverPct: d.cloudCoverPct };
    }),
    provenance: weather.provenance,
  };
}

/**
 * Calcula a análise agora, sem cache. A publicação usa esta função diretamente, com as opções dela e as
 * mesmas taxas de mercado para todas as usinas.
 */
export async function computeAnalysis(plant: Plant, sources: SourceOptions = {}, rates = getMarketRates(sources)): Promise<PlantAnalysis> {
  const [resource, pvgis, market, location] = await Promise.all([
    getSolarResource(plant, sources),
    getPvgisCrossCheck(plant, sources),
    rates,
    getLocationInfo(plant, sources),
  ]);

  const generation = simulateGeneration(plant, resource, pvgis);
  const finance = analyzeFinance(plant, generation, market, { monteCarloRuns: 2000, seed: 42 });

  const provenance: Provenance[] = [...location.provenance, ...resource.provenance, ...(pvgis ? [pvgis.provenance] : []), ...market.provenance];

  const analysis: PlantAnalysis = {
    plant,
    generatedAt: new Date().toISOString(),
    location,
    resource,
    pvgis,
    generation,
    market,
    finance,
    provenance,
    dataHash: "",
  };
  analysis.dataHash = sha256Hex(canonicalAnalysisJson(analysis));
  return analysis;
}

export async function getPlantAnalysis(slug: string): Promise<PlantAnalysis | null> {
  const plant = getPlant(slug);
  if (!plant) return null;
  const published = await publishedAnalysis(slug);
  if (published) return published;
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = computeAnalysis(plant);
  cache.set(slug, { at: Date.now(), value });
  value.catch(() => cache.delete(slug));
  return value;
}

export async function getAllAnalyses(): Promise<PlantAnalysis[]> {
  await publishedAnalysis(plants[0].slug); // lê o arquivo do pacote uma vez; sem isto, cada usina leria de novo
  const all = await Promise.all(plants.map((p) => getPlantAnalysis(p.slug)));
  return all.filter((a): a is PlantAnalysis => a !== null);
}

/** Escala do ativo: a declarada na planilha ou a faixa da Lei 14.300 pela potência CA */
export function plantScale(plant: Plant): string {
  if (plant.commercial?.scale) return plant.commercial.scale;
  const kw = plant.tech.acKW;
  return kw <= 75 ? "Microgeração" : kw <= 5000 ? "Minigeração" : "Grande porte";
}

/** Resumo enxuto para listagens (cards da vitrine) */
export function summarize(a: PlantAnalysis) {
  const { plant, generation: g, finance: f } = a;
  const tags: string[] = [];
  if (plant.tech.modalidade === "geracao-compartilhada") tags.push("Geração compartilhada");
  if (plant.finance.accessRequestYear <= 2022) tags.push("Fio B isento até 2045");
  if (plant.tech.mounting === "single-axis") tags.push("Seguidor solar");
  if (plant.tech.module.bifacial) tags.push("Bifacial");
  return {
    slug: plant.slug,
    analyzedAt: a.generatedAt,
    name: plant.name,
    tagline: plant.tagline,
    status: plant.status,
    illustrative: plant.illustrative,
    municipio: plant.location.municipio,
    uf: plant.location.uf,
    distribuidora: plant.location.distribuidora,
    dcKWp: plant.tech.dcKWp,
    mounting: plant.tech.mounting,
    p50MWh: g.annualP50MWh,
    specificYield: g.specificYieldKWhPerKWp,
    irrNominalPct: f.irrNominalPct,
    irrRealPct: f.irrRealPct,
    irrP10Pct: f.monteCarlo.irrP10Pct,
    probIrrBelowCdiPct: f.monteCarlo.probIrrBelowCdiPct,
    paybackYears: f.paybackYears,
    firstYearYieldPct: f.firstYearYieldPct,
    cotaPriceBRL: plant.token.cotaPriceBRL,
    minInvestmentBRL: plant.token.minCotas * plant.token.cotaPriceBRL,
    totalCotas: plant.token.totalCotas,
    softCapCotas: plant.token.softCapCotas,
    investmentBRL: f.investmentBRL,
    monthlyPerCotaBRL: f.perCota.avgMonthlyIncomeBRL,
    horizonYears: plant.finance.horizonYears,
    offeringStart: plant.token.offeringStart ?? null,
    offeringEnd: plant.token.offeringEnd ?? null,
    co2: g.co2AvoidedTonsYear,
    symbol: plant.token.symbol,
    tags,
    cover: plant.cover ?? null,
    gallery: plant.gallery ?? [],
    demoSoldCotas: plant.token.demoSoldCotas ?? 0,
    acKW: plant.tech.acKW,
    commissioning: plant.tech.commissioning,
    scenarios: f.scenarios ?? [],
    ppaActive: plant.commercial?.ppaActive ?? false,
    ppaCounterparty: plant.commercial?.ppaCounterparty ?? null,
    ppaEndDate: plant.commercial?.ppaEndDate ?? null,
    askingPriceBRL: plant.commercial?.askingPriceBRL ?? plant.token.totalCotas * plant.token.cotaPriceBRL,
    scale: plantScale(plant),
    roiTotalPct: f.roiTotalPct,
    /** renda líquida por cota em cada ano do horizonte (cenário P50) */
    incomePerCotaByYear: f.cashFlows.filter((c) => c.year >= 1).map((c) => ({ year: c.calendarYear, value: c.netCashFlowBRL / plant.token.totalCotas })),
    selicPct: a.market.selicPct,
    usdtBrl: a.market.usdtBrl,
    cdiPct: a.market.cdiPct,
  };
}
export type PlantSummary = ReturnType<typeof summarize>;
