"use client";

import Link from "@/components/Link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Menu, Search, X } from "lucide-react";
import { Logo } from "./Logo";
import { AccountButton } from "./wallet/AccountButton";
import { buttonClass, cx, Container } from "./ui";
import { IS_AFERI_TESTNET, IS_TESTNET } from "@/lib/web3/chains";
import { useT } from "@/i18n/client";
import { LangSwitcher } from "./i18n/LangSwitcher";

const NAV = [
  ["/usinas", "usinas"],
  ["/simulador", "simulador"],
  ["/portfolio", "portfolio"],
  ["/como-funciona", "como"],
] as const;

function SearchBox({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const { d } = useT();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      role="search"
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const q = input.current?.value.trim() ?? "";
        router.push(q ? `/usinas?q=${encodeURIComponent(q)}` : "/usinas");
        onDone();
      }}
    >
      <label htmlFor="busca-global" className="sr-only">
        {d.nav.searchLabel}
      </label>
      <input
        id="busca-global"
        ref={input}
        type="search"
        placeholder={d.nav.searchPh}
        className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-[14px] text-ink placeholder:text-muted outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
        onKeyDown={(e) => e.key === "Escape" && onDone()}
      />
      <button type="submit" className={cx(buttonClass.primary, "h-10")}>
        {d.nav.searchBtn}
      </button>
    </form>
  );
}

export function Header() {
  const path = usePathname();
  const { d } = useT();
  const nav: { href: string; label: string }[] = NAV.map(([href, k]) => ({ href, label: d.nav[k] }));
  if (IS_AFERI_TESTNET) nav.push({ href: "/torneira", label: d.ix.s.faucet.t });
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState(false);
  const active = (href: string) => (href === "/" ? path === "/" : path?.startsWith(href));

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-page/95 supports-[backdrop-filter]:bg-page/80 supports-[backdrop-filter]:backdrop-blur">
      <Container className="flex h-16 items-stretch justify-between gap-2 sm:gap-4">
        <div className="flex shrink-0 items-center gap-3">
          <Link href="/" className="rounded-md">
            <Logo />
          </Link>
          {IS_TESTNET && (
            <span title={d.common.testnetTitle} className="hidden rounded-md border border-warning/30 bg-warning/[0.07] px-1.5 py-0.5 text-[11px] font-medium text-warning sm:inline">
              {d.common.testnet}
            </span>
          )}
        </div>
        <nav className="hidden h-full items-stretch gap-1 lg:flex" aria-label={d.nav.main}>
          {nav.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active(n.href) ? "page" : undefined}
              className={cx("relative flex items-center px-3 text-[14px] font-medium transition-colors after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full", active(n.href) ? "text-ink after:bg-brand" : "text-ink-2 hover:text-ink")}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-0.5 sm:gap-2">
          <button className="rounded-lg p-2 text-ink-2 hover:bg-surface-2 hover:text-ink" onClick={() => setSearch((s) => !s)} aria-label={d.nav.search} aria-expanded={search}>
            {search ? <X className="size-5" /> : <Search className="size-5" />}
          </button>
          <LangSwitcher />
          <AccountButton />
          <button className="rounded-lg p-2 text-ink-2 lg:hidden" onClick={() => setOpen((o) => !o)} aria-label={d.nav.openMenu} aria-expanded={open}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </Container>
      {search && (
        <div className="border-t border-line bg-surface">
          <Container className="py-3">
            <SearchBox onDone={() => setSearch(false)} />
          </Container>
        </div>
      )}
      {open && (
        <nav className="border-t border-line bg-surface lg:hidden" aria-label={d.nav.mainMobile}>
          <Container className="flex flex-col py-2">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className={cx("rounded-lg px-3 py-2.5 text-[15px] hover:bg-surface-2", active(n.href) ? "font-semibold text-ink" : "text-ink-2")}>
                {n.label}
              </Link>
            ))}
            <Link href="/sobre" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-[15px] text-ink-2 hover:bg-surface-2">
              {d.nav.sobre}
            </Link>
          </Container>
        </nav>
      )}
    </header>
  );
}
