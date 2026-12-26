import type { Metadata } from "next";
import Link from "@/components/Link";
import { CheckCircle2, Info } from "lucide-react";
import { Card, Container, buttonClass, cx } from "@/components/ui";
import { INTL, isLocale } from "@/i18n/config";
import { getDict } from "@/i18n/dicts";
import { getLocale, getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: d.cap.page.meta, robots: { index: false, follow: false } };
}

const STATUSES = ["ok", "expirado", "invalido", "removido", "erro"] as const;
type Status = (typeof STATUSES)[number];

/** Destino do link de confirmação (/api/interesse/confirmar): só mostra o resultado, sem dado pessoal. */
export default async function ConfirmacaoPage({ searchParams }: PageProps<"/interesse/confirmacao">) {
  const sp = await searchParams;
  const status: Status = STATUSES.find((s) => s === sp.s) ?? "invalido";
  const locale = isLocale(sp.l) ? sp.l : await getLocale();
  const p = getDict(locale).cap.page;
  const content: Record<Status, [string, string]> = {
    ok: [p.ok.title, p.ok.text],
    expirado: [p.expired.title, p.expired.text],
    invalido: [p.invalid.title, p.invalid.text],
    removido: [p.gone.title, p.gone.text],
    erro: [p.error.title, getDict(locale).cap.out.failed],
  };
  const [title, text] = content[status];
  const Icon = status === "ok" ? CheckCircle2 : Info;
  return (
    <Container className="py-16">
      <Card as="section" className="mx-auto max-w-xl p-8">
        <div lang={INTL[locale]}>
          <Icon className={cx("size-8", status === "ok" ? "text-good" : "text-muted")} aria-hidden />
          <h1 className="mt-4 font-display text-[28px] leading-tight text-ink">{title}</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{text}</p>
          <Link href="/usinas" className={cx(buttonClass.primary, "mt-6")}>
            {p.plants}
          </Link>
        </div>
      </Card>
    </Container>
  );
}
