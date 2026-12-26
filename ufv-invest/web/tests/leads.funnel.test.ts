import { describe, expect, it } from "vitest";
import { applyFilters, filtersQuery, funnel, isLeadId, newestFirst, parseFilters, sourceOf } from "@/lib/leads/funnel";
import type { LeadSummary } from "@/lib/leads/types";

let n = 0;
function s(over: Partial<LeadSummary> = {}): LeadSummary {
  n++;
  return {
    id: n.toString(16).padStart(32, "0"),
    email: `p${n}@example.com`,
    idioma: "pt",
    criadoEm: "2026-12-20T15:00:00.000Z",
    atualizadoEm: "2026-12-20T15:00:00.000Z",
    emailConfirmacao: "enviado",
    pedidos: 1,
    ultimoProtocolo: "AF-00000000",
    tipos: ["interesse"],
    usinas: ["ufv-serra-dourada"],
    origem: "usina",
    ...over,
  };
}

describe("filtros do painel", () => {
  it("lê só valores no formato esperado", () => {
    expect(parseFilters({ tipo: "suporte", usina: "ufv-a", origem: "simulador", fonte: "google", confirmado: "sim" })).toEqual({ tipo: "suporte", usina: "ufv-a", origem: "simulador", fonte: "google", confirmado: "sim" });
    expect(parseFilters({ tipo: "hack", usina: "<x>", confirmado: "talvez", origem: ["usina", "outra"] })).toEqual({ origem: "usina" });
    expect(parseFilters(new URLSearchParams("tipo=simulacao&confirmado=nao"))).toEqual({ tipo: "simulacao", confirmado: "nao" });
    expect(filtersQuery({ tipo: "suporte", confirmado: "sim" })).toBe("?tipo=suporte&confirmado=sim");
    expect(filtersQuery({})).toBe("");
  });

  it("aplica tipo, usina, origem, fonte e confirmação", () => {
    const a = s({ confirmadoEm: "2026-12-21T10:00:00.000Z", atribuicao: { utm_source: "newsletter" } });
    const b = s({ tipos: ["suporte"], usinas: [], origem: "suporte", atribuicao: { referrer: "www.google.com" } });
    const c = s({ tipos: ["simulacao", "interesse"], origem: "simulador" });
    const all = [a, b, c];
    expect(applyFilters(all, { tipo: "interesse" })).toEqual([a, c]);
    expect(applyFilters(all, { usina: "ufv-serra-dourada" })).toEqual([a, c]);
    expect(applyFilters(all, { origem: "simulador" })).toEqual([c]);
    expect(applyFilters(all, { fonte: "www.google.com" })).toEqual([b]);
    expect(applyFilters(all, { fonte: "direto" })).toEqual([c]);
    expect(applyFilters(all, { confirmado: "sim" })).toEqual([a]);
    expect(applyFilters(all, { confirmado: "nao" })).toEqual([b, c]);
    expect(sourceOf(a)).toBe("newsletter");
  });

  it("ordena pelo envio mais recente e valida o id do detalhe", () => {
    const old = s({ atualizadoEm: "2026-12-01T00:00:00.000Z" });
    const fresh = s({ atualizadoEm: "2026-12-25T00:00:00.000Z" });
    expect(newestFirst([old, fresh])).toEqual([fresh, old]);
    expect(isLeadId("a".repeat(32))).toBe(true);
    expect(isLeadId("../../etc")).toBe(false);
  });
});

describe("funil", () => {
  it("conta por origem, fonte, usina, tipo e por dia (fuso de Brasília)", () => {
    const now = Date.parse("2026-12-26T12:00:00Z");
    const rows = [
      // 23h de Brasília do dia 24 = 02h UTC do dia 25
      s({ criadoEm: "2026-12-25T02:00:00.000Z", confirmadoEm: "2026-12-25T13:00:00.000Z", atribuicao: { utm_source: "newsletter" }, pedidos: 3 }),
      s({ criadoEm: "2026-12-26T11:00:00.000Z", emailConfirmacao: "pendente", origem: "simulador", tipos: ["simulacao"] }),
      s({ criadoEm: "2026-10-01T11:00:00.000Z", usinas: [], origem: "suporte", tipos: ["suporte"] }),
    ];
    const f = funnel(rows, now);
    expect(f).toMatchObject({ leads: 3, confirmados: 1, aguardandoEnvio: 1, pedidos: 5 });
    expect(f.porOrigem).toEqual([
      { key: "simulador", leads: 1, confirmados: 0 },
      { key: "suporte", leads: 1, confirmados: 0 },
      { key: "usina", leads: 1, confirmados: 1 },
    ]);
    expect(f.porFonte[0]).toEqual({ key: "direto", leads: 2, confirmados: 0 });
    expect(f.porUsina).toEqual([
      { key: "ufv-serra-dourada", leads: 2, confirmados: 1 },
      { key: "—", leads: 1, confirmados: 0 },
    ]);
    expect(f.porDia).toHaveLength(30);
    expect(f.porDia.at(-1)).toEqual({ dia: "2026-12-26", novos: 1, confirmados: 0 });
    expect(f.porDia.find((d) => d.dia === "2026-12-24")).toEqual({ dia: "2026-12-24", novos: 1, confirmados: 0 });
    expect(f.porDia.find((d) => d.dia === "2026-12-25")).toEqual({ dia: "2026-12-25", novos: 0, confirmados: 1 });
    // fora da janela de 30 dias não entra no gráfico, mas conta no total
    expect(f.porDia.reduce((a, d) => a + d.novos, 0)).toBe(2);
  });
});
