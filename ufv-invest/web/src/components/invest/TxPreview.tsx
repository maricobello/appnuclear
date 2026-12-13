"use client";

import type { ReactNode } from "react";
import { BadgeCheck, ExternalLink, Eye } from "lucide-react";
import { useT } from "@/i18n/client";
import { explorerUrl } from "@/lib/web3/chains";
import { shortAddr } from "@/lib/fmt";
import { formatBnb } from "@/lib/invest/gas";

/**
 * Prévia legível da próxima transação: qual contrato (com link para o explorer e o selo
 * "conferido" com a lista oficial), o que ela faz, quanto você paga e recebe, e o gás estimado.
 * A pessoa compara isto com o que a carteira mostra antes de assinar.
 */
export function TxPreview(p: {
  title: string;
  contractLabel: string;
  contract: string;
  chainId: number;
  verified: boolean;
  action: string;
  pay?: string;
  get?: string;
  gasWei: bigint;
  children?: ReactNode;
}) {
  const { d, t, f } = useT();
  const pv = d.ix.pv;
  return (
    <section aria-label={p.title} className="rounded-xl border border-line-strong bg-surface-2 p-3 text-[13px]">
      <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
        <Eye className="size-3.5" aria-hidden /> {p.title}
      </div>
      <dl className="mt-2 space-y-1.5">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-x-3">
          <dt className="text-muted">{pv.contract}</dt>
          <dd className="flex flex-wrap items-center gap-1.5 sm:justify-end sm:text-right">
            <span className="text-ink-2">{p.contractLabel}</span>
            <a href={explorerUrl("address", p.contract, p.chainId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-[12px] text-ink-2 underline-offset-2 hover:underline">
              {shortAddr(p.contract, 5)} <ExternalLink className="size-3" aria-hidden />
            </a>
            {p.verified && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-good">
                <BadgeCheck className="size-3.5" aria-hidden /> {pv.verified}
              </span>
            )}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-x-3">
          <dt className="text-muted">{pv.action}</dt>
          <dd className="sm:text-right text-ink">{p.action}</dd>
        </div>
        {p.pay && (
          <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-x-3">
            <dt className="text-muted">{pv.pay}</dt>
            <dd className="sm:text-right font-semibold text-ink tnum">{p.pay}</dd>
          </div>
        )}
        {p.get && (
          <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-x-3">
            <dt className="text-muted">{pv.get}</dt>
            <dd className="sm:text-right text-good">{p.get}</dd>
          </div>
        )}
        <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-x-3">
          <dt className="text-muted">{pv.gas}</dt>
          <dd className="sm:text-right text-ink-2 tnum">{t(d.ix.cost.gas, { v: formatBnb(p.gasWei, f.tag) })}</dd>
        </div>
      </dl>
      <p className="mt-2 text-[11px] leading-snug text-muted">{pv.check}</p>
      {p.children}
    </section>
  );
}
