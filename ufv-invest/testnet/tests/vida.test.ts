import { maxUint256, parseEther, type Abi, type Address, type PrivateKeyAccount } from "viem";
import { beforeAll, describe, expect, it } from "vitest";
import { contaDeRotulo } from "../src/constantes.ts";
import { REDE } from "../src/dados.ts";
import { artefato, montarRede, novaCarteira, type Rede } from "./apoio.ts";

/**
 * A vida da rede publicada: a gênese já traz o começo da história, contada pelo próprio robô, e daí em
 * diante ele continua. Estes testes seguem do ponto em que a rede sobe.
 */
const HORA = 3_600;
const DIA = 24 * HORA;
const { aferi, plants } = REDE.implantacao;
const em = (address: Address, caminho: string) => ({ address, abi: artefato(caminho).abi as Abi });
const token = em(aferi.token, "aferi/AferiToken");
const cofre = em(aferi.vault, "aferi/AferiVault");
const venda = em(aferi.sale, "aferi/AferiSale");
const usdt = em(REDE.usdt!, "testnet/MockUSDT");
const oferta = (slug: string) => em(plants[slug].offering, "UFVOffering");
const cota = (slug: string) => em(plants[slug].token, "UFVPlantToken");
const PETROLINA = "ufv-petrolina-1";
const VALE_VERDE = "ufv-vale-verde";
const ESTADO = { ativa: 1, encerrada: 4 };

const subir = (): Rede => montarRede({ dados: REDE });
const ler = (r: Rede, contrato: { address: Address; abi: Abi }, functionName: string, args: unknown[] = []) =>
  r.cliente.readContract({ ...contrato, functionName, args }) as Promise<any>;

/** O tempo passa com o robô trabalhando; qualquer tarefa que falhe derruba o teste. */
async function passar(r: Rede, segundos: number, passo = 300) {
  for (const fim = r.relogio.agora + segundos; r.relogio.agora < fim; ) {
    r.relogio.agora = Math.min(fim, r.relogio.agora + passo);
    const { ok, tarefas } = await r.servico.rodarRobo();
    if (!ok) throw new Error(`${new Date(r.relogio.agora * 1000).toISOString()}: ${JSON.stringify(tarefas.filter((t) => !t.ok))}`);
  }
}

/** Carteira nova que passou pela torneira e autorizou os contratos a cobrar dela. */
async function visitante(r: Rede, ...paraQuem: Address[]) {
  const conta = novaCarteira();
  const resposta = await r.pedir("/torneira", { method: "POST", body: JSON.stringify({ endereco: conta.address }) }, `198.51.100.${Math.ceil(Math.random() * 250)}`);
  expect(resposta.status).toBe(200);
  for (const quem of paraQuem) await enviar(r, conta, usdt, "approve", [quem, maxUint256]);
  return conta;
}
async function enviar(r: Rede, conta: PrivateKeyAccount, contrato: { address: Address; abi: Abi }, functionName: string, args: unknown[] = []) {
  const hash = await r.carteira(conta).writeContract({ ...contrato, functionName, args });
  const recibo = await r.cliente.getTransactionReceipt({ hash });
  if (recibo.status !== "success") throw new Error(`${functionName} reverteu`);
  return recibo;
}

describe("a rede no dia em que sobe", () => {
  let r: Rede;
  beforeAll(() => {
    r = subir();
  });

  it("a rodada pioneira já vale e ainda tem espaço e tempo para quem chega", async () => {
    expect(await ler(r, venda, "openingCount")).toBe(1n);
    const { tier, tokens, sold, openedAt, closedAt } = await ler(r, venda, "opening", [0n]);
    expect(closedAt).toBe(0n);
    // metade da faixa dos pioneiros: a outra metade é da rodada seguinte
    expect([tier, tokens, (await ler(r, venda, "tier", [0n])).tokens]).toEqual([0, parseEther("300000"), parseEther("600000")]);
    expect(sold).toBeGreaterThanOrEqual(await ler(r, venda, "targetOf", [0n]));
    expect(await ler(r, venda, "remaining")).toBeGreaterThan(parseEther("75000"));
    expect(Number(openedAt) + 6 * DIA - r.relogio.agora).toBeGreaterThan(4 * DIA);
    // tudo o que foi vendido já foi entregue, com os pontos de pioneiro
    expect(await ler(r, venda, "escrowed")).toBe(0n);
    // um dos simulados resgatou um pouco e perdeu os pontos dessa parte
    const pontos = (await ler(r, token, "totalPioneerPoints")) as bigint;
    expect(pontos).toBeLessThan(sold);
    expect(pontos).toBeGreaterThan((sold * 99n) / 100n);
  });

  it("o cofre tem usinas, energia em caixa, resgate aberto e vale mais do que no começo", async () => {
    expect((await ler(r, cofre, "positions")).length).toBeGreaterThanOrEqual(3);
    expect(await ler(r, cofre, "sharePrice")).toBeGreaterThan(parseEther("1"));
    const [recebida, resgatada, energia] = [await ler(r, cofre, "totalEnergyReceived"), await ler(r, cofre, "totalRedeemed"), await ler(r, cofre, "energy")];
    expect(resgatada).toBeGreaterThan(0n);
    expect(recebida).toBe(resgatada + energia);
    expect(await ler(r, cofre, "redemptionsOpenedAt")).toBeGreaterThan(0n);
  });

  it("a Petrolina está vendida, entregue e rendendo; as outras seis vendem pelo menos o que a vitrine do site mostra", async () => {
    expect(Object.keys(plants)).toHaveLength(7);
    expect(await ler(r, oferta(PETROLINA), "state")).toBe(ESTADO.encerrada);
    expect(await ler(r, cota(PETROLINA), "mintingFinished")).toBe(true);
    expect(await ler(r, cota(PETROLINA), "totalDistributed")).toBeGreaterThan(0n);
    const vitrine = { "ufv-horizonte-azul": 2_800n, [VALE_VERDE]: 6_336n, "ufv-serra-dourada": 5_372n, "ufv-sol-do-cerrado": 2_227n, "ufv-janauba-1": 4_810n, "ufv-bom-jesus-da-lapa-1": 1_610n };
    for (const [slug, vendidas] of Object.entries(vitrine)) {
      expect(await ler(r, oferta(slug), "state"), slug).toBe(ESTADO.ativa);
      expect(await ler(r, oferta(slug), "cotasSold"), slug).toBeGreaterThanOrEqual(vendidas);
      expect(await ler(r, oferta(slug), "withdrawalWindow"), slug).toBe(600n);
    }
  });

  it("cada papel tem a sua conta: dá para ver quem recebeu o quê", async () => {
    const saldo = (rotulo: Parameters<typeof contaDeRotulo>[0]) => ler(r, usdt, "balanceOf", [contaDeRotulo(rotulo)]) as Promise<bigint>;
    const { sold } = await ler(r, venda, "opening", [0n]);
    // ágio de 2,5 % da rodada (menos o que o cofre valorizou até a entrega) e a taxa sobre a receita
    expect(await saldo("tesouraria da Aferi")).toBeGreaterThan((sold * 2n) / 100n);
    expect(await saldo("caixa das usinas")).toBe(await ler(r, oferta(PETROLINA), "totalRaised"));
    expect(await ler(r, em(aferi.founderLock, "aferi/AferiFounderLock"), "beneficiary")).toBe(contaDeRotulo("fundador"));
    expect((await r.pedir(`/address/${contaDeRotulo("tesouraria da Aferi")}`)).status).toBe(200);
  });
});

describe("o robô, daí em diante", () => {
  it("sem nada a fazer, não cria transação", async () => {
    const r = subir();
    await passar(r, 300);
    const { numero } = r.cadeia.registro.ultimo;
    await passar(r, 600);
    expect(r.cadeia.registro.ultimo.numero).toBe(numero);
  });

  it("entrega a compra de um visitante minutos depois, com bônus de pioneiro na receita seguinte", async () => {
    const r = subir();
    const ana = await visitante(r, venda.address);
    const [custo] = await ler(r, venda, "quote", [parseEther("2000")]);
    await enviar(r, ana, venda, "buy", [parseEther("2000"), custo]);
    await passar(r, 300);
    expect(await ler(r, token, "balanceOf", [ana.address])).toBe(0n);
    await passar(r, 600);
    expect(await ler(r, token, "balanceOf", [ana.address])).toBe(parseEther("2000"));
    expect(await ler(r, token, "pioneerPoints", [ana.address])).toBe(parseEther("2000"));

    // a receita entra uma vez por dia
    await passar(r, DIA);
    const bonus = await ler(r, token, "bonusOf", [ana.address]);
    expect(bonus).toBeGreaterThan(0n);
    await enviar(r, ana, token, "claimBonus");
    await passar(r, HORA);
    expect(await ler(r, token, "bonusOf", [ana.address])).toBe(0n);

    // e o resgate paga na hora, com a energia do cofre
    const [previsto] = await ler(r, cofre, "previewRedeem", [parseEther("500")]);
    const minimo = (previsto * 99n) / 100n;
    const antes = await ler(r, usdt, "balanceOf", [ana.address]);
    await enviar(r, ana, cofre, "redeem", [parseEther("500"), minimo]);
    expect((await ler(r, usdt, "balanceOf", [ana.address])) - antes).toBeGreaterThanOrEqual(minimo);
  });

  it("três semanas de vida: ofertas se completam uma a uma, o cofre cresce e cada rodada abre mais cara", async () => {
    const r = subir();
    const bia = await visitante(r, plants[VALE_VERDE].offering);
    await enviar(r, bia, oferta(VALE_VERDE), "commit", [3n]);

    await passar(r, 5 * DIA, HORA);
    expect(await ler(r, oferta(VALE_VERDE), "state")).toBe(ESTADO.encerrada);
    expect(await ler(r, cota(VALE_VERDE), "balanceOf", [bia.address])).toBe(3n);
    expect(await ler(r, cota(VALE_VERDE), "claimable", [bia.address])).toBeGreaterThan(0n);

    const linhas: number[] = [];
    while (linhas.length < 16) {
      await passar(r, DIA, HORA);
      linhas.push(r.cadeia.registro.ultimo.linhas);
    }
    // sobra quase todo o plano grátis (100 mil por dia) para quem visita
    expect(Math.max(...linhas)).toBeLessThan(5_000);

    // a segunda rodada termina a faixa dos pioneiros; a terceira já é da faixa seguinte, com ágio maior
    expect(await ler(r, venda, "openingCount")).toBeGreaterThanOrEqual(3n);
    const abertas = await Promise.all([0n, 1n, 2n].map((id) => ler(r, venda, "opening", [id])));
    expect(abertas.map((o) => o.tier)).toEqual([0, 0, 1]);
    expect(abertas.map((o) => o.tokens)).toEqual([parseEther("300000"), parseEther("300000"), parseEther("950000")]);
    expect(abertas[1].price).toBeGreaterThan(abertas[0].price);
    expect(abertas[2].price).toBeGreaterThan((abertas[0].price * 110n) / 100n);
    for (const id of [1n, 2n]) expect(abertas[Number(id)].sold).toBeGreaterThanOrEqual(await ler(r, venda, "targetOf", [id]));
    expect(await ler(r, cofre, "sharePrice")).toBeGreaterThan(parseEther("1.05"));
    expect((await ler(r, cofre, "positions")).length).toBeGreaterThanOrEqual(5);
    // a taxa de desempenho só existe acima do piso, e vai para a trava
    expect(await ler(r, token, "balanceOf", [aferi.founderLock])).toBe(await ler(r, cofre, "performanceMinted"));
    // ainda há usinas abertas para quem chega
    const ofertas = await Promise.all(Object.keys(plants).map((slug) => ler(r, oferta(slug), "state")));
    expect(ofertas.filter((e) => e === ESTADO.ativa).length).toBeGreaterThanOrEqual(2);
  }, 240_000);
});
