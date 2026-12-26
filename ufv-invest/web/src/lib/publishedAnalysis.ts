import "server-only";
import { packagedFile } from "@/lib/packagedFile";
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
const MAX_AGE_MS = 30 * 86_400_000;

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
 * PDF que já saiu pronto na publicação. O nome leva a data e o começo do SHA-256 da análise: se ela
 * mudar (vencida, por exemplo), o arquivo não é encontrado e o relatório é feito na hora.
 */
export function publishedPdf(fileName: string): Promise<Response | null> {
  return packagedFile(`${PUBLISHED_DIR}/${fileName}`);
}
