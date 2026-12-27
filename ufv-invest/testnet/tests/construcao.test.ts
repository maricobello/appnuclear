import { createTestClient, http, parseEther, publicActions, walletActions, type Address, type BaseError } from "viem";
import { afterAll, beforeAll, expect, it } from "vitest";
import { abrirConstrucao, type Construcao } from "../scripts/construcao.ts";
import { contaDeRotulo, OPERADOR, TORNEIRA } from "../src/constantes.ts";
import { artefato, geneseVazia, INICIO, novaCarteira, rede } from "./apoio.ts";

/** O nó que monta a gênese, visto como os scripts do Hardhat o usam: por HTTP, sem chave nenhuma. */
let no: Construcao;
const usdt = artefato("testnet/MockUSDT");
const investidor = contaDeRotulo("investidor simulado 1");
const cliente = () => createTestClient({ chain: rede, mode: "hardhat", transport: http(no.url), pollingInterval: 1 }).extend(publicActions).extend(walletActions);

beforeAll(async () => {
  no = await abrirConstrucao(geneseVazia({ [OPERADOR]: parseEther("1000") }), 0);
});
afterAll(() => no.fechar());

it("um script implanta e age em nome das contas de rótulo", async () => {
  const c = cliente();
  expect(await c.getAddresses()).toEqual([OPERADOR, TORNEIRA]);
  const { contractAddress } = await c.waitForTransactionReceipt({ hash: await c.deployContract({ ...usdt, args: [OPERADOR], account: OPERADOR }) });
  const token = { address: contractAddress as Address, abi: usdt.abi };
  await c.writeContract({ ...token, functionName: "mint", args: [investidor, 100n], account: OPERADOR });
  await c.impersonateAccount({ address: investidor });
  await c.setBalance({ address: investidor, value: parseEther("3") });
  const hash = await c.writeContract({ ...token, functionName: "transfer", args: [TORNEIRA, 40n], account: investidor });
  expect(await c.getTransaction({ hash })).toMatchObject({ from: investidor.toLowerCase(), typeHex: "0x7e" });
  expect(await c.readContract({ ...token, functionName: "balanceOf", args: [investidor] })).toBe(60n);

  // o que reverteria falha com o erro do contrato e não entra na história da rede
  const bloco = await c.getBlockNumber();
  const erro = (await c.writeContract({ ...token, functionName: "mint", args: [investidor, 1n], account: investidor }).catch((e) => e)) as BaseError;
  expect(erro.message).toMatch(/revert/i);
  expect(await c.getBlockNumber({ cacheTime: 0 })).toBe(bloco);
});

it("o relógio anda como nos utilitários de teste do Hardhat", async () => {
  const c = cliente();
  const agora = async () => Number((await c.getBlock()).timestamp);
  await c.setNextBlockTimestamp({ timestamp: BigInt(INICIO + 1_000) });
  await c.mine({ blocks: 1 });
  expect(await agora()).toBe(INICIO + 1_000);
  await c.mine({ blocks: 3, interval: 60 });
  expect(await agora()).toBe(INICIO + 1_000 + 1 + 120);
  const antes = await agora();
  await c.increaseTime({ seconds: 86_400 });
  await c.sendTransaction({ account: OPERADOR, to: TORNEIRA, value: 1n });
  expect((await agora()) - antes).toBeGreaterThanOrEqual(86_400);
  await expect(c.setNextBlockTimestamp({ timestamp: BigInt(INICIO) })).rejects.toThrow(/não é depois do último bloco/);
  await expect(c.mine({ blocks: 5_000 })).rejects.toThrow(/no máximo 100/);
});

it("dá código a um endereço", async () => {
  const c = cliente();
  const { address } = novaCarteira();
  await c.setCode({ address, bytecode: "0x602a5f5260205ff3" });
  expect((await c.call({ to: address })).data).toBe(`0x${"2a".padStart(64, "0")}`);
});
