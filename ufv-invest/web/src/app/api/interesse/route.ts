import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getPlant } from "@/data/plants";
import { rateLimit } from "@/lib/rateLimit";
import { guardJsonPost, takeTurnstileToken } from "@/lib/security/request";
import { postWebhook } from "@/lib/security/webhook";
import { turnstileFailure, verifyTurnstileRequest } from "@/lib/turnstile";
import { LOCALES } from "@/i18n/config";

/**
 * "Demonstrar interesse" / "Fale conosco": registra o contato e, se LEADS_WEBHOOK_URL estiver
 * configurado, encaminha ao CRM/back-office. Não cria obrigação nem reserva de cotas — a compra
 * só acontece pela carteira, no contrato da oferta. Dados mínimos (LGPD) e consentimento explícito:
 * só e-mail e autorização são obrigatórios. `tipo: "simulacao"` registra o pedido de envio da
 * simulação por e-mail (o envio em si é feito pelo CRM ligado ao LEADS_WEBHOOK_URL).
 *
 * Proteções (SECURITY.md): mesma origem (CSRF), JSON ≤ 8 KB, rate limit por IP, Cloudflare Turnstile
 * quando ligado (se o siteverify cair, segue — o rate limit continua valendo: conversão > bloqueio)
 * e webhook só https público (anti-SSRF), sem seguir redirecionamentos.
 */
const Body = z.object({
  /** "simulacao": isca "receba a simulação por e-mail" do simulador */
  tipo: z.enum(["interesse", "suporte", "simulacao"]).default("interesse"),
  /** opcional: menos atrito — só e-mail e autorização são obrigatórios */
  nome: z.string().trim().min(2).max(120).optional().or(z.literal("")),
  email: z.email().max(160),
  telefone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[\d\s()+-]*$/)
    .optional()
    .or(z.literal("")),
  usina: z.string().max(80).optional().or(z.literal("")),
  cotas: z.number().int().min(1).max(1_000_000).optional(),
  mensagem: z.string().trim().max(1000).optional().or(z.literal("")),
  aceite: z.literal(true),
  /** idioma da interface, para a equipe responder na língua do investidor */
  idioma: z.enum(LOCALES).optional(),
  /** de onde veio o contato (funil), ex.: "simulador", "usina" */
  origem: z
    .string()
    .regex(/^[a-z0-9_-]{1,32}$/)
    .optional(),
});

type Lead = z.infer<typeof Body> & { protocolo: string; at: string };
const store: Lead[] = [];

export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "interesse", 5, 60_000);
  if (limited) return limited;
  const body = await guardJsonPost(req, 8 * 1024);
  if (!body.ok) return body.response;
  const { token, rest } = takeTurnstileToken(body.data);
  const parsed = Body.safeParse(rest);
  if (!parsed.success) return NextResponse.json({ error: "Confira os campos destacados.", issues: parsed.error.issues.map((i) => i.path.join(".")) }, { status: 400 });
  const b = parsed.data;
  const plant = b.usina ? getPlant(b.usina) : undefined;
  if (b.usina && !plant) return NextResponse.json({ error: "usina inválida", issues: ["usina"] }, { status: 400 });
  if (plant && b.cotas && b.cotas > plant.token.totalCotas) return NextResponse.json({ error: "quantidade acima do total de cotas", issues: ["cotas"] }, { status: 400 });

  const bot = await verifyTurnstileRequest(req, token, { action: "interesse", failOpen: true });
  if (!bot.ok) return turnstileFailure();

  const lead: Lead = { ...b, protocolo: `AF-${randomBytes(4).toString("hex").toUpperCase()}`, at: new Date().toISOString() };
  store.push(lead);
  if (store.length > 5000) store.shift();

  await postWebhook("leads", process.env.LEADS_WEBHOOK_URL, process.env.LEADS_WEBHOOK_TOKEN, lead);
  return NextResponse.json({ protocolo: lead.protocolo, at: lead.at });
}
