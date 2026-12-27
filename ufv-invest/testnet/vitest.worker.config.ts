import { defineConfig } from "vitest/config";

// testes no motor da Cloudflare (workerd): o pacote montado pelo wrangler, falando por HTTP
export default defineConfig({
  test: { include: ["tests-worker/**/*.test.ts"], testTimeout: 120_000, hookTimeout: 120_000, maxWorkers: 1, execArgv: ["--disable-warning=ExperimentalWarning"] },
});
