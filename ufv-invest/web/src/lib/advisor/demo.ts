import type { PlantAnalysis } from "@/lib/types";
import { advisorMarketFrom, advisorPlantFromAnalysis } from "./plant";
import { buildPortfolioReport } from "./report";
import type { AdvisorPosition, AdvisorTx, PlantStatus, PortfolioReport } from "./types";

/**
 * Carteira de DEMONSTRAÇÃO (dados fictícios, sempre sinalizados na interface e no PDF).
 * Determinística: depende só do catálogo e de `asOf`, nunca de Math.random/Date.now. A data é a da
 * análise das usinas (`demoAsOf`), então a tela e o PDF mostram a mesma carteira.
 */

/** usina, cotas, meses desde o aporte */
export const DEMO_PLAN: readonly (readonly [string, number, number])[] = [
  ["ufv-horizonte-azul", 10, 9],
  ["ufv-vale-verde", 5, 11],
  ["ufv-serra-dourada", 7, 4],
  ["ufv-sol-do-cerrado", 3, 7],
];

type DemoPlant = { slug: string; name: string; status: PlantStatus; cotaPriceBRL: number; monthlyPerCotaBRL: number };

export interface DemoPortfolio<P extends DemoPlant> {
  positions: (AdvisorPosition & { plant: P })[];
  txs: (AdvisorTx & { plant: string })[];
}

export function demoPortfolio<P extends DemoPlant>(plants: readonly P[], asOf: Date | string): DemoPortfolio<P> {
  const now = new Date(asOf);
  const txs: (AdvisorTx & { plant: string })[] = [];
  const positions: (AdvisorPosition & { plant: P })[] = [];
  for (const [slug, cotas, monthsAgo] of DEMO_PLAN) {
    const p = plants.find((i) => i.slug === slug);
    if (!p) continue;
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 12));
    const invested = cotas * p.cotaPriceBRL;
    txs.push({ at: start.toISOString(), kind: "aporte", slug, plant: p.name, cotas, amountBRL: invested });
    let received = 0;
    if (p.status === "operacao") {
      for (let m = 1; m < monthsAgo; m++) {
        // variação sazonal fictícia de ±12 % em torno do P50
        const v = round2(cotas * p.monthlyPerCotaBRL * (0.88 + 0.24 * Math.abs(Math.sin(m * 1.7 + cotas))));
        received += v;
        txs.push({ at: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 10)).toISOString(), kind: "distribuicao", slug, plant: p.name, amountBRL: v });
      }
    }
    positions.push({ slug, plant: p, cotas, pendingCotas: 0, investedBRL: invested, receivedBRL: round2(received), claimableBRL: 0 });
  }
  txs.sort((a, b) => b.at.localeCompare(a.at));
  return { positions, txs };
}

/**
 * Âncora estável da demonstração: meio-dia (horário de Brasília, 15:00 UTC) do dia corrente em
 * Brasília. A tela e o PDF do mesmo dia usam exatamente a mesma carteira fictícia.
 */
export function demoAsOf(d: Date = new Date()): Date {
  const brt = new Date(d.getTime() - 3 * 3_600_000);
  return new Date(Date.UTC(brt.getUTCFullYear(), brt.getUTCMonth(), brt.getUTCDate(), 15));
}

/** Relatório da carteira de demonstração, igual para todos os visitantes. */
export function demoReport(analyses: PlantAnalysis[]): PortfolioReport {
  const plants = analyses.map(advisorPlantFromAnalysis);
  const asOf = demoAsOf(new Date(analyses[0].generatedAt));
  const { positions, txs } = demoPortfolio(plants, asOf);
  return buildPortfolioReport({ mode: "demo", asOf: asOf.toISOString(), holder: null, positions, txs, plants, market: advisorMarketFrom(analyses[0]) });
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}
