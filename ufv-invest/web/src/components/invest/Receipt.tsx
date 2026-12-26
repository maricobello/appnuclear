"use client";

import Link from "@/components/Link";
import { useEffect, useRef } from "react";
import { ArrowRight, CheckCircle2, ExternalLink, FileText } from "lucide-react";
import { buttonClass, cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { track } from "@/lib/analytics";
import { explorerUrl } from "@/lib/web3/chains";
import { shortAddr } from "@/lib/fmt";

export interface ReceiptData {
  cotas: number;
  paid: string;
  hash: string;
  block: bigint;
}

/** Recibo do aporte confirmado + próximos passos (portfólio, relatório, investir mais). */
export function Receipt({ slug, data, withdrawUntil, chainId, onMore }: { slug: string; data: ReceiptData; withdrawUntil?: string; chainId: number; onMore: () => void }) {
  const { d, f } = useT();
  const r = d.ix.rc;
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-good/15 text-good">
          <CheckCircle2 className="size-6" aria-hidden />
        </span>
        <div>
          <h3 ref={ref} tabIndex={-1} className="font-display text-[22px] text-ink outline-none">
            {r.title}
          </h3>
          <p className="text-[13px] text-ink-2">{r.sub}</p>
        </div>
      </div>
      <dl className="space-y-1.5 rounded-xl border border-line bg-surface-2 p-3 text-[13px]">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{r.cotas}</dt>
          <dd className="font-semibold text-ink tnum">{f.num(data.cotas)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{r.paid}</dt>
          <dd className="font-semibold text-ink tnum">{data.paid}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{r.tx}</dt>
          <dd>
            <a href={explorerUrl("tx", data.hash, chainId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-[12px] text-ink-2 underline-offset-2 hover:underline">
              {shortAddr(data.hash, 6)} <ExternalLink className="size-3" aria-hidden />
            </a>
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{r.block}</dt>
          <dd className="text-ink-2 tnum">#{data.block.toString()}</dd>
        </div>
        {withdrawUntil && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{r.withdraw}</dt>
            <dd className="text-ink-2 tnum">{withdrawUntil}</dd>
          </div>
        )}
      </dl>
      <div>
        <div className="text-[13px] font-semibold text-ink">{r.next}</div>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-[13px] text-ink-2">
          <li>{r.n1}</li>
          <li>{r.n2}</li>
        </ol>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Link href="/portfolio" className={cx(buttonClass.primary, "w-full")} onClick={() => track("cta_click", { source: "recibo-portfolio", slug })}>
          {r.portfolio} <ArrowRight className="size-4" aria-hidden />
        </Link>
        <a href={`/api/usinas/${slug}/relatorio`} className={cx(buttonClass.secondary, "w-full")} onClick={() => track("report_download", { slug, source: "recibo" })}>
          <FileText className="size-4" aria-hidden /> {r.report}
        </a>
      </div>
      <button type="button" className={cx(buttonClass.ghost, "w-full")} onClick={onMore}>
        {r.more}
      </button>
    </div>
  );
}
