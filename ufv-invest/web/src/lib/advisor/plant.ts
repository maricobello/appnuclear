import type { PlantAnalysis } from "@/lib/types";
import type { AdvisorMarket, AdvisorPlant, GenerationCheck } from "./types";

/**
 * Geração "real" de referência enquanto não há telemetria publicada: o modelo P50 de cada mês
 * escalado pela irradiação MEDIDA por satélite (NASA POWER) no último ano completo, só nos meses
 * após o comissionamento — mesma regra do gráfico "Histórico" da página da usina.
 * Retorna null para usinas em implantação ou sem dado de satélite.
 */
export function satelliteGenerationCheck(a: PlantAnalysis): GenerationCheck | null {
  if (a.plant.status === "implantacao") return null;
  const ly = a.resource?.lastYear;
  if (!ly) return null;
  const comm = new Date(a.plant.tech.commissioning);
  const commStart = Date.UTC(comm.getUTCFullYear(), comm.getUTCMonth(), 1);
  let actual = 0;
  let expected = 0;
  let months = 0;
  for (const m of a.generation.monthly) {
    if (Date.UTC(ly.year, m.month, 1) < commStart) continue;
    const clim = a.resource.monthly.ghiKWhM2Day[m.month];
    const meas = ly.ghiKWhM2Day[m.month];
    if (!(clim > 0) || !Number.isFinite(meas)) continue;
    actual += m.energyMWh * (meas / clim);
    expected += m.energyMWh;
    months++;
  }
  if (months === 0 || expected <= 0) return null;
  return {
    basis: "satelite",
    year: ly.year,
    months,
    actualMWh: round(actual, 1),
    expectedMWh: round(expected, 1),
    deltaPct: round((actual / expected - 1) * 100, 2),
  };
}

/** Dados da usina usados pelo relatório da carteira, a partir da análise completa. */
export function advisorPlantFromAnalysis(a: PlantAnalysis): AdvisorPlant {
  const { plant, finance: f } = a;
  const p90 = f.scenarios?.find((s) => s.name === "conservador");
  return {
    slug: plant.slug,
    name: plant.name,
    municipio: plant.location.municipio,
    uf: plant.location.uf,
    distribuidora: plant.location.distribuidora,
    status: plant.status,
    illustrative: Boolean(plant.illustrative),
    cotaPriceBRL: plant.token.cotaPriceBRL,
    minCotas: plant.token.minCotas,
    totalCotas: plant.token.totalCotas,
    monthlyPerCotaBRL: f.perCota.avgMonthlyIncomeBRL,
    monthlyPerCotaP90BRL: p90 && Number.isFinite(p90.avgMonthlyPerCotaBRL) ? p90.avgMonthlyPerCotaBRL : null,
    irrNominalPct: f.irrNominalPct,
    irrP10Pct: f.monteCarlo.irrP10Pct,
    probIrrBelowCdiPct: f.monteCarlo.probIrrBelowCdiPct,
    horizonYears: plant.finance.horizonYears,
    commissioning: plant.tech.commissioning,
    accessRequestYear: plant.finance.accessRequestYear,
    generation: satelliteGenerationCheck(a),
  };
}

export function advisorMarketFrom(a: Pick<PlantAnalysis, "market">): AdvisorMarket {
  const m = a.market;
  return { cdiPct: m.cdiPct, selicPct: m.selicPct, ipcaLongTermPct: m.ipcaLongTermPct, realRatePct: m.realRatePct };
}

function round(v: number, d: number) {
  const k = 10 ** d;
  return Math.round(v * k) / k;
}
