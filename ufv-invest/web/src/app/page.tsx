import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, FileCheck2, KeyRound, Landmark, RotateCcw, ShieldCheck, UserCheck } from "lucide-react";
import { getAllAnalyses, summarize } from "@/lib/analysis";
import { plants } from "@/data/plants";
import { buttonClass, Container, cx, Notice } from "@/components/ui";
import { PlantCard } from "@/components/aferi/PlantCard";
import { TrackLink } from "@/components/conversion/Track";
import { catalogStats } from "@/components/conversion/TrustStrip";
import { TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { getT } from "@/i18n/server";
import hero from "@/assets/lp/hero.jpg";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: { absolute: d.lp.title }, description: d.home.lead };
}

/** Cabeçalho de seção: rótulo discreto, título em serifa e, à direita, um link opcional. */
function SectionHead({ eyebrow, title, sub, id, right }: { eyebrow: string; title: string; sub?: string; id: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="max-w-2xl">
        <p className="eyebrow">{eyebrow}</p>
        <h2 id={id} className="font-display mt-3 text-[30px] leading-[1.15] text-ink sm:text-[38px]">
          {title}
        </h2>
        {sub && <p className="mt-3 text-[16px] leading-relaxed text-ink-2">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/**
 * Página inicial institucional: tese em uma frase, números do catálogo (só dados reais), usinas em
 * destaque, processo e as proteções verificáveis da plataforma, com os avisos de risco à vista.
 */
export default async function Home() {
  const { d, f } = await getT();
  const all = (await getAllAnalyses()).map(summarize);
  const featured = all.filter((s) => s.status !== "encerrada").slice(0, 3);
  const stats = catalogStats();
  const states = new Set(plants.map((p) => p.location.uf)).size;
  const minCota = Math.min(...all.map((s) => s.cotaPriceBRL));

  const kpis = [
    { label: d.home.kpi.plants, value: f.num(stats.plants), note: stats.allIllustrative },
    { label: d.home.kpi.mwp, value: f.num(stats.mwp, 1) },
    { label: d.home.kpi.states, value: f.num(states) },
    { label: d.home.kpi.minCota, value: f.brl(minCota, 0) },
  ];

  const steps = [
    [d.como.s1, d.como.s1d],
    [d.como.s2, d.como.s2d],
    [d.como.s3, d.como.s3d],
    [d.como.s4, d.como.s4d],
  ] as const;

  const trust = [
    { icon: KeyRound, t: d.home.trust.custody.t, d: d.home.trust.custody.d },
    { icon: Landmark, t: d.home.trust.chain.t, d: `${d.home.trust.chain.d} ${stats.contractsLive ? d.cv.proof.contracts : d.cv.proof.contractsSoon}.` },
    { icon: FileCheck2, t: d.home.trust.report.t, d: d.home.trust.report.d },
    { icon: UserCheck, t: d.home.trust.kyc.t, d: d.home.trust.kyc.d },
    { icon: RotateCcw, t: d.home.trust.withdraw.t, d: d.home.trust.withdraw.d },
    { icon: ShieldCheck, t: d.home.trust.refund.t, d: d.home.trust.refund.d },
  ];

  return (
    <>
      {/* tese: foto da usina em largura total, título grande à esquerda */}
      <section className="relative isolate overflow-hidden border-b border-line bg-navy">
        <Image src={hero} alt="" fill preload fetchPriority="high" placeholder="blur" quality={80} sizes="100vw" className="-z-20 object-cover" style={{ objectPosition: "70% 50%" }} />
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(8,9,11,0.96)_0%,rgba(8,9,11,0.86)_38%,rgba(8,9,11,0.35)_75%,rgba(8,9,11,0.2)_100%)]" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-32 bg-gradient-to-t from-page to-transparent" />
        <Container className="flex min-h-[560px] flex-col justify-center py-16 sm:min-h-[640px] lg:min-h-[700px]">
          <div className="max-w-2xl">
            <p className="eyebrow">{d.lp.eyebrow}</p>
            <h1 className="font-display mt-5 text-[48px] leading-[0.98] text-ink sm:text-[68px] lg:text-[84px]">{d.lp.h1}</h1>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-2 sm:text-[19px]">{d.home.lead}</p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <TrackLink href="/usinas" source="landing-hero" className={cx(buttonClass.primary, "px-7 py-3.5 text-[16px]")}>
                {d.cv.lp.cta} <ArrowRight className="size-4" aria-hidden />
              </TrackLink>
              <TrackLink href="/simulador" source="landing-simulate" className={cx(buttonClass.secondary, "px-7 py-3.5 text-[16px]")}>
                {d.cv.lp.simulate}
              </TrackLink>
            </div>
            <p className="mt-7 flex items-start gap-2 text-[13px] text-ink-2">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> {d.ix.banner.seed}
            </p>
          </div>
          <p className="mt-10 text-[12px] text-muted">{d.home.photo}</p>
        </Container>
      </section>

      {/* o catálogo em números (dados do repositório, nada estimado) */}
      <section aria-label={d.home.kpi.aria} className="border-b border-line bg-surface">
        <Container>
          <dl className="grid grid-cols-2 lg:grid-cols-4">
            {kpis.map((k, i) => (
              <div key={k.label} className={cx("py-6 sm:py-8 lg:px-8 lg:first:pl-0", i % 2 === 1 && "pl-5 border-l border-line lg:pl-8", i > 1 && "border-t border-line lg:border-t-0", i === 2 && "lg:border-l")}>
                <dt className="text-[13px] text-muted">
                  {k.label}
                  {k.note && <span aria-hidden>*</span>}
                </dt>
                <dd className="font-display mt-2 text-[34px] leading-none text-ink tnum sm:text-[44px]">{k.value}</dd>
              </div>
            ))}
          </dl>
          {stats.allIllustrative && <p className="border-t border-line py-3 text-[12px] text-muted">* {d.cv.proof.illustrative}</p>}
        </Container>
      </section>

      {/* vitrine */}
      {featured.length > 0 && (
        <section aria-labelledby="destaques" className="py-16 sm:py-20">
          <Container>
            <SectionHead
              id="destaques"
              eyebrow={d.home.featured.eyebrow}
              title={d.home.featured.title}
              sub={d.home.featured.sub}
              right={
                <TrackLink href="/usinas" source="home-featured-all" className={cx(buttonClass.secondary, "py-2")}>
                  {d.home.featured.all} <ArrowRight className="size-4" aria-hidden />
                </TrackLink>
              }
            />
            <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((s) => (
                <PlantCard key={s.slug} s={s} />
              ))}
            </div>
          </Container>
        </section>
      )}

      {/* processo */}
      <section aria-labelledby="processo" className="border-y border-line bg-surface py-16 sm:py-20">
        <Container>
          <SectionHead id="processo" eyebrow={d.home.how.eyebrow} title={d.como.h1} sub={d.como.sub} />
          <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-10">
            {steps.map(([title, text], i) => (
              <li key={title} className="border-t border-ink/80 pt-5">
                <span className="text-[13px] font-semibold text-brand tnum">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-2 text-[17px] font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">{text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* camada de confiança: só mecanismos que existem no código e nos contratos */}
      <section aria-labelledby="protecoes" className="py-16 sm:py-20">
        <Container>
          <SectionHead
            id="protecoes"
            eyebrow={d.home.trust.eyebrow}
            title={d.home.trust.title}
            sub={d.home.trust.sub}
            right={
              <div className="flex flex-wrap gap-2">
                <TrackLink href="/seguranca" source="home-trust-security" className={cx(buttonClass.secondary, "py-2")}>
                  {d.home.trust.more}
                </TrackLink>
                <TrackLink href="/verificar" source="home-trust-verify" className={cx(buttonClass.ghost, "py-2")}>
                  {d.home.trust.verify} <ArrowRight className="size-4" aria-hidden />
                </TrackLink>
              </div>
            }
          />
          <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {trust.map((x) => (
              <li key={x.t} className="border-t border-line pt-5">
                <x.icon className="size-5 text-brand" aria-hidden />
                <h3 className="mt-3 text-[16px] font-semibold text-ink">{x.t}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">{x.d}</p>
              </li>
            ))}
          </ul>
          <div className="mt-12 grid gap-3 lg:grid-cols-2">
            <Notice tone="warning" title={d.home.risk.title}>
              {d.home.risk.text}{" "}
              <Link href="/seguranca" className="font-medium text-ink underline underline-offset-2">
                {d.footer.risks}
              </Link>
            </Notice>
            <Notice tone="info" title={TARGET_CHAIN_ID === 97 ? d.common.testnet : undefined}>
              {TARGET_CHAIN_ID === 97 ? `${d.common.testnetTitle}. ` : ""}
              {d.lp.disclaimer}
            </Notice>
          </div>
        </Container>
      </section>

      {/* próximo passo */}
      <section aria-labelledby="comecar">
        <Container>
          <div className="flex flex-col gap-6 rounded-[var(--radius)] border border-line bg-surface p-8 shadow-card sm:p-10 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <h2 id="comecar" className="font-display text-[28px] leading-tight text-ink sm:text-[32px]">
                {d.home.final.title}
              </h2>
              <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{d.home.final.sub}</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <TrackLink href="/usinas" source="home-final" className={cx(buttonClass.primary, "px-6 py-3 text-[15px]")}>
                {d.home.featured.all} <ArrowRight className="size-4" aria-hidden />
              </TrackLink>
              <TrackLink href="/simulador" source="home-final-simulate" className={cx(buttonClass.secondary, "px-6 py-3 text-[15px]")}>
                {d.cv.lp.simulate}
              </TrackLink>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
