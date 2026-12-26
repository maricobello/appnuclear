#!/usr/bin/env node
/**
 * Fotos fixas do site, prontas em cada tamanho: `npm run imagens` (rode ao trocar uma foto original).
 *
 * O next/image converteria a foto na hora, a cada visitante novo: na Cloudflare isso levava segundos,
 * justo na página que recebe os anúncios. Prontas, elas saem como arquivo estático, com cache de um ano
 * e sem gastar o Worker. As originais ficam em src/assets e não vão para o site.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp"; // vem com o Next

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/assets");
const avif = { formato: "avif", opcoes: { quality: 50, effort: 7 } };
const webp = { formato: "webp", opcoes: { quality: 70, effort: 6 } };
const jpeg = { formato: "jpeg", opcoes: { quality: 72, mozjpeg: true } };

/** original → arquivos do site; `limiteKB` avisa quando uma foto nova pesaria demais no celular */
const FOTOS = [
  // página inicial: no celular, um recorte em pé (a parte que aparece atrás do título); no resto, a foto inteira
  { de: "lp/hero.jpg", para: "lp/hero-celular.avif", recorte: { left: 700, top: 0, width: 680, height: 941 }, ...avif, limiteKB: 60 },
  { de: "lp/hero.jpg", para: "lp/hero-1200.avif", largura: 1200, ...avif, limiteKB: 90 },
  { de: "lp/hero.jpg", para: "lp/hero-1672.avif", largura: 1672, ...avif, limiteKB: 140 },
  // navegadores sem AVIF (iPhone até o iOS 16.3); é dela também o borrão que aparece antes da foto
  { de: "lp/hero.jpg", para: "lp/hero-1200.jpg", largura: 1200, ...jpeg, limiteKB: 120 },
  // usinas sem foto real: já é um borrão, 640 px bastam em qualquer tela
  { de: "ilustrativa/usina-desfocada.jpg", para: "ilustrativa/usina-desfocada.webp", largura: 640, ...webp, limiteKB: 10 },
];

let pesadas = 0;
for (const f of FOTOS) {
  let img = sharp(path.join(ASSETS, f.de));
  if (f.recorte) img = img.extract(f.recorte);
  if (f.largura) img = img.resize({ width: f.largura, withoutEnlargement: true });
  const r = await img.toFormat(f.formato, f.opcoes).toFile(path.join(ASSETS, f.para));
  const kb = Math.round(r.size / 1024);
  const pesada = kb > f.limiteKB;
  if (pesada) pesadas++;
  console.log(`${pesada ? "✘" : "✓"} ${f.para}: ${r.width}×${r.height}, ${kb} KB (limite ${f.limiteKB})`);
}
if (pesadas) {
  console.error(`\n${pesadas} foto(s) acima do limite: diminua a qualidade ou o recorte em scripts/imagens/gerar.mjs.`);
  process.exit(1);
}
