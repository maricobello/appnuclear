import type { Metadata } from "next";
import { connection } from "next/server";
import { getAllAnalyses } from "@/lib/analysis";
import { advisorMarketFrom, advisorPlantFromAnalysis } from "@/lib/advisor";
import { PtOnlyNote } from "@/components/i18n/PtOnlyNote";
import { ReportPage } from "@/components/portfolio/Report";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: d.rel.meta, robots: { index: false } };
}

/** Relatório Consultivo de Performance da carteira (conteúdo em português). */
export default async function Page() {
  await connection(); // só na visita: o build não precisa consultar as fontes
  const analyses = await getAllAnalyses();
  const plants = analyses.map(advisorPlantFromAnalysis);
  const market = analyses[0] ? advisorMarketFrom(analyses[0]) : null;
  return (
    <>
      <PtOnlyNote />
      <ReportPage plants={plants} market={market} />
    </>
  );
}
