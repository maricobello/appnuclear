import { defineConfig } from "vitest/config";

// testes em Node: a cadeia sobre o node:sqlite, com o viem de cliente
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // a comparação sobe um nó do Hardhat: poucos processos por vez
    maxWorkers: 2,
    execArgv: ["--disable-warning=ExperimentalWarning"],
  },
});
