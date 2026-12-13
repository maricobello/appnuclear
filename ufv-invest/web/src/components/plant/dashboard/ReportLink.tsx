"use client";

import type { ReactNode } from "react";
import { track } from "@/lib/analytics";

/** Link de download do relatório (rota de API: navegação comum, sem next/link) que registra o evento do funil. */
export function ReportLink({ href, slug, source, className, children, label }: { href: string; slug: string; source: string; className?: string; children: ReactNode; label?: string }) {
  return (
    <a href={href} className={className} aria-label={label} onClick={() => track("report_download", { slug, source })}>
      {children}
    </a>
  );
}
