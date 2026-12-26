import type { LeadSummary } from "./types";

/**
 * CSV da exportação de leads, pensado para abrir direto no Excel/LibreOffice em pt-BR:
 * separador ";" e BOM UTF-8 (acentos corretos). Proteção contra injeção de fórmula (OWASP CSV
 * Injection): célula que começa com = + - @ TAB ou CR ganha um apóstrofo na frente, e aspas,
 * separador e quebras de linha vão entre aspas (aspas internas dobradas).
 */
export const CSV_SEPARATOR = ";";
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  if (value === undefined || value === null) return "";
  let s = Array.isArray(value) ? value.join(" ") : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[";\r\n,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(CSV_SEPARATOR);
}

export const LEAD_CSV_COLUMNS = [
  "id",
  "criado_em",
  "atualizado_em",
  "email",
  "nome",
  "telefone",
  "idioma",
  "confirmado_em",
  "email_confirmacao",
  "pedidos",
  "ultimo_protocolo",
  "ultimas_cotas",
  "tipos",
  "usinas",
  "origem",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "referrer",
] as const;

export function leadsCsv(rows: LeadSummary[]): string {
  const lines = [csvRow([...LEAD_CSV_COLUMNS])];
  for (const r of rows) {
    lines.push(
      csvRow([
        r.id,
        r.criadoEm,
        r.atualizadoEm,
        r.email,
        r.nome,
        r.telefone,
        r.idioma,
        r.confirmadoEm,
        r.emailConfirmacao,
        r.pedidos,
        r.ultimoProtocolo,
        r.cotas,
        r.tipos,
        r.usinas,
        r.origem,
        r.atribuicao?.utm_source,
        r.atribuicao?.utm_medium,
        r.atribuicao?.utm_campaign,
        r.atribuicao?.referrer,
      ]),
    );
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
