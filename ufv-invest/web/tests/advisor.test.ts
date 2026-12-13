import { describe, expect, it } from "vitest";
import {
  advisorPlantFromAnalysis,
  buildPortfolioReport,
  classifyBand,
  concentration,
  DEMO_DISCLAIMER,
  demoAsOf,
  demoPortfolio,
  distributionCalendar,
  firstDistributionDate,
  herfindahl,
  irRegressivoPct,
  projectedBenchmarks,
  realizedComparison,
  realizedYieldPct,
  satelliteGenerationCheck,
  weightedMean,
  type AdvisorMarket,
  type AdvisorPlant,
  type AdvisorPosition,
  type AdvisorTx,
  type PortfolioReportInput,
} from "@/lib/advisor";
import { portfolioReportHash, portfolioReportId } from "@/lib/report/portfolio";
import type { PlantAnalysis } from "@/lib/types";
import { analysisFixturesBySlug } from "./fixtures/analysis.fixture";

const ASOF = "2026-12-12T15:00:00.000Z";
const MARKET: AdvisorMarket = { cdiPct: 13.65, selicPct: 13.75, ipcaLongTermPct: 4, realRatePct: 6.5 };

function plant(over: Partial<AdvisorPlant> & Pick<AdvisorPlant, "slug">): AdvisorPlant {
  return {
    name: over.slug.toUpperCase(),
    municipio: "Cidade",
    uf: "MG",
    distribuidora: "Cemig",
    status: "operacao",
    illustrative: true,
    cotaPriceBRL: 1000,
    minCotas: 1,
    totalCotas: 5000,
    monthlyPerCotaBRL: 15, // 18 % a.a. de yield P50
    monthlyPerCotaP90BRL: 13.5, // 16,2 % a.a.
    irrNominalPct: 17,
    irrP10Pct: 12,
    probIrrBelowCdiPct: 20,
    horizonYears: 25,
    commissioning: "2024-03-01",
    accessRequestYear: 2022,
    generation: null,
    ...over,
  };
}

const PLANTS: AdvisorPlant[] = [
  plant({ slug: "usina-a" }),
  plant({ slug: "usina-b", uf: "BA", irrNominalPct: 15 }),
  plant({ slug: "usina-c", uf: "GO", status: "implantacao", commissioning: "2027-06-15" }),
  plant({ slug: "usina-d", uf: "PE", status: "encerrada" }),
];

const pos = (slug: string, cotas: number, extra: Partial<AdvisorPosition> = {}): AdvisorPosition => ({ slug, cotas, pendingCotas: 0, investedBRL: cotas * 1000, receivedBRL: 0, claimableBRL: 0, ...extra });

function input(positions: AdvisorPosition[], txs: AdvisorTx[] = [], over: Partial<PortfolioReportInput> = {}): PortfolioReportInput {
  return { mode: "onchain", asOf: ASOF, holder: "0x1234567890abcdef1234567890abcdef12345678", positions, txs, plants: PLANTS, market: MARKET, ...over };
}

/** distribuições mensais (dia 10) de `amount` nos `n` meses anteriores a ASOF */
function monthly(slug: string, amount: number, n: number): AdvisorTx[] {
  return Array.from({ length: n }, (_, i) => ({ at: new Date(Date.UTC(2026, 11 - n + i, 10)).toISOString(), kind: "distribuicao" as const, slug, amountBRL: amount }));
}

describe("utilitários do relatório consultivo", () => {
  it("IR regressivo segue a tabela da Lei 11.033/2004", () => {
    expect(irRegressivoPct(0)).toBe(22.5);
    expect(irRegressivoPct(180)).toBe(22.5);
    expect(irRegressivoPct(181)).toBe(20);
    expect(irRegressivoPct(360)).toBe(20);
    expect(irRegressivoPct(361)).toBe(17.5);
    expect(irRegressivoPct(720)).toBe(17.5);
    expect(irRegressivoPct(721)).toBe(15);
  });

  it("média ponderada ignora nulos e pesos zero", () => {
    expect(weightedMean([{ value: 10, weight: 1 }, { value: 20, weight: 3 }])).toBe(17.5);
    expect(weightedMean([{ value: null, weight: 5 }, { value: 8, weight: 1 }])).toBe(8);
    expect(weightedMean([{ value: 8, weight: 0 }])).toBeNull();
    expect(weightedMean([])).toBeNull();
  });

  it("HHI: 1 para posição única, 1/n para pesos iguais e sempre entre 1/n e 1", () => {
    expect(herfindahl([1])).toBe(1);
    expect(herfindahl([0.25, 0.25, 0.25, 0.25])).toBeCloseTo(0.25);
    // propriedade em amostras pseudoaleatórias determinísticas (LCG)
    let seed = 7;
    const rnd = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
    for (let k = 0; k < 200; k++) {
      const xs = Array.from({ length: 1 + Math.floor(rnd() * 12) }, () => 0.01 + rnd() * 100);
      const total = xs.reduce((s, x) => s + x, 0);
      const h = herfindahl(xs.map((x) => x / total));
      expect(h).toBeGreaterThanOrEqual(1 / xs.length - 1e-9);
      expect(h).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it("classifica o realizado na faixa P90–P50", () => {
    expect(classifyBand(null, 18, 16)).toBe("sem_historico");
    expect(classifyBand(Number.NaN, 18, 16)).toBe("sem_historico");
    expect(classifyBand(18.5, 18, 16)).toBe("acima_p50");
    expect(classifyBand(17.95, 18, 16)).toBe("acima_p50"); // tolerância de arredondamento (0,5 %)
    expect(classifyBand(17, 18, 16)).toBe("entre_p90_p50");
    expect(classifyBand(16, 18, 16)).toBe("entre_p90_p50");
    expect(classifyBand(15.9, 18, 16)).toBe("abaixo_p90");
    // sem cenário P90 no modelo: usa 90 % do P50 como piso
    expect(classifyBand(16.3, 18, null)).toBe("entre_p90_p50");
    expect(classifyBand(16.1, 18, null)).toBe("abaixo_p90");
  });

  it("primeira distribuição é no dia 10 do mês seguinte ao comissionamento", () => {
    expect(firstDistributionDate({ commissioning: "2027-06-15" }).toISOString().slice(0, 10)).toBe("2027-07-10");
    expect(firstDistributionDate({ commissioning: "2027-12-01" }).toISOString().slice(0, 10)).toBe("2028-01-10");
  });
});

describe("yield realizado", () => {
  it("com distribuições datadas: média mensal × 12 ÷ investido", () => {
    const i = input([pos("usina-a", 10)], monthly("usina-a", 150, 6));
    expect(realizedYieldPct(i, i.positions[0], PLANTS[0])).toBeCloseTo(18, 6);
  });

  it("sem histórico suficiente ou em implantação: null", () => {
    const i = input([pos("usina-a", 10), pos("usina-c", 5)], monthly("usina-a", 150, 1));
    expect(realizedYieldPct(i, i.positions[0], PLANTS[0])).toBeNull(); // 1 distribuição e nenhum aporte datado
    expect(realizedYieldPct(i, i.positions[1], PLANTS[2])).toBeNull();
  });

  it("sem distribuições datadas (on-chain sem logs): usa recebido + disponível desde o 1º aporte", () => {
    const txs: AdvisorTx[] = [{ at: "2026-06-12T15:00:00.000Z", kind: "aporte", slug: "usina-a", amountBRL: 10_000 }];
    // ~6 meses desde o aporte, 5 com distribuição
    const i = input([pos("usina-a", 10, { receivedBRL: 600, claimableBRL: 150 })], txs);
    const y = realizedYieldPct(i, i.positions[0], PLANTS[0])!;
    expect(y).toBeGreaterThan(17);
    expect(y).toBeLessThan(19);
  });
});

describe("benchmarks", () => {
  it("projeta CDI, CDI líquido, Tesouro Selic, IPCA+ e poupança com diferença em p.p.", () => {
    const rows = projectedBenchmarks(MARKET, 17);
    expect(rows.map((r) => r.key)).toEqual(["carteira", "cdi", "cdi_liquido", "tesouro_selic", "ipca_mais", "poupanca"]);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.cdi.annualPct).toBe(13.65);
    expect(by.cdi_liquido.annualPct).toBeCloseTo(13.65 * 0.85, 4);
    expect(by.cdi.diffPp).toBeCloseTo(17 - 13.65, 4);
    // poupança com Selic > 8,5 %: 0,5 % a.m. → 6,17 % a.a.
    expect(by.poupanca.annualPct).toBeCloseTo(6.1678, 3);
    // IPCA+ = (1 + real)(1 + IPCA) − 1
    expect(by.ipca_mais.annualPct).toBeCloseTo((1.065 * 1.04 - 1) * 100, 2);
    expect(by.carteira.diffPp).toBeNull();
  });

  it("sem posições: não há linha da carteira nem diferença", () => {
    const rows = projectedBenchmarks(MARKET, null);
    expect(rows.some((r) => r.key === "carteira")).toBe(false);
    expect(rows.every((r) => r.diffPp === null)).toBe(true);
  });

  it("custo de oportunidade realizado: CDI líquido < bruto e poupança < CDI", () => {
    const txs: AdvisorTx[] = [{ at: "2025-12-12T15:00:00.000Z", kind: "aporte", slug: "usina-a", amountBRL: 10_000 }];
    const r = realizedComparison(input([pos("usina-a", 10, { receivedBRL: 1500 })], txs))!;
    expect(r.days).toBe(365);
    expect(r.cdiGrossBRL).toBeCloseTo(1365, 0);
    expect(r.cdiNetBRL).toBeCloseTo(1365 * 0.825, 0); // 365 dias (361–720) → 17,5 % de IR
    expect(r.poupancaBRL).toBeLessThan(r.cdiNetBRL);
    expect(r.portfolioBRL).toBe(1500);
    expect(realizedComparison(input([], []))).toBeNull();
  });
});

describe("concentração e risco", () => {
  const perfOf = (positions: AdvisorPosition[]) => buildPortfolioReport(input(positions)).plants;

  it("posição única é concentração alta (HHI = 1)", () => {
    const c = concentration(perfOf([pos("usina-a", 10)]), PLANTS);
    expect(c.level).toBe("alta");
    expect(c.hhi).toBe(1);
    expect(c.effectiveN).toBe(1);
    expect(c.topWeightPct).toBe(100);
  });

  it("três posições iguais em estados diferentes é concentração baixa", () => {
    const c = concentration(perfOf([pos("usina-a", 10), pos("usina-b", 10), pos("usina-c", 10)]), PLANTS);
    expect(c.level).toBe("baixa");
    expect(c.effectiveN).toBeCloseTo(3, 3);
    expect(c.byUf.map((u) => u.uf).sort()).toEqual(["BA", "GO", "MG"]);
    expect(c.implantacaoPct).toBeCloseTo(33.3333, 3);
  });

  it("maior posição ≥ 35 % é moderada e ≥ 50 % é alta", () => {
    expect(concentration(perfOf([pos("usina-a", 4), pos("usina-b", 3), pos("usina-c", 3)]), PLANTS).level).toBe("moderada");
    expect(concentration(perfOf([pos("usina-a", 6), pos("usina-b", 2), pos("usina-c", 2)]), PLANTS).level).toBe("alta");
  });

  it("carteira vazia: risco baixo, sem maior posição", () => {
    const c = concentration([], PLANTS);
    expect(c).toMatchObject({ level: "baixa", hhi: 0, effectiveN: 0, topSlug: null, byUf: [] });
  });
});

describe("calendário de distribuições", () => {
  it("lista saldo disponível, 6 meses estimados (dia 10) e o início previsto de usinas em obra", () => {
    const i = input([pos("usina-a", 10, { claimableBRL: 42 }), pos("usina-c", 4)]);
    const perf = buildPortfolioReport(i).plants;
    const { rows, next12mBRL } = distributionCalendar(i, perf);
    expect(rows[0]).toMatchObject({ date: "2026-12-12", kind: "disponivel", amountBRL: 42 });
    const est = rows.filter((r) => r.kind === "estimada");
    expect(est.map((r) => r.date)).toEqual(["2027-01-10", "2027-02-10", "2027-03-10", "2027-04-10", "2027-05-10", "2027-06-10"]);
    expect(est.every((r) => r.amountBRL === 150)).toBe(true);
    expect(rows.find((r) => r.kind === "inicio_previsto")).toMatchObject({ date: "2027-07-10", plants: ["USINA-C"] });
    // 12 meses de A (150) + 6 meses de C após jul/2027 (jul–dez: 6 × 60)
    expect(next12mBRL).toBe(150 * 12 + 60 * 6);
  });

  it("antes do dia 10, o mês corrente entra no calendário", () => {
    const i = input([pos("usina-a", 10)], [], { asOf: "2026-12-05T15:00:00.000Z" });
    const rows = distributionCalendar(i, buildPortfolioReport(i).plants).rows;
    expect(rows[0].date).toBe("2026-12-10");
  });
});

describe("relatório completo", () => {
  it("carteira vazia não quebra e orienta a começar pelo simulador", () => {
    const r = buildPortfolioReport(input([]));
    expect(r.totals).toMatchObject({ investedBRL: 0, plants: 0, projectedIrrPct: null, realizedYieldPct: null });
    expect(r.plants).toEqual([]);
    expect(r.calendar).toEqual([]);
    expect(r.advice.map((a) => a.id)).toEqual(["comecar"]);
    expect(r.summary[0]).toMatch(/ainda não tem posições/);
  });

  it("usina abaixo do P90 gera alerta primeiro; parecer sem promessa de retorno", () => {
    const i = input([pos("usina-a", 10), pos("usina-b", 10)], [...monthly("usina-a", 100, 6), ...monthly("usina-b", 160, 6)]);
    const r = buildPortfolioReport(i);
    const a = r.plants.find((p) => p.slug === "usina-a")!;
    expect(a.realizedYieldPct).toBeCloseTo(12, 4);
    expect(a.band).toBe("abaixo_p90");
    expect(r.plants.find((p) => p.slug === "usina-b")!.band).toBe("acima_p50");
    expect(r.advice[0]).toMatchObject({ id: "abaixo-p90-usina-a", level: "alerta" });
    const order = { alerta: 0, atencao: 1, info: 2, positivo: 3 };
    expect(r.advice.map((x) => order[x.level])).toEqual([...r.advice.map((x) => order[x.level])].sort((x, y) => x - y));
    const text = [...r.summary, ...r.advice.map((x) => `${x.title} ${x.text}`)].join(" ").toLowerCase();
    expect(text).not.toMatch(/garantid[oa]s?\b(?! resultados)|retorno certo|sem risco|lucro garantido/);
    expect(r.disclaimers.join(" ")).toMatch(/CVM/);
  });

  it("usina com geração por satélite ≥ 10 % abaixo do esperado gera atenção", () => {
    const plants = PLANTS.map((p) => (p.slug === "usina-a" ? { ...p, generation: { basis: "satelite" as const, year: 2025, months: 12, actualMWh: 880, expectedMWh: 1000, deltaPct: -12 } } : p));
    const r = buildPortfolioReport(input([pos("usina-a", 10)], [], { plants }));
    expect(r.advice.find((a) => a.id === "geracao-usina-a")?.level).toBe("atencao");
  });

  it("concentração sugere usina aberta de outro estado", () => {
    const r = buildPortfolioReport(input([pos("usina-a", 10)]));
    const c = r.advice.find((a) => a.id === "concentracao")!;
    expect(c.level).toBe("alerta");
    expect(c.action?.href).toBe("/usinas/usina-b"); // em operação e em outra UF; a encerrada nunca é sugerida
  });

  it("é função pura: mesma entrada → mesmo JSON canônico e mesmo hash", () => {
    const i = input([pos("usina-a", 10), pos("usina-c", 3, { pendingCotas: 2 })], monthly("usina-a", 150, 4));
    const h1 = portfolioReportHash(buildPortfolioReport(i));
    const h2 = portfolioReportHash(buildPortfolioReport(structuredClone(i)));
    expect(h1.hash).toBe(h2.hash);
    expect(h1.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(portfolioReportId(buildPortfolioReport(i), h1.hash)).toMatch(/^RC-123456-20261212-[A-F0-9]{6}$/);
  });
});

describe("demonstração", () => {
  const plants = Object.values(analysisFixturesBySlug).map(advisorPlantFromAnalysis);

  it("âncora do dia: 12h de Brasília, estável ao longo do dia", () => {
    expect(demoAsOf(new Date("2026-12-12T03:00:00Z")).toISOString()).toBe("2026-12-12T15:00:00.000Z");
    expect(demoAsOf(new Date("2026-12-13T02:59:00Z")).toISOString()).toBe("2026-12-12T15:00:00.000Z");
    expect(demoAsOf(new Date("2026-12-13T03:00:00Z")).toISOString()).toBe("2026-12-13T15:00:00.000Z");
  });

  it("é determinística e marcada como demonstração", () => {
    const a = demoPortfolio(plants, ASOF);
    const b = demoPortfolio(plants, ASOF);
    expect(a).toEqual(b);
    expect(a.positions.length).toBeGreaterThan(0);
    // usinas em implantação não recebem distribuições
    const building = new Set(plants.filter((p) => p.status === "implantacao").map((p) => p.slug));
    expect(a.txs.filter((t) => t.kind === "distribuicao" && building.has(t.slug))).toEqual([]);
    const r = buildPortfolioReport({ mode: "demo", asOf: ASOF, holder: null, positions: a.positions, txs: a.txs, plants, market: MARKET });
    expect(r.disclaimers[0]).toBe(DEMO_DISCLAIMER);
    expect(portfolioReportId(r, portfolioReportHash(r).hash)).toMatch(/^RC-DEMO-20261212-/);
  });
});

describe("geração real × esperada (satélite)", () => {
  const base = analysisFixturesBySlug["ufv-horizonte-azul"];

  it("sem dado de satélite do último ano: null", () => {
    expect(satelliteGenerationCheck({ ...base, resource: { ...base.resource, lastYear: undefined } } as PlantAnalysis)).toBeNull();
  });

  it("escala o P50 mensal pela irradiação medida, só após o comissionamento", () => {
    const clim = base.resource.monthly.ghiKWhM2Day;
    const a = {
      ...base,
      plant: { ...base.plant, status: "operacao", tech: { ...base.plant.tech, commissioning: "2025-07-01" } },
      resource: { ...base.resource, lastYear: { ...(base.resource.lastYear ?? {}), year: 2025, ghiKWhM2Day: clim.map((v) => v * 0.9) } },
    } as PlantAnalysis;
    const g = satelliteGenerationCheck(a)!;
    expect(g.months).toBe(6);
    expect(g.deltaPct).toBeCloseTo(-10, 1);
    expect(g.basis).toBe("satelite");
    expect(satelliteGenerationCheck({ ...a, plant: { ...a.plant, status: "implantacao" } } as PlantAnalysis)).toBeNull();
  });
});
