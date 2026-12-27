/**
 * HTML montado por modelo de texto: tudo o que entra num `${}` é escapado, a não ser que já seja `Html`
 * (ou seja, saído deste mesmo modelo). Assim nada vindo da cadeia ou do endereço da página vira marcação.
 */
export class Html {
  readonly texto: string;
  constructor(texto: string) {
    this.texto = texto;
  }
}

export type Conteudo = Html | string | number | bigint | null | undefined | false | readonly Conteudo[];

const ENTIDADES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function texto(c: Conteudo): string {
  if (c === null || c === undefined || c === false) return "";
  if (c instanceof Html) return c.texto;
  if (typeof c === "object") return c.map(texto).join("");
  return String(c).replace(/[&<>"']/g, (x) => ENTIDADES[x]);
}

export function html(partes: TemplateStringsArray, ...valores: Conteudo[]): Html {
  return new Html(partes.reduce((s, parte, i) => s + texto(valores[i - 1]) + parte));
}
