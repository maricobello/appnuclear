/**
 * Programa AFERI inteiro (token, cofre, venda, repasse, usinas reais) sob ações ALEATÓRIAS, com
 * fast-check. Depois de cada ação confere:
 *
 *   - NINGUÉM É DILUÍDO: comprar, desistir, liquidar, transferir, sacar bônus, investir, recolher,
 *     doar, pedir reembolso por terceiros e passar o tempo não reduzem o valor por token. Só três
 *     coisas mexem nele: receita e taxa de saída (para cima), auditor e taxa de desempenho (para
 *     baixo, e esta só até o piso + 80 % do que passou dele).
 *   - O DINHEIRO FECHA: cada caixa do cofre é a soma do que entrou menos o que saiu pelo caminho
 *     dele; resgate só sai da energia, e nunca passa do que as usinas renderam; a custódia da venda é
 *     a soma das compras em aberto; todo USDT do sistema continua existindo em alguma carteira.
 *   - META: na mesma abertura todos pagam o mesmo preço; só há entrega em rodada que valeu e só há
 *     devolução em rodada que falhou. Tudo que o contrato diz estar pronto sai no mesmo lote, e no fim
 *     toda compra tem saída sem que a Aferi faça nada.
 *   - ESCASSEZ: emitido ≤ teto; em circulação = emitido − queimado; vendido ≤ o que cada rodada ofereceu,
 *     e oferecido em rodadas que valeram ≤ o que cada faixa da tabela tem.
 *   - PIONEIROS: pontos ≤ saldo; soma dos pontos = total; sacado + a sacar ≤ depositado.
 *   - VPT: o patrimônio do contrato é igual ao recalculado fora da rede, posição por posição.
 *
 * Reprodução/estresse: FC_SEED=<semente> FC_RUNS=<n> npx hardhat test test/aferi/Program.invariants.test.ts
 */
import { expect } from "chai";
import fc from "fast-check";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { ContractTransactionResponse, EventLog } from "ethers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import type { AferiRevenueRouter } from "../../typechain-types";
import { DAY, ROLES, State, USDT } from "../helpers";
import { AFERI, APPROVALS, BPS, SEED, SEED_HOLDER, VAULT_RULES, WAD, YEAR, deployPlant, deployProgram, kycForever, mulDivUp, type Plant } from "./helpers";

const RUNS = Number(process.env.FC_RUNS ?? 12);
const FC_SEED = process.env.FC_SEED ? Number(process.env.FC_SEED) : undefined;
const GAS = { gasLimit: 8_000_000 };
const REPORT = ethers.id("relatorio");
const [PENDING, SETTLED, REFUNDED] = [0n, 1n, 3n];
const [OPEN, SUCCEEDED, FAILED] = [0n, 2n, 3n];
const { performanceFeeBps: FEE_BPS, hurdleBps: HURDLE_BPS } = VAULT_RULES;

/** `quick`: entrega assim que a meta é atingida (rede de teste); senão, só depois de fechar a rodada. */
async function setup(quick: boolean) {
  const tiers = [
    { tokens: AFERI(100_000), minSharePrice: USDT(1), premiumBps: 500n },
    { tokens: AFERI(50_000), minSharePrice: USDT(1), premiumBps: 1_000n },
    { tokens: AFERI(20_000), minSharePrice: USDT(1), premiumBps: 2_500n },
  ];
  const f = await deployProgram({
    tiers,
    open: false,
    sale: {
      maxWalletBps: 5_000n, minTargetBps: 3_000n, withdrawalWindow: 2n * DAY, maxRoundDuration: 60n * DAY, minRoundInterval: 2n * DAY + 1n,
      deliverOnTarget: quick,
    },
    // sem amortização no horizonte do teste: assim o tempo não mexe no VPT e a comparação é exata
    rules: {
      maxConstruction: 100n * YEAR, approvalDelay: 0n, redemptionCapBps: 3_000n, redemptionWindow: 3n * DAY,
      performancePeriod: 10n * DAY, performanceCap: AFERI(20_000), maxPlantBps: 4_000n,
    },
  });
  await f.sale.connect(f.manager).openRound(AFERI(60_000)); // a faixa dos pioneiros sai em mais de uma rodada
  await kycForever(f, [f.donor.address]);
  const plants: Plant[] = [];
  for (const [symbol, softCap] of [["BOA", 1n], ["RUIM", 1_000_000n], ["OUTRA", 1n]] as const) {
    const p = await deployPlant(f, { symbol, softCap, price: USDT(1), maxSupply: 1_000_000n, duration: 12n * DAY, withdrawalWindow: DAY });
    await f.vault.connect(f.admin).approveOffering(p.address, p.endTime + 100n * YEAR);
    await f.usdt.connect(f.donor).approve(p.address, APPROVALS);
    await p.offering.connect(f.donor).commit(1_000n);
    plants.push(p);
  }
  const router = (await ethers.deployContract("AferiRevenueRouter", [
    await f.token.getAddress(), await f.usdt.getAddress(), f.treasury.address, 800n, 100n, 4_000_000_000n, f.admin.address,
  ])) as unknown as AferiRevenueRouter;
  await router.connect(f.admin).grantRole(ethers.id("OPERATOR_ROLE"), f.distributor.address);
  for (const p of plants) await p.plant.connect(f.admin).grantRole(ROLES.DISTRIBUTOR, await router.getAddress());
  await f.usdt.connect(f.distributor).approve(await router.getAddress(), APPROVALS);
  const people = [f.alice, f.bob, f.carol, f.dave];
  return { ...f, plants, router, tiers, people };
}
type Fx = Awaited<ReturnType<typeof setup>>;
const quickSetup = () => setup(true);
const closingSetup = () => setup(false);

const who = fc.nat({ max: 3 });
const which = fc.nat({ max: 2 });
const pct = fc.integer({ min: 1, max: 100 });
const action = fc.oneof(
  { weight: 5, arbitrary: fc.record({ k: fc.constant("buy" as const), who, tokens: fc.integer({ min: 10, max: 30_000 }) }) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant("cancel" as const), back: fc.nat({ max: 3 }) }) },
  { weight: 5, arbitrary: fc.record({ k: fc.constant("settle" as const) }) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant("redeem" as const), who, pct }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant("transfer" as const), who, to: who, pct }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant("claimBonus" as const), who }) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant("invest" as const), plant: which, pct }) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant("collect" as const), plant: which }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant("finishOffering" as const), plant: which }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("cancelOffering" as const), plant: fc.constantFrom(1, 2) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("refundFor" as const), plant: which }) },
  { weight: 4, arbitrary: fc.record({ k: fc.constant("revenue" as const), plant: which, gross: fc.integer({ min: 1, max: 60_000 }), pct: fc.integer({ min: 0, max: 92 }) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("appraise" as const), plant: which, bps: fc.constantFrom(0, 3_333, 8_000, 10_000, 10_000, 10_000) }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant("performance" as const) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("donate" as const), amount: fc.integer({ min: 1, max: 5_000 }) }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant("round" as const), fifths: fc.integer({ min: 1, max: 5 }) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("openRedemptions" as const) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("releaseIdle" as const) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("recover" as const), who, to: who }) },
  { weight: 5, arbitrary: fc.record({ k: fc.constant("wait" as const), hours: fc.integer({ min: 1, max: 24 * 12 }) }) },
);
type Action = typeof action extends fc.Arbitrary<infer T> ? T : never;

/** Começo comum: gente dentro do cofre e dinheiro nas três ofertas, para o acaso cair em estados ricos. */
const PROLOGUE: Action[] = [
  { k: "buy", who: 0, tokens: 20_000 }, { k: "buy", who: 1, tokens: 15_000 }, { k: "wait", hours: 49 }, { k: "settle" },
  { k: "round", fifths: 5 }, { k: "wait", hours: 49 }, { k: "settle" }, { k: "round", fifths: 5 },
  { k: "invest", plant: 0, pct: 90 }, { k: "invest", plant: 1, pct: 50 }, { k: "invest", plant: 2, pct: 50 },
];

/** Continuação sorteada em metade das vezes: usinas entregues e gerando receita. */
const MATURE: Action[] = [
  { k: "wait", hours: 24 * 14 }, { k: "finishOffering", plant: 0 }, { k: "finishOffering", plant: 2 }, { k: "collect", plant: 0 },
  { k: "revenue", plant: 0, gross: 30_000, pct: 90 }, { k: "collect", plant: 0 }, { k: "openRedemptions" },
];

/** Ações que não podem mexer em nada do valor: nem no patrimônio, nem nos tokens em circulação. */
const NEUTRAL = new Set<Action["k"]>([
  "buy", "cancel", "transfer", "claimBonus", "invest", "collect", "finishOffering", "cancelOffering", "refundFor", "donate", "round", "openRedemptions", "wait",
  "releaseIdle", "recover",
]);
/** Falha que nunca é "ação impossível agora". */
class Broken extends Error {}

const done: Record<string, number> = {};
const count = (what: string) => { done[what] = (done[what] ?? 0) + 1; };

async function execute(f: Fx, a: Action): Promise<ContractTransactionResponse | null> {
  const person = "who" in a ? f.people[a.who] : f.alice;
  const plant = "plant" in a ? f.plants[a.plant] : f.plants[0];
  const share = async (w: HardhatEthersSigner, p: number) => ((await f.token.balanceOf(w.address)) * BigInt(p)) / 100n;
  switch (a.k) {
    case "buy": return f.sale.connect(person).buy(AFERI(a.tokens), APPROVALS, GAS);
    case "cancel": {
      const id = (await f.sale.purchaseCount()) - 1n - BigInt(a.back); // uma das compras mais recentes
      if (id < 0n) throw new Error("reverted: sem compra");
      return f.sale.connect(await ethers.getSigner((await f.sale.purchase(id)).buyer)).cancel(id, GAS);
    }
    case "settle": {
      const ids = await f.sale.settleable(0n, 10n);
      if (ids.length === 0) throw new Error("nada a liquidar");
      try {
        return await f.sale.connect(f.outsider).settleMany([...ids], GAS);
      } catch (e) {
        throw new Broken(`o lote que estava pronto não saiu: ${e}`);
      }
    }
    case "redeem": return f.vault.connect(person).redeem(await share(person, a.pct), 0n, GAS);
    case "transfer": return f.token.connect(person).transfer(f.people[a.to].address, await share(person, a.pct), GAS);
    case "claimBonus": return f.token.connect(person).claimBonus(GAS);
    case "invest": return f.vault.connect(f.manager).invest(plant.address, ((await f.vault.cash()) * BigInt(a.pct)) / 100n / USDT(1) / 3n, GAS);
    case "collect": return f.vault.connect(f.outsider).collect(plant.address, GAS);
    case "finishOffering": {
      const tx = await plant.offering.connect(f.admin).finalize(GAS);
      await plant.offering.connect(f.outsider).settle(10n, GAS);
      return tx;
    }
    case "cancelOffering": return plant.offering.connect(f.admin).cancel(GAS);
    case "refundFor": return plant.offering.connect(f.outsider).refundFor(f.vaultAddress, GAS);
    case "revenue": return f.router.connect(f.distributor).route(await plant.plant.getAddress(), USDT(a.gross), (USDT(a.gross) * BigInt(a.pct)) / 100n, ethers.ZeroHash, GAS);
    case "appraise": return f.vault.connect(f.auditor).setAppraisal(plant.address, BigInt(a.bps), REPORT, GAS);
    case "performance": return f.vault.connect(f.outsider).crystallize(GAS);
    case "donate": return f.usdt.connect(f.donor).transfer(f.vaultAddress, USDT(a.amount), GAS);
    case "round": {
      const n = await f.sale.openingCount();
      const running = n > 0n && (await f.sale.opening(n - 1n)).closedAt === 0n;
      if (running) return f.sale.connect(f.manager).closeRound(GAS);
      // pedaços de 1/5 da faixa: qualquer combinação deles deixa um resto que ainda pode ser oferecido
      const [index, left] = [Number(await f.sale.currentTier()), await f.sale.tierLeft()];
      const part = index < f.tiers.length ? (f.tiers[index].tokens * BigInt(a.fifths)) / 5n : 0n;
      return f.sale.connect(f.manager).openRound(part < left ? part : left, GAS);
    }
    case "openRedemptions": return f.vault.connect(f.admin).openRedemptions(REPORT, GAS);
    case "releaseIdle": {
      await time.increase(YEAR);
      return f.vault.connect(f.outsider).releaseIdleCapital(GAS);
    }
    case "recover": { // a carteira perdida sai do cadastro; depois da mudança, volta para continuar no jogo
      await f.token.connect(f.admin).announceRecovery(person.address, f.people[a.to].address, GAS);
      await f.registry.connect(f.compliance).removeInvestor(person.address);
      await time.increase(7n * DAY);
      try {
        return await f.token.connect(f.admin).recover(person.address, GAS);
      } finally {
        await kycForever(f, [person.address]);
      }
    }
    case "wait": await time.increase(BigInt(a.hours) * 3_600n); return null;
  }
}

class Books {
  capital = SEED; // VPT inicial 1,00
  energy = 0n;
  energyReceived = 0n;
  released = 0n;
  redeemed = 0n;
  burned = 0n;
  treasury = 0n;
  /** Compras devolvidas porque o VPT caiu e não voltou, embora a rodada tenha valido. */
  droppedRefunds = new Set<bigint>();
}

/** Aplica ao livro-caixa o que os EVENTOS contam, para comparar com o que os contratos guardam. */
async function record(f: Fx, b: Books, tx: ContractTransactionResponse) {
  const receipt = await tx.wait();
  for (const log of receipt!.logs) {
    const contract = [f.vault, f.sale, f.router, ...f.plants.map((p) => p.offering)].find((c) => c.target === log.address);
    const e = contract?.interface.parseLog(log as unknown as EventLog);
    if (!e) continue;
    if (e.name === "Invested") { b.capital -= (e.args.cost as bigint) - (e.args.fromEnergy as bigint); b.energy -= e.args.fromEnergy; }
    if (e.name === "EnergyCollected") { b.energy += e.args.amount; b.energyReceived += e.args.amount; }
    if (e.name === "RefundCollected") { b.capital += (e.args.amount as bigint) - (e.args.toEnergy as bigint); b.energy += e.args.toEnergy; }
    if (e.name === "IdleCapitalReleased") { b.capital -= e.args.amount; b.energy += e.args.amount; b.released += e.args.amount; }
    if (e.name === "PurchaseRefunded" && e.args.reason === REFUNDED) {
      const { opening } = await f.sale.purchase(e.args.id);
      if ((await f.sale.stateOf(opening)) === SUCCEEDED) {
        expect(await f.sale.deliveryPaused(opening), "devolução em rodada que valeu só com o VPT caído").to.equal(true);
        b.droppedRefunds.add(e.args.id);
        count("devolução por queda do cofre");
      }
    }
    if (e.name === "Redeemed") { b.energy -= e.args.amount; b.redeemed += e.args.amount; b.burned += e.args.tokens; }
    if (e.name === "PurchaseSettled") { b.capital += e.args.toVault; b.treasury += e.args.premium; }
    if (e.name === "RevenueRouted") b.treasury += (e.args.fee as bigint) - (e.args.toPioneers as bigint);
    if (e.name === "OfferingFinalized") b.treasury += e.args.amount;
  }
}

async function recomputeAssets(f: Fx): Promise<bigint> {
  let total = await f.vault.cash();
  for (const pos of await f.vault.positions()) {
    const p = f.plants.find((x) => x.address === pos.offering)!;
    if (pos.appraisalBps === 0n) continue;
    if ((await p.offering.state()) !== State.Finalized) { total += pos.cost; continue; }
    const c = await p.offering.commitmentOf(f.vaultAddress);
    const held = (await p.plant.balanceOf(f.vaultAddress)) + (c.settled ? 0n : c.cotas);
    const cotas = held < pos.cotas ? held : pos.cotas;
    const claimable = await p.plant.claimable(f.vaultAddress);
    total += (((pos.cost * cotas) / pos.cotas) * pos.appraisalBps) / BPS + (claimable < pos.cost ? claimable : pos.cost);
  }
  return total;
}

/** Tokens por que o patrimônio se divide: os que existem mais os que o fundador já ganhou e ainda não nasceram. */
async function shares(f: Fx, assets: bigint, supply: bigint): Promise<bigint> {
  const [hurdle, minted, cap] = await Promise.all([f.vault.hurdleAssets(), f.vault.performanceMinted(), f.vault.performanceCap()]);
  if (assets <= hurdle) return supply;
  const fee = ((assets - hurdle) * FEE_BPS) / BPS;
  const due = (fee * supply) / (assets - fee);
  return supply + (due < cap - minted ? due : cap - minted);
}

async function check(f: Fx, b: Books, supplyOfUsdt: bigint, treasuryStart: bigint) {
  const [cash, supply, minted, assets] = await Promise.all([f.vault.cash(), f.token.totalSupply(), f.token.totalMinted(), f.vault.totalAssets()]);
  // o dinheiro fecha
  expect(await f.vault.capital(), "capital").to.equal(b.capital);
  expect(await f.vault.energy(), "energia").to.equal(b.energy);
  expect(cash, "caixa do cofre").to.equal(b.capital + b.energy);
  expect([await f.vault.totalEnergyReceived(), await f.vault.totalRedeemed()], "contadores").to.deep.equal([b.energyReceived, b.redeemed]);
  expect(b.redeemed, "resgate pago só com energia e capital que ficou parado um ano").to.be.at.most(b.energyReceived + b.released);
  expect(await f.vault.totalCapitalReleased(), "capital liberado").to.equal(b.released);
  expect(await f.usdt.balanceOf(f.vaultAddress), "USDT do cofre").to.be.at.least(cash);
  expect(await f.usdt.totalSupply(), "USDT do sistema").to.equal(supplyOfUsdt);
  expect((await f.usdt.balanceOf(f.treasury.address)) - treasuryStart, "receita da Aferi").to.equal(b.treasury);
  expect(await f.usdt.balanceOf(await f.router.getAddress()), "repasse não guarda nada").to.equal(0n);
  expect(assets, "patrimônio recalculado").to.equal(await recomputeAssets(f));

  // custódia, rodadas e tabela de faixas
  let pending = 0n;
  const openings = await Promise.all(Array.from({ length: Number(await f.sale.openingCount()) }, (_, i) => f.sale.opening(i)));
  const states = await Promise.all(openings.map((_, i) => f.sale.stateOf(i)));
  const sold = openings.map(() => 0n);
  const delivered = f.tiers.map(() => 0n);
  for (let id = 0n; id < (await f.sale.purchaseCount()); id++) {
    const p = await f.sale.purchase(id);
    const o = Number(p.opening);
    if (p.status === PENDING) {
      pending += p.paid;
      expect(p.paid, "um preço só por abertura").to.equal(mulDivUp(p.tokens, openings[o].price, WAD));
    }
    if (p.status === PENDING || p.status === SETTLED) sold[o] += p.tokens;
    if (p.status === SETTLED) {
      expect(states[o], "entrega só em rodada que valeu").to.equal(SUCCEEDED);
      delivered[Number(openings[o].tier)] += p.tokens;
    }
    if (p.status === REFUNDED && !b.droppedRefunds.has(id)) expect(states[o], "devolução só em rodada que falhou").to.equal(FAILED);
  }
  expect(await f.sale.escrowed(), "custódia").to.equal(pending);
  expect(await f.usdt.balanceOf(f.saleAddress), "USDT da venda").to.equal(pending);
  for (const [i, o] of openings.entries()) {
    expect(o.sold, `vendido na rodada ${i}`).to.equal(sold[i]);
    expect(o.sold, `vendido ≤ oferecido na rodada ${i}`).to.be.at.most(o.tokens);
  }
  const running = states.lastIndexOf(OPEN);
  if (running >= 0) expect([running, await f.sale.isOpen()], "só a última abertura, e dentro do prazo, está aberta").to.deep.equal([openings.length - 1, true]);
  // a tabela anda só com rodada encerrada que valeu, e nenhuma faixa oferece mais do que tem
  const now = BigInt(await time.latest());
  const offered = f.tiers.map(() => 0n);
  for (const [i, o] of openings.entries()) {
    const ended = o.closedAt !== 0n || now > o.openedAt + (await f.sale.maxRoundDuration());
    if (ended && states[i] === SUCCEEDED) offered[Number(o.tier)] += o.tokens;
    if (offered[Number(o.tier)] === f.tiers[Number(o.tier)].tokens) count("faixa esgotada");
  }
  for (const [i, x] of offered.entries()) {
    expect(x, `oferecido da faixa ${i}`).to.be.at.most(f.tiers[i].tokens);
    expect(delivered[i], `entregue da faixa ${i}`).to.be.at.most(f.tiers[i].tokens);
  }
  const position = offered.findIndex((x, i) => x < f.tiers[i].tokens);
  expect(await f.sale.currentTier(), "faixa atual").to.equal(position < 0 ? f.tiers.length : position);
  expect(await f.sale.tierLeft(), "resto da faixa atual").to.equal(position < 0 ? 0n : f.tiers[position].tokens - offered[position]);

  // escassez
  expect(minted).to.be.at.most(await f.token.maxSupply());
  expect(supply, "em circulação = emitido − queimado").to.equal(minted - b.burned);
  expect(await f.token.balanceOf(SEED_HOLDER)).to.equal(SEED);
  expect(await f.vault.performanceMinted()).to.equal(await f.token.balanceOf(await f.lock.getAddress())).and.to.be.at.most(AFERI(20_000));

  // pioneiros
  let [points, owed] = [0n, 0n];
  for (const w of f.people) {
    const pts = await f.token.pioneerPoints(w.address);
    expect(pts, "pontos ≤ saldo").to.be.at.most(await f.token.balanceOf(w.address));
    points += pts;
    owed += (await f.token.bonusOf(w.address)) + (await f.token.bonusClaimed(w.address));
  }
  const distributed = await f.token.totalBonusDistributed();
  expect(await f.token.totalPioneerPoints(), "soma dos pontos").to.equal(points);
  expect(owed, "bônus sacado + a sacar ≤ depositado").to.be.at.most(distributed);
  expect(distributed - owed, "sobra só poeira").to.be.at.most(1_000n);
  expect(await f.usdt.balanceOf(await f.token.getAddress())).to.equal(distributed - (await f.token.totalBonusClaimed()));
  return { assets, supply };
}

describe("Programa AFERI: propriedades sob ações aleatórias", () => {
  it("ninguém é diluído, o dinheiro fecha e a escassez vale, em qualquer ordem de ações", async () => {
    await fc.assert(
      fc.asyncProperty(fc.boolean(), fc.boolean(), fc.array(action, { minLength: 25, maxLength: 60 }), async (quick, mature, actions) => {
        const f = await loadFixture(quick ? quickSetup : closingSetup);
        const books = new Books();
        const supplyOfUsdt = await f.usdt.totalSupply();
        const treasuryStart = await f.usdt.balanceOf(f.treasury.address);
        let before = await check(f, books, supplyOfUsdt, treasuryStart);
        for (const a of [...PROLOGUE, ...(mature ? MATURE : []), ...actions]) {
          // recolher de uma usina baixada a zero, ou que juntou mais receita do que custou, é dinheiro que não estava na conta
          const found = a.k === "collect"
            && (await f.vault.positions()).some((p) => p.offering === f.plants[a.plant].address && (p.appraisalBps === 0n || p.claimable > p.cost));
          const [hurdle, start, sharesBefore] = [await f.vault.hurdleAssets(), await time.latest(), await shares(f, before.assets, before.supply)];
          let tx: ContractTransactionResponse | null = null;
          try {
            tx = await execute(f, a);
            if (tx) await record(f, books, tx);
          } catch (e) {
            // ação impossível agora (fora do prazo, sem saldo…): não pode ter deixado rastro
            if (e instanceof Broken || !/revert|nada a liquidar|out-of-bounds|reverted/i.test(String(e))) throw e;
            const same = await check(f, books, supplyOfUsdt, treasuryStart);
            expect(same, `ação recusada mudou o estado: ${a.k}`).to.deep.equal(before);
            continue;
          }
          count(a.k);
          if (found) count("receita que não estava na conta");
          const after = await check(f, books, supplyOfUsdt, treasuryStart);
          const label = JSON.stringify(a);
          if (NEUTRAL.has(a.k) && !found) expect(after, label).to.deep.equal(before);

          // VPT líquido, o que cada um recebe de verdade: compara A'/T' com A/T sem dividir
          const sharesAfter = await shares(f, after.assets, after.supply);
          const gain = after.assets * sharesBefore - before.assets * sharesAfter;
          const dust = (sharesAfter > after.assets ? sharesAfter : after.assets) * 16n; // arredondamento de até 10 entregas
          // a única ação que baixa o valor do token de alguém é o auditor reconhecer uma perda
          if (a.k !== "appraise") expect(gain, label).to.be.at.least(-dust);
          if (a.k === "settle" || a.k === "performance") {
            // o piso sobe a cada segundo, e a taxa devida encolhe um pouco: fora isso, nem venda nem apuração mexem no VPT
            const drift = (hurdle * HURDLE_BPS * BigInt((await time.latest()) - start)) / (BPS * YEAR) + 1n;
            expect(gain, label).to.be.at.most(dust + drift * sharesAfter);
          }
          if (a.k === "performance") {
            // quem já estava fica com o piso inteiro mais 80 % do que passou dele
            const kept = (after.assets * before.supply) / after.supply;
            expect(kept, label).to.be.at.least(hurdle + ((before.assets - hurdle) * (BPS - FEE_BPS)) / BPS - before.assets / 10n ** 12n);
          }
          before = after;
        }
        // no fim, tudo que está em custódia tem saída: tokens se a rodada valeu, devolução se falhou ou se o cofre caiu e não voltou
        for (const days of [61n, 3n, 30n]) { // o prazo da rodada, o de desistência e o de entrega
          await time.increase(days * DAY);
          const ids = await f.sale.settleable(0n, 1_000n);
          if (ids.length > 0) await record(f, books, await f.sale.settleMany([...ids], { gasLimit: 25_000_000 }));
        }
        expect(await f.sale.escrowed()).to.equal(0n);
        await check(f, books, supplyOfUsdt, treasuryStart);
      }),
      { numRuns: RUNS, seed: FC_SEED, endOnFailure: Boolean(process.env.CI) },
    );
  }).timeout(1_800_000);

  after(() => {
    if (process.env.FC_STATS) console.log("ações que valeram:", done);
  });
});
