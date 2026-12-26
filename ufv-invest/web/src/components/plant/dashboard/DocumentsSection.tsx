import Link from "@/components/Link";
import { Download, FileJson, FileText, ShieldCheck } from "lucide-react";
import { getT } from "@/i18n/server";
import type { PlantAnalysis } from "@/lib/types";
import { ReportLink } from "./ReportLink";
import { DashSection } from "./Section";

/** Documentos gerados a partir desta análise + verificação da impressão digital (SHA-256). */
export async function DocumentsSection({ a, index }: { a: PlantAnalysis; index: string }) {
  const { d, t, f, locale } = await getT();
  const pg = d.pg;
  const slug = a.plant.slug;
  const docs = [
    { href: `/api/usinas/${slug}/relatorio`, title: pg.doc1, meta: locale === "pt" ? pg.doc1mPt : pg.doc1m, icon: FileText, json: false },
    { href: `/api/usinas/${slug}/relatorio?versao=completa`, title: pg.doc2, meta: pg.doc2m, icon: FileText, json: false },
    { href: `/api/usinas/${slug}/analise`, title: pg.doc3, meta: `SHA-256 ${a.dataHash.slice(0, 12)}…`, icon: FileJson, json: true },
  ];
  return (
    <DashSection id="documentos" index={index} title={d.pd.nav.documentos} lead={d.pd.doc.lead}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <ul className="glass divide-y divide-line rounded-[var(--radius)] px-5">
          {docs.map((doc) => (
            <li key={doc.href}>
              {doc.json ? (
                <a href={doc.href} target="_blank" rel="noopener" className="group flex items-center gap-3 py-3.5">
                  <DocRow {...doc} download={pg.download} />
                </a>
              ) : (
                <ReportLink href={doc.href} slug={slug} source="usina-documentos" className="group flex items-center gap-3 py-3.5">
                  <DocRow {...doc} download={pg.download} />
                </ReportLink>
              )}
            </li>
          ))}
        </ul>
        <div className="glass rounded-[var(--radius)] p-5">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <ShieldCheck className="size-4 text-good" aria-hidden /> {d.pd.doc.hashTitle}
          </div>
          <p className="mt-1 text-[13px] text-ink-2">{d.pd.doc.hashD}</p>
          <code className="mt-3 block break-all rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[11px] text-ink-2">{a.dataHash}</code>
          <p className="mt-2 text-[12px] text-muted">{t(d.pd.doc.hashDate, { d: f.date(a.generatedAt, true) })}</p>
          <Link href="/verificar" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-good hover:underline">
            {d.pd.doc.verify}
          </Link>
        </div>
      </div>
    </DashSection>
  );
}

function DocRow({ title, meta, icon: Icon, download }: { title: string; meta: string; icon: typeof FileText; download: string }) {
  return (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-ink-2">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium text-ink group-hover:text-good">{title}</span>
        <span className="block text-[11px] text-muted">{meta}</span>
      </span>
      <Download className="size-4 shrink-0 text-ink-2 group-hover:text-good" aria-label={download} />
    </>
  );
}
