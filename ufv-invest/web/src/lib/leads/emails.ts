import { interpolate, type Locale } from "@/i18n/config";
import { mailTexts } from "@/i18n/dict/mail";
import { makeFmt } from "@/lib/fmt";
import type { Plant } from "@/lib/types";
import { siteUrl } from "@/lib/web3/chains";
import type { MailMessage } from "./mailer";
import type { LeadRecord, LeadRequest, LeadSummary, LeadTipo } from "./types";

/**
 * Conteúdo dos e-mails (texto puro + HTML simples, sem imagens externas nem rastreadores).
 *
 * Regras de conteúdo (Res. CVM 88, art. 11 e art. 36; CDC art. 37):
 *  - o aviso de oferta traz só o tipo do valor mobiliário, as metas mínima e máxima, o investimento
 *    mínimo e um breve histórico do emissor, com o rótulo de material publicitário, a frase "Antes de
 *    investir, entenda as informações essenciais da oferta." e o aviso de risco;
 *  - nada de retorno projetado, TIR, prazo de retorno, "garantido" ou urgência (sem contagem de dias);
 *  - o e-mail para o lead nunca repete texto livre digitado no formulário (nome, mensagem): quem
 *    preenche o e-mail de outra pessoa não consegue usar o site para mandar conteúdo a ela.
 *
 * Links: sempre `siteUrl` (NEXT_PUBLIC_SITE_URL), nunca o Host da requisição — um Host forjado não
 * pode transformar o e-mail de confirmação em phishing.
 */
export type MailContent = Omit<MailMessage, "to">;

const C = { page: "#f4f4f5", card: "#ffffff", ink: "#111317", muted: "#5b616e", line: "#e4e4e7", brand: "#ff7a1a", brandInk: "#0b0b0c", note: "#fff7ed" };

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function absoluteUrl(path: string): string {
  return new URL(path, siteUrl).toString();
}

export function siteHost(): string {
  try {
    return new URL(siteUrl).host;
  } catch {
    return "aferi.capital";
  }
}

/** Bloco do e-mail, renderizado em HTML e em texto puro. */
type Block =
  | { p: string; strong?: boolean; small?: boolean }
  | { button: string; href: string }
  | { link: string; href: string }
  | { facts: [string, string][] }
  | { note: string }
  | { label: string };

function htmlBlock(b: Block): string {
  if ("button" in b) {
    return `<p style="margin:20px 0"><a href="${escapeHtml(b.href)}" style="display:inline-block;background:${C.brand};color:${C.brandInk};text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">${escapeHtml(b.button)}</a></p>`;
  }
  if ("link" in b) return `<p style="margin:8px 0"><a href="${escapeHtml(b.href)}" style="color:${C.ink}">${escapeHtml(b.link)}</a></p>`;
  if ("facts" in b) {
    const rows = b.facts
      .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:${C.muted};vertical-align:top;white-space:nowrap">${escapeHtml(k)}</td><td style="padding:6px 0;color:${C.ink}">${escapeHtml(v)}</td></tr>`)
      .join("");
    return `<table role="presentation" style="border-collapse:collapse;margin:12px 0;font-size:14px;line-height:1.45">${rows}</table>`;
  }
  if ("note" in b) return `<p style="margin:16px 0;padding:12px;background:${C.note};border-radius:8px;font-size:13px;line-height:1.5;color:${C.ink}">${escapeHtml(b.note)}</p>`;
  if ("label" in b) return `<p style="margin:0 0 12px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${C.muted}">${escapeHtml(b.label)}</p>`;
  const style = b.small ? `margin:10px 0;font-size:12px;line-height:1.5;color:${C.muted}` : `margin:12px 0;font-size:15px;line-height:1.55;color:${C.ink}`;
  const inner = b.strong ? `<strong>${escapeHtml(b.p)}</strong>` : escapeHtml(b.p);
  return `<p style="${style}">${inner}</p>`;
}

function textBlock(b: Block): string {
  if ("button" in b) return `${b.button}: ${b.href}`;
  if ("link" in b) return `${b.link}: ${b.href}`;
  if ("facts" in b) return b.facts.map(([k, v]) => `- ${k}: ${v}`).join("\n");
  if ("note" in b) return b.note;
  if ("label" in b) return `[${b.label}]`;
  return b.p;
}

function render(locale: Locale, subject: string, body: Block[], footer: Block[], headers?: Record<string, string>): MailContent {
  const tag = makeFmt(locale).tag;
  const html = `<!doctype html><html lang="${tag}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:0;background:${C.page};font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" style="border-collapse:collapse;background:${C.page}"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;border-collapse:collapse;background:${C.card};border-radius:12px"><tr><td style="padding:24px 28px 8px;font-size:17px;font-weight:bold;color:${C.ink}"><span style="color:${C.brand}">&#9679;</span> Aferi Capital</td></tr><tr><td style="padding:8px 28px 4px">${body.map(htmlBlock).join("")}</td></tr><tr><td style="padding:4px 28px 24px;border-top:1px solid ${C.line}">${footer.map(htmlBlock).join("")}</td></tr></table></td></tr></table></body></html>`;
  const text = [...body.map(textBlock), "--", ...footer.map(textBlock)].join("\n\n");
  return { subject, html, text, headers };
}

/** Cabeçalhos de descadastro com um clique (RFC 8058) — Gmail/Yahoo exigem em envios em volume. */
export function unsubscribeHeaders(optoutUrl: string): Record<string, string> {
  return { "List-Unsubscribe": `<${optoutUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}

function footerFor(locale: Locale, optoutUrl: string, why: string): Block[] {
  const d = mailTexts[locale];
  return [
    { p: d.mail.noSeed, small: true },
    { p: interpolate(why, { site: siteHost() }), small: true },
    { link: d.mail.optout, href: optoutUrl },
  ];
}

export function plantUrl(slug: string): string {
  return absoluteUrl(`/usinas/${encodeURIComponent(slug)}`);
}

// ─── confirmação (e recibo do pedido) ───────────────────────────────────────────────────────

export interface ConfirmationInput {
  locale: Locale;
  pedido: Pick<LeadRequest, "protocolo" | "tipo" | "cotas">;
  plant?: Plant;
  /** sem link = já confirmado (só o recibo, ex.: simulação pedida de novo) */
  confirmUrl?: string;
  optoutUrl: string;
}

export function confirmationEmail(i: ConfirmationInput): MailContent {
  const d = mailTexts[i.locale];
  const f = makeFmt(i.locale);
  const { protocolo, tipo, cotas } = i.pedido;
  const body: Block[] = [
    { p: i.plant ? interpolate(d.mail.confirm.receivedPlant, { usina: i.plant.name, p: protocolo }) : interpolate(d.mail.confirm.received, { p: protocolo }) },
  ];
  if (tipo === "simulacao" && i.plant) {
    const n = Math.max(1, Math.min(i.plant.token.totalCotas, cotas ?? i.plant.token.minCotas));
    const q = new URLSearchParams({ usina: i.plant.slug, cotas: String(n) });
    body.push(
      { p: interpolate(d.mail.sim.title, { n: f.num(n), usina: i.plant.name }), strong: true },
      { p: d.mail.sim.note },
      { link: d.mail.sim.open, href: absoluteUrl(`/simulador?${q}`) },
      { link: d.mail.sim.report, href: absoluteUrl(`/api/usinas/${encodeURIComponent(i.plant.slug)}/relatorio`) },
    );
  }
  if (i.confirmUrl) {
    body.push({ p: d.mail.confirm.ask }, { button: d.mail.confirm.button, href: i.confirmUrl }, { p: d.mail.confirm.ignore, small: true });
  }
  if (i.plant) body.push({ note: d.mail.risk });
  const subject = i.confirmUrl ? d.mail.confirm.subject : d.mail.sim.subject;
  return render(i.locale, subject, body, footerFor(i.locale, i.optoutUrl, d.mail.why), unsubscribeHeaders(i.optoutUrl));
}

// ─── notificação interna da equipe ──────────────────────────────────────────────────────────

export interface TeamInput {
  lead: LeadRecord;
  pedido: LeadRequest;
  plant?: Plant;
  novo: boolean;
}

/** Sempre em português (equipe). Aqui o texto livre entra — escapado — porque é para responder. */
export function teamEmail(i: TeamInput): MailContent {
  const d = mailTexts.pt;
  const f = makeFmt("pt");
  const tipo = d.mail.tipo[i.pedido.tipo as LeadTipo];
  const subject = interpolate(i.novo ? d.mail.team.subject : d.mail.team.subjectAgain, { tipo, p: i.pedido.protocolo });
  const a = i.lead.atribuicao;
  const touch = a ? [a.utm_source, a.utm_medium, a.utm_campaign].filter(Boolean).join(" / ") + (a.referrer ? ` (${a.referrer})` : "") : "";
  const facts: [string, string][] = [
    [d.mail.team.tipoL, tipo],
    ...(i.plant ? ([[d.mail.team.usinaL, i.plant.name]] as [string, string][]) : []),
    ...(i.pedido.cotas ? ([[d.mail.team.cotasL, f.num(i.pedido.cotas)]] as [string, string][]) : []),
    ...(i.pedido.origem ? ([[d.mail.team.origemL, i.pedido.origem]] as [string, string][]) : []),
    [d.mail.team.idiomaL, i.lead.idioma],
    [d.mail.team.emailL, i.lead.email],
    ...(i.lead.nome ? ([[d.mail.team.nomeL, i.lead.nome]] as [string, string][]) : []),
    ...(i.lead.telefone ? ([[d.mail.team.telefoneL, i.lead.telefone]] as [string, string][]) : []),
    ...(touch.trim() ? ([[d.mail.team.atribuicaoL, touch.trim()]] as [string, string][]) : []),
    [d.mail.team.confirmadoL, i.lead.confirmadoEm ? d.mail.team.yes : d.mail.team.no],
    [d.mail.team.pedidosL, f.num(i.lead.totalPedidos)],
  ];
  const body: Block[] = [{ p: d.mail.team.intro }, { facts }];
  if (i.pedido.mensagem) body.push({ p: d.mail.team.mensagemL, strong: true }, { p: i.pedido.mensagem });
  body.push({ link: d.mail.team.open, href: absoluteUrl(`/admin/leads?lead=${i.lead.id}`) });
  return { ...render("pt", subject, body, []), replyTo: [i.lead.email] };
}

// ─── aviso de abertura da oferta ────────────────────────────────────────────────────────────

export interface OfferInput {
  lead: Pick<LeadSummary, "idioma">;
  plant: Plant;
  optoutUrl: string;
}

function lowerFirst(s: string): string {
  return s ? s.charAt(0).toLocaleLowerCase() + s.slice(1) : s;
}

export function offerEmail(i: OfferInput): MailContent {
  const locale = i.lead.idioma;
  const d = mailTexts[locale];
  const f = makeFmt(locale);
  const p = i.plant;
  const tk = p.token;
  const mwp = p.tech.dcKWp / 1000;
  const facts: [string, string][] = [
    [d.mail.offer.typeL, interpolate(d.mail.offer.type, { symbol: tk.symbol })],
    [d.mail.offer.minL, f.brl(tk.softCapCotas * tk.cotaPriceBRL, 0)],
    [d.mail.offer.maxL, f.brl(tk.totalCotas * tk.cotaPriceBRL, 0)],
    [d.mail.offer.ticketL, f.brl(tk.minCotas * tk.cotaPriceBRL, 0)],
    [
      d.mail.offer.issuerL,
      interpolate(d.mail.offer.issuer, {
        emissor: p.sponsor.name,
        mwp: f.num(mwp, mwp < 10 ? 2 : 1),
        local: `${p.location.municipio}/${p.location.uf}`,
        status: lowerFirst(d.status[p.status]),
      }),
    ],
  ];
  const body: Block[] = [
    { label: d.mail.offer.label },
    { p: interpolate(d.mail.offer.intro, { usina: p.name }) },
    { facts },
    ...(p.illustrative ? ([{ note: `${d.ill.t}: ${d.ill.d}` }] as Block[]) : []),
    { p: d.mail.essential, strong: true },
    { button: d.mail.offer.cta, href: plantUrl(p.slug) },
    { note: d.mail.risk },
  ];
  return render(locale, interpolate(d.mail.offer.subject, { usina: p.name }), body, footerFor(locale, i.optoutUrl, d.mail.offer.why), unsubscribeHeaders(i.optoutUrl));
}
