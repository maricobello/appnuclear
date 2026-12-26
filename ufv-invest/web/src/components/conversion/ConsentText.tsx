"use client";

import Link from "@/components/Link";
import { useT } from "@/i18n/client";

/**
 * Texto de uma autorização com o "aviso de privacidade" como link. Se o texto cita o aviso, a própria
 * citação vira o link; senão, o link vai no fim. Abre em outra aba para não perder o que foi digitado.
 */
export function ConsentText({ text }: { text: string }) {
  const { d } = useT();
  const name = d.cap.privacy;
  const at = text.toLowerCase().indexOf(name.toLowerCase());
  const end = at + name.length;
  return (
    <span>
      {at < 0 ? `${text} ` : text.slice(0, at)}
      <Link href="/privacidade" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-ink">
        {at < 0 ? name : text.slice(at, end)}
      </Link>
      {at < 0 ? null : text.slice(end)}
    </span>
  );
}
