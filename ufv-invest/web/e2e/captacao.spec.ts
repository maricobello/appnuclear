import { randomBytes } from "node:crypto";
import { leadId, leadToken } from "../src/lib/leads/tokens";
import { connectFromHeader, expect, test } from "./support/fixtures";

/**
 * (e) Captação de investidores (docs/captacao.md): o formulário devolve o protocolo mesmo sem
 * e-mail configurado (o servidor E2E não tem RESEND_API_KEY), o primeiro toque (utm_*) chega ao
 * painel /admin/leads, e os links dos e-mails (confirmar / excluir dados) funcionam de ponta a ponta.
 *
 * Os links são assinados aqui com o SESSION_SECRET de TESTE do global-setup (não é segredo real) —
 * é o mesmo HMAC que o servidor usa nos e-mails.
 */
process.env.SESSION_SECRET = "e2e-session-secret-somente-para-testes-locais-0000";

const SLUG = "ufv-horizonte-azul";
const email = (tag: string) => `e2e-${tag}-${randomBytes(4).toString("hex")}@example.com`;

test("formulário de interesse devolve o protocolo e o admin vê o lead com a origem da campanha", async ({ page, state, useWallet, consoleErrors }) => {
  const me = email("form");
  // entrada pela campanha: o primeiro toque fica no sessionStorage da aba
  await page.goto("/?utm_source=Newsletter&utm_medium=email&utm_campaign=Verão%202027");
  await page.waitForLoadState("networkidle");
  await page.goto(`/usinas/${SLUG}/investir`);

  await page.getByRole("button", { name: "Demonstrar interesse" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Demonstrar interesse" });
  await dialog.locator('input[name="email"]').fill(me);
  await dialog.locator('input[name="aceite"]').check();
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await expect(dialog.getByTestId("lead-protocol")).toHaveText(/^Protocolo AF-[0-9A-F]{8}\./);
  // sem e-mail configurado no servidor, nada de "olhe sua caixa de entrada"
  await expect(dialog.getByText("Enviamos um link para confirmar")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Fechar" }).last().click();

  // ─── painel de leads: exige login de admin (a conta #1 é a admin pendente dos contratos) ───
  const csvAnon = await page.request.get("/api/admin/leads.csv");
  expect(csvAnon.status()).toBe(401);
  await useWallet(state.admin);
  const res = await page.goto("/admin/leads");
  expect(res?.headers()["cache-control"]).toContain("no-store");
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  await expect(page.getByText("entre com a carteira de administração")).toBeVisible();
  await connectFromHeader(page);
  const table = page.getByTestId("leads-table");
  await expect(table).toBeVisible({ timeout: 60_000 });
  const row = table.locator("tr").filter({ hasText: me });
  await expect(row).toContainText("investir · newsletter");
  await expect(row).toContainText("Usina Horizonte Azul");

  // CSV com a mesma sessão
  const csv = await page.request.get("/api/admin/leads.csv?origem=investir");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toBe("text/csv; charset=utf-8");
  const text = await csv.text();
  expect(text).toContain(me);
  expect(text).toContain(";newsletter;email;verao-2027;");

  // aviso de oferta: sem e-mail configurado, o servidor recusa e não marca ninguém
  const offer = page.locator("section").filter({ has: page.getByRole("heading", { name: "Avisar abertura de oferta" }) });
  await offer.getByRole("combobox").selectOption(SLUG);
  await offer.getByRole("checkbox").check();
  await offer.getByRole("button", { name: "Enviar aviso (um lote)" }).click();
  await expect(offer.getByText("Nada foi enviado")).toBeVisible();
  await expect(offer.getByText(/Envio de e-mail desligado/).first()).toBeVisible();

  // a recusa do aviso volta como 409 (o Chrome registra o status no console); fora isso, nada
  expect(consoleErrors.filter((e) => !/status of 409/.test(e))).toEqual([]);
});

test("links do e-mail: confirmar o endereço e excluir os dados", async ({ page, consoleErrors }) => {
  const me = email("links");
  // o Playwright não manda Origin/Sec-Fetch-Site: a rota trata como cliente fora do navegador
  const created = await page.request.post("/api/interesse", { data: { tipo: "interesse", email: me, usina: SLUG, aceite: true, idioma: "pt", origem: "usina" } });
  expect(created.status()).toBe(200);
  expect((await created.json()) as { protocolo: string }).toMatchObject({ protocolo: expect.stringMatching(/^AF-[0-9A-F]{8}$/), confirmar: false });
  const id = leadId(me);

  // confirmar (dupla confirmação)
  await page.goto(`/api/interesse/confirmar?t=${leadToken("confirmar", id)}`);
  await expect(page).toHaveURL(/\/interesse\/confirmacao\?s=ok&l=pt$/);
  await expect(page.getByRole("heading", { name: "E-mail confirmado" })).toBeVisible();

  // link adulterado
  await page.goto(`/api/interesse/confirmar?t=${leadToken("confirmar", id).slice(0, -3)}xyz`);
  await expect(page.getByRole("heading", { name: "Link inválido" })).toBeVisible();

  // excluir: o GET só mostra a página; a exclusão exige o clique
  await page.goto(`/api/interesse/sair?t=${leadToken("sair", id)}&l=pt`);
  await expect(page).toHaveURL(/\/interesse\/sair\?l=pt#t=/);
  await expect(page.getByRole("heading", { name: "Excluir meus dados" })).toBeVisible();
  const page2 = await page.context().newPage();
  await page2.goto(`/api/interesse/confirmar?t=${leadToken("confirmar", id)}`);
  await expect(page2.getByRole("heading", { name: "E-mail confirmado" })).toBeVisible(); // ainda existe
  await page2.close();
  await page.getByRole("button", { name: "Excluir meus dados" }).click();
  await expect(page.getByTestId("optout-done")).toContainText("Dados excluídos");
  await expect(page).toHaveURL(/\/interesse\/sair\?l=pt$/);

  // depois da exclusão, o cadastro não existe mais (link de 10 min atrás: o recém-emitido diz "tente de novo")
  await page.goto(`/api/interesse/confirmar?t=${leadToken("confirmar", id, Date.now() - 10 * 60_000)}`);
  await expect(page.getByRole("heading", { name: "Cadastro não encontrado" })).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
