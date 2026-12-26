import { defineConfig, devices, type ReporterDescription } from "@playwright/test";
import { alvo } from "./e2e-live/support/alvo";

/**
 * Regressão AO VIVO (e2e-live/, docs/qualidade.md): o site já publicado, só leitura.
 *
 *   npm run test:live                                   # espelho na Cloudflare (padrão)
 *   BASE_URL=https://ufv-invest.vercel.app npm run test:live
 *   BASE_URL=http://localhost:3322 npm run test:live    # um `next start` local
 *   npm run test:live -- --grep-invert @a11y            # sem a parte de acessibilidade
 *
 * Projetos: "api" (cabeçalhos, /api/saude, PDF — sem navegador), "desktop" (1280 px) e "celular"
 * (360 px, toque). Novas tentativas só contra um host remoto (rede de verdade no caminho); contra
 * o servidor local, nenhuma. Relatório e traces por alvo em playwright-report/live-<host> e
 * test-results/live-<host>.
 */
const CI = Boolean(process.env.CI);
const reporter: ReporterDescription[] = [["list"], ["./e2e-live/support/relatorio-avisos.ts"], ["html", { open: "never", outputFolder: `playwright-report/live-${alvo.pasta}` }]];
if (CI) reporter.push(["github"]);

export default defineConfig({
  testDir: "./e2e-live",
  testMatch: /.*\.spec\.ts$/,
  // site fora do ar → para logo, com o motivo, em vez de cada teste esgotar o tempo
  globalSetup: "./e2e-live/support/preflight.ts",
  fullyParallel: true,
  // poucos pedidos simultâneos: o espelho no Workers Free tem limite de CPU por pedido
  workers: 2,
  forbidOnly: CI,
  retries: alvo.local ? 0 : 2,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  outputDir: `./test-results/live-${alvo.pasta}`,
  reporter,
  use: {
    baseURL: alvo.baseURL,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    extraHTTPHeaders: { "Accept-Language": "pt-BR,pt;q=0.9" },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    serviceWorkers: "block",
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  projects: [
    { name: "api", testMatch: /api\.spec\.ts$/ },
    { name: "desktop", testIgnore: /api\.spec\.ts$/, use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
    { name: "celular", testIgnore: /api\.spec\.ts$/, use: { ...devices["Pixel 7"], viewport: { width: 360, height: 780 } } },
  ],
});
