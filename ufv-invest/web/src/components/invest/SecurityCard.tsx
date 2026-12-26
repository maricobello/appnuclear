"use client";

import Link from "@/components/Link";
import { AlertTriangle, BadgeCheck, ExternalLink, KeyRound, Loader2, Lock, ShieldCheck } from "lucide-react";
import { cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { useMounted } from "@/lib/useNow";
import { explorerUrl, siteUrl } from "@/lib/web3/chains";
import { shortAddr } from "@/lib/fmt";
import type { ExpectedContracts, WiringResult } from "@/lib/invest/guard";

/** Hosts oficiais DESTE build (produção + URL do próprio deploy de prévia, quando houver). */
export function officialHosts(): string[] {
  const hosts = [siteUrl, process.env.NEXT_PUBLIC_VERCEL_URL, process.env.NEXT_PUBLIC_VERCEL_BRANCH_URL, process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL]
    .filter(Boolean)
    .map((u) => {
      try {
        return new URL(u!.startsWith("http") ? u! : `https://${u}`).host.toLowerCase();
      } catch {
        return "";
      }
    })
    .filter(Boolean);
  return [...new Set(hosts)];
}

/** Hook: domínio atual confere com o oficial? (só no navegador; no SSR assume que sim) */
export function useDomainCheck(): { ok: boolean; host: string; official: string } {
  const mounted = useMounted();
  const official = officialHosts();
  const host = mounted ? window.location.host.toLowerCase() : (official[0] ?? "");
  // nó local de desenvolvimento/teste: qualquer porta de loopback serve se o oficial também é loopback
  const loop = (h: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h);
  const ok = !mounted || official.includes(host) || (loop(host) && official.some(loop));
  return { ok, host, official: official[0] ?? "" };
}

/**
 * Bloco de segurança do fluxo: domínio oficial, "nunca pedimos sua seed", simulação + aprovação
 * exata e os contratos (com link para o explorer) conferidos contra o deployments.json.
 */
export function SecurityCard({ contracts, wiring, className }: { contracts: ExpectedContracts | null; wiring?: WiringResult; className?: string }) {
  const { d, t } = useT();
  const s = d.ix.sec;
  const dom = useDomainCheck();
  const rows: [string, string | undefined][] = contracts
    ? [
        [d.ix.pv.offering, contracts.offering],
        [d.ix.pv.usdt, contracts.paymentToken],
        [d.oc.registry, contracts.identityRegistry],
        [d.oc.token, contracts.token],
      ]
    : [];
  return (
    <section aria-labelledby="sec-title" className={cx("glass rounded-[var(--radius)] p-5", className)}>
      <h2 id="sec-title" className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        <ShieldCheck className="size-4 text-good" aria-hidden /> {s.title}
      </h2>
      <ul className="mt-3 space-y-2.5 text-[13px] text-ink-2">
        <li className={cx("flex items-start gap-2", !dom.ok && "text-warning")}>
          {dom.ok ? <Lock className="mt-0.5 size-4 shrink-0 text-good" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
          {/* o alerta fica no texto: no <li>, ele deixaria de ser item da lista para leitores de tela */}
          <span role={dom.ok ? undefined : "alert"}>{dom.ok ? t(s.domain, { h: dom.host }) : t(s.domainBad, { h: dom.host, o: dom.official })}</span>
        </li>
        <li className="flex items-start gap-2">
          <KeyRound className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
          <span>{s.seed}</span>
        </li>
        <li className="flex items-start gap-2">
          <BadgeCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
          <span>{s.sim}</span>
        </li>
      </ul>
      {contracts && (
        <div className="mt-4">
          <div className={cx("flex items-center gap-1.5 text-[12px] font-medium", wiring?.status === "mismatch" ? "text-critical" : wiring?.status === "ok" ? "text-good" : "text-muted")}>
            {wiring?.status === "ok" ? <BadgeCheck className="size-3.5" aria-hidden /> : wiring?.status === "mismatch" ? <AlertTriangle className="size-3.5" aria-hidden /> : <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {wiring?.status === "ok" ? s.contracts : wiring?.status === "mismatch" ? d.oc.wiringBad : s.checking}
          </div>
          <ul className="mt-2 space-y-1.5">
            {rows.map(([k, a]) =>
              a ? (
                <li key={k}>
                  <a href={explorerUrl("address", a, contracts.chainId)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[12px] hover:border-line-strong">
                    <span className="text-muted">{k}</span>
                    <span className="inline-flex items-center gap-1 font-mono text-ink-2">
                      {shortAddr(a, 5)} <ExternalLink className="size-3" aria-hidden />
                    </span>
                  </a>
                </li>
              ) : null,
            )}
          </ul>
        </div>
      )}
      <Link href="/seguranca" className="mt-3 inline-block text-[12px] font-medium text-good underline-offset-2 hover:underline">
        {s.more} →
      </Link>
    </section>
  );
}
