import { describe, expect, it } from "vitest";
import {
  downside,
  exceedanceRows,
  fundingMetrics,
  historyVsProjection,
  irrScale,
  offeringWindow,
  scenarioCards,
  sensitivityKey,
  simulateCotas,
} from "@/components/plant/dashboard/kpis";
import type { CashFlowYear, SensitivityRow } from "@/lib/types";

describe("painel da usina — janela da oferta", () => {
  const start = "2026-09-01T12:00:00Z";
  const end = "2026-12-15T23:59:59Z";
  it("sem datas = a definir", () => {
    expect(offeringWindow(undefined, undefined, 0)).toEqual({ phase: "tbd", days: null });
  });
  it("antes do início conta os dias até abrir", () => {
    expect(offeringWindow(start, end, Date.parse("2026-08-30T12:00:00Z"))).toEqual({ phase: "upcoming", days: 2 });
  });
  it("aberta conta os dias até encerrar (arredonda para cima)", () => {
    expect(offeringWindow(start, end, Date.parse("2026-12-13T12:00:00Z"))).toEqual({ phase: "open", days: 3 });
  });
  it("depois do fim = encerrada", () => {
    expect(offeringWindow(start, end, Date.parse("2027-01-01T00:00:00Z")).phase).toBe("closed");
  });
  it("só com início, aberta sem prazo", () => {
    expect(offeringWindow(start, undefined, Date.parse("2026-10-01T00:00:00Z"))).toEqual({ phase: "open", days: null });
  });
});

describe("painel da usina — captação", () => {
  it("calcula percentual, meta mínima e restantes", () => {
    const m = fundingMetrics(2800, 5000, 2000);
    expect(m.pct).toBeCloseTo(56);
    expect(m.softCapPct).toBeCloseTo(40);
    expect(m.softCapReached).toBe(true);
    expect(m.toSoftCap).toBe(0);
    expect(m.remaining).toBe(2200);
  });
  it("limita valores fora da faixa e não divide por zero", () => {
    const m = fundingMetrics(-5, 0, 10);
    expect(m.total).toBe(1);
    expect(m.sold).toBe(0);
    expect(m.pct).toBe(0);
    expect(m.softCapReached).toBe(false);
    expect(fundingMetrics(9999, 100, 50).pct).toBe(100);
  });
  it("informa quanto falta para a meta mínima", () => {
    expect(fundingMetrics(300, 1000, 500).toSoftCap).toBe(200);
  });
});

describe("painel da usina — faixa de TIR", () => {
  it("põe P10 < P50 < P90 em ordem na régua, com folga nas pontas", () => {
    const s = irrScale(11, 14, 17, 12)!;
    expect(s.min).toBeLessThan(11);
    expect(s.max).toBeGreaterThan(17);
    expect(s.p10!).toBeGreaterThan(0);
    expect(s.p10!).toBeLessThan(s.p50!);
    expect(s.p50!).toBeLessThan(s.p90!);
    expect(s.p90!).toBeLessThan(100);
    expect(s.cdi!).toBeGreaterThan(s.p10!);
  });
  it("ignora valores não finitos", () => {
    const s = irrScale(NaN, 14, 17, 12)!;
    expect(s.p10).toBeNull();
    expect(irrScale(NaN, NaN, NaN, NaN)).toBeNull();
  });
});

describe("painel da usina — geração", () => {
  it("linhas de excedência com desvio sobre o P50", () => {
    const rows = exceedanceRows({ annualP50MWh: 1000, p75MWh: 960, p90MWh: 900, p90TenYearMWh: 950, p99MWh: 820 });
    expect(rows.map((r) => r.key)).toEqual(["p50", "p75", "p90y10", "p90", "p99"]);
    expect(rows[0].vsP50Pct).toBe(0);
    expect(rows[0].widthPct).toBe(100);
    expect(rows[3].vsP50Pct).toBeCloseTo(-10);
    expect(rows[4].widthPct).toBeCloseTo(82);
  });
  it("compara histórico × projeção só nos meses com histórico", () => {
    const proj = Array(12).fill(100);
    const hist = [null, null, 110, 90, 105, 95, null, null, null, null, null, null];
    const c = historyVsProjection(hist, proj)!;
    expect(c.months).toBe(4);
    expect(c.historyMWh).toBe(400);
    expect(c.projectionMWh).toBe(400);
    expect(c.deviationPct).toBeCloseTo(0);
    expect(historyVsProjection([110, ...Array(11).fill(null)], proj)!.deviationPct).toBeCloseTo(10);
  });
  it("sem histórico comparável devolve null", () => {
    expect(historyVsProjection(null, [1])).toBeNull();
    expect(historyVsProjection([null, null], [1, 1])).toBeNull();
  });
});

describe("painel da usina — cenários e sensibilidade", () => {
  it("ordena conservador → base → otimista", () => {
    const f = {
      irrNominalPct: 14,
      perCota: { priceBRL: 1000, firstYearIncomeBRL: 0, avgMonthlyIncomeBRL: 20, totalIncomeBRL: 0 },
      scenarios: [
        { name: "otimista" as const, energyMult: 1.1, irrNominalPct: 16, avgMonthlyPerCotaBRL: 23 },
        { name: "base" as const, energyMult: 1, irrNominalPct: 14, avgMonthlyPerCotaBRL: 20 },
        { name: "conservador" as const, energyMult: 0.9, irrNominalPct: 12, avgMonthlyPerCotaBRL: 17 },
      ],
    };
    expect(scenarioCards(f).map((s) => s.name)).toEqual(["conservador", "base", "otimista"]);
  });
  it("sem cenários no modelo mostra só a base", () => {
    const c = scenarioCards({ irrNominalPct: 14, perCota: { priceBRL: 1000, firstYearIncomeBRL: 0, avgMonthlyIncomeBRL: 20, totalIncomeBRL: 0 } });
    expect(c).toEqual([{ name: "base", energyMult: 1, irrNominalPct: 14, avgMonthlyPerCotaBRL: 20 }]);
  });
  it("reconhece as variáveis do tornado pelo rótulo", () => {
    expect(sensitivityKey("Geração de energia")).toBe("generation");
    expect(sensitivityKey("Tarifa de energia (nível tarifário)")).toBe("tariff");
    expect(sensitivityKey("Fio B (Lei 14.300/2022)")).toBe("fioB");
    expect(sensitivityKey("Outra coisa")).toBeNull();
  });
  it("pega o lado desfavorável de uma variável", () => {
    const rows: SensitivityRow[] = [
      { variable: "Geração de energia", lowLabel: "−10 %", highLabel: "+10 %", irrLowPct: 12.1, irrHighPct: 15.8, npvLowBRL: 0, npvHighBRL: 0 },
      { variable: "CAPEX (captação necessária)", lowLabel: "−10 %", highLabel: "+10 %", irrLowPct: 15.5, irrHighPct: 12.6, npvLowBRL: 0, npvHighBRL: 0 },
    ];
    expect(downside(rows, "generation", 14)).toMatchObject({ irrPct: 12.1 });
    expect(downside(rows, "generation", 14)!.deltaPp).toBeCloseTo(-1.9);
    expect(downside(rows, "capex", 14)!.irrPct).toBe(12.6);
    expect(downside(rows, "fioB", 14)).toBeNull();
  });
});

describe("painel da usina — simulador", () => {
  const flow = (year: number, net: number): CashFlowYear => ({
    year,
    calendarYear: 2026 + year,
    energyMWh: 0,
    priceBRLPerKWh: 0,
    fioBChargedPct: 0,
    revenueBRL: 0,
    taxesBRL: 0,
    opexBRL: 0,
    capexBRL: 0,
    netCashFlowBRL: net,
    cumulativeBRL: 0,
    discountedCashFlowBRL: 0,
  });
  const flows = [flow(0, -1_000_000), ...Array.from({ length: 10 }, (_, i) => flow(i + 1, 200_000))];

  it("renda proporcional à participação e payback interpolado", () => {
    const r = simulateCotas(flows, 10, 1000, 1000); // 1 % da SPE, R$ 10 mil
    expect(r.invested).toBe(10_000);
    expect(r.share).toBeCloseTo(0.01);
    expect(r.firstYear).toBeCloseTo(2000);
    expect(r.total).toBeCloseTo(20_000);
    expect(r.avgMonthly).toBeCloseTo(20_000 / 120);
    expect(r.payback).toBeCloseTo(5);
    expect(r.multiple).toBeCloseTo(2);
    expect(r.years).toBe(10);
  });
  it("sem retorno do capital no horizonte, payback = null", () => {
    const r = simulateCotas(flows, 10, 1000, 5000);
    expect(r.payback).toBeNull();
  });
});
