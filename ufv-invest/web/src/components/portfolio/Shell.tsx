"use client";

import Link from "@/components/Link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useConnection, useDisconnect } from "wagmi";
import { ArrowLeftRight, ClipboardCheck, FileText, Headset, LayoutDashboard, Loader2, LogOut, PlayCircle, User, Wallet } from "lucide-react";
import { useSiwe } from "@/components/wallet/useSiwe";
import { useProfile } from "@/components/wallet/useProfile";
import { ConnectButton } from "@/components/wallet/ConnectButton";
import { LogoMark } from "@/components/Logo";
import { buttonClass, cx, Notice } from "@/components/ui";
import { useMounted } from "@/lib/useNow";
import { setDemo, useDemo } from "./data";
import { useT } from "@/i18n/client";

const ITEMS = [
  { href: "/portfolio", k: "portfolio", icon: LayoutDashboard },
  { href: "/portfolio/relatorio", k: "report", icon: ClipboardCheck },
  { href: "/portfolio/transacoes", k: "tx", icon: ArrowLeftRight },
  { href: "/portfolio/documentos", k: "docs", icon: FileText },
  { href: "/portfolio/perfil", k: "profile", icon: User },
  { href: "/portfolio/suporte", k: "support", icon: Headset },
] as const;

/** Pede a carteira para ver dados reais; a demonstração não exige conexão */
export function RequireWallet({ children, allowDemo = true }: { children: ReactNode; allowDemo?: boolean }) {
  const mounted = useMounted();
  const { isConnected } = useConnection();
  const demo = useDemo();
  const { d } = useT();
  if (!mounted) return <div className="h-64 animate-pulse rounded-xl bg-surface-2" />;
  if (isConnected || (allowDemo && demo)) return <>{children}</>;
  return (
    <div className="mx-auto max-w-lg glass rounded-[var(--radius)] p-8 text-center">
      <Wallet className="mx-auto size-10 text-good" />
      <h1 className="font-display mt-4 text-[26px] text-ink">{d.pf.signInTitle}</h1>
      <p className="mt-2 text-[14px] text-ink-2">{d.pf.signInText}</p>
      <div className="mt-6 flex flex-col items-center gap-3">
        <ConnectButton />
        {allowDemo && (
          <button className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-good hover:underline" onClick={() => setDemo(true)}>
            <PlayCircle className="size-4" /> {d.pf.seeDemo}
          </button>
        )}
      </div>
    </div>
  );
}

/** A rede não respondeu: a carteira é desconhecida, não vazia. */
export function UnreadWallet({ onRetry }: { onRetry: () => void }) {
  const { d } = useT();
  return (
    <Notice tone="warning" title={d.pf.unread.t}>
      <p>{d.pf.unread.d}</p>
      <button className={cx(buttonClass.secondary, "mt-3")} onClick={onRetry}>
        {d.err.retry}
      </button>
    </Notice>
  );
}

export function ReadingWallet({ text }: { text: string }) {
  return (
    <div className="glass flex items-center gap-2 rounded-[var(--radius)] p-6 text-[14px] text-muted" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {text}
    </div>
  );
}

export function PortfolioShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const demo = useDemo();
  const mounted = useMounted();
  const siwe = useSiwe();
  const disconnect = useDisconnect();
  const profile = useProfile();
  const { isConnected } = useConnection();
  const { d } = useT();

  const exit = async () => {
    setDemo(false);
    await siwe.signOut();
    disconnect.mutate({});
    router.push("/");
  };

  const name = mounted && demo && !isConnected ? d.pf.demoName : profile.name ?? (mounted && isConnected ? profile.label : d.common.investor);

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 pt-6 sm:px-6 lg:grid-cols-[230px_minmax(0,1fr)] lg:px-8">
      <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <nav aria-label={d.pf.area} className="flex gap-1 overflow-x-auto glass rounded-[var(--radius)] p-2 text-ink lg:min-h-[520px] lg:flex-col lg:p-3">
          <div className="hidden items-center gap-2 px-2 pb-4 pt-1 lg:flex">
            <LogoMark className="size-7" />
            <span className="text-[13px] font-semibold text-ink-2">{d.pf.area}</span>
          </div>
          {ITEMS.map((it) => {
            const active = it.href === "/portfolio" ? path === "/portfolio" : path?.startsWith(it.href);
            return (
              <Link
                key={it.href}
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={cx("flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-[14px] transition", active ? "bg-brand-soft font-semibold text-ink ring-1 ring-inset ring-brand/20" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}
              >
                <it.icon className={cx("size-4", active && "text-brand")} /> {d.pf.nav[it.k]}
              </Link>
            );
          })}
          <button onClick={exit} className="flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-[14px] text-ink-2 hover:bg-surface-2 hover:text-ink lg:mt-auto">
            <LogOut className="size-4" /> {d.pf.logout}
          </button>
        </nav>
      </aside>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div />
          {mounted && (isConnected || demo) && (
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-full bg-brand/15 text-[12px] font-semibold text-brand ring-1 ring-brand/30">{demo && !isConnected ? "DM" : profile.initials || "?"}</span>
              <span className="text-[14px] font-medium text-ink">{name}</span>
            </div>
          )}
        </div>
        {mounted && demo && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning/5 px-4 py-2.5 text-[13px] text-ink-2" role="status">
            <span>
              <b className="text-warning">{d.pf.demoTitle}</b> {d.pf.demoText}
            </span>
            <button className={cx(buttonClass.ghost, "py-1 text-[13px]")} onClick={() => setDemo(false)}>
              {d.pf.demoExit}
            </button>
          </div>
        )}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
