/**
 * Relatório Consultivo de Performance da carteira — cálculo PURO (sem rede, sem relógio):
 * mesma entrada → mesmo relatório. Roda no cliente (página /portfolio/relatorio) e no servidor (PDF).
 *
 * O "parecer do assessor" é um conjunto de regras objetivas e auditáveis (concentração, desempenho
 * vs. P50/P90, saldo disponível, Fio B, liquidez). Tem caráter educativo: não é recomendação
 * individual de investimento nem considera o perfil (suitability) da pessoa.
 */
import { FIXED_INCOME_TAX_RATE, cdiPathPct, geometricMeanPct, longTermNominalPct, poupancaAnnualPct } from "@/lib/finance/benchmarks";
import { fioBChargedPct } from "@/lib/finance/regulation";
import { fmtBRL, fmtDate, fmtNum, fmtPct } from "@/lib/report/format";
import type { MarketRates } from "@/lib/types";
import type {
  Advice,
  AdvisorMarket,
  AdvisorPlant,
  AdvisorPosition,
  BenchmarkRow,
  CalendarRow,
  Concentration,
  PerformanceBand,
  PlantPerformance,
  PortfolioReport,
  PortfolioReportInput,
  RealizedComparison,
  RiskLevel,
} from "./types";

const DAY_MS = 86_400_000;
const MONTH_DAYS = 30.4375;
/** dia do mês usado para estimar a data das distribuições mensais */
export const DISTRIBUTION_DAY = 10;
/** meses mínimos de histórico para calcular o yield realizado */
export const MIN_HISTORY_MONTHS = 2;
/** a partir de quanto a maior posição caracteriza concentração alta / moderada, % */
export const CONCENTRATION_HIGH_PCT = 50;
export const CONCENTRATION_MODERATE_PCT = 35;

export const BAND_LABEL: Record<PerformanceBand, string> = {
  acima_p50: "No esperado ou acima (≥ P50)",
  entre_p90_p50: "Entre o conservador e o esperado",
  abaixo_p90: "Abaixo do conservador (< P90)",
  sem_historico: "Sem histórico suficiente",
};

export const RISK_LABEL: Record<RiskLevel, string> = { baixa: "Baixa", moderada: "Moderada", alta: "Alta" };

/** Avisos regulatórios — mesmo padrão do relatório de auditoria das usinas. */
export const PORTFOLIO_DISCLAIMERS: readonly string[] = [
  "Parecer automatizado e educativo: as observações seguem regras objetivas e públicas, não consideram seu perfil de investidor (suitability) e não constituem recomendação individual, consultoria nem oferta de valores mobiliários.",
  "Projeções não são garantia: rentabilidade projetada ou passada não assegura resultados futuros; há risco de geração abaixo do esperado, mudança regulatória, inadimplência de assinantes e perda do capital.",
  "CVM: ofertas públicas exigem registro ou dispensa na CVM; o crowdfunding de investimento segue a Resolução CVM 88/2022, por plataforma ou intermediário autorizado pela CVM.",
  "Lei 14.300/2022: a cobrança gradual da TUSD Fio B sobre a energia compensada (art. 27) e o direito adquirido até 2045 (art. 26) já estão considerados nas projeções de cada usina.",
  "Tributação: valores de distribuição são brutos; confirme o tratamento tributário com seu contador. As alternativas de renda fixa consideram IR conforme a tabela regressiva quando indicado.",
  "Ativos digitais: dependem de contratos inteligentes, da rede, de stablecoins e da guarda das suas chaves; a liquidez das cotas é restrita (circulam só entre carteiras com KYC aprovado).",
];

/** Leitura correta da comparação realizada (distribuições × juros da renda fixa). */
export const REALIZED_NOTE =
  "As distribuições da usina devolvem, ao longo do prazo, também o capital investido (a cota não é resgatada no fim), enquanto a renda fixa paga só juros e devolve o principal no vencimento. Por isso, receber mais que o CDI no período não significa, sozinho, render mais: a comparação de longo prazo correta é a TIR.";

export const DEMO_DISCLAIMER = "DEMONSTRAÇÃO: carteira fictícia gerada para apresentar o relatório. Nenhuma posição, valor ou data deste documento é real.";

// ─── utilitários ────────────────────────────────────────────────────────────────────────────

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10_000) / 10_000;

/** Alíquota de IR da renda fixa pela tabela regressiva (Lei 11.033/2004), % */
export function irRegressivoPct(days: number): number {
  if (days <= 180) return 22.5;
  if (days <= 360) return 20;
  if (days <= 720) return 17.5;
  return FIXED_INCOME_TAX_RATE * 100;
}

/** Média ponderada; null se o peso total for zero ou não houver valores finitos. */
export function weightedMean(pairs: { value: number | null; weight: number }[]): number | null {
  const ok = pairs.filter((p) => p.value !== null && Number.isFinite(p.value) && p.weight > 0);
  const w = sum(ok.map((p) => p.weight));
  return w > 0 ? sum(ok.map((p) => (p.value as number) * p.weight)) / w : null;
}

/** Índice Herfindahl-Hirschman a partir de pesos (frações que somam 1). */
export function herfindahl(weights: number[]): number {
  return sum(weights.map((w) => w * w));
}

export function shortAddress(a: string | null): string {
  if (!a) return "—";
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** dia 10 do mês `offset` meses depois de `from` (UTC) */
function distributionDate(from: Date, offset: number): Date {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + offset, DISTRIBUTION_DAY));
}

/** primeira data de distribuição estimada de uma usina em implantação: mês seguinte ao comissionamento */
export function firstDistributionDate(p: Pick<AdvisorPlant, "commissioning">): Date {
  const c = new Date(p.commissioning);
  return new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, DISTRIBUTION_DAY));
}

/** Classifica o yield realizado na faixa P90–P50 projetada. */
export function classifyBand(realized: number | null, p50: number, p90: number | null): PerformanceBand {
  if (realized === null || !Number.isFinite(realized)) return "sem_historico";
  const lo = p90 ?? p50 * 0.9;
  if (realized >= p50 * 0.995) return "acima_p50";
  if (realized >= lo) return "entre_p90_p50";
  return "abaixo_p90";
}

// ─── blocos do relatório ────────────────────────────────────────────────────────────────────

/**
 * Yield de caixa realizado, anualizado (% a.a.):
 *  - com distribuições datadas (≥ 2): média mensal × 12 ÷ valor investido;
 *  - senão, (recebido + disponível) ÷ meses desde o primeiro aporte (menos o 1º mês, sem distribuição).
 * Null para usinas em implantação ou com menos de MIN_HISTORY_MONTHS de histórico.
 */
export function realizedYieldPct(input: PortfolioReportInput, pos: AdvisorPosition, plant: AdvisorPlant): number | null {
  if (plant.status === "implantacao" || pos.investedBRL <= 0) return null;
  const mine = input.txs.filter((t) => t.slug === pos.slug);
  const dist = mine.filter((t) => t.kind === "distribuicao");
  if (dist.length >= MIN_HISTORY_MONTHS) {
    return (sum(dist.map((t) => t.amountBRL)) / dist.length) * 12 / pos.investedBRL * 100;
  }
  const first = mine.filter((t) => t.kind === "aporte").map((t) => t.at).sort()[0];
  if (!first) return null;
  const months = (Date.parse(input.asOf) - Date.parse(first)) / DAY_MS / MONTH_DAYS - 1;
  const got = pos.receivedBRL + pos.claimableBRL;
  if (months < MIN_HISTORY_MONTHS || got <= 0) return null;
  return (got / months) * 12 / pos.investedBRL * 100;
}

function plantPerformance(input: PortfolioReportInput, totalInvested: number): PlantPerformance[] {
  const year = new Date(input.asOf).getUTCFullYear();
  const out: PlantPerformance[] = [];
  for (const pos of input.positions) {
    const plant = input.plants.find((p) => p.slug === pos.slug);
    if (!plant) continue;
    const yieldP50 = plant.cotaPriceBRL > 0 ? (plant.monthlyPerCotaBRL * 12 / plant.cotaPriceBRL) * 100 : 0;
    const yieldP90 = plant.monthlyPerCotaP90BRL !== null && plant.cotaPriceBRL > 0 ? (plant.monthlyPerCotaP90BRL * 12 / plant.cotaPriceBRL) * 100 : null;
    const realized = realizedYieldPct(input, pos, plant);
    out.push({
      slug: plant.slug,
      name: plant.name,
      municipio: plant.municipio,
      uf: plant.uf,
      status: plant.status,
      illustrative: plant.illustrative,
      cotas: pos.cotas,
      pendingCotas: pos.pendingCotas,
      weightPct: totalInvested > 0 ? r4((pos.investedBRL / totalInvested) * 100) : 0,
      investedBRL: r2(pos.investedBRL),
      receivedBRL: r2(pos.receivedBRL),
      claimableBRL: r2(pos.claimableBRL),
      monthlyEstBRL: r2((pos.cotas + pos.pendingCotas) * plant.monthlyPerCotaBRL),
      realizedYieldPct: realized === null ? null : r4(realized),
      yieldP50Pct: r4(yieldP50),
      yieldP90Pct: yieldP90 === null ? null : r4(yieldP90),
      band: classifyBand(realized, yieldP50, yieldP90),
      irrPct: plant.irrNominalPct,
      generation: plant.generation,
      fioB: { year, chargedPct: fioBChargedPct(plant.accessRequestYear, year), grandfathered: plant.accessRequestYear <= 2022 },
    });
  }
  return out.sort((a, b) => b.investedBRL - a.investedBRL || a.slug.localeCompare(b.slug));
}

/** Completa os campos que os modelos de benchmark não usam (só juros/inflação importam aqui). */
function asMarketRates(m: AdvisorMarket): MarketRates {
  return { ...m, ipca12mPct: m.ipcaLongTermPct, usdBrl: 0, usdtBrl: 0, provenance: [] };
}

export function marketView(m: AdvisorMarket) {
  return {
    ...m,
    cdiNetPct: r4(m.cdiPct * (1 - FIXED_INCOME_TAX_RATE)),
    poupancaPct: r4(poupancaAnnualPct(m.selicPct)),
    ipcaPlusPct: r4(longTermNominalPct(asMarketRates(m))),
  };
}

export function projectedBenchmarks(market: AdvisorMarket, portfolioIrrPct: number | null, horizonYears = 25): BenchmarkRow[] {
  const mv = marketView(market);
  const cdiAvg = geometricMeanPct(cdiPathPct(asMarketRates(market), horizonYears));
  const diff = (v: number) => (portfolioIrrPct === null ? null : r4(portfolioIrrPct - v));
  const rows: BenchmarkRow[] = [];
  if (portfolioIrrPct !== null) {
    rows.push({ key: "carteira", name: "Sua carteira (TIR projetada, P50)", annualPct: r4(portfolioIrrPct), diffPp: null, note: "Média das TIRs nominais das usinas, ponderada pelo valor investido; bruta de IR do investidor." });
  }
  rows.push(
    { key: "cdi", name: "CDI hoje (CDB 100 % do CDI)", annualPct: r4(market.cdiPct), diffPp: diff(market.cdiPct), note: `Taxa atual, bruta. Para o horizonte de ${horizonYears} anos, o modelo projeta CDI médio de ${fmtPct(cdiAvg)} a.a. (convergência à taxa neutra).` },
    { key: "cdi_liquido", name: "CDI líquido de IR (15 %)", annualPct: mv.cdiNetPct, diffPp: diff(mv.cdiNetPct), note: "Alíquota mínima da tabela regressiva (prazo acima de 720 dias)." },
    { key: "tesouro_selic", name: "Tesouro Selic", annualPct: r4(market.selicPct), diffPp: diff(market.selicPct), note: "Selic meta, bruta; IR regressivo no resgate e taxa de custódia da B3 não incluídos." },
    { key: "ipca_mais", name: "Tesouro IPCA+ (longo prazo)", annualPct: mv.ipcaPlusPct, diffPp: diff(mv.ipcaPlusPct), note: `Juro real de ${fmtPct(market.realRatePct, 2)} + IPCA de longo prazo de ${fmtPct(market.ipcaLongTermPct)}, bruto, levado ao vencimento.` },
    { key: "poupanca", name: "Poupança", annualPct: mv.poupancaPct, diffPp: diff(mv.poupancaPct), note: "Regra da Lei 12.703/2012 com TR ≈ 0; isenta de IR para pessoa física." },
  );
  return rows;
}

/**
 * Custo de oportunidade realizado: quanto os mesmos aportes (com as datas reais) teriam rendido
 * de juros no CDI e na poupança até `asOf`, comparado às distribuições recebidas + disponíveis.
 */
export function realizedComparison(input: PortfolioReportInput): RealizedComparison | null {
  const now = Date.parse(input.asOf);
  const flows = input.txs
    .filter((t) => t.kind === "aporte" || t.kind === "desistencia" || t.kind === "reembolso")
    .map((t) => ({ sign: t.kind === "aporte" ? 1 : -1, amount: t.amountBRL, days: Math.max(0, (now - Date.parse(t.at)) / DAY_MS) }));
  const aportes = flows.filter((f) => f.sign > 0);
  if (aportes.length === 0) return null;
  const days = Math.max(...aportes.map((f) => f.days));
  if (days < 1) return null;
  const cdi = input.market.cdiPct / 100;
  const poup = poupancaAnnualPct(input.market.selicPct) / 100;
  let gross = 0;
  let net = 0;
  let poupanca = 0;
  for (const f of flows) {
    const g = f.sign * f.amount * ((1 + cdi) ** (f.days / 365) - 1);
    gross += g;
    net += g * (1 - irRegressivoPct(f.days) / 100);
    poupanca += f.sign * f.amount * ((1 + poup) ** (f.days / 365) - 1);
  }
  return {
    days: Math.round(days),
    portfolioBRL: r2(sum(input.positions.map((p) => p.receivedBRL + p.claimableBRL))),
    cdiGrossBRL: r2(Math.max(0, gross)),
    cdiNetBRL: r2(Math.max(0, net)),
    poupancaBRL: r2(Math.max(0, poupanca)),
  };
}

export function concentration(perf: PlantPerformance[], plants: AdvisorPlant[]): Concentration {
  const total = sum(perf.map((p) => p.investedBRL));
  const w = perf.map((p) => (total > 0 ? p.investedBRL / total : 0));
  const hhi = herfindahl(w);
  const top = perf[0] ?? null;
  const ufMap = new Map<string, number>();
  perf.forEach((p, i) => ufMap.set(p.uf, (ufMap.get(p.uf) ?? 0) + w[i]));
  const byUf = [...ufMap.entries()].map(([uf, x]) => ({ uf, weightPct: r4(x * 100) })).sort((a, b) => b.weightPct - a.weightPct || a.uf.localeCompare(b.uf));
  const topPct = top ? top.weightPct : 0;
  const ufTop = byUf[0]?.weightPct ?? 0;
  const level: RiskLevel =
    perf.length === 0 ? "baixa" : perf.length === 1 || topPct >= CONCENTRATION_HIGH_PCT ? "alta" : topPct >= CONCENTRATION_MODERATE_PCT || ufTop >= 70 ? "moderada" : "baixa";
  const plantOf = (slug: string) => plants.find((p) => p.slug === slug);
  return {
    hhi: r4(hhi),
    effectiveN: hhi > 0 ? r4(1 / hhi) : 0,
    topSlug: top?.slug ?? null,
    topName: top?.name ?? null,
    topWeightPct: topPct,
    byUf,
    implantacaoPct: r4(sum(perf.filter((p) => p.status === "implantacao").map((p) => p.weightPct))),
    level,
    probIrrBelowCdiPct: r4(weightedMean(perf.map((p) => ({ value: plantOf(p.slug)?.probIrrBelowCdiPct ?? null, weight: p.investedBRL }))) ?? 0),
    irrP10Pct: r4(weightedMean(perf.map((p) => ({ value: plantOf(p.slug)?.irrP10Pct ?? null, weight: p.investedBRL }))) ?? 0),
  };
}

/**
 * Calendário: saldo disponível agora, as próximas 6 distribuições mensais estimadas (dia 10, cenário
 * P50, só cotas já entregues) e o início previsto das usinas em implantação. Também devolve o total
 * estimado para os próximos 12 meses.
 */
export function distributionCalendar(input: PortfolioReportInput, perf: PlantPerformance[]): { rows: CalendarRow[]; next12mBRL: number } {
  const asOf = new Date(input.asOf);
  const rows: CalendarRow[] = [];
  const claim = perf.filter((p) => p.claimableBRL > 0);
  if (claim.length) {
    rows.push({ date: isoDay(asOf), kind: "disponivel", amountBRL: r2(sum(claim.map((p) => p.claimableBRL))), plants: claim.map((p) => p.name), note: "Disponível para saque agora, na sua carteira." });
  }
  const plantOf = (slug: string) => input.plants.find((p) => p.slug === slug)!;
  let next12 = 0;
  // o mês corrente conta se o dia de distribuição ainda não passou
  const startOffset = asOf.getUTCDate() < DISTRIBUTION_DAY ? 0 : 1;
  for (let k = 0; k < 12; k++) {
    const date = distributionDate(asOf, startOffset + k);
    let amount = 0;
    const names: string[] = [];
    for (const p of perf) {
      if (p.cotas <= 0 || p.status === "encerrada") continue;
      const pl = plantOf(p.slug);
      if (p.status === "implantacao" && firstDistributionDate(pl) > date) continue;
      amount += p.cotas * pl.monthlyPerCotaBRL;
      names.push(p.name);
    }
    next12 += amount;
    if (k < 6 && amount > 0) rows.push({ date: isoDay(date), kind: "estimada", amountBRL: r2(amount), plants: names, note: "Estimativa P50; a data efetiva depende do fechamento mensal da usina." });
  }
  for (const p of perf.filter((x) => x.status === "implantacao")) {
    const first = firstDistributionDate(plantOf(p.slug));
    if (first > asOf) {
      rows.push({ date: isoDay(first), kind: "inicio_previsto", amountBRL: null, plants: [p.name], note: `Primeira distribuição prevista após o comissionamento (${fmtDate(plantOf(p.slug).commissioning)}); atrasos de obra adiam o início.` });
    }
  }
  const pend = perf.filter((p) => p.pendingCotas > 0);
  if (pend.length) {
    rows.push({ date: isoDay(asOf), kind: "inicio_previsto", amountBRL: null, plants: pend.map((p) => p.name), note: "Cotas em custódia na oferta: passam a render após o encerramento e a entrega das cotas." });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
  return { rows, next12mBRL: r2(next12) };
}

// ─── texto: resumo executivo e parecer ──────────────────────────────────────────────────────

function executiveSummary(r: Omit<PortfolioReport, "summary" | "advice" | "disclaimers">): string[] {
  const t = r.totals;
  if (r.plants.length === 0) {
    return [
      "Você ainda não tem posições em usinas nesta carteira. Este relatório passa a acompanhar valor investido, rendimentos, desempenho por usina e riscos assim que houver o primeiro aporte.",
      `Para começar, compare usinas na vitrine e simule o valor que faz sentido para você. Referência de mercado hoje: CDI de ${fmtPct(r.market.cdiPct, 2)} a.a. e Selic de ${fmtPct(r.market.selicPct, 2)} a.a.`,
    ];
  }
  const out: string[] = [];
  const asOf = fmtDate(r.asOf);
  out.push(
    `Sua carteira soma ${fmtBRL(t.investedBRL)} investidos em ${fmtNum(t.plants)} ${t.plants === 1 ? "usina" : "usinas"} (${fmtNum(t.cotas + t.pendingCotas)} cotas). Até ${asOf}, você recebeu ${fmtBRL(t.receivedBRL)} em distribuições` +
      (t.claimableBRL > 0 ? ` e tem ${fmtBRL(t.claimableBRL)} disponíveis para saque.` : "."),
  );
  const withHist = r.plants.filter((p) => p.band !== "sem_historico");
  if (t.realizedYieldPct !== null && withHist.length) {
    const below = withHist.filter((p) => p.band === "abaixo_p90").length;
    const above = withHist.filter((p) => p.band === "acima_p50").length;
    const verdict =
      below > 0
        ? `${below === 1 ? "uma usina está" : `${below} usinas estão`} abaixo do cenário conservador (P90) e merece${below === 1 ? "" : "m"} acompanhamento`
        : above === withHist.length
          ? "todas as usinas com histórico estão no cenário esperado (P50) ou acima"
          : "o resultado está dentro da faixa entre o cenário conservador (P90) e o esperado (P50)";
    out.push(`Nas usinas em operação, o rendimento de caixa realizado foi de ${fmtPct(t.realizedYieldPct)} a.a. contra ${fmtPct(t.yieldP50Pct)} a.a. projetados (P50): ${verdict}.`);
  } else {
    out.push("Ainda não há histórico de distribuições suficiente para comparar o realizado com o projetado; a comparação aparece após dois meses de distribuições.");
  }
  if (t.projectedIrrPct !== null) {
    const d = t.projectedIrrPct - r.market.cdiPct;
    out.push(
      `A rentabilidade projetada da carteira (TIR média ponderada de ${fmtPct(t.projectedIrrPct)} a.a.) está ${fmtNum(Math.abs(d), 1)} p.p. ${d >= 0 ? "acima" : "abaixo"} do CDI atual (${fmtPct(r.market.cdiPct, 2)} a.a.). É projeção de modelo, não garantia.`,
    );
  }
  const c = r.concentration;
  out.push(
    `Concentração ${RISK_LABEL[c.level].toLowerCase()}: a maior posição (${c.topName}) representa ${fmtPct(c.topWeightPct, 0)} do valor investido` +
      (c.implantacaoPct > 0 ? ` e ${fmtPct(c.implantacaoPct, 0)} está em usinas ainda em implantação.` : "."),
  );
  if (t.next12mBRL > 0) out.push(`Nos próximos 12 meses, a estimativa de distribuições é de ${fmtBRL(t.next12mBRL)} (cenário P50, cotas já entregues).`);
  return out;
}

function adviceFor(input: PortfolioReportInput, r: Omit<PortfolioReport, "summary" | "advice" | "disclaimers">): Advice[] {
  const out: Advice[] = [];
  const t = r.totals;
  const open = input.plants.filter((p) => p.status !== "encerrada");
  const owned = new Set(r.plants.map((p) => p.slug));

  if (r.plants.length === 0) {
    out.push({
      id: "comecar",
      level: "info",
      title: "Comece pela simulação",
      text: `Compare as usinas abertas e simule quantas cotas cabem no seu planejamento. O investimento mínimo começa em ${fmtBRL(Math.min(...open.map((p) => p.minCotas * p.cotaPriceBRL)), 0)}.`,
      action: { label: "Abrir o simulador", href: "/simulador" },
    });
  }

  if (t.claimableBRL > 0) {
    out.push({ id: "saque", level: "info", title: "Rendimentos disponíveis", text: `Há ${fmtBRL(t.claimableBRL)} disponíveis para saque em USDT. Os valores ficam reservados para você no contrato; sacar não altera suas cotas.`, action: { label: "Ir para o portfólio", href: "/portfolio" } });
  }

  // desempenho por usina
  for (const p of r.plants.filter((x) => x.band === "abaixo_p90")) {
    out.push({
      id: `abaixo-p90-${p.slug}`,
      level: "alerta",
      title: `${p.name}: abaixo do cenário conservador`,
      text: `Rendimento realizado de ${fmtPct(p.realizedYieldPct)} a.a. contra ${fmtPct(p.yieldP90Pct)} (P90) e ${fmtPct(p.yieldP50Pct)} (P50). Antes de qualquer decisão, leia o relatório de auditoria da usina e acompanhe os próximos fechamentos: meses de baixa irradiação, manutenção e inadimplência de assinantes podem explicar desvios temporários.`,
      action: { label: "Ver a usina", href: `/usinas/${p.slug}` },
    });
  }
  const good = r.plants.filter((x) => x.band === "acima_p50");
  if (good.length) {
    out.push({ id: "acima-p50", level: "positivo", title: "Desempenho em linha com o esperado", text: `${good.map((p) => p.name).join(", ")} ${good.length === 1 ? "distribui" : "distribuem"} no cenário P50 ou acima. Desempenho passado não garante resultados futuros.` });
  }
  for (const p of r.plants.filter((x) => x.generation && x.generation.deltaPct <= -10)) {
    out.push({
      id: `geracao-${p.slug}`,
      level: "atencao",
      title: `${p.name}: geração abaixo da média`,
      text: `Com a irradiação medida por satélite em ${p.generation!.year}, a geração estimada ficou ${fmtPct(Math.abs(p.generation!.deltaPct))} abaixo do esperado. Anos com menos sol são normais dentro da faixa P90; o modelo já considera essa variabilidade.`,
    });
  }

  // concentração e diversificação
  const c = r.concentration;
  if (r.plants.length > 0 && c.level !== "baixa") {
    const ufs = new Set(r.plants.map((p) => p.uf));
    const cands = open
      .filter((p) => !owned.has(p.slug))
      .sort((a, b) => Number(ufs.has(a.uf)) - Number(ufs.has(b.uf)) || (a.status === "operacao" ? 0 : 1) - (b.status === "operacao" ? 0 : 1) || a.slug.localeCompare(b.slug));
    const sug = cands[0];
    out.push({
      id: "concentracao",
      level: c.level === "alta" ? "alerta" : "atencao",
      title: c.level === "alta" ? "Concentração elevada" : "Concentração moderada",
      text:
        `${c.topName} responde por ${fmtPct(c.topWeightPct, 0)} do valor investido (número efetivo de posições: ${fmtNum(c.effectiveN, 1)}). ` +
        "Distribuir novos aportes entre usinas de estados, distribuidoras e fases diferentes reduz o impacto de um problema isolado" +
        (sug ? `; uma opção a avaliar é ${sug.name} (${sug.municipio}/${sug.uf}).` : "."),
      ...(sug ? { action: { label: `Conhecer ${sug.name}`, href: `/usinas/${sug.slug}` } } : {}),
    });
  }
  if (c.implantacaoPct >= 40) {
    out.push({ id: "implantacao", level: "atencao", title: "Exposição a usinas em obra", text: `${fmtPct(c.implantacaoPct, 0)} da carteira está em usinas ainda em implantação: a renda só começa após o comissionamento e atrasos adiam as distribuições. Equilibrar com usinas já em operação antecipa a renda.` });
  }
  if (c.probIrrBelowCdiPct >= 25) {
    out.push({ id: "risco-cdi", level: "atencao", title: "Chance relevante de render menos que o CDI", text: `Nas simulações de Monte Carlo das usinas, a chance ponderada de a TIR ficar abaixo do CDI é de ${fmtPct(c.probIrrBelowCdiPct, 0)} (P10 ponderado de ${fmtPct(c.irrP10Pct)} a.a.). Considere esse risco ao definir quanto alocar.` });
  }

  // reinvestimento
  const cash = t.receivedBRL + t.claimableBRL;
  const reinvest = open
    .filter((p) => cash >= p.minCotas * p.cotaPriceBRL)
    .sort((a, b) => Number(owned.has(a.slug)) - Number(owned.has(b.slug)) || a.slug.localeCompare(b.slug))[0];
  if (reinvest) {
    const n = Math.floor(cash / reinvest.cotaPriceBRL);
    out.push({
      id: "reinvestimento",
      level: "info",
      title: "Reinvestimento",
      text: `Os rendimentos acumulados (${fmtBRL(cash)}) equivalem a ${fmtNum(n)} ${n === 1 ? "cota" : "cotas"} de ${reinvest.name}. Reinvestir aumenta a renda futura, mas também a exposição ao mesmo tipo de risco; se for usar o dinheiro em breve, prefira mantê-lo em liquidez.`,
      action: { label: "Simular o reinvestimento", href: `/simulador?usina=${reinvest.slug}&cotas=${Math.max(reinvest.minCotas, n)}` },
    });
  }

  // custódia
  const pend = r.plants.filter((p) => p.pendingCotas > 0);
  if (pend.length) {
    out.push({ id: "custodia", level: "info", title: "Cotas em custódia", text: `${fmtNum(t.pendingCotas)} cotas aguardam o encerramento da oferta (${pend.map((p) => p.name).join(", ")}). Até lá, o pagamento fica no contrato; cada aporte pode ser desistido em até 5 dias, com devolução integral.` });
  }

  // Fio B
  const fio = r.plants.filter((p) => !p.fioB.grandfathered);
  if (fio.length) {
    out.push({ id: "fio-b", level: "info", title: "Regra do Fio B (Lei 14.300/2022)", text: `${fio.map((p) => p.name).join(", ")} ${fio.length === 1 ? "paga" : "pagam"} ${fmtPct(fio[0].fioB.chargedPct, 0)} do Fio B em ${fio[0].fioB.year}, chegando a 100 % a partir de 2029 (premissa conservadora). O efeito já está nas projeções.` });
  }

  // liquidez (sempre)
  if (r.plants.length > 0) {
    const horizon = Math.max(...input.plants.filter((p) => owned.has(p.slug)).map((p) => p.horizonYears));
    out.push({ id: "liquidez", level: "info", title: "Liquidez e horizonte", text: `As cotas são um investimento de longo prazo (até ${fmtNum(horizon)} anos de distribuições) e só circulam entre carteiras com KYC aprovado, sem garantia de recompra. Mantenha sua reserva de emergência em aplicações de liquidez diária.` });
  }

  const order: Record<Advice["level"], number> = { alerta: 0, atencao: 1, info: 2, positivo: 3 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// ─── API ────────────────────────────────────────────────────────────────────────────────────

export function buildPortfolioReport(input: PortfolioReportInput): PortfolioReport {
  const positions = input.positions.filter((p) => p.cotas + p.pendingCotas > 0 || p.receivedBRL + p.claimableBRL > 0);
  const clean: PortfolioReportInput = { ...input, positions };
  const totalInvested = sum(positions.map((p) => p.investedBRL));
  const perf = plantPerformance(clean, totalInvested);
  const conc = concentration(perf, input.plants);
  const cal = distributionCalendar(clean, perf);
  const operating = perf.filter((p) => p.status !== "implantacao");
  const projectedIrr = weightedMean(perf.map((p) => ({ value: p.irrPct, weight: p.investedBRL })));
  const base: Omit<PortfolioReport, "summary" | "advice" | "disclaimers"> = {
    version: 1,
    mode: input.mode,
    holder: input.holder,
    asOf: input.asOf,
    market: marketView(input.market),
    totals: {
      investedBRL: r2(totalInvested),
      cotas: sum(perf.map((p) => p.cotas)),
      pendingCotas: sum(perf.map((p) => p.pendingCotas)),
      receivedBRL: r2(sum(perf.map((p) => p.receivedBRL))),
      claimableBRL: r2(sum(perf.map((p) => p.claimableBRL))),
      monthlyEstBRL: r2(sum(perf.map((p) => p.monthlyEstBRL))),
      next12mBRL: cal.next12mBRL,
      plants: perf.length,
      projectedIrrPct: projectedIrr === null ? null : r4(projectedIrr),
      realizedYieldPct: nullableR4(weightedMean(perf.map((p) => ({ value: p.realizedYieldPct, weight: p.investedBRL })))),
      yieldP50Pct: nullableR4(weightedMean(operating.map((p) => ({ value: p.realizedYieldPct === null ? null : p.yieldP50Pct, weight: p.investedBRL })))),
      yieldP90Pct: nullableR4(weightedMean(operating.map((p) => ({ value: p.realizedYieldPct === null ? null : p.yieldP90Pct, weight: p.investedBRL })))),
    },
    plants: perf,
    benchmarks: { projected: projectedBenchmarks(input.market, projectedIrr === null ? null : r4(projectedIrr)), realized: realizedComparison(clean) },
    concentration: conc,
    calendar: cal.rows,
  };
  return {
    ...base,
    summary: executiveSummary(base),
    advice: adviceFor(clean, base),
    disclaimers: [...(input.mode === "demo" ? [DEMO_DISCLAIMER] : []), ...(input.plants.some((p) => p.illustrative && positions.some((x) => x.slug === p.slug)) ? ["Projetos ilustrativos: local, regras regulatórias e recurso solar são reais; engenharia, CAPEX, subscrição e tokenização são hipóteses de mercado para demonstrar a plataforma."] : []), ...PORTFOLIO_DISCLAIMERS],
  };
}

function nullableR4(v: number | null) {
  return v === null ? null : r4(v);
}
