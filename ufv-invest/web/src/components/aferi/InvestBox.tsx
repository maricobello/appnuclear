"use client";

import Link from "@/components/Link";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useT } from "@/i18n/client";
import { track } from "@/lib/analytics";
import { plantContracts } from "@/lib/web3/deployments";
import { buttonClass, cx } from "@/components/ui";
import { Stepper } from "./Stepper";
import { InterestButton } from "./InterestDialog";
import { SoldBar } from "./Sold";

/**
 * Caixa lateral: escolha a quantidade, veja quanto investe e quanto recebe (projetado), invista.
 * A quantidade escolhida segue no link (`?cotas=`) para o fluxo de investimento. A barra de cotas
 * adquiridas só aparece com dado real da oferta on-chain (nada de prova social ilustrativa).
 */
export function InvestBox(p: {
  slug: string;
  name: string;
  status: "operacao" | "implantacao" | "encerrada";
  cotaPriceBRL: number;
  monthlyPerCotaBRL: number;
  minCotas: number;
  totalCotas: number;
  demoSold: number;
}) {
  const [n, setN] = useState(Math.max(p.minCotas, 10));
  const { d, f } = useT();
  const b = d.box;
  const deployed = Boolean(plantContracts(p.slug)?.offering);
  if (p.status === "encerrada") {
    return (
      <div className="glass rounded-[var(--radius)] p-6">
        <div className="text-[17px] font-semibold text-ink">{b.closed}</div>
        <p className="mt-1 text-[14px] text-ink-2">{b.closedSub}</p>
        <Link href="/usinas" className={cx(buttonClass.primary, "mt-5 w-full")}>
          {b.others}
        </Link>
      </div>
    );
  }
  return (
    <div className="glass relative rounded-[var(--radius)] p-6 shadow-pop">
      <Stepper id="ib-cotas" label={b.howMany} value={n} onChange={setN} min={p.minCotas} max={p.totalCotas} />
      <dl className="mt-5 space-y-3">
        <div className="flex items-baseline justify-between">
          <dt className="text-[14px] text-ink-2">{b.youInvest}</dt>
          <dd className="text-[20px] font-semibold tracking-[-0.01em] text-ink tnum">{f.brl(n * p.cotaPriceBRL, 0)}</dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="text-[14px] text-ink-2">{b.monthly}</dt>
          <dd className="text-[20px] font-semibold tracking-[-0.01em] text-good tnum">{f.brl(n * p.monthlyPerCotaBRL)}</dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="text-[13px] text-muted">{d.ix.box.year}</dt>
          <dd className="text-[14px] font-semibold text-ink-2 tnum">{f.brl(n * p.monthlyPerCotaBRL * 12, 0)}</dd>
        </div>
      </dl>
      <Link
        href={`/usinas/${p.slug}/investir?cotas=${n}`}
        onClick={() => track("cta_click", { source: "usina-box-invest", slug: p.slug, cotas: n })}
        className={cx(buttonClass.primary, "mt-5 w-full py-3 text-[15px]")}
      >
        {b.invest}
      </Link>
      <p className="mt-2 text-center text-[11px] leading-snug text-muted">
        <ShieldCheck className="mr-1 inline size-3.5 align-[-2px] text-good" aria-hidden />
        {d.ix.box.safe}
      </p>
      <InterestButton usina={{ slug: p.slug, name: p.name }} cotas={n} source="usina" label={b.talk} className={cx(buttonClass.ghost, "mt-1 w-full")} />
      {deployed ? <SoldBar slug={p.slug} total={p.totalCotas} demoSold={p.demoSold} status={p.status} className="mt-4" /> : <p className="mt-4 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12px] text-ink-2">{d.ix.box.soon}</p>}
      <p className="mt-3 text-[11px] text-muted">{b.note}</p>
    </div>
  );
}
