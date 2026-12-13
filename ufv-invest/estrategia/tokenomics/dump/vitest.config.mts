// Config para extrair plants_model.json do modelo real do site. Rodar a partir de ufv-invest/web:
//   ./node_modules/.bin/vitest run --config ../estrategia/tokenomics/dump/vitest.config.mts
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../../../web/", import.meta.url));
// objeto simples (sem importar vitest: esta pasta não tem node_modules)
export default {
  root: web,
  resolve: { alias: { "@": `${web}src` } },
  test: { include: [fileURLToPath(new URL("./dump.test.ts", import.meta.url))], testTimeout: 120000, globals: true },
  server: { fs: { allow: [fileURLToPath(new URL("../../../", import.meta.url))] } },
}
