import { describe, expect, it } from "vitest";
import { csvCell, csvRow, LEAD_CSV_COLUMNS, leadsCsv } from "@/lib/leads/csv";
import type { LeadSummary } from "@/lib/leads/types";

describe("CSV: escape e anti-injeção de fórmula", () => {
  it("prefixa com apóstrofo célula que começa com = + - @ TAB ou CR", () => {
    expect(csvCell("=HYPERLINK(\"https://evil.example\")")).toBe(`"'=HYPERLINK(""https://evil.example"")"`);
    expect(csvCell("+55 11 99999-0000")).toBe("'+55 11 99999-0000");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\t=1")).toBe("'\t=1");
    expect(csvCell("\r=1")).toBe(`"'\r=1"`);
  });

  it("aspas, separador e quebras de linha vão entre aspas (aspas dobradas)", () => {
    expect(csvCell('Ana "Tê"')).toBe('"Ana ""Tê"""');
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell("linha1\nlinha2")).toBe('"linha1\nlinha2"');
    expect(csvCell("a,b")).toBe('"a,b"');
  });

  it("texto comum, números, vazios e listas", () => {
    expect(csvCell("pessoa@example.com")).toBe("pessoa@example.com");
    expect(csvCell(12)).toBe("12");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(null)).toBe("");
    expect(csvCell(["ufv-a", "ufv-b"])).toBe("ufv-a ufv-b");
    expect(csvRow(["a", "=b", "c;d"])).toBe(`a;'=b;"c;d"`);
  });

  it("arquivo: BOM UTF-8, cabeçalho e uma linha por lead (CRLF)", () => {
    const row: LeadSummary = {
      id: "a".repeat(32),
      email: "pessoa@example.com",
      nome: "=cmd|' /C calc'!A0",
      idioma: "pt",
      criadoEm: "2026-12-01T12:00:00.000Z",
      atualizadoEm: "2026-12-02T12:00:00.000Z",
      emailConfirmacao: "pendente",
      pedidos: 2,
      ultimoProtocolo: "AF-0000ABCD",
      tipos: ["interesse", "simulacao"],
      usinas: ["ufv-horizonte-azul"],
      origem: "usina",
      atribuicao: { utm_source: "newsletter" },
    };
    const csv = leadsCsv([row]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe(LEAD_CSV_COLUMNS.join(";"));
    expect(lines[1]).toContain("'=cmd|' /C calc'!A0");
    expect(lines[1]).toContain(";newsletter;");
    expect(lines).toHaveLength(3); // cabeçalho, linha, fim com CRLF
  });
});
