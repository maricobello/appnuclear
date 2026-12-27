import { hexToBytes } from "@ethereumjs/util";
import type { Hex } from "viem";
import type { Genese } from "../src/genese.ts";

/** Cópias menores do que isto não compensam a anotação [início, tamanho]. */
const MINIMO = 12;

/**
 * Emenda as sequências e troca cada trecho que já apareceu por uma cópia. Os contratos se repetem (seis
 * ofertas iguais, a não ser pelos valores imutáveis) e o código de criação contém o código final, então
 * quase tudo vira cópia. O caminho de volta está em src/genese.ts.
 */
export function empacotar(itens: Hex[]): Pick<Genese, "bytes" | "tamanhos"> {
  const partes = itens.map((h) => hexToBytes(h));
  const tudo = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let fim = 0;
  for (const p of partes) {
    tudo.set(p, fim);
    fim += p.length;
  }

  const bytes: Genese["bytes"] = [];
  const vistos = new Map<string, number[]>();
  const janela = (i: number) => String.fromCharCode(...tudo.subarray(i, i + MINIMO));
  const anotar = (i: number) => {
    const chave = janela(i);
    const lista = vistos.get(chave);
    if (!lista) vistos.set(chave, [i]);
    else if (lista.length < 32) lista.push(i);
  };
  let literal = 0; // onde começa o trecho ainda não escrito
  const escreverLiteral = (ate: number) => {
    if (ate > literal) bytes.push(Buffer.from(tudo.subarray(literal, ate)).toString("hex"));
  };
  let i = 0;
  while (i < tudo.length) {
    let melhor: [inicio: number, tamanho: number] = [0, 0];
    if (i + MINIMO <= tudo.length) {
      for (const inicio of vistos.get(janela(i)) ?? []) {
        let n = 0;
        while (i + n < tudo.length && inicio + n < i && tudo[inicio + n] === tudo[i + n]) n++;
        if (n > melhor[1]) melhor = [inicio, n];
      }
    }
    const passo = melhor[1] >= MINIMO ? melhor[1] : 1;
    if (passo > 1) {
      escreverLiteral(i);
      bytes.push(melhor);
      literal = i + passo;
    }
    for (let k = i; k < i + passo && k + MINIMO <= tudo.length; k++) anotar(k);
    i += passo;
  }
  escreverLiteral(tudo.length);
  return { bytes, tamanhos: partes.map((p) => p.length) };
}
