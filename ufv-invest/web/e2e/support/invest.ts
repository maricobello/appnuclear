import type { Page } from "@playwright/test";

/** Evento do funil como o site o emite (window "aferi:analytics"). */
export type FunnelEvent = { e: string; p: string; sid: string; props?: { slug?: string; cotas?: number; faixa?: string; tipo?: string; mode?: string; source?: string } };

/**
 * Responde os beacons de /api/evento no próprio navegador (204), sem chegar ao servidor. Os specs
 * do fluxo de investimento emitem dezenas de eventos em poucos segundos, todos do mesmo IP do
 * runner; sem isto eles esgotariam o limite real da rota (60/min por IP, coberto em
 * tests/analytics.test.ts) e os specs seguintes veriam 429 no console. O conteúdo dos eventos
 * continua verificado pelo evento de janela "aferi:analytics" (recordFunnel).
 */
export async function muteAnalyticsBeacons(page: Page) {
  await page.route("**/api/evento", (route) => route.fulfill({ status: 204 }));
}

/** Passa a registrar os eventos do funil da página (a cada navegação a lista recomeça). */
export async function recordFunnel(page: Page) {
  await muteAnalyticsBeacons(page);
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
