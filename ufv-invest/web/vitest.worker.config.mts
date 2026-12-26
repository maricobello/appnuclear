import { defineConfig } from "vitest/config";

/**
 * Testes do pacote que vai para a Cloudflare (tests-worker/, docs/qualidade.md): o Worker de
 * .open-next/ no workerd, com a base KV local. Precisa de `npm run cf:build` antes.
 *
 *   npm run cf:build && npm run test:worker
 */
export default defineConfig({
  test: {
    include: ["tests-worker/**/*.test.ts"],
    // um Worker só, em ordem: cada teste continua do ponto em que o anterior parou
    fileParallelism: false,
    sequence: { concurrent: false },
    bail: 1,
    testTimeout: 60_000,
    // a primeira carga empacota o Worker inteiro
    hookTimeout: 120_000,
  },
});
