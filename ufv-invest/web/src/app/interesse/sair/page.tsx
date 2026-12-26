import type { Metadata } from "next";
import { Card, Container } from "@/components/ui";
import { OptOut } from "@/components/conversion/OptOut";
import { INTL, isLocale } from "@/i18n/config";
import { getDict } from "@/i18n/dicts";
import { getLocale, getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: d.cap.out.meta, robots: { index: false, follow: false } };
}

/** Exclusão dos dados de contato (link do rodapé dos e-mails). O token vem no fragmento #t=…. */
export default async function SairPage({ searchParams }: PageProps<"/interesse/sair">) {
  const sp = await searchParams;
  const locale = isLocale(sp.l) ? sp.l : await getLocale();
  const out = getDict(locale).cap.out;
  return (
    <Container className="py-16">
      <Card as="section" className="mx-auto max-w-xl p-8">
        <div lang={INTL[locale]}>
          <h1 className="font-display text-[28px] leading-tight text-ink">{out.meta}</h1>
          <OptOut texts={out} invalid={sp.s === "invalido"} />
        </div>
      </Card>
    </Container>
  );
}
