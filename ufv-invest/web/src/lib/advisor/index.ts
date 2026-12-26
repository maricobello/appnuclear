/**
 * Relatório Consultivo de Performance da carteira (assessor automatizado).
 * Módulos puros, seguros para cliente e servidor; a leitura on-chain fica em `./onchain` (servidor).
 */
export * from "./types";
export { advisorMarketFrom, advisorPlantFromAnalysis, satelliteGenerationCheck } from "./plant";
export { demoPortfolio, demoAsOf, demoReport, DEMO_PLAN } from "./demo";
export {
  BAND_LABEL,
  DEMO_DISCLAIMER,
  PORTFOLIO_DISCLAIMERS,
  REALIZED_NOTE,
  RISK_LABEL,
  buildPortfolioReport,
  classifyBand,
  concentration,
  distributionCalendar,
  firstDistributionDate,
  herfindahl,
  irRegressivoPct,
  marketView,
  projectedBenchmarks,
  realizedComparison,
  realizedYieldPct,
  shortAddress,
  weightedMean,
} from "./report";
