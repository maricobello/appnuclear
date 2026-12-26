import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    // só com --coverage (npm run test:coverage, regressão agendada): resumo no terminal, JSON para o
    // resumo do job e HTML em coverage/ (fora do git). Arquivos gerados não entram na conta.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/lib/web3/abi.ts", "src/i18n/dict/**"],
      reporter: ["text-summary", "json-summary", "html"],
      reportsDirectory: "coverage",
    },
  },
});
