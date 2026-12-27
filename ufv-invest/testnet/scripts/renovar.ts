import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { URL_PUBLICA } from "../src/constantes.ts";
import { diferencas, gravar, lerEntrada, montarGenese, resumir } from "./genese.ts";

/**
 * PREPARA A PUBLICAÇÃO: decide se a rede no ar continua ou recomeça e grava em genese/ a gênese a publicar.
 * Rode logo antes de `wrangler deploy`, na mesma pasta; o que ele grava não é para versionar.
 *
 *   npm run renovar                    compara com a rede publicada
 *   npm run renovar -- --recomecar     recomeça de qualquer jeito
 *
 * A gênese versionada tem data fixa, para os testes darem sempre o mesmo resultado. No ar, a história precisa
 * ser recente: com o tempo as ofertas se completam e as rodadas acabam.
 */
const DIA = 86_400;
/** Idade em que a rede recomeça. A publicação roda toda semana, então ela vive de 3 a 4 semanas. */
export const IDADE_MAXIMA = 21 * DIA;

interface Publicada {
  /** versão da gênese */
  genese: string;
  /** horário do bloco 0 */
  desde: number;
}

/** A última meia-noite UTC que deixa a vida da montagem terminar no passado. */
export const horarioFresco = (agora: number, horasDeVida: number): number => Math.floor((agora - horasDeVida * 3_600) / DIA) * DIA;

/** Mantém a rede no ar se ela é recente e nada mudou na gênese; senão, uma nova, com data nova. */
export async function escolher<M extends { genese: { versao: string } }>(
  { publicada, agora, horasDeVida }: { publicada?: Publicada; agora: number; horasDeVida: number },
  montar: (horario: number) => Promise<M>,
): Promise<{ montagem: M; recomeca: boolean }> {
  if (publicada && agora - publicada.desde < IDADE_MAXIMA) {
    const montagem = await montar(publicada.desde);
    if (montagem.genese.versao === publicada.genese) return { montagem, recomeca: false };
  }
  return { montagem: await montar(horarioFresco(agora, horasDeVida)), recomeca: true };
}

/** O que está no ar; `undefined` se o endereço responde mas não há ali uma rede que se possa manter. */
export async function lerPublicada(url: string, { buscar = fetch as (url: string, init: RequestInit) => Promise<Response>, tentativas = 4, espera = 5_000 } = {}): Promise<Publicada | undefined> {
  let falha: unknown;
  for (let n = 1; n <= tentativas; n++) {
    if (n > 1) await esperar(espera);
    try {
      const r = await buscar(`${url}/saude`, { signal: AbortSignal.timeout(20_000) });
      falha = undefined;
      if (r.status === 404) return undefined;
      const { genese, desde } = (await r.json().catch(() => ({}))) as Partial<Publicada>;
      if (genese && desde) return { genese, desde };
      if (r.ok) return undefined;
    } catch (e) {
      falha = e;
    }
  }
  if (falha) throw new Error(`${url} não respondeu, então não dá para saber se há uma rede a manter: ${(falha as Error).message}`);
  return undefined;
}

async function principal() {
  const entrada = lerEntrada();
  const agora = Math.floor(Date.now() / 1000);
  const publicada = process.argv.includes("--recomecar") ? undefined : await lerPublicada(URL_PUBLICA);
  let compilar = true;
  const { montagem, recomeca } = await escolher({ publicada, agora, horasDeVida: entrada.horasDeVida }, async (horario) => {
    const m = await montarGenese({ ...entrada, horario: new Date(horario * 1000).toISOString() }, { compilar });
    compilar = false;
    return m;
  });
  // o site é publicado com os endereços versionados
  if (diferencas(montagem).includes("deployments.json")) throw new Error('os contratos mudaram de endereço: rode "npm run genese" e versione o resultado');
  gravar(montagem);
  const desde = new Date(montagem.genese.horario * 1000).toISOString().slice(0, 10);
  console.log(`\n${recomeca ? "A rede vai recomeçar" : "A rede no ar continua"}, com início em ${desde}: ${resumir(montagem)}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await principal();
