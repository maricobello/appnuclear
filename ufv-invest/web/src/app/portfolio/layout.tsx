import type { Metadata } from "next";
import { connection } from "next/server";
import { getAllAnalyses, summarize } from "@/lib/analysis";
import { PortfolioProvider } from "@/components/portfolio/data";
import { PortfolioShell } from "@/components/portfolio/Shell";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: d.pf.meta, robots: { index: false } };
}

export default async function PortfolioLayout({ children }: { children: React.ReactNode }) {
  await connection(); // só na visita: o build não precisa consultar as fontes
  const items = (await getAllAnalyses()).map(summarize);
  return (
    <PortfolioProvider items={items}>
      <PortfolioShell>{children}</PortfolioShell>
    </PortfolioProvider>
  );
}
