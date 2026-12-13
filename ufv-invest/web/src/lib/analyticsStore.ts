import "server-only";
import { z } from "zod";
import { COTAS_BANDS, FUNNEL_EVENTS, PATH_RE, SLUG_RE, TOKEN_RE, type AnalyticsPayload } from "./analytics";

/**
 * Registro dos eventos do funil no servidor: validação estrita (zod, sem campos extras), anel em
 * memória (por instância) e contadores por evento. NÃO guarda IP, user-agent nem cookies; o horário
 * é truncado ao minuto.
 */
export const EventSchema = z.strictObject({
  v: z.literal(1),
  e: z.enum(FUNNEL_EVENTS),
  p: z.string().regex(PATH_RE),
  sid: z.string().regex(/^[a-f0-9]{16}$/),
  props: z
    .strictObject({
      slug: z.string().regex(SLUG_RE).optional(),
      cotas: z.number().int().min(0).max(1_000_000).optional(),
      faixa: z.enum(COTAS_BANDS).optional(),
      source: z.string().regex(TOKEN_RE).optional(),
      tipo: z.string().regex(TOKEN_RE).optional(),
      mode: z.enum(["demo", "onchain"]).optional(),
    })
    .optional(),
});

export type StoredEvent = AnalyticsPayload & { at: string };

const MAX_EVENTS = 2000;
const events: StoredEvent[] = [];
const counts = new Map<string, number>();

export function recordEvent(e: AnalyticsPayload, now = new Date()): StoredEvent {
  const at = new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString();
  const stored: StoredEvent = { ...e, at };
  events.push(stored);
  if (events.length > MAX_EVENTS) events.shift();
  counts.set(e.e, (counts.get(e.e) ?? 0) + 1);
  return stored;
}

/** Contagem por evento desde o início da instância (para diagnóstico e testes). */
export function eventCounts(): Record<string, number> {
  return Object.fromEntries(counts);
}

export function recentEvents(): readonly StoredEvent[] {
  return events;
}

export function resetEvents(): void {
  events.length = 0;
  counts.clear();
}
