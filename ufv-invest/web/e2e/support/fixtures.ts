import { test as base, expect, type Page } from "@playwright/test";
import type { Address } from "viem";
import { Chain } from "./chain";
import { readState, type E2EState } from "./env";
import { MockWallet } from "./wallet";

/**
 * Fixtures dos testes E2E:
 *  - `chain`: o nó Hardhat volta ao snapshot pós-deploy ANTES de cada teste (suíte determinística);
 *  - `useWallet(conta, rede?)`: instala a carteira EIP-6963 simulada na página;
 *  - `syncClock()`: o relógio do navegador passa a seguir o do nó (as telas comparam prazos da
 *    oferta com a hora local; depois de `evm_increaseTime` as duas precisam andar juntas);
 *  - `consoleErrors`: erros de console e exceções não tratadas da página (o teste decide o que exigir).
 */
type Fixtures = {
  state: E2EState;
  chain: Chain;
  useWallet: (account: Address, chainId?: number) => Promise<MockWallet>;
  syncClock: () => Promise<number>;
  consoleErrors: string[];
};

export const test = base.extend<Fixtures>({
  // as portas do nó e do site são escolhidas no global-setup: o baseURL vem do estado gravado
  baseURL: async ({}, entregar) => {
    await entregar(readState().baseUrl);
  },
  state: async ({}, entregar) => {
    await entregar(readState());
  },
  chain: async ({ state }, entregar) => {
    const chain = new Chain(state);
    await chain.reset();
    await entregar(chain);
  },
  useWallet: async ({ page, state }, entregar) => {
    await entregar(async (account, chainId = 97) => {
      const w = new MockWallet({ rpcUrl: state.rpcUrl, account, chainId });
      await w.install(page);
      return w;
    });
  },
  syncClock: async ({ page, chain }, entregar) => {
    let installed = false;
    await entregar(async () => {
      const ts = (await chain.now()) * 1000;
      if (!installed) {
        await page.clock.install({ time: ts });
        installed = true;
      } else {
        await page.clock.setSystemTime(ts);
      }
      return ts;
    });
  },
  consoleErrors: async ({ page }, entregar) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await entregar(errors);
  },
});

export { expect };

/** Conecta pela "Conectar carteira" do cabeçalho (que em seguida pede o login SIWE). */
export async function connectFromHeader(page: Page) {
  await page.getByRole("banner").getByRole("button", { name: /Conectar/ }).click();
  const dialog = page.getByRole("dialog", { name: "Conectar carteira" });
  await dialog.getByRole("button", { name: /Carteira E2E/ }).click();
  await expect(dialog).toBeHidden();
}

/**
 * Espera a mensagem de status de uma transação ("<rótulo>: Concluído"). Se a transação falhar, a
 * mensagem de erro do site aparece na falha do teste (o poll mostra os textos de status atuais).
 */
export async function waitTx(page: Page, label: string, timeout = 30_000) {
  await expect
    .poll(
      async () => {
        const texts = await page.getByRole("status").allInnerTexts();
        return texts.some((t) => t.includes(`${label}: Concluído`)) ? "concluído" : `status: ${texts.join(" | ") || "(nenhum)"}`;
      },
      { timeout, message: `transação "${label}"` },
    )
    .toBe("concluído");
}
