import Link from "next/link";
import { ArrowRight, BadgeCheck, Fingerprint, KeyRound, Lock, RotateCcw, ScrollText, ShieldCheck, Undo2, UserCheck, Wallet, Coins, ExternalLink } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { OnChainPanel } from "@/components/plant/OnChainPanel";
import { getT } from "@/i18n/server";
import type { PlantAnalysis } from "@/lib/types";
import { explorerUrl } from "@/lib/web3/chains";
import type { PlantContracts } from "@/lib/web3/deployments";
import { DashSection } from "./Section";

/**
 * "Como seu dinheiro é protegido": o caminho do aporte (diagrama feito em HTML/CSS), as proteções
 * em linguagem simples e a transparência on-chain — sem prometer retorno.
 */
export async function ProtectionSection({ a, index, contracts }: { a: PlantAnalysis; index: string; contracts: PlantContracts | null }) {
  const { d, t, f } = await getT();
  const x = d.pd.prot;

  const steps: { icon: LucideIcon; t: string; d: string }[] = [
    { icon: Wallet, t: x.s1.t, d: x.s1.d },
    { icon: Lock, t: x.s2.t, d: x.s2.d },
    { icon: BadgeCheck, t: x.s3.t, d: x.s3.d },
    { icon: Coins, t: x.s4.t, d: x.s4.d },
  ];
  const cards: { icon: LucideIcon; t: string; d: string }[] = [
    { icon: Lock, t: x.c1.t, d: x.c1.d },
    { icon: Undo2, t: x.c2.t, d: t(x.c2.d, { n: f.num(a.plant.token.softCapCotas) }) },
    { icon: UserCheck, t: x.c3.t, d: x.c3.d },
    { icon: KeyRound, t: x.c4.t, d: x.c4.d },
    { icon: ShieldCheck, t: x.c5.t, d: x.c5.d },
    { icon: Fingerprint, t: x.c6.t, d: t(x.c6.d, { h: a.dataHash.slice(0, 12) }) },
  ];

  return (
    <DashSection id="protecao" index={index} title={x.title} lead={x.lead}>
      <div className="glass rounded-2xl p-5">
        <h3 className="text-[15px] font-semibold text-ink">{x.flowTitle}</h3>
        <ol className="mt-4 grid gap-2 md:grid-cols-4 md:gap-0">
          {steps.map((s, i) => (
            <li key={s.t} className="relative flex gap-3 md:block md:pr-6">
              <div className="flex flex-col items-center md:flex-row">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-good/30 bg-brand-soft text-good">
                  <s.icon className="size-[18px]" aria-hidden />
                </span>
                {i < steps.length - 1 && (
                  <>
                    <span className="my-1 w-px flex-1 bg-gradient-to-b from-good/40 to-line md:hidden" aria-hidden />
                    <span className="mx-2 hidden h-px flex-1 bg-gradient-to-r from-good/40 to-line md:block" aria-hidden />
                    <ArrowRight className="hidden size-3.5 shrink-0 text-good/60 md:block" aria-hidden />
                  </>
                )}
              </div>
              <div className="min-w-0 pb-3 md:mt-3 md:pb-0">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted tnum">{t(x.step, { n: i + 1 })}</div>
                <div className="text-[14px] font-semibold text-ink">{s.t}</div>
                <p className="mt-0.5 text-[13px] text-ink-2">{s.d}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex gap-3 rounded-xl border border-series-1/30 bg-series-1/5 p-3 text-[13px] text-ink-2">
          <RotateCcw className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
          <p>
            <b className="text-ink">{x.refundT}</b> {x.refundD}
          </p>
        </div>
      </div>

      {!contracts?.offering && (
        <p className="mt-4 rounded-xl border border-sun/25 bg-sun/5 p-3 text-[13px] text-ink-2">{x.planned}</p>
      )}
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <li key={c.t} className="glass rounded-2xl p-4">
            <c.icon className="size-5 text-good" aria-hidden />
            <div className="mt-2 text-[14px] font-semibold text-ink">{c.t}</div>
            <p className="mt-1 text-[13px] text-ink-2">{c.d}</p>
          </li>
        ))}
      </ul>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="glass rounded-2xl p-5">
          <h3 className="text-[15px] font-semibold text-ink">{x.onchainTitle}</h3>
          <p className="mt-0.5 text-[13px] text-muted">{x.onchainSub}</p>
          <div className="mt-4" lang="pt-BR">
            <OnChainPanel slug={a.plant.slug} dataHash={a.dataHash} />
          </div>
          {contracts && (
            <a href={explorerUrl("token", contracts.token, contracts.chainId)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-good hover:underline">
              {x.explorer} <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
        </div>
        <div className="glass rounded-2xl p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <ScrollText className="size-4 text-good" aria-hidden /> {x.auditTitle}
          </h3>
          <p className="mt-2 text-[13px] text-ink-2">{x.auditD}</p>
          <p className="mt-2 text-[12px] text-muted">{x.auditNote}</p>
          <Link href="/seguranca" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-good hover:underline">
            {x.more} <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>
      </div>
    </DashSection>
  );
}
