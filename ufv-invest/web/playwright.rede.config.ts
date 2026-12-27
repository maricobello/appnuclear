import { createHash } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { ACCESS_CODE, NETWORK_URL, SITE_PORT, SITE_URL } from "./e2e/rede/support";

/**
 * Testes no navegador com a rede de teste da própria Aferi (../testnet): torneira, carteira de teste,
 * compra de cotas e a página do token. Sobe a rede no computador, com contratos e robô de verdade, e o
 * site apontado para ela.
 *
 *   npm run test:rede
 *
 * A rede é uma só para todos os testes e o relógio dela só anda para a frente: cada teste usa uma carteira
 * nova, e os testes rodam um de cada vez.
 */
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e/rede",
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  outputDir: "./test-results/rede",
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report/rede" }], ...(CI ? [["github"] as const] : [])],
  use: {
    baseURL: SITE_URL,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } }],
  webServer: [
    {
      name: "rede",
      command: `npm run local -- --porta ${new URL(NETWORK_URL).port} --sem-robo`,
      cwd: "../testnet",
      url: `${NETWORK_URL}/saude`,
      timeout: 180_000,
      reuseExistingServer: !CI,
    },
    {
      name: "site",
      command: `npx next build && npx next start --port ${SITE_PORT}`,
      url: `${SITE_URL}/api/auth/session`,
      timeout: 300_000,
      reuseExistingServer: !CI,
      env: {
        NEXT_TELEMETRY_DISABLED: "1",
        NEXT_PUBLIC_CHAIN_ID: "202612",
        NEXT_PUBLIC_AFERI_TESTNET_URL: NETWORK_URL,
        NEXT_PUBLIC_SITE_URL: SITE_URL,
        NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: "",
        // segredo de TESTE (não é segredo real)
        SESSION_SECRET: "e2e-session-secret-somente-para-testes-locais-0000",
        AFERI_TOKEN_ACCESS_SHA256: createHash("sha256").update(ACCESS_CODE).digest("hex"),
      },
    },
  ],
});
