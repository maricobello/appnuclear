import fs from "node:fs";
import path from "node:path";
import { ACCOUNT, WEB_DIR } from "./support/env";
import { expect, test, waitTx } from "./support/fixtures";
import { currentStepName, muteAnalyticsBeacons } from "./support/invest";

/**
 * Capturas do fluxo de investimento para revisão visual (desktop 1440 px e celular 390 px,
 * deviceScaleFactor 1). Opcional: só roda com E2E_SCREENSHOTS=1; grava em test-results/investir/.
 */
const SLUG = "ufv-vale-verde";
const OUT = path.join(WEB_DIR, "test-results/investir");

for (const vp of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test.describe(`capturas ${vp.name}`, () => {
    test.skip(!process.env.E2E_SCREENSHOTS, "defina E2E_SCREENSHOTS=1 para gerar as capturas");
    test.use({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    test.beforeEach(({ page }) => muteAnalyticsBeacons(page));

    test(`fluxo on-chain (${vp.name})`, async ({ page, chain, useWallet }) => {
      fs.mkdirSync(OUT, { recursive: true });
      const shot = (n: string) => page.screenshot({ path: path.join(OUT, `${n}-${vp.width}.png`), fullPage: true });
      const me = chain.account(ACCOUNT.investors[3]);
      await chain.kyc(me);
      await chain.usdt(me, "50000");
      await useWallet(me);

      await page.goto(`/usinas/${SLUG}/investir`);
      await expect(page.getByText("Aberta", { exact: true })).toBeVisible();
      await page.waitForTimeout(600);
      await shot("01-conectar");

      await page.getByRole("main").getByRole("button", { name: "Conectar carteira" }).first().click();
      await page.getByRole("dialog", { name: "Conectar carteira" }).getByRole("button", { name: /Carteira E2E/ }).click();
      await expect(page.getByRole("button", { name: /^Aprovar / })).toBeVisible();
      if (vp.width >= 1024) await expect.poll(() => currentStepName(page)).toContain("Autorizar USDT");
      await page.waitForTimeout(600);
      await shot("02-aprovar");

      await page.getByRole("button", { name: /^Aprovar / }).click();
      await waitTx(page, "Aprovação de USDT");
      await expect(page.getByRole("button", { name: /^Passo 2 de 2/ })).toBeVisible();
      await page.waitForTimeout(400);
      await shot("03-aporte");

      await page.getByRole("button", { name: /^Passo 2 de 2/ }).click();
      await waitTx(page, "Investimento");
      await expect(page.getByRole("heading", { name: "Aporte confirmado" })).toBeVisible();
      await page.waitForTimeout(400);
      await shot("04-recibo");

      await page.goto(`/usinas/${SLUG}`);
      await page.waitForTimeout(800);
      await shot("05-usina");
    });

    test(`bloqueio por contrato divergente (${vp.name})`, async ({ page, chain }) => {
      fs.mkdirSync(OUT, { recursive: true });
      await chain.rpc("hardhat_setCode", [chain.plant(SLUG).offering, "0x"]);
      await page.goto(`/usinas/${SLUG}/investir`);
      await expect(page.getByRole("alert").filter({ hasText: "Operação bloqueada por segurança" })).toBeVisible();
      await page.screenshot({ path: path.join(OUT, `06-bloqueado-${vp.width}.png`), fullPage: true });
    });
  });
}
