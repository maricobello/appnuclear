import { createServer } from "node:http";
import { createPublicClient, http, parseEther, stringToHex, type Address } from "viem";
import { afterEach, expect, it } from "vitest";
import { abrirLocal } from "../scripts/local.ts";
import { usarRede } from "../scripts/uso-real.ts";
import { OPERADOR } from "../src/constantes.ts";
import { ABI, Contratos } from "../src/contratos.ts";
import { REDE } from "../src/dados.ts";
import { artefato, rede } from "./apoio.ts";

/** O teste que a publicação faz na rede no ar, como um visitante: aqui, contra a rede no computador. */
const abertos: (() => unknown)[] = [];
afterEach(async () => {
  for (const fechar of abertos.splice(0)) await fechar();
});

async function abrir() {
  const fim = REDE.genese.blocos.at(-1)!.horario;
  const inicio = Date.now() / 1000;
  const local = await abrirLocal(REDE, { porta: 0, relogio: () => fim + Math.floor(Date.now() / 1000 - inicio) });
  abertos.push(local.fechar);
  return local;
}

/** Uma rede de mentira, para as respostas que a de verdade só dá em dia ruim. */
async function abrirFalsa(torneira: { status: number; corpo: object }): Promise<string> {
  const servidor = createServer((pedido, resposta) => {
    const { status, corpo } = pedido.url === "/saude" ? { status: 200, corpo: { contratos: [] } } : torneira;
    resposta.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(corpo));
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  abertos.push(() => servidor.close());
  return `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
}

it("pega dinheiro de teste, compra uma cota de usina e compra AFERI", async () => {
  const { url } = await abrir();
  const { carteira, passos, avisos } = await usarRede(url);
  expect(avisos).toEqual([]);
  expect(passos).toEqual([
    expect.stringMatching(/^torneira: 1 TGAS, 10000 tUSDT e cadastro de teste$/),
    expect.stringMatching(/^usina: \d+ cotas? de .+ por [\d.]+ tUSDT$/),
    expect.stringMatching(/^AFERI: 10 na rodada 1 por [\d.]+ tUSDT$/),
  ]);

  // o que ficou na rede, lido por fora do script
  const cliente = createPublicClient({ chain: rede, transport: http(url) });
  const ofertas = Object.entries(REDE.contratos).filter(([, c]) => c.contrato === "UFVOffering");
  const aportes = await Promise.all(ofertas.map(([address]) => cliente.readContract({ address: address as Address, abi: artefato("UFVOffering").abi, functionName: "commitmentOf", args: [carteira] }) as Promise<readonly [bigint, bigint]>));
  expect(aportes.filter(([cotas, pago]) => cotas > 0n && pago > 0n)).toHaveLength(1);
  const venda = { address: REDE.implantacao.aferi.sale as Address, abi: artefato("aferi/AferiSale").abi };
  const compras = (await cliente.readContract({ ...venda, functionName: "purchasesOf", args: [carteira] })) as bigint[];
  expect(compras).toHaveLength(1);
  expect(await cliente.readContract({ ...venda, functionName: "purchase", args: compras })).toMatchObject({ buyer: carteira, tokens: parseEther("10") });
});

it("fora das vendas, avisa o que não deu para testar em vez de reprovar", async () => {
  const { url } = await abrir();
  // um ano depois, sem o robô: a rodada e todas as ofertas já acabaram
  for (let mes = 0; mes < 12; mes++) await fetch(`${url}/local/avancar`, { method: "POST", body: JSON.stringify({ segundos: 31 * 86_400, robo: false }) });
  const { passos, avisos } = await usarRede(url);
  expect(passos).toEqual([expect.stringMatching(/^torneira: /)]);
  expect(avisos).toEqual(["usina: nenhuma oferta aberta agora", "AFERI: nenhuma rodada aberta agora"]);
});

it("rodada que o cofre já passou também é aviso: o contrato recusa compras até ela fechar", async () => {
  const { url, servico } = await abrir();
  // uma receita enorme, antes de o robô fechar a rodada
  const { aferi, plants } = REDE.implantacao;
  const { token, offering } = plants["ufv-petrolina-1"];
  const contratos = new Contratos(servico.cadeia, REDE.abis);
  const [bruta, liquida] = [parseEther("5000000"), parseEther("4000000")];
  await contratos.agir("operador da rede", ABI.usdt, REDE.usdt!, "mint", [OPERADOR, bruta]);
  await contratos.agir("operador da rede", ABI.usdt, REDE.usdt!, "approve", [aferi.router, bruta]);
  await contratos.agir("operador da rede", ABI.repasse, aferi.router, "route", [token, bruta, liquida, stringToHex("teste", { size: 32 })]);
  await contratos.agir("operador da rede", ABI.cofre, aferi.vault, "collect", [offering]);
  const { passos, avisos } = await usarRede(url);
  expect(passos).toEqual([expect.stringMatching(/^torneira: /), expect.stringMatching(/^usina: /)]);
  expect(avisos).toEqual(["AFERI: a rodada 1 está para fechar"]);
});

it("torneira no limite é aviso; torneira quebrada reprova com o motivo", async () => {
  const limite = await abrirFalsa({ status: 429, corpo: { erro: "A torneira chegou ao limite de hoje. Ela volta em 3 h." } });
  expect(await usarRede(limite)).toMatchObject({ passos: [], avisos: ["torneira: A torneira chegou ao limite de hoje. Ela volta em 3 h."] });
  const quebrada = await abrirFalsa({ status: 500, corpo: { erro: "A rede de teste falhou ao atender este pedido." } });
  await expect(usarRede(quebrada)).rejects.toThrow("torneira: respondeu 500: A rede de teste falhou ao atender este pedido.");
});
