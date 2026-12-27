import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { createTestHarness } from "wrangler";
import { afterAll, beforeAll, expect, test } from "vitest";
import { pt } from "../src/i18n/dict/pt";

/**
 * Página do token (/token) no pacote que vai ao ar. O token não está à venda: sem o link de acesso a página
 * fica fechada, e nada no site leva a ela. O código do link é aleatório, só desta execução: o de verdade
 * ninguém tem aqui, porque o wrangler.jsonc guarda só o SHA-256 dele.
 */
const codigo = randomBytes(16).toString("base64url");
const externos: string[] = [];
const fetchReal = globalThis.fetch;
const server = createTestHarness({
  root: path.resolve(import.meta.dirname, ".."),
  workers: [{ configPath: "wrangler.jsonc", secrets: { SESSION_SECRET: randomBytes(32).toString("hex"), AFERI_TOKEN_ACCESS_SHA256: createHash("sha256").update(codigo).digest("hex") } }],
});
const pedir = (caminho: string, cookie = "") =>
  server.fetch(new URL(caminho, "https://exemplo.workers.dev").href, { redirect: "manual", headers: { "cf-connecting-ip": "198.51.100.1", "accept-language": "pt-BR", cookie } });

beforeAll(async () => {
  globalThis.fetch = (async (url: string) => {
    externos.push(new URL(String(url)).host);
    return new Response("bloqueado no teste", { status: 503 });
  }) as unknown as typeof fetch;
  await server.listen();
});
afterAll(async () => {
  globalThis.fetch = fetchReal;
  await server.close();
});

test("sem o link, a página está fechada, fora dos buscadores e sem um número da rodada", async () => {
  const r = await pedir("/token");
  const html = await r.text();
  expect(r.status).toBe(200);
  expect(html).toContain("Demonstração fechada");
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow"/);
  for (const dela of ["rodada", "pioneiro", "Um token, um cofre"]) expect(html.toLowerCase(), dela).not.toContain(dela.toLowerCase());
  // e a torneira, que é pública, não aponta para ela
  expect(await (await pedir("/torneira")).text()).not.toContain('href="/token"');
});

test("o link certo abre a página e some do endereço; o errado não abre", async () => {
  for (const errado of ["/token/entrar", "/token/entrar?codigo=", "/token/entrar?codigo=chute"]) {
    const r = await pedir(errado);
    expect([r.status, r.headers.get("location"), r.headers.get("set-cookie")], errado).toEqual([303, "/token", null]);
  }
  const r = await pedir(`/token/entrar?codigo=${codigo}`);
  expect([r.status, r.headers.get("location"), r.headers.get("cache-control")]).toEqual([303, "/token", "no-store"]);
  const cookie = r.headers.get("set-cookie") ?? "";
  for (const parte of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax"]) expect(cookie).toContain(parte);

  const aberta = await (await pedir("/token", cookie.split(";")[0])).text();
  expect(aberta).toContain("Um token, um cofre de usinas solares");
  expect(aberta).not.toContain("Demonstração fechada");
  expect(aberta).not.toContain(codigo);
  expect(await (await pedir("/torneira", cookie.split(";")[0])).text()).toContain(pt.rede.token);
});

test("nenhuma das páginas espera a rede de teste para abrir", () => {
  expect(externos).toEqual([]);
});
