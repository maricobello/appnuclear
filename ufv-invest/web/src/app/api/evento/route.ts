import { after, NextResponse, type NextRequest } from "next/server";
import { EventSchema, recordEvent, type StoredEvent } from "@/lib/analyticsStore";
import { rateLimit } from "@/lib/rateLimit";

/** Corpo máximo aceito (um evento tem ~200 bytes). */
const MAX_BYTES = 2048;

/**
 * Eventos do funil (first-party). Valida com zod, não armazena IP (o limite de taxa usa o IP só
 * em memória, por 1 minuto), registra em memória e, se ANALYTICS_WEBHOOK_URL estiver configurado,
 * encaminha depois da resposta. Sempre 204 quando aceito: o navegador não espera nada.
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "evento", 60, 60_000);
  if (limited) return limited;
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) return NextResponse.json({ error: "evento grande demais" }, { status: 413 });
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BYTES) return NextResponse.json({ error: "evento grande demais" }, { status: 413 });
  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const parsed = EventSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "evento inválido" }, { status: 400 });
  const stored = recordEvent(parsed.data);
  forward(stored);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

function forward(ev: StoredEvent) {
  const hook = process.env.ANALYTICS_WEBHOOK_URL;
  if (!hook) return;
  const send = () =>
    fetch(hook, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(process.env.ANALYTICS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.ANALYTICS_WEBHOOK_TOKEN}` } : {}) },
      body: JSON.stringify(ev),
      signal: AbortSignal.timeout(5000),
    })
      .then(() => undefined)
      .catch(() => undefined);
  try {
    after(send);
  } catch {
    // fora do ciclo de requisição do Next (ex.: testes): envia sem bloquear
    void send();
  }
}
