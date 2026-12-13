import type { Page } from "@playwright/test";

/** Evento do funil como o site o emite (window "aferi:analytics"). */
export type FunnelEvent = { e: string; p: string; sid: string; props?: { slug?: string; cotas?: number; tipo?: string; mode?: string; source?: string } };

/** Passa a registrar os eventos do funil da página (a cada navegação a lista recomeça). */
export async function recordFunnel(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __aferiEvents: unknown[] };
    w.__aferiEvents = [];
    window.addEventListener("aferi:analytics", (e) => w.__aferiEvents.push((e as CustomEvent).detail));
  });
}

export function funnelEvents(page: Page): Promise<FunnelEvent[]> {
  return page.evaluate(() => (window as unknown as { __aferiEvents?: FunnelEvent[] }).__aferiEvents ?? []);
}

/** Texto da etapa atual no indicador lateral (desktop). */
export async function currentStepName(page: Page): Promise<string> {
  const cur = page.locator('ol li[aria-current="step"]').first();
  return (await cur.count()) ? ((await cur.innerText()) ?? "") : "";
}
