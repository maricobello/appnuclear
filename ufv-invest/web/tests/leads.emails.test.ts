import { describe, expect, it } from "vitest";
import { getPlant, plants } from "@/data/plants";
import { LOCALES } from "@/i18n/config";
import { getDict } from "@/i18n/dicts";
import { confirmationEmail, escapeHtml, offerEmail, teamEmail } from "@/lib/leads/emails";
import { offerMessages } from "@/lib/leads/offer";
import type { LeadRecord } from "@/lib/leads/types";

const plant = getPlant("ufv-horizonte-azul")!;
const OPTOUT = "https://aferi.example/api/interesse/sair?t=abc.def&l=pt";
const CONFIRM = "https://aferi.example/api/interesse/confirmar?t=ghi.jkl";

/** Res. CVM 88 art. 11 / CDC art. 37: o aviso de oferta não fala de retorno, garantia nem urgência. */
const FORBIDDEN = [/\bTIR\b/, /\bIRR\b/, /garantid/i, /rentabilidade/i, /retorno projetado/i, /payback/i, /%/, /últimas cotas/i, /corra/i, /imperdível/i, /só hoje/i, /restam/i];

describe("aviso de abertura de oferta", () => {
  it("só o que a Res. CVM 88 permite, com rótulo, frase obrigatória, risco e descadastro", () => {
    const m = offerEmail({ lead: { idioma: "pt" }, plant, optoutUrl: OPTOUT });
    expect(m.subject).toBe(`Oferta aberta: ${plant.name}`);
    // texto puro e o texto visível do HTML (sem as tags e seus atributos de estilo)
    for (const part of [m.text, m.html.replace(/<[^>]+>/g, " ")]) {
      expect(part).toContain("Material publicitário");
      expect(part).toContain("Antes de investir, entenda as informações essenciais da oferta.");
      expect(part).toContain("Aviso de risco");
      expect(part).toContain("Meta mínima");
      expect(part).toContain("Meta máxima");
      expect(part).toContain("Investimento mínimo");
      expect(part).toContain(plant.sponsor.name);
      for (const re of FORBIDDEN) expect(part).not.toMatch(re);
    }
    // valores factuais: metas e investimento mínimo do catálogo (Intl usa espaço não separável após R$)
    const plain = m.text.replace(/\u00a0/g, " ");
    expect(plain).toContain("R$ 3.500.000");
    expect(plain).toContain("R$ 5.000.000");
    expect(plain).toContain("R$ 1.000");
    // projeto ilustrativo é dito com todas as letras
    expect(m.text).toContain(getDict("pt").pd.ill.t);
    expect(m.headers).toEqual({ "List-Unsubscribe": `<${OPTOUT}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(m.text).toContain(OPTOUT);
    expect(m.html).toContain(escapeHtml(OPTOUT));
    expect(m.text).toContain("/usinas/ufv-horizonte-azul");
  });

  it("sem imagens externas, scripts nem rastreadores", () => {
    const m = offerEmail({ lead: { idioma: "pt" }, plant, optoutUrl: OPTOUT });
    expect(m.html).not.toMatch(/<img|<script|<link|url\(|<iframe/i);
  });

  it("renderiza nos 7 idiomas, sem chave faltando e sem número de retorno", () => {
    for (const locale of LOCALES) {
      for (const p of plants.filter((x) => x.status !== "encerrada")) {
        const m = offerEmail({ lead: { idioma: locale }, plant: p, optoutUrl: OPTOUT });
        expect(m.subject).toContain(p.name);
        expect(m.text).not.toContain("undefined");
        expect(m.text).not.toMatch(/\{\w+\}/);
        expect(m.text).not.toContain("%");
        expect(m.text).toContain(getDict(locale).mail.essential);
      }
    }
  });

  it("lote: conteúdo montado uma vez por idioma, link de saída próprio de cada lead", () => {
    const leads = [
      { id: "a".repeat(32), email: "a@example.com", idioma: "pt" as const },
      { id: "b".repeat(32), email: "b@example.com", idioma: "en" as const },
      { id: "c".repeat(32), email: "c@example.com", idioma: "pt" as const },
    ];
    const ms = offerMessages(plant, leads);
    expect(ms.map((m) => m.to[0])).toEqual(["a@example.com", "b@example.com", "c@example.com"]);
    expect(ms[1].subject).toBe(`Offer open: ${plant.name}`);
    const links = ms.map((m) => /\/api\/interesse\/sair\?t=([^&\s]+)/.exec(m.text)?.[1]);
    expect(new Set(links).size).toBe(3);
    for (const m of ms) {
      expect(m.html).not.toContain("optout.invalid");
      expect(m.headers?.["List-Unsubscribe"]).toMatch(/^<https?:\/\/.+\/api\/interesse\/sair\?t=/);
    }
  });
});

describe("e-mail de confirmação", () => {
  it("protocolo + botão de confirmar + descadastro; nada de texto livre do formulário", () => {
    const m = confirmationEmail({ locale: "pt", pedido: { protocolo: "AF-0000ABCD", tipo: "interesse" }, plant, confirmUrl: CONFIRM, optoutUrl: OPTOUT });
    expect(m.subject).toBe("Confirme seu e-mail · Aferi Capital");
    expect(m.text).toContain("AF-0000ABCD");
    expect(m.text).toContain(CONFIRM);
    expect(m.text).toContain(OPTOUT);
    expect(m.html).toContain(escapeHtml(CONFIRM));
    expect(m.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.text).toContain("90 dias");
  });

  it("simulação: links do simulador e do relatório, sem valores estimados", () => {
    const m = confirmationEmail({ locale: "pt", pedido: { protocolo: "AF-0000ABCD", tipo: "simulacao", cotas: 25 }, plant, optoutUrl: OPTOUT });
    expect(m.subject).toBe("Sua simulação · Aferi Capital");
    expect(m.text).toContain("/simulador?usina=ufv-horizonte-azul&cotas=25");
    expect(m.text).toContain("/api/usinas/ufv-horizonte-azul/relatorio");
    expect(m.text).not.toContain("R$");
    expect(m.text).not.toContain(CONFIRM);
  });

  it("todos os idiomas", () => {
    for (const locale of LOCALES) {
      const m = confirmationEmail({ locale, pedido: { protocolo: "AF-0000ABCD", tipo: "interesse" }, confirmUrl: CONFIRM, optoutUrl: OPTOUT });
      expect(m.subject).toBe(getDict(locale).mail.confirm.subject);
      expect(m.text).not.toMatch(/\{\w+\}/);
      expect(m.html).toContain(`lang="`);
    }
  });
});

describe("notificação da equipe", () => {
  it("texto livre entra escapado no HTML; responder vai para o lead", () => {
    const lead: LeadRecord = {
      v: 1,
      id: "d".repeat(32),
      email: "pessoa@example.com",
      nome: "<b>Ana</b>",
      idioma: "en",
      criadoEm: "2026-12-01T12:00:00.000Z",
      atualizadoEm: "2026-12-01T12:00:00.000Z",
      consentimentoEm: "2026-12-01T12:00:00.000Z",
      confirmacao: { estado: "pendente", envios: 0 },
      usinas: [plant.slug],
      tipos: ["suporte"],
      totalPedidos: 1,
      pedidos: [],
      atribuicao: { utm_source: "newsletter", referrer: "mail.example.com" },
    };
    const m = teamEmail({ lead, pedido: { protocolo: "AF-00000001", em: lead.criadoEm, tipo: "suporte", mensagem: '<img src="https://evil.example/x.png">' }, plant, novo: true });
    expect(m.subject).toBe("Novo contato (Fale conosco) · AF-00000001");
    expect(m.replyTo).toEqual(["pessoa@example.com"]);
    expect(m.html).not.toContain("<img");
    expect(m.html).toContain("&lt;img src=&quot;https://evil.example/x.png&quot;&gt;");
    expect(m.html).toContain("&lt;b&gt;Ana&lt;/b&gt;");
    expect(m.text).toContain("newsletter (mail.example.com)");
    expect(m.text).toContain(`/admin/leads?lead=${lead.id}`);
  });
});
