import { createPublicClient, createWalletClient, http, maxUint256, parseEther, type Address } from "viem";
import { afterAll, beforeAll, expect, it } from "vitest";
import { abrirLocal, type RedeLocal } from "../scripts/local.ts";
import { REDE } from "../src/dados.ts";
import { artefato, novaCarteira, rede } from "./apoio.ts";

/** A rede no computador, usada para desenvolver o site e nos testes dele no navegador. */
let local: RedeLocal;
const { token, sale } = REDE.implantacao.aferi;
const conta = novaCarteira();
const cliente = () => createPublicClient({ chain: rede, transport: http(local.url), pollingInterval: 20 });
const carteira = () => createWalletClient({ account: conta, chain: rede, transport: http(local.url) });
const postar = async (caminho: string, corpo: object) => {
  const r = await fetch(local.url + caminho, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  return { status: r.status, corpo: (await r.json()) as any };
};

beforeAll(async () => {
  const fim = REDE.genese.blocos.at(-1)!.horario;
  const inicio = Date.now() / 1000;
  local = await abrirLocal(REDE, { porta: 0, relogio: () => fim + Math.floor(Date.now() / 1000 - inicio) });
});
afterAll(() => local.fechar());

it("atende como a rede publicada: saúde, torneira, explorador e carteiras", async () => {
  expect(await (await fetch(`${local.url}/saude`)).json()).toMatchObject({ ok: true, chainId: 202612, desde: REDE.genese.horario });
  expect((await postar("/torneira", { endereco: conta.address })).status).toBe(200);
  expect(await (await fetch(`${local.url}/address/${conta.address}`)).text()).toContain("10.000 tUSDT");
  expect((await fetch(local.url, { method: "OPTIONS" })).headers.get("access-control-allow-origin")).toBe("*");
});

it("avança o relógio com o robô trabalhando", async () => {
  const autorizar = await carteira().writeContract({ address: REDE.usdt!, abi: artefato("testnet/MockUSDT").abi, functionName: "approve", args: [sale, maxUint256] });
  await cliente().waitForTransactionReceipt({ hash: autorizar });
  const compra = await carteira().writeContract({ address: sale, abi: artefato("aferi/AferiSale").abi, functionName: "buy", args: [parseEther("100"), maxUint256] });
  expect((await cliente().waitForTransactionReceipt({ hash: compra })).status).toBe("success");
  const saldo = () => cliente().readContract({ address: token as Address, abi: artefato("aferi/AferiToken").abi, functionName: "balanceOf", args: [conta.address] });
  expect(await saldo()).toBe(0n);

  const antes = Number((await (await fetch(`${local.url}/saude`)).json() as any).agora);
  const { status, corpo } = await postar("/local/avancar", { segundos: 900 });
  expect(status).toBe(200);
  // blocos do mesmo segundo andam 1 s cada: a rede pode estar uns segundos à frente do relógio
  expect(corpo.agora - antes).toBeGreaterThan(880);
  expect(await saldo()).toBe(parseEther("100"));
  expect((await postar("/local/avancar", { segundos: -5 })).status).toBe(400);
});

it("adianta só o relógio, sem o robô, para testar o que a pessoa faz antes dele", async () => {
  const compra = await carteira().writeContract({ address: sale, abi: artefato("aferi/AferiSale").abi, functionName: "buy", args: [parseEther("10"), maxUint256] });
  await cliente().waitForTransactionReceipt({ hash: compra });
  const saude = async () => (await (await fetch(`${local.url}/saude`)).json()) as any;
  const antes = await saude();
  expect((await postar("/local/avancar", { segundos: 3_600, robo: false })).status).toBe(200);
  const depois = await saude();
  expect(depois.agora - antes.agora).toBeGreaterThan(3_580);
  expect(depois.bloco).toEqual(antes.bloco);
});
