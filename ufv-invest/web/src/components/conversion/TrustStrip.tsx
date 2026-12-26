import Link from "@/components/Link";
import { BadgeCheck, FileCheck, Scale, Sun } from "lucide-react";
import { plants } from "@/data/plants";
import { deployedSlugs } from "@/lib/web3/deployments";
import { getT } from "@/i18n/server";
import { cx } from "@/components/ui";

/** Números do catálogo (nada inventado): usinas listadas, potência somada e ofertas abertas. */
export function catalogStats() {
  const open = plants.filter((p) => p.status !== "encerrada").length;
  return {
    plants: plants.length,
    mwp: plants.reduce((s, p) => s + p.tech.dcKWp, 0) / 1000,
    open,
    allIllustrative: plants.every((p) => p.illustrative),
    contractsLive: deployedSlugs().length > 0,
  };
}

/**
 * Prova de confiança honesta (componente de servidor, zero JS no cliente): dados reais do catálogo
 * e os mecanismos verificáveis da plataforma, cada um com link para a evidência.
 */
export async function TrustStrip({ className }: { className?: string }) {
  const { d, t, f } = await getT();
  const s = catalogStats();
  const item = "inline-flex items-start gap-1.5 text-ink-2";
  const icon = "mt-0.5 size-3.5 shrink-0 text-brand";
  const link = "underline-offset-4 hover:text-ink hover:underline";
  return (
    <ul aria-label={d.cv.proof.aria} className={cx("flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] sm:text-[13px]", className)}>
      <li className={item}>
        <Sun className={icon} aria-hidden />
        <Link href="/usinas" className={link}>
          {t(d.cv.proof.plants, { n: s.plants })} · {t(d.cv.proof.mwp, { v: f.num(s.mwp, 1) })} · {t(d.cv.proof.open, { n: s.open })}
          {s.allIllustrative && <span className="text-muted"> ({d.cv.proof.illustrative})</span>}
        </Link>
      </li>
      <li className={item}>
        <BadgeCheck className={icon} aria-hidden />
        <Link href="/seguranca" className={link}>
          {s.contractsLive ? d.cv.proof.contracts : d.cv.proof.contractsSoon}
        </Link>
      </li>
      <li className={item}>
        <FileCheck className={icon} aria-hidden />
        <Link href="/verificar" className={link}>
          {d.cv.proof.audit}
        </Link>
      </li>
      <li className={item}>
        <Scale className={icon} aria-hidden />
        <Link href="/seguranca" className={link}>
          {d.cv.proof.cvm}
        </Link>
      </li>
    </ul>
  );
}
