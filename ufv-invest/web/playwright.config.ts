import { defineConfig, devices } from "@playwright/test";

/**
 * Testes de regressão de ponta a ponta (e2e/README.md). O global-setup sobe um nó Hardhat local
 * (chainId 97), implanta os contratos, faz o build e sobe o Next apontando para ele.
 *
 * Um worker só: todos os testes dividem o mesmo nó e cada um volta ao snapshot pós-deploy.
 */
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts$/,
  // rede própria da Aferi: playwright.rede.config.ts
  testIgnore: /rede\//,
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  outputDir: "./test-results",
  reporter: CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }], ["github"]] : [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    // baseURL vem do estado do global-setup (portas livres escolhidas na hora): ver e2e/support/fixtures.ts
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } }],
});
