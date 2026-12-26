import "server-only";
import { packagedFile } from "@/lib/packagedFile";
import type { SavedAnswer } from "@/lib/sources";
import type { PlantAnalysis } from "@/lib/types";

/**
 * Análise publicada: calculada uma vez, no fim do `cf:build` (scripts/analises/gerar.mjs), e enviada
 * dentro do pacote com os PDFs. Página, arquivo de dados e PDF usam a mesma, então o SHA-256 que o
 * investidor vê na tela é o do arquivo que ele baixa, e nenhuma visita espera NASA, PVGIS, IBGE ou
 * Banco Central.
 *
 * Cada publicação do site traz uma análise nova. Passados 30 dias sem publicar, as taxas de mercado já
 * não valem: a análise vence e o site volta a calcular na hora (lib/analysis.ts), como faz fora da
 * Cloudflare.
 */
export const PUBLISHED_DIR = "analises";
export const PUBLISHED_DATA = "dados.json";
/** respostas das fontes usadas na análise, como vieram: a publicação seguinte recorre a elas */
export const PUBLISHED_SOURCES = "fontes.json";
const DAY_MS = 86_400_000;
const MAX_AGE_MS = 30 * DAY_MS;

let published: Map<string, PlantAnalysis> | null = null;

export async function publishedAnalysis(slug: string): Promise<PlantAnalysis | null> {
  if (!published) {
    const res = await packagedFile(`${PUBLISHED_DIR}/${PUBLISHED_DATA}`);
    if (!res) return null;
    const list = (await res.json()) as PlantAnalysis[];
    published = new Map(list.map((a) => [a.plant.slug, a]));
  }
  const a = published.get(slug);
  return a && Date.now() - Date.parse(a.generatedAt) < MAX_AGE_MS ? a : null;
}

/**
 * Das respostas que foram na publicação anterior, as que ainda servem para uma fonte fora do ar: taxas e
 * cotações valem por 30 dias; clima, altitude e dados do município, que quase não mudam, por um ano.
 */
export function usableAnswers(file: Record<string, SavedAnswer>, now = Date.now()): Map<string, SavedAnswer> {
  const maxAge = (key: string) => (/bcb|coingecko/.test(key) ? 30 : 365) * DAY_MS;
  return new Map(Object.entries(file).filter(([key, a]) => now - Date.parse(a.fetchedAt) < maxAge(key)));
}

/**
 * PDF que já saiu pronto na publicação. O nome leva a data e o começo do SHA-256 da análise: se ela
 * mudar (vencida, por exemplo), o arquivo não é encontrado e o relatório é feito na hora.
 */
export function publishedPdf(fileName: string): Promise<Response | null> {
  return packagedFile(`${PUBLISHED_DIR}/${fileName}`);
}
