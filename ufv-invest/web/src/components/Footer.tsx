import Link from "@/components/Link";
import { Logo } from "./Logo";
import { KeyRound, TriangleAlert } from "lucide-react";
import { Container } from "./ui";
import { TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { getT } from "@/i18n/server";

export async function Footer() {
  const { d } = await getT();
  const cols = [
    {
      title: d.footer.platform,
      links: [
        ["/usinas", d.nav.usinas],
        ["/simulador", d.nav.simulador],
        ["/como-funciona", d.nav.como],
        ["/portfolio", d.footer.myPortfolio],
      ],
    },
    {
      title: d.footer.company,
      links: [
        ["/sobre", d.nav.sobre],
        ["/seguranca", d.footer.security],
        ["/verificar", d.footer.verify],
        ["/privacidade", d.footer.privacy],
        ["/portfolio/suporte", d.footer.support],
      ],
    },
  ];
  return (
    <footer className="mt-24 border-t border-line bg-surface text-ink-2">
      <Container className="grid gap-10 py-14 md:grid-cols-[2fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-4 max-w-sm text-[14px] leading-relaxed text-ink-2">
            {d.footer.tagline}
          </p>
          <ul className="mt-5 space-y-2 text-[13px]">
            <li className="flex items-start gap-2">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
              {d.ix.banner.seed}
            </li>
            {TARGET_CHAIN_ID === 97 && (
              <li className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                {d.common.testnetTitle}
              </li>
            )}
          </ul>
        </div>
        {cols.map((c) => (
          <div key={c.title} className="text-[14px]">
            <div className="text-[13px] font-semibold text-ink">{c.title}</div>
            <ul className="mt-2 space-y-0.5">
              {c.links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} className="inline-block py-1.5 text-ink-2 transition-colors hover:text-ink">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>
      <div className="border-t border-line">
        <Container className="flex flex-wrap items-start justify-between gap-3 py-6 text-[12px] leading-relaxed text-muted">
          <p className="max-w-3xl">
            {d.footer.disclaimer}{" "}
            <Link href="/seguranca" className="underline underline-offset-2 hover:text-ink">
              {d.footer.risks}
            </Link>
          </p>
          <p>© {new Date().getFullYear()} Aferi Capital</p>
        </Container>
      </div>
    </footer>
  );
}
