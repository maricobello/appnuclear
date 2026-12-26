import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getPlant } from "@/data/plants";
import { rateLimit } from "@/lib/rateLimit";
import { guardJsonPost, takeTurnstileToken } from "@/lib/security/request";
import { turnstileFailure, verifyTurnstileRequest } from "@/lib/turnstile";
import { LOCALES } from "@/i18n/config";
import { HOST_RE, UTM_RE } from "@/lib/leads/attribution";
import { captureLead } from "@/lib/leads/capture";
import { runAfterResponse } from "@/lib/leads/defer";

/**
 * "Demonstrar interesse" / "Fale conosco": registra o contato (lib/leads: KV na Cloudflare, memória
 * fora dela), manda o e-mail de dupla confirmação e avisa a equipe (Resend, se configurada) e, se
 * LEADS_WEBHOOK_URL estiver configurado, encaminha ao CRM/back-office — os três depois da resposta.
 * Não cria obrigação nem reserva de cotas — a compra só acontece pela carteira, no contrato da
 * oferta. Dados mínimos (LGPD) e consentimento explícito: só e-mail e autorização são obrigatórios.
 * `tipo: "simulacao"` registra o pedido de envio da simulação por e-mail (o e-mail leva os links
 * do simulador e do relatório da usina). Fluxo completo em docs/captacao.md.
 *
 * Conversão em primeiro lugar: se o store ou o e-mail falharem, a pessoa recebe o protocolo mesmo
 * assim (o pedido segue pelo webhook/e-mail da equipe e o motivo fica no log, sem dado pessoal).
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
  /**
   * Primeiro toque (lib/leads/attribution.ts): utm_* da página de entrada e host do referrer
   * externo. Formato estrito; valor fora dele é descartado sem recusar o lead.
   */
  utm_source: z.string().max(64).regex(UTM_RE).optional().catch(undefined),
  utm_medium: z.string().max(64).regex(UTM_RE).optional().catch(undefined),
  utm_campaign: z.string().max(64).regex(UTM_RE).optional().catch(undefined),
  referrer: z.string().max(253).regex(HOST_RE).optional().catch(undefined),
});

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

  const { utm_source, utm_medium, utm_campaign, referrer } = b;
  const atribuicao = Object.fromEntries(Object.entries({ utm_source, utm_medium, utm_campaign, referrer }).filter(([, v]) => v));
  const { result, deferred } = await captureLead(
    {
      tipo: b.tipo,
      email: b.email,
      nome: b.nome || undefined,
      telefone: b.telefone || undefined,
      usina: plant?.slug,
      cotas: b.cotas,
      mensagem: b.mensagem || undefined,
      idioma: b.idioma,
      origem: b.origem,
      atribuicao,
    },
    b,
  );
  // e-mails e webhook depois da resposta (fora do escopo do Next, como nos testes, roda antes)
  await runAfterResponse(deferred);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
