/**
 * Tipos do Relatório Consultivo de Performance da carteira (página /portfolio/relatorio e PDF).
 * Tudo aqui é serializável em JSON (sem bigint/Date) para entrar no anexo canônico do PDF.
 */

export type PlantStatus = "operacao" | "implantacao" | "encerrada";

/** Dados de uma usina necessários ao relatório (derivados da análise no servidor). */
export interface AdvisorPlant {
  slug: string;
  name: string;
  municipio: string;
  uf: string;
  distribuidora: string;
  status: PlantStatus;
  illustrative: boolean;
  cotaPriceBRL: number;
  minCotas: number;
  totalCotas: number;
  /** renda líquida média mensal por cota no horizonte, cenário P50 (R$) */
  monthlyPerCotaBRL: number;
  /** idem, cenário conservador (geração P90) — null se o modelo não trouxer cenários */
  monthlyPerCotaP90BRL: number | null;
  irrNominalPct: number;
  irrP10Pct: number;
  probIrrBelowCdiPct: number;
  horizonYears: number;
  /** data de comissionamento (aaaa-mm-dd) */
  commissioning: string;
  /** ano da solicitação de acesso (regra do Fio B, Lei 14.300/2022) */
  accessRequestYear: number;
  /** geração estimada com irradiação medida (satélite) × esperada (P50) — null sem dado */
  generation: GenerationCheck | null;
}

export interface GenerationCheck {
  /** "satelite" = irradiação medida por satélite (NASA POWER) aplicada ao modelo; "medicao" = medidor */
  basis: "satelite" | "medicao";
  /** ano-calendário de referência */
  year: number;
  /** meses considerados (após o comissionamento) */
  months: number;
  actualMWh: number;
  expectedMWh: number;
  /** (real ÷ esperada − 1) × 100 */
  deltaPct: number;
}

export interface AdvisorMarket {
  cdiPct: number;
  selicPct: number;
  ipcaLongTermPct: number;
  realRatePct: number;
}

export interface AdvisorPosition {
  slug: string;
  /** cotas entregues na carteira */
  cotas: number;
  /** cotas compradas ainda em custódia no contrato da oferta */
  pendingCotas: number;
  investedBRL: number;
  /** distribuições já sacadas (ou creditadas, na demonstração) */
  receivedBRL: number;
  /** distribuições disponíveis para saque agora */
  claimableBRL: number;
}

export type AdvisorTxKind = "aporte" | "distribuicao" | "resgate" | "desistencia" | "reembolso" | "entrega";

export interface AdvisorTx {
  /** ISO 8601 */
  at: string;
  kind: AdvisorTxKind;
  slug: string;
  amountBRL: number;
  cotas?: number;
}

export interface PortfolioReportInput {
  mode: "demo" | "onchain";
  /** instante de referência (ISO). O relatório é função pura da entrada: mesmo input → mesmo relatório. */
  asOf: string;
  /** endereço da carteira (on-chain) ou null na demonstração */
  holder: string | null;
  positions: AdvisorPosition[];
  txs: AdvisorTx[];
  plants: AdvisorPlant[];
  market: AdvisorMarket;
}

export type PerformanceBand = "acima_p50" | "entre_p90_p50" | "abaixo_p90" | "sem_historico";

export interface PlantPerformance {
  slug: string;
  name: string;
  municipio: string;
  uf: string;
  status: PlantStatus;
  illustrative: boolean;
  cotas: number;
  pendingCotas: number;
  /** participação no valor investido da carteira, % */
  weightPct: number;
  investedBRL: number;
  receivedBRL: number;
  claimableBRL: number;
  /** renda estimada por mês no cenário P50 (cotas entregues + em custódia) */
  monthlyEstBRL: number;
  /** yield de caixa realizado, anualizado, % a.a. (null sem histórico suficiente) */
  realizedYieldPct: number | null;
  /** yield de caixa projetado, % a.a., cenário P50 */
  yieldP50Pct: number;
  /** yield de caixa projetado, % a.a., cenário conservador (P90) */
  yieldP90Pct: number | null;
  band: PerformanceBand;
  irrPct: number;
  generation: GenerationCheck | null;
  /** % do Fio B cobrado no ano de referência e se há direito adquirido até 2045 */
  fioB: { year: number; chargedPct: number; grandfathered: boolean };
}

export interface BenchmarkRow {
  key: "carteira" | "cdi" | "cdi_liquido" | "tesouro_selic" | "ipca_mais" | "poupanca";
  name: string;
  annualPct: number;
  /** carteira − alternativa, p.p. (null na linha da carteira ou sem posições) */
  diffPp: number | null;
  note: string;
}

export interface RealizedComparison {
  /** dias desde o primeiro aporte datado */
  days: number;
  /** distribuições recebidas + disponíveis no período (bruto) */
  portfolioBRL: number;
  /** quanto os mesmos aportes renderiam em CDB 100 % do CDI, bruto e líquido de IR (tabela regressiva) */
  cdiGrossBRL: number;
  cdiNetBRL: number;
  poupancaBRL: number;
}

export type RiskLevel = "baixa" | "moderada" | "alta";

export interface Concentration {
  /** Índice Herfindahl-Hirschman por usina (0–1) */
  hhi: number;
  /** número efetivo de posições = 1 / HHI */
  effectiveN: number;
  topSlug: string | null;
  topName: string | null;
  topWeightPct: number;
  byUf: { uf: string; weightPct: number }[];
  /** % investido em usinas ainda em implantação (risco de obra/atraso) */
  implantacaoPct: number;
  level: RiskLevel;
  /** médias ponderadas pelo valor investido */
  probIrrBelowCdiPct: number;
  irrP10Pct: number;
}

export interface CalendarRow {
  /** aaaa-mm-dd */
  date: string;
  kind: "disponivel" | "estimada" | "inicio_previsto";
  amountBRL: number | null;
  plants: string[];
  note: string;
}

export type AdviceLevel = "alerta" | "atencao" | "info" | "positivo";

export interface Advice {
  id: string;
  level: AdviceLevel;
  title: string;
  text: string;
  action?: { label: string; href: string };
}

export interface PortfolioReport {
  version: 1;
  mode: "demo" | "onchain";
  holder: string | null;
  asOf: string;
  market: AdvisorMarket & { cdiNetPct: number; poupancaPct: number; ipcaPlusPct: number };
  totals: {
    investedBRL: number;
    cotas: number;
    pendingCotas: number;
    receivedBRL: number;
    claimableBRL: number;
    monthlyEstBRL: number;
    next12mBRL: number;
    plants: number;
    /** TIR projetada (P50) média ponderada pelo valor investido, % a.a. */
    projectedIrrPct: number | null;
    /** yield realizado ponderado (só usinas com histórico), % a.a. */
    realizedYieldPct: number | null;
    yieldP50Pct: number | null;
    yieldP90Pct: number | null;
  };
  plants: PlantPerformance[];
  benchmarks: { projected: BenchmarkRow[]; realized: RealizedComparison | null };
  concentration: Concentration;
  calendar: CalendarRow[];
  summary: string[];
  advice: Advice[];
  disclaimers: string[];
}
