import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { ChevronRight, FileText, ShieldCheck } from "lucide-react";
import { plants } from "@/data/plants";
import { getPlantAnalysis } from "@/lib/analysis";
import { getT } from "@/i18n/server";
import { Card, Container, Notice, StatusChip } from "@/components/ui";
import { InvestFlow } from "@/components/invest/InvestFlow";
import { InterestButton } from "@/components/aferi/InterestDialog";
import { parseCotas } from "@/lib/invest/amount";

export async function generateMetadata({ params }: PageProps<"/usinas/[slug]/investir">): Promise<Metadata> {
  const { slug } = await params;
  const p = plants.find((x) => x.slug === slug);
  const { d, t } = await getT();
  // fluxo transacional: nada a indexar
  return p ? { title: t(d.inv.meta, { name: p.name }), robots: { index: false, follow: true } } : {};
}

export default async function InvestirPage({ params, searchParams }: PageProps<"/usinas/[slug]/investir">) {
  const { slug } = await params;
  const a = await getPlantAnalysis(slug);
  if (!a) notFound();
  const { plant, finance: f, market } = a;
  const { d, t, f: fm } = await getT();
  const { brl, num, pct, date: dateBR } = fm;
  const iv = d.inv;
  // quantidade vinda da caixa "Investir" da página da usina (?cotas=N); validada como inteiro
  const q = (await searchParams).cotas;
  const fromLink = parseCotas(Array.isArray(q) ? q[0] : q);
  const initialCotas = fromLink >= plant.token.minCotas && fromLink <= plant.token.totalCotas ? fromLink : undefined;

  const before = (
    <Card className="p-5">
      <h2 className="text-[14px] font-semibold text-ink">{iv.before}</h2>
      <a href={`/api/usinas/${plant.slug}/relatorio`} className="mt-3 flex items-center gap-2 text-[13px] font-medium text-good hover:underline">
        <FileText className="size-4" aria-hidden /> {iv.reportPdf}
      </a>
      <Link href={`/usinas/${plant.slug}#riscos`} className="mt-2 flex items-center gap-2 text-[13px] font-medium text-good hover:underline">
        <FileText className="size-4" aria-hidden /> {iv.risks}
      </Link>
      <p className="mt-3 text-[12px] text-muted">
        {plant.token.offeringStart
          ? t(iv.period, { a: dateBR(plant.token.offeringStart), b: dateBR(plant.token.offeringEnd ?? ""), n: num(plant.token.softCapCotas) })
          : t(iv.periodTbd, { n: num(plant.token.softCapCotas) })}
      </p>
      <div className="mt-4 border-t border-line pt-4">
        <h3 className="text-[13px] font-semibold text-ink">{iv.talk}</h3>
        <p className="text-[12px] text-muted">{iv.talkSub}</p>
        <InterestButton usina={{ slug: plant.slug, name: plant.name }} source="investir" label={d.int.titleInterest} className="mt-2 text-[13px] font-medium text-good underline-offset-2 hover:underline" />
      </div>
    </Card>
  );

  return (
    <Container className="pt-5 pb-12">
      <nav aria-label={d.pg.crumb} className="flex flex-wrap items-center gap-1 text-[12px] text-muted">
        <Link href="/usinas" className="hover:text-ink">
          {d.nav.usinas}
        </Link>
        <ChevronRight className="size-3.5" aria-hidden />
        <Link href={`/usinas/${plant.slug}`} className="hover:text-ink">
          {plant.name}
        </Link>
        <ChevronRight className="size-3.5" aria-hidden />
        <span className="text-ink-2">{iv.crumb}</span>
      </nav>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-[28px] leading-tight text-ink sm:text-[34px]">{t(iv.h1, { name: plant.name })}</h1>
        <StatusChip status={plant.status} />
      </div>
      <p className="mt-1 text-[14px] text-muted">
        {t(iv.sub, { c: brl(plant.token.cotaPriceBRL, 0), m: brl(f.perCota.avgMonthlyIncomeBRL), r: pct(f.irrNominalPct) })}
      </p>
      <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-ink-2">
        <ShieldCheck className="size-3.5 text-good" aria-hidden /> {d.ix.sec.seed}
      </p>

      <div className="mt-6">
        {plant.status === "encerrada" ? (
          <Notice tone="info" title={iv.closed}>
            {iv.closedText}{" "}
            <Link href="/usinas" className="font-semibold underline">
              {iv.closedLink}
            </Link>
            .
          </Notice>
        ) : (
          <InvestFlow
            slug={plant.slug}
            name={plant.name}
            symbol={plant.token.symbol}
            cotaPriceBRL={plant.token.cotaPriceBRL}
            cotaPriceUSDT={plant.token.cotaPriceUSDT}
            minCotas={plant.token.minCotas}
            monthlyPerCotaBRL={f.perCota.avgMonthlyIncomeBRL}
            usdtBrl={market.usdtBrl}
            irrPct={f.irrNominalPct}
            initialCotas={initialCotas}
            aside={before}
          />
        )}
      </div>
    </Container>
  );
}
