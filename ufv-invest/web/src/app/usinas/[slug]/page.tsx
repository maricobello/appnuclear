import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { BadgeCheck, ChevronRight, ExternalLink, FileCheck, Fingerprint, Lock, MapPin, Scale, ScanSearch, UserCheck } from "lucide-react";
import { plants } from "@/data/plants";
import { getPlantAnalysis, plantScale } from "@/lib/analysis";
import { num } from "@/lib/fmt";
import { Badge, Container, StatusChip } from "@/components/ui";
import { Gallery } from "@/components/aferi/Gallery";
import { InvestBox } from "@/components/aferi/InvestBox";
import { PlantArt } from "@/components/landing/PlantArt";
import { MobileInvestBar } from "@/components/conversion/MobileInvestBar";
import { TrackView } from "@/components/conversion/Track";
import { DecisionSummary } from "@/components/plant/dashboard/DecisionSummary";
import { DocumentsSection } from "@/components/plant/dashboard/DocumentsSection";
import { PerformanceSection } from "@/components/plant/dashboard/PerformanceSection";
import { ProtectionSection } from "@/components/plant/dashboard/ProtectionSection";
import { ReturnSection } from "@/components/plant/dashboard/ReturnSection";
import { RiskSection } from "@/components/plant/dashboard/RiskSection";
import { DashSection } from "@/components/plant/dashboard/Section";
import { SectionNav } from "@/components/plant/dashboard/SectionNav";
import { TechnicalSection } from "@/components/plant/dashboard/TechnicalSection";
import { plantContracts } from "@/lib/web3/deployments";
import { explorerUrl } from "@/lib/web3/chains";
import { getT } from "@/i18n/server";
import { OG_IMAGE } from "@/lib/og";
import type { Plant, PlantAnalysis } from "@/lib/types";

export function generateStaticParams() {
  return plants.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: PageProps<"/usinas/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const p = plants.find((x) => x.slug === slug);
  if (!p) return {};
  const { locale, d, t, f } = await getT();
  const description =
    locale === "pt"
      ? `${p.tagline}. ${p.location.municipio}/${p.location.uf}, ${num(p.tech.dcKWp / 1000, 1)} MWp.`
      : t(d.pg.aboutTpl, { name: p.name, p: f.num(p.tech.dcKWp / 1000, 1), city: p.location.municipio, uf: p.location.uf, dist: p.location.distribuidora });
  // o openGraph da página substitui o do layout por inteiro: repete título e descrição e, sem foto real, usa a imagem da marca
  return { title: p.name, description, openGraph: { title: `${p.name} · Aferi Capital`, description, images: p.cover ? [p.cover] : [OG_IMAGE] } };
}

type HistoryNote = { key: "noteNasa" | "noteBuilding" | "noteNoData" | "noteFirstYear"; date?: string };

/** Histórico: geração estimada com a irradiação medida por satélite (NASA POWER) no último ano completo. */
function estimatedHistory(a: PlantAnalysis): { history: { year: number; values: (number | null)[] } | null; historyNote: HistoryNote } {
  const { plant, resource, generation: g } = a;
  const t = plant.tech;
  if (plant.status === "implantacao") return { history: null, historyNote: { key: "noteBuilding", date: t.commissioning } };
  if (!resource.lastYear) return { history: null, historyNote: { key: "noteNoData" } };
  const ly = resource.lastYear;
  const comm = new Date(t.commissioning);
  const values = g.monthly.map((m, i) => {
    const monthStart = new Date(Date.UTC(ly.year, i, 1));
    if (monthStart < new Date(Date.UTC(comm.getUTCFullYear(), comm.getUTCMonth(), 1))) return null;
    const clim = resource.monthly.ghiKWhM2Day[i];
    return clim > 0 ? m.energyMWh * (ly.ghiKWhM2Day[i] / clim) : null;
  });
  if (values.some((v) => v != null)) return { history: { year: ly.year, values }, historyNote: { key: "noteNasa" } };
  return { history: null, historyNote: { key: "noteFirstYear", date: t.commissioning } };
}

export default async function PlantPage({ params }: PageProps<"/usinas/[slug]">) {
  const { slug } = await params;
  const a = await getPlantAnalysis(slug);
  if (!a) notFound();
  const { plant, finance: f } = a;
  const t = plant.tech;
  const gallery = plant.gallery?.length ? plant.gallery : plant.cover ? [plant.cover] : [];
  const com = plant.commercial;
  const scale = plantScale(plant);
  const { history, historyNote } = estimatedHistory(a);
  const contracts = plantContracts(plant.slug);

  const { locale, d: L, t: tt, f: fm } = await getT();
  const pg = L.pg;
  const pd = L.pd;

  const scaleL = com?.scale ? com.scale : { Microgeração: pg.scale.micro, Minigeração: pg.scale.mini, "Grande porte": pg.scale.large }[scale] ?? scale;
  const facts: [string, string][] = [
    [pg.f.local, `${plant.location.municipio}, ${plant.location.uf}`],
    [pg.f.power, `${fm.num(t.dcKWp / 1000, 1)} MWp · ${scaleL}`],
    [pg.f.ppa, com?.ppaActive ? `${pg.f.ppaOn}${com.ppaCounterparty ? ` · ${com.ppaCounterparty}` : ""}` : pg.f.ppaOff],
    [pg.f.price, fm.brlCompact(com?.askingPriceBRL ?? f.investmentBRL)],
    [pg.f.equip, tt(pg.f.equipTpl, { n: fm.num(t.module.count), wp: t.module.wp, m: t.mounting === "fixed" ? pg.f.fixed : pg.f.tracker })],
    [pg.f.start, fm.date(t.commissioning)],
  ];
  const about = locale === "pt" ? plant.about : aboutText(plant, L, tt, fm);

  const nav = [
    { id: "sobre", label: pd.nav.sobre },
    { id: "performance", label: pd.nav.performance },
    { id: "retorno", label: pd.nav.retorno },
    { id: "riscos", label: pd.nav.riscos },
    { id: "protecao", label: pd.nav.protecao },
    { id: "tecnico", label: pd.nav.tecnico },
    { id: "documentos", label: pd.nav.documentos },
  ];
  const idx = (id: string) => String(nav.findIndex((n) => n.id === id) + 1).padStart(2, "0");

  const seals: { icon: typeof BadgeCheck; label: string; href: string; external?: boolean }[] = [
    { icon: Fingerprint, label: pd.seal.data, href: "#documentos" },
    contracts
      ? { icon: BadgeCheck, label: pd.seal.onchain, href: explorerUrl("token", contracts.token, contracts.chainId), external: true }
      : { icon: BadgeCheck, label: pd.seal.onchainSoon, href: "#protecao" },
    { icon: UserCheck, label: pd.seal.kyc, href: "#protecao" },
    { icon: Lock, label: contracts?.offering ? pd.seal.escrow : pd.seal.escrowSoon, href: "#protecao" },
  ];

  return (
    <Container className="page-in pt-5">
      <nav aria-label={pg.crumb} className="flex flex-wrap items-center gap-1 text-[12px] text-muted">
        <Link href="/usinas" className="hover:text-ink">
          {L.nav.usinas}
        </Link>
        <ChevronRight className="size-3.5" aria-hidden />
        <span aria-current="page" className="text-ink-2">
          {plant.name}
        </span>
      </nav>

      <div className="mt-3 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <header>
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip status={plant.status} />
              {com?.ppaActive && <Badge tone="good">{pg.f.ppaOn}</Badge>}
              {plant.illustrative && <Badge tone="warning">{pg.illustrative}</Badge>}
            </div>
            <h1 className="font-display mt-3 text-[34px] leading-[1.08] text-ink sm:text-[46px]">{plant.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden /> {plant.location.municipio}, {plant.location.uf}
              </span>
              <span aria-hidden>·</span>
              <span className="tnum">
                {fm.num(t.dcKWp / 1000, 1)} MWp · {scaleL}
              </span>
              <span aria-hidden>·</span>
              <span>{plant.status === "implantacao" ? tt(pd.hero.cod, { d: fm.date(t.commissioning) }) : tt(pd.hero.since, { d: fm.date(t.commissioning) })}</span>
            </p>
            <ul aria-label={pd.seal.aria} className="mt-4 flex flex-wrap gap-2">
              {seals.map((s) => (
                <li key={s.label}>
                  <a
                    href={s.href}
                    {...(s.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    <s.icon className="size-3.5 text-brand" aria-hidden />
                    {s.label}
                    {s.external && <ExternalLink className="size-3 text-muted" aria-hidden />}
                  </a>
                </li>
              ))}
            </ul>
          </header>

          <DecisionSummary a={a} now={Date.parse(a.generatedAt)} live={Boolean(contracts?.offering)} />

          <div className="mt-8">
            <SectionNav items={nav} label={pd.nav.aria} />
          </div>

          <DashSection id="sobre" index={idx("sobre")} title={pg.about} className="mt-8">
            <Gallery
              images={gallery}
              name={plant.name}
              fallback={<PlantArt slug={plant.slug} mounting={t.mounting} className="absolute inset-0 size-full" title={tt(pd.art, { name: plant.name })} />}
            />
            <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <p className="text-[15px] leading-relaxed text-ink-2">{about}</p>
              <dl className="glass divide-y divide-line rounded-[var(--radius)]">
                {facts.map(([k, v]) => (
                  <div key={k} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-3 text-[14px]">
                    <dt className="text-muted">{k}</dt>
                    <dd className="text-right font-medium text-ink">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </DashSection>

          <PerformanceSection a={a} index={idx("performance")} history={history} historyNote={historyNote} />
          <ReturnSection a={a} index={idx("retorno")} />
          <RiskSection a={a} index={idx("riscos")} />
          <ProtectionSection a={a} index={idx("protecao")} contracts={contracts} />
          <TechnicalSection a={a} index={idx("tecnico")} />
          <DocumentsSection a={a} index={idx("documentos")} />
        </div>

        <aside id="investir" aria-label={pd.asideAria} className="scroll-mt-24 space-y-4 lg:sticky lg:top-24 lg:self-start">
          <InvestBox
            slug={plant.slug}
            name={plant.name}
            status={plant.status}
            cotaPriceBRL={plant.token.cotaPriceBRL}
            monthlyPerCotaBRL={f.perCota.avgMonthlyIncomeBRL}
            minCotas={plant.token.minCotas}
            totalCotas={plant.token.totalCotas}
            demoSold={plant.token.demoSoldCotas ?? 0}
          />
          <section aria-labelledby="confianca" className="glass rounded-[var(--radius)] p-5">
            <h2 id="confianca" className="text-[14px] font-semibold text-ink">
              {L.cv.trust.title}
            </h2>
            <ul className="mt-3 space-y-2.5 text-[13px] text-ink-2">
              <li className="flex items-start gap-2">
                <BadgeCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                {contracts ? (
                  <a href={explorerUrl("token", contracts.token, contracts.chainId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-ink hover:underline">
                    {L.cv.trust.contract} <ExternalLink className="size-3" aria-hidden />
                  </a>
                ) : (
                  <span>{L.cv.trust.contractSoon}</span>
                )}
              </li>
              <li className="flex items-start gap-2">
                <FileCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                <a href={`/api/usinas/${plant.slug}/relatorio`} className="hover:text-ink hover:underline">
                  {L.cv.trust.report}
                </a>
              </li>
              <li className="flex items-start gap-2">
                <ScanSearch className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                <Link href="/verificar" className="hover:text-ink hover:underline">
                  {L.cv.trust.verify}
                </Link>
              </li>
              <li className="flex items-start gap-2">
                <Scale className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                <Link href="/seguranca" className="hover:text-ink hover:underline">
                  {L.cv.trust.cvm}
                </Link>
              </li>
            </ul>
          </section>
        </aside>
      </div>
      <TrackView event="view_plant" props={{ slug: plant.slug }} />
      {plant.status !== "encerrada" && (
        <>
          <div className="h-16 lg:hidden" aria-hidden />
          <MobileInvestBar slug={plant.slug} cotaPriceBRL={plant.token.cotaPriceBRL} monthlyPerCotaBRL={f.perCota.avgMonthlyIncomeBRL} minCotas={plant.token.minCotas} />
        </>
      )}
    </Container>
  );
}

/** Descrição da usina gerada a partir dos dados (idiomas além do português). */
function aboutText(plant: Plant, L: Awaited<ReturnType<typeof getT>>["d"], tt: (s: string, v?: Record<string, string | number>) => string, fm: Awaited<ReturnType<typeof getT>>["f"]) {
  const pg = L.pg;
  const parts = [
    tt(pg.aboutTpl, { name: plant.name, p: fm.num(plant.tech.dcKWp / 1000, 1), city: plant.location.municipio, uf: plant.location.uf, dist: plant.location.distribuidora }),
    plant.status === "implantacao" ? tt(pg.aboutBuild, { d: fm.date(plant.tech.commissioning) }) : tt(pg.aboutOp, { d: fm.date(plant.tech.commissioning) }),
  ];
  if (plant.commercial?.ppaActive) parts.push(tt(pg.aboutPpa, { cp: plant.commercial.ppaCounterparty ? tt(pg.aboutPpaWith, { c: plant.commercial.ppaCounterparty }) : "" }));
  return parts.join(" ");
}
