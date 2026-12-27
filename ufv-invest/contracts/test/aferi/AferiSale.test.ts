import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { DAY, USDT } from "../helpers";
import type { MockUSDT } from "../../typechain-types";
import {
  AFERI, APPROVALS, NO_FEE, QUICK_DELIVERY, TIERS, SALE_RULES, SEED, WAD, deployProgram, mulDivUp, programFixture, quickFixture, type ProgramFixture,
} from "./helpers";

const REPORT = ethers.id("relatorio");
const Status = { Pending: 0n, Settled: 1n, Cancelled: 2n, Refunded: 3n } as const;
const Round = { Open: 0n, Confirming: 1n, Succeeded: 2n, Failed: 3n } as const;
const WINDOW = SALE_RULES.withdrawalWindow;
/** 66,67 % de 100.000 */
const TARGET = AFERI(66_670);

/** Quatro carteiras no limite de 20 %: 80.000 dos 100.000 tokens da primeira rodada. */
async function sell80(f: ProgramFixture) {
  const buyers = [f.alice, f.bob, f.carol, f.dave];
  for (const w of buyers) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS);
  return buyers;
}
/** Rodada com 80 % vendida, fechada e com todo prazo de desistência vencido. */
async function confirmedFixture() {
  const f = await deployProgram({ rules: NO_FEE });
  const buyers = await sell80(f);
  await f.sale.connect(f.manager).closeRound();
  await time.increase(WINDOW + 1n);
  return { ...f, buyers };
}

describe("AferiSale", () => {
  describe("tabela de faixas", () => {
    it("é pública, fixa, e cada faixa custa mais que a anterior", async () => {
      const { sale } = await loadFixture(programFixture);
      expect(await sale.tierCount()).to.equal(3);
      for (let i = 0; i < TIERS.length; i++) {
        const r = await sale.tier(i);
        expect([r.tokens, r.minSharePrice, r.premiumBps]).to.deep.equal([TIERS[i].tokens, TIERS[i].minSharePrice, TIERS[i].premiumBps]);
      }
      expect([await sale.targetOf(0n), await sale.minOfferBps()]).to.deep.equal([TARGET, 2_000n]);
    });

    it("recusa tabela em que quem chega depois paga menos, ágio acima de 30 % e faixa vazia", async () => {
      const f = await loadFixture(programFixture);
      const deploy = (tiers: typeof TIERS) => deployProgram({ tiers, seed: false });
      const [a, b] = TIERS;
      await expect(deploy([])).to.be.revertedWithCustomError(f.sale, "InvalidSchedule");
      await expect(deploy([a, { ...b, premiumBps: a.premiumBps - 1n }])).to.be.revertedWithCustomError(f.sale, "InvalidSchedule");
      await expect(deploy([a, { ...b, minSharePrice: a.minSharePrice - 1n }])).to.be.revertedWithCustomError(f.sale, "InvalidSchedule");
      await expect(deploy([{ ...a, premiumBps: 3_001n }])).to.be.revertedWithCustomError(f.sale, "InvalidSchedule");
      await expect(deploy([{ ...a, tokens: 0n }])).to.be.revertedWithCustomError(f.sale, "InvalidSchedule");
      await expect(deploy(Array.from({ length: 21 }, () => a))).to.be.revertedWithCustomError(f.sale, "InvalidSchedule");
    });

    it("recusa regras sem sentido e endereços vazios", async () => {
      const f = await loadFixture(programFixture);
      const factory = await ethers.getContractFactory("AferiSale");
      const base = {
        token: await f.token.getAddress(), vault: f.vaultAddress, usdt: await f.usdt.getAddress(), registry: await f.registry.getAddress(),
        treasury: f.treasury.address, admin: f.admin.address, ...SALE_RULES,
      };
      for (const key of ["token", "vault", "usdt", "registry", "treasury"] as const) {
        await expect(factory.deploy({ ...base, [key]: ethers.ZeroAddress }, TIERS)).to.be.revertedWithCustomError(f.sale, "ZeroAddress");
      }
      for (const bad of [
        { minPurchase: 0n }, { maxWalletBps: 0n }, { maxWalletBps: 10_001n }, { minTargetBps: 0n }, { minTargetBps: 10_001n }, { minOfferBps: 0n }, { minOfferBps: 10_001n }, { maxRoundDuration: 0n },
        { minRoundInterval: WINDOW }, // a rodada seguinte abriria com o resultado desta ainda em aberto
      ]) {
        await expect(factory.deploy({ ...base, ...bad }, TIERS), Object.keys(bad)[0]).to.be.revertedWithCustomError(f.sale, "InvalidRules");
      }
      await factory.deploy({ ...base, minTargetBps: 10_000n, minOfferBps: 10_000n, maxWalletBps: 10_000n, minRoundInterval: WINDOW + 1n }, TIERS);
    });

    it("só abre com o cofre semeado, pelo gestor, e se tudo couber no teto de tokens", async () => {
      const f = await deployProgram({ seed: false });
      expect([await f.sale.openingCount(), await f.sale.currentTier(), await f.sale.isOpen(), await f.sale.remaining()]).to.deep.equal([0n, 0n, false, 0n]);
      await expect(f.sale.quote(AFERI(1))).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
      await expect(f.sale.connect(f.manager).closeRound()).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
      await expect(f.openAll()).to.be.revertedWithCustomError(f.sale, "NotSeeded");
      await f.vault.connect(f.admin).seed(SEED);
      await expect(f.sale.connect(f.alice).openRound(TIERS[0].tokens)).to.be.revertedWithCustomError(f.sale, "AccessControlUnauthorizedAccount");
      const opening = f.openAll();
      await expect(opening).to.emit(f.sale, "RoundOpened");
      const closesAt = BigInt(await time.latest()) + 180n * DAY;
      await expect(opening).to.emit(f.sale, "RoundOpened").withArgs(0n, 0n, USDT("1.05"), TIERS[0].tokens, TARGET, closesAt);
      await expect(f.openAll()).to.be.revertedWithCustomError(f.sale, "RoundAlreadyOpen");
      // 170.000 das faixas + 100.000 de desempenho + 1.000 de semente = 271.000
      const exact = await deployProgram({ maxSupply: AFERI(271_000) });
      expect(await exact.sale.isOpen()).to.equal(true);
      await expect(deployProgram({ maxSupply: AFERI(271_000) - 1n })).to.be.revertedWithCustomError(f.sale, "ScheduleExceedsCap");
    });

    it("a faixa seguinte exige intervalo e que o VPT já tenha subido com energia", async () => {
      const f = await loadFixture(confirmedFixture);
      await f.sale.settleMany([0n, 1n, 2n, 3n]);
      await expect(f.openAll()).to.be.revertedWithCustomError(f.sale, "RoundTooSoon");
      await time.increase(120n * DAY);
      await expect(f.openAll()).to.be.revertedWithCustomError(f.sale, "SharePriceTooLow");
      await f.earn(USDT(8_100)); // 10 % dos 81.000 em circulação
      const price = await f.vault.sharePrice();
      expect(price).to.be.greaterThan(USDT("1.05"));
      await f.openAll();
      expect(await f.sale.currentTier()).to.equal(1);
      expect((await f.sale.opening(1n)).price).to.be.closeTo((price * 11n) / 10n, 10n ** 10n);
      expect((await f.sale.opening(1n)).tier).to.equal(1);
    });

    it("fecha pelo gestor quando ele quiser, e por qualquer um depois do prazo", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(20_000), APPROVALS);
      await expect(f.sale.connect(f.outsider).closeRound()).to.be.revertedWithCustomError(f.sale, "RoundStillRunning");
      await time.increase(180n * DAY + 1n);
      expect([await f.sale.isOpen(), await f.sale.remaining(), await f.sale.walletRoom(f.bob.address)]).to.deep.equal([false, 0n, 0n]);
      await expect(f.sale.connect(f.bob).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
      await time.increase(40n * DAY);
      await expect(f.sale.connect(f.outsider).closeRound()).to.emit(f.sale, "RoundClosed").withArgs(0n, AFERI(20_000), false);
      const o = await f.sale.opening(0n);
      expect(o.closedAt - o.openedAt).to.equal(180n * DAY); // conta o prazo, não o dia em que alguém clicou
      await expect(f.sale.connect(f.manager).closeRound()).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
      await expect(f.sale.connect(f.bob).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
    });

    it("fechada antes do prazo, a rodada não vende mais nada", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.manager).closeRound();
      expect([await f.sale.isOpen(), await f.sale.remaining(), await f.sale.walletRoom(f.bob.address)]).to.deep.equal([false, 0n, 0n]);
      await expect(f.sale.connect(f.bob).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
    });

    it("acabou a última faixa, acabou a venda para sempre", async () => {
      const f = await deployProgram({ tiers: [TIERS[0]] });
      await sell80(f);
      await f.sale.connect(f.manager).closeRound();
      await time.increase(1_000n * DAY);
      expect(await f.sale.currentTier()).to.equal(1);
      await expect(f.openAll()).to.be.revertedWithCustomError(f.sale, "SaleFinished");
    });
  });

  describe("rodada do tamanho da procura", () => {
    const open = (f: ProgramFixture, tokens: bigint) => f.sale.connect(f.manager).openRound(tokens);
    const closed = () => deployProgram({ rules: NO_FEE, open: false });
    /** Vende `each` a cada uma das quatro carteiras, fecha e deixa vencer todos os prazos de desistência. */
    async function sellAndConfirm(f: ProgramFixture, each: bigint) {
      for (const w of [f.alice, f.bob, f.carol, f.dave]) await f.sale.connect(w).buy(each, APPROVALS);
      await f.sale.connect(f.manager).closeRound();
      await time.increase(WINDOW + 1n);
    }

    it("oferece só um pedaço da faixa: meta, limite por carteira e tokens à venda são os do pedaço", async () => {
      const f = await loadFixture(closed);
      expect(await f.sale.tierLeft()).to.equal(TIERS[0].tokens);
      const tx = await open(f, AFERI(40_000));
      const closesAt = BigInt(await time.latest()) + 180n * DAY;
      await expect(tx).to.emit(f.sale, "RoundOpened").withArgs(0n, 0n, USDT("1.05"), AFERI(40_000), AFERI(26_668), closesAt);
      expect([await f.sale.remaining(), await f.sale.targetOf(0n), await f.sale.walletRoom(f.alice.address)]).to.deep.equal([AFERI(40_000), AFERI(26_668), AFERI(8_000)]);
      await expect(f.sale.connect(f.alice).buy(AFERI(8_000) + 1n, APPROVALS)).to.be.revertedWithCustomError(f.sale, "WalletLimitExceeded");
      const o = await f.sale.opening(0n);
      expect([o.tier, o.tokens, o.sold]).to.deep.equal([0n, AFERI(40_000), 0n]);
      for (const w of [f.alice, f.bob, f.carol]) await f.sale.connect(w).buy(AFERI(8_000), APPROVALS);
      await f.sale.connect(f.dave).buy(AFERI(2_668), APPROVALS); // 2/3 do pedaço, e não da faixa inteira
      await f.sale.connect(f.manager).closeRound();
      expect(await f.sale.stateOf(0n)).to.equal(Round.Confirming);
    });

    it("a faixa só acaba quando foi toda oferecida; a segunda rodada dela também é de pioneiros, pelo VPT do dia", async () => {
      const f = await loadFixture(closed);
      await open(f, AFERI(40_000));
      for (const w of [f.alice, f.bob, f.carol, f.dave]) await f.sale.connect(w).buy(AFERI(8_000), APPROVALS);
      expect(await f.sale.tierLeft()).to.equal(AFERI(100_000)); // o resultado ainda não é definitivo
      await f.sale.connect(f.manager).closeRound();
      expect(await f.sale.tierLeft()).to.equal(AFERI(100_000));
      await time.increase(WINDOW + 1n);
      // vendeu 32.000 de 40.000: os 8.000 que sobraram são cancelados, não voltam para a faixa
      expect([await f.sale.currentTier(), await f.sale.tierLeft()]).to.deep.equal([0n, AFERI(60_000)]);
      await f.sale.settleMany([0n, 1n, 2n, 3n]);
      await f.earn(USDT(3_300)); // 10 % dos 33.000 em circulação
      const price = await f.vault.sharePrice();
      await time.increase(120n * DAY);
      await open(f, AFERI(60_000));
      expect((await f.sale.opening(1n)).tier).to.equal(0n);
      expect((await f.sale.opening(1n)).price).to.be.closeTo((price * 105n) / 100n, 10n ** 10n);
      await sellAndConfirm(f, AFERI(12_000));
      expect([await f.sale.currentTier(), await f.sale.tierLeft()]).to.deep.equal([1n, TIERS[1].tokens]);
      await f.sale.settleMany([4n, 5n, 6n, 7n]);
      expect(await f.token.pioneerPoints(f.alice.address)).to.equal(AFERI(20_000));
      expect(await f.token.totalSupply()).to.equal(SEED + AFERI(80_000)); // 32.000 + 48.000: os 20.000 que sobraram nunca nascem
    });

    it("recusa pedaço pequeno demais, maior que o que resta, ou que deixe um resto que não dá outra rodada", async () => {
      const f = await loadFixture(closed);
      const [min, all] = [AFERI(20_000), AFERI(100_000)]; // 20 % da faixa
      for (const bad of [0n, min - 1n, all - min + 1n, all - 1n, all + 1n, ethers.MaxUint256]) {
        await expect(open(f, bad), String(bad)).to.be.revertedWithCustomError(f.sale, "InvalidOffer").withArgs(bad, min, all);
      }
      await open(f, all - min); // deixa exatamente o mínimo
      await sellAndConfirm(f, AFERI(16_000));
      await time.increase(120n * DAY);
      await expect(open(f, min / 2n)).to.be.revertedWithCustomError(f.sale, "InvalidOffer").withArgs(min / 2n, min, min);
      await open(f, min);
      expect(await f.sale.remaining()).to.equal(min);
    });

    it("rodada que falhou devolve a quantidade à faixa, e a nova tentativa pode ser menor", async () => {
      const f = await loadFixture(programFixture); // abriu com a faixa inteira
      await f.sale.connect(f.alice).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.manager).closeRound();
      expect([await f.sale.stateOf(0n), await f.sale.currentTier(), await f.sale.tierLeft()]).to.deep.equal([Round.Failed, 0n, AFERI(100_000)]);
      await time.increase(120n * DAY);
      await open(f, AFERI(30_000));
      await sellAndConfirm(f, AFERI(6_000));
      expect([await f.sale.stateOf(1n), await f.sale.currentTier(), await f.sale.tierLeft()]).to.deep.equal([Round.Succeeded, 0n, AFERI(70_000)]);
    });

    it("abrir outra rodada da mesma faixa também fixa o resultado da anterior", async () => {
      const f = await loadFixture(closed);
      await open(f, AFERI(50_000));
      await sellAndConfirm(f, AFERI(10_000));
      await time.increase(120n * DAY);
      await open(f, AFERI(50_000)); // ninguém entregou nada da primeira ainda
      await f.sale.connect(f.bob).cancel(1n);
      await f.sale.connect(f.carol).cancel(2n);
      expect((await f.sale.opening(0n)).sold).to.be.lessThan(await f.sale.targetOf(0n));
      expect(await f.sale.stateOf(0n)).to.equal(Round.Succeeded);
      await sellAndConfirm(f, AFERI(10_000));
      expect([await f.sale.currentTier(), await f.sale.tierLeft()]).to.deep.equal([1n, TIERS[1].tokens]); // 50.000 + 50.000
    });

    it("acabada a tabela, não resta nada a oferecer", async () => {
      const f = await deployProgram({ rules: NO_FEE, tiers: [TIERS[0]], open: false });
      await open(f, AFERI(80_000));
      await sellAndConfirm(f, AFERI(16_000));
      await time.increase(120n * DAY);
      await open(f, AFERI(20_000));
      await sellAndConfirm(f, AFERI(4_000));
      await time.increase(120n * DAY);
      expect([await f.sale.currentTier(), await f.sale.tierLeft()]).to.deep.equal([1n, 0n]);
      await expect(open(f, 0n)).to.be.revertedWithCustomError(f.sale, "SaleFinished");
    });
  });

  describe("compra", () => {
    it("custa o VPT mais o ágio da rodada, e o dinheiro fica retido no contrato", async () => {
      const f = await loadFixture(programFixture);
      expect(await f.sale.quote(AFERI(1_000))).to.deep.equal([USDT(1_050), USDT(1_000)]);
      await expect(f.sale.connect(f.alice).buy(AFERI(1_000), USDT(1_050) - 1n)).to.be.revertedWithCustomError(f.sale, "SlippageExceeded").withArgs(USDT(1_050), USDT(1_050) - 1n);
      const tx = f.sale.connect(f.alice).buy(AFERI(1_000), USDT(1_050));
      await expect(tx).to.changeTokenBalances(f.usdt, [f.alice, f.sale, f.vault, f.treasury], [-USDT(1_050), USDT(1_050), 0, 0]);
      await expect(tx).to.emit(f.sale, "Purchased").withArgs(0n, f.alice.address, 0n, AFERI(1_000), USDT(1_050));
      expect(await f.sale.escrowed()).to.equal(USDT(1_050));
      expect(await f.token.balanceOf(f.alice.address)).to.equal(0);
      expect(await f.vault.sharePrice()).to.equal(USDT(1));
      const p = await f.sale.purchase(0n);
      expect([p.buyer, p.opening, p.status, p.tokens, p.paid]).to.deep.equal([f.alice.address, 0n, Status.Pending, AFERI(1_000), USDT(1_050)]);
      expect(await f.sale.purchasesOf(f.alice.address)).to.deep.equal([0n]);
      expect((await f.sale.opening(0n)).sold).to.equal(AFERI(1_000));
    });

    it("o preço é um só do começo ao fim da rodada, mesmo que o cofre renda no meio", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      await f.earn(USDT(20)); // o cofre só tem a semente: +2 %
      expect(await f.vault.sharePrice()).to.be.closeTo(USDT("1.02"), USDT("0.0001"));
      await f.sale.connect(f.bob).buy(AFERI(1_000), APPROVALS);
      expect((await f.sale.purchase(1n)).paid).to.equal((await f.sale.purchase(0n)).paid);
      expect((await f.sale.quote(AFERI(1_000)))[0]).to.equal(USDT(1_050));
    });

    it("se o cofre passar a valer mais que o preço da rodada, não aceita compra nova", async () => {
      const f = await loadFixture(programFixture);
      await f.earn(USDT(60)); // VPT 1,06 com preço fixado em 1,05
      await expect(f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS)).to.be.revertedWithCustomError(f.sale, "PriceOutdated");
    });

    it("o custo arredonda para cima, nunca a favor de quem compra", async () => {
      const f = await deployProgram({ sale: { minPurchase: 1n } });
      expect((await f.sale.quote(1n))[0]).to.equal(2n); // 1,05 wei
      expect((await f.sale.quote(3n))[0]).to.equal(4n); // 3,15 wei
    });

    it("exige cadastro, mínimo, limite por carteira e tokens disponíveis", async () => {
      const f = await loadFixture(programFixture);
      await expect(f.sale.connect(f.outsider).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "NotVerified").withArgs(f.outsider.address);
      await expect(f.sale.connect(f.alice).buy(AFERI(10) - 1n, APPROVALS)).to.be.revertedWithCustomError(f.sale, "BelowMinimum");
      await expect(f.sale.connect(f.alice).buy(AFERI(20_000) + 1n, APPROVALS)).to.be.revertedWithCustomError(f.sale, "WalletLimitExceeded").withArgs(AFERI(20_000) + 1n, AFERI(20_000));
      await f.sale.connect(f.alice).buy(AFERI(15_000), APPROVALS);
      expect(await f.sale.walletRoom(f.alice.address)).to.equal(AFERI(5_000));
      await expect(f.sale.connect(f.alice).buy(AFERI(5_001), APPROVALS)).to.be.revertedWithCustomError(f.sale, "WalletLimitExceeded");
      for (const w of [f.bob, f.carol, f.dave, f.erin]) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.frank).buy(AFERI(4_995), APPROVALS);
      await expect(f.sale.connect(f.frank).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "NotEnoughTokens").withArgs(AFERI(10), AFERI(5));
      await f.sale.connect(f.frank).buy(AFERI(5), APPROVALS); // o último pedaço pode ser menor que o mínimo
      expect(await f.sale.remaining()).to.equal(0);
      await expect(f.sale.connect(f.frank).buy(0n, APPROVALS)).to.be.revertedWithCustomError(f.sale, "ZeroAmount");
    });

    it("pausa só para compras novas: desistir e liquidar continuam funcionando", async () => {
      const f = await loadFixture(quickFixture);
      await f.sale.connect(f.alice).buy(AFERI(100), APPROVALS);
      await f.sale.connect(f.bob).buy(AFERI(100), APPROVALS);
      await expect(f.sale.connect(f.alice).pause()).to.be.revertedWithCustomError(f.sale, "AccessControlUnauthorizedAccount");
      await f.sale.connect(f.pauser).pause();
      await expect(f.sale.connect(f.carol).buy(AFERI(100), APPROVALS)).to.be.revertedWithCustomError(f.sale, "EnforcedPause");
      await expect(f.sale.connect(f.alice).unpause()).to.be.revertedWithCustomError(f.sale, "AccessControlUnauthorizedAccount");
      await f.sale.connect(f.alice).cancel(0n);
      await time.increase(WINDOW + 1n);
      await f.sale.settle(1n);
      await f.sale.connect(f.pauser).unpause();
      await f.sale.connect(f.carol).buy(AFERI(100), APPROVALS);
    });
  });

  describe("desistência", () => {
    it("dentro do prazo devolve 100 % e libera os tokens; a carteira não compra de novo na mesma rodada", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      await expect(f.sale.connect(f.bob).cancel(0n)).to.be.revertedWithCustomError(f.sale, "NotYourPurchase");
      await time.increase(WINDOW - 2n);
      const tx = f.sale.connect(f.alice).cancel(0n);
      await expect(tx).to.changeTokenBalances(f.usdt, [f.sale, f.alice], [-USDT(1_050), USDT(1_050)]);
      await expect(tx).to.emit(f.sale, "PurchaseRefunded").withArgs(0n, f.alice.address, USDT(1_050), Status.Cancelled);
      expect(await f.sale.escrowed()).to.equal(0);
      expect(await f.sale.remaining()).to.equal(TIERS[0].tokens);
      expect((await f.sale.purchase(0n)).status).to.equal(Status.Cancelled);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.be.revertedWithCustomError(f.sale, "NotPending");
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "NotPending");
      await expect(f.sale.connect(f.alice).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "CancelledThisRound");
      expect(await f.sale.walletRoom(f.alice.address)).to.equal(0);
    });

    it("depois do prazo a compra fica firme; se ninguém entregar em 30 dias depois do fim da rodada, o dinheiro volta", async () => {
      const f = await loadFixture(programFixture);
      await sell80(f);
      await time.increase(WINDOW + 1n);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.be.revertedWithCustomError(f.sale, "CancelWindowClosed");
      await f.sale.connect(f.manager).closeRound();
      await time.increase(WINDOW + 30n * DAY - 2n);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.be.revertedWithCustomError(f.sale, "CancelWindowClosed");
      await time.increase(3n);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.changeTokenBalance(f.usdt, f.alice, USDT(21_000));
    });

    it("a mesma proteção vale se ninguém nem fechar a rodada", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      const { openedAt } = await f.sale.opening(0n);
      await time.increaseTo(openedAt + 180n * DAY + WINDOW + 30n * DAY);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.changeTokenBalance(f.usdt, f.alice, USDT(1_050));
    });
  });

  describe("meta mínima: ou a rodada vale para todos, ou todos recebem tudo de volta", () => {
    it("nada é entregue enquanto a rodada está aberta, mesmo com a meta atingida", async () => {
      const f = await loadFixture(programFixture);
      await sell80(f);
      await time.increase(WINDOW + 1n);
      expect(await f.sale.stateOf(0n)).to.equal(Round.Open);
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([]);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "RoundNotConfirmed");
    });

    it("com a meta atingida, espera o último prazo de desistência e então qualquer um entrega", async () => {
      const f = await loadFixture(programFixture);
      await sell80(f);
      await expect(f.sale.connect(f.manager).closeRound()).to.emit(f.sale, "RoundClosed").withArgs(0n, AFERI(80_000), true);
      expect(await f.sale.stateOf(0n)).to.equal(Round.Confirming);
      const { closedAt } = await f.sale.opening(0n);
      await time.setNextBlockTimestamp(closedAt + WINDOW);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "RoundNotConfirmed");
      expect(await f.sale.currentTier()).to.equal(0);
      await time.increase(1n);
      expect(await f.sale.stateOf(0n)).to.equal(Round.Succeeded);
      expect(await f.sale.currentTier()).to.equal(1);
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([0n, 1n, 2n, 3n]);
      await f.sale.connect(f.outsider).settleMany([0n, 1n, 2n, 3n]);
      for (const w of [f.alice, f.bob, f.carol, f.dave]) expect(await f.token.balanceOf(w.address)).to.equal(AFERI(20_000));
      expect(await f.token.totalSupply()).to.equal(AFERI(81_000)); // os 20.000 que sobraram nunca nascem
      expect(await f.sale.escrowed()).to.equal(0);
    });

    it("sem a meta, qualquer um aciona a devolução de 100 % a cada comprador, na hora do fechamento", async () => {
      const f = await loadFixture(programFixture);
      for (const w of [f.alice, f.bob, f.carol]) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.dave).buy(AFERI(6_670) - 1n, APPROVALS); // falta 1 wei de token para a meta
      await f.sale.connect(f.manager).closeRound();
      expect(await f.sale.stateOf(0n)).to.equal(Round.Failed);
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([0n, 1n, 2n, 3n]);
      const tx = f.sale.connect(f.outsider).settleMany([0n, 1n, 2n]);
      await expect(tx).to.changeTokenBalances(f.usdt, [f.alice, f.bob, f.carol, f.vault, f.treasury], [USDT(21_000), USDT(21_000), USDT(21_000), 0, 0]);
      await expect(tx).to.emit(f.sale, "PurchaseRefunded").withArgs(0n, f.alice.address, USDT(21_000), Status.Refunded);
      expect((await f.sale.purchase(0n)).status).to.equal(Status.Refunded);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "NotPending");
      expect(await f.token.totalSupply()).to.equal(SEED);
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([3n]);
    });

    it("rodada vencida está encerrada mesmo que ninguém a feche: sem a meta, o dinheiro já pode voltar", async () => {
      const f = await loadFixture(programFixture);
      for (const w of [f.alice, f.bob]) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS);
      const { openedAt } = await f.sale.opening(0n);
      await time.increaseTo(openedAt + 180n * DAY);
      expect(await f.sale.stateOf(0n)).to.equal(Round.Open); // no último segundo ainda vende
      await time.increase(1n);
      expect([await f.sale.stateOf(0n), await f.sale.isOpen()]).to.deep.equal([Round.Failed, false]);
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([0n, 1n]);
      await expect(f.sale.connect(f.outsider).settleMany([0n, 1n])).to.changeTokenBalances(f.usdt, [f.alice, f.bob], [USDT(21_000), USDT(21_000)]);
      expect(await f.sale.currentTier()).to.equal(0);
    });

    it("rodada vencida com a meta também entrega sem depender de alguém fechar, e a próxima só abre depois do fechamento", async () => {
      const f = await loadFixture(programFixture);
      await sell80(f);
      const { openedAt } = await f.sale.opening(0n);
      await time.increaseTo(openedAt + 180n * DAY + WINDOW);
      expect(await f.sale.stateOf(0n)).to.equal(Round.Confirming);
      await time.increase(1n);
      expect([await f.sale.stateOf(0n), await f.sale.currentTier()]).to.deep.equal([Round.Succeeded, 1n]);
      await f.sale.connect(f.outsider).settleMany([0n, 1n, 2n, 3n]);
      expect(await f.token.balanceOf(f.dave.address)).to.equal(AFERI(20_000));
      await expect(f.openAll()).to.be.revertedWithCustomError(f.sale, "RoundAlreadyOpen");
      await f.sale.connect(f.outsider).closeRound();
      expect((await f.sale.opening(0n)).closedAt).to.equal(openedAt + 180n * DAY);
    });

    it("a meta exata já basta", async () => {
      const f = await loadFixture(programFixture);
      for (const w of [f.alice, f.bob, f.carol]) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.dave).buy(AFERI(6_670), APPROVALS);
      await f.sale.connect(f.manager).closeRound();
      expect(await f.sale.stateOf(0n)).to.equal(Round.Confirming);
    });

    it("se quem comprou por último desistir e a meta deixar de existir, todos recebem de volta", async () => {
      const f = await loadFixture(programFixture);
      await sell80(f);
      await f.sale.connect(f.manager).closeRound();
      await f.sale.connect(f.dave).cancel(3n);
      expect(await f.sale.stateOf(0n)).to.equal(Round.Failed);
      await expect(f.sale.settle(0n)).to.changeTokenBalance(f.usdt, f.alice, USDT(21_000));
    });

    it("rodada que falhou pode ser tentada de novo depois do intervalo, pelo valor do cofre naquele dia", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.manager).closeRound();
      expect(await f.sale.currentTier()).to.equal(0);
      await expect(f.openAll()).to.be.revertedWithCustomError(f.sale, "RoundTooSoon");
      await f.earn(USDT(100)); // semente de 1.000: VPT 1,10
      await time.increase(120n * DAY);
      await expect(f.openAll()).to.emit(f.sale, "RoundOpened");
      const o = await f.sale.opening(1n);
      expect([o.tier, o.sold]).to.deep.equal([0n, 0n]);
      expect(o.price).to.be.closeTo(USDT("1.155"), USDT("0.001"));
      // a devolução antiga continua à disposição, sem se misturar com as compras novas
      await f.sale.connect(f.alice).buy(AFERI(20_000), APPROVALS);
      await expect(f.sale.settle(0n)).to.changeTokenBalance(f.usdt, f.alice, USDT(21_000));
      expect((await f.sale.opening(1n)).sold).to.equal(AFERI(20_000));
      for (const w of [f.bob, f.carol, f.dave]) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.manager).closeRound();
      await time.increase(WINDOW + 1n);
      await f.sale.settleMany([1n, 2n, 3n, 4n]);
      expect(await f.token.pioneerPoints(f.alice.address)).to.equal(AFERI(20_000)); // continua sendo a faixa dos pioneiros
      expect(await f.sale.currentTier()).to.equal(1);
    });

    it("depois da primeira entrega a rodada vale para todos, mesmo que alguém recupere o dinheiro mais tarde", async () => {
      const f = await loadFixture(confirmedFixture);
      await f.sale.settle(0n);
      await time.increase(30n * DAY);
      await f.sale.connect(f.bob).cancel(1n); // ninguém entregou a compra dele em 30 dias
      await f.sale.connect(f.carol).cancel(2n);
      expect((await f.sale.opening(0n)).sold).to.be.lessThan(TARGET);
      expect(await f.sale.stateOf(0n)).to.equal(Round.Succeeded);
      await f.sale.settle(3n);
      expect(await f.token.balanceOf(f.dave.address)).to.equal(AFERI(20_000));
      expect(await f.sale.currentTier()).to.equal(1);
    });

    it("abrir a rodada seguinte também fixa o resultado da anterior", async () => {
      const f = await deployProgram({ tiers: [TIERS[0], { ...TIERS[1], minSharePrice: USDT(1) }] });
      await sell80(f);
      await f.sale.connect(f.manager).closeRound();
      await time.increase(120n * DAY + 1n);
      await f.openAll(); // ninguém entregou nada da primeira ainda
      await f.sale.connect(f.bob).cancel(1n);
      await f.sale.connect(f.carol).cancel(2n);
      expect(await f.sale.stateOf(0n)).to.equal(Round.Succeeded);
      expect(await f.sale.currentTier()).to.equal(1);
      await f.sale.settle(0n);
      expect(await f.token.balanceOf(f.alice.address)).to.equal(AFERI(20_000));
    });
  });

  describe("entrega", () => {
    it("tokens ao comprador, VPT ao cofre, ágio à Aferi", async () => {
      const f = await loadFixture(confirmedFixture);
      const tx = f.sale.connect(f.outsider).settle(0n);
      await expect(tx).to.changeTokenBalances(f.usdt, [f.sale, f.vault, f.treasury, f.alice], [-USDT(21_000), USDT(20_000), USDT(1_000), 0]);
      await expect(tx).to.emit(f.sale, "PurchaseSettled").withArgs(0n, f.alice.address, AFERI(20_000), USDT(20_000), USDT(1_000), 0n);
      expect(await f.token.balanceOf(f.alice.address)).to.equal(AFERI(20_000));
      expect(await f.token.pioneerPoints(f.alice.address)).to.equal(AFERI(20_000));
      expect(await f.vault.sharePrice()).to.equal(USDT(1));
      expect(await f.sale.escrowed()).to.equal(USDT(63_000));
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "NotPending");
    });

    it("a energia recebida durante a rodada fica com quem já estava: ela sai do ágio da Aferi", async () => {
      const f = await loadFixture(programFixture);
      await sell80(f);
      await f.earn(USDT(20)); // VPT 1,00 → 1,02
      await f.sale.connect(f.manager).closeRound();
      await time.increase(WINDOW + 1n);
      const before = await f.vault.sharePrice();
      const cost = await f.vault.costOf(AFERI(20_000));
      expect(cost).to.be.greaterThan(USDT(20_390));
      await expect(f.sale.settle(0n)).to.changeTokenBalances(f.usdt, [f.vault, f.treasury, f.alice], [cost, USDT(21_000) - cost, 0]);
      expect(await f.vault.sharePrice()).to.be.at.least(before);
    });

    it("se o VPT caiu, o comprador paga o preço menor e recebe a diferença de volta", async () => {
      const f = await loadFixture(programFixture);
      const p = await f.earn(USDT(100));
      await f.sale.connect(f.manager).closeRound(); // falha sem compradores; reabre com o VPT em 1,10
      await time.increase(120n * DAY);
      await f.openAll();
      await sell80(f);
      const { paid } = await f.sale.purchase(0n);
      // o que a usina valia (1 USDT) vai a zero: queda de 0,09 %
      await f.vault.connect(f.auditor).setAppraisal(p.address, 0n, REPORT);
      await f.sale.connect(f.manager).closeRound();
      await time.increase(WINDOW + 1n);
      const cost = await f.vault.costOf(AFERI(20_000));
      const unit = mulDivUp(await f.vault.costOf(AFERI(1)), 10_500n, 10_000n);
      const due = mulDivUp(AFERI(20_000), unit, WAD);
      expect(due).to.be.lessThan(paid);
      await expect(f.sale.settle(0n)).to.changeTokenBalances(f.usdt, [f.vault, f.treasury, f.alice], [cost, due - cost, paid - due]);
    });

    it("com o VPT igual ao da abertura não sobra troco de arredondamento", async () => {
      const f = await deployProgram({ rules: NO_FEE, sale: { ...QUICK_DELIVERY, minPurchase: 1n }, open: false });
      await f.earn(USDT("0.333333333333333333")); // VPT com dízima
      await f.openAll();
      await f.sale.connect(f.alice).buy(AFERI("1234.567890123456789"), APPROVALS);
      const { paid } = await f.sale.purchase(0n);
      await time.increase(WINDOW + 1n);
      const tx = await f.sale.settle(0n);
      const event = (await tx.wait())!.logs.map((l) => f.sale.interface.parseLog(l)).find((e) => e?.name === "PurchaseSettled")!;
      expect(event.args.refunded).to.equal(0n);
      expect(event.args.toVault + event.args.premium).to.equal(paid);
    });

    it("se o VPT passar do preço da rodada, entrega os tokens que o dinheiro compra, sem ágio e sem diluir ninguém", async () => {
      const f = await loadFixture(programFixture);
      await sell80(f);
      await f.earn(USDT(200)); // VPT 1,20 com preço de 1,05
      await f.sale.connect(f.manager).closeRound();
      await time.increase(WINDOW + 1n);
      const before = await f.vault.sharePrice();
      await expect(f.sale.settle(0n)).to.changeTokenBalances(f.usdt, [f.vault, f.treasury, f.alice], [USDT(21_000), 0, 0]);
      const got = await f.token.balanceOf(f.alice.address);
      expect(got).to.be.closeTo((USDT(21_000) * WAD) / before, 10n ** 14n).and.to.be.lessThan(AFERI(20_000));
      expect(await f.token.pioneerPoints(f.alice.address)).to.equal(got);
      expect((await f.sale.purchase(0n)).tokens).to.equal(got);
      expect(await f.vault.sharePrice()).to.be.at.least(before);
      expect((await f.sale.opening(0n)).sold).to.equal(AFERI(60_000) + got);
    });

    it("só a primeira faixa dá pontos de pioneiro", async () => {
      const f = await deployProgram({ tiers: [TIERS[0], { ...TIERS[1], minSharePrice: USDT(1) }], sale: QUICK_DELIVERY });
      await f.buyAndSettle(f.alice, AFERI(20_000));
      await f.sale.connect(f.manager).closeRound();
      await time.increase(120n * DAY);
      await f.openAll();
      await f.buyAndSettle(f.bob, AFERI(1_000));
      expect(await f.token.balanceOf(f.bob.address)).to.equal(AFERI(1_000));
      expect(await f.token.pioneerPoints(f.bob.address)).to.equal(0);
      expect(await f.token.totalPioneerPoints()).to.equal(AFERI(20_000));
    });

    it("cadastro vencido no meio do caminho não prende o dinheiro", async () => {
      const f = await loadFixture(confirmedFixture);
      await f.registry.connect(f.compliance).removeInvestor(f.alice.address);
      await f.sale.settle(0n);
      expect(await f.token.balanceOf(f.alice.address)).to.equal(AFERI(20_000));
    });
  });

  describe("entrega durante a rodada (só na rede de teste)", () => {
    it("começa quando a meta é atingida, e cada compra espera o próprio prazo de desistência", async () => {
      const f = await deployProgram({ sale: { deliverOnTarget: true } });
      for (const w of [f.alice, f.bob, f.carol]) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS);
      await time.increase(WINDOW + 1n);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "RoundNotConfirmed");
      await f.sale.connect(f.dave).buy(AFERI(20_000), APPROVALS);
      await expect(f.sale.settle(3n)).to.be.revertedWithCustomError(f.sale, "StillCancellable");
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([0n, 1n, 2n]);
      expect(await f.sale.settleable(1n, 1n)).to.deep.equal([1n]);
      await f.sale.settle(1n);
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([0n, 2n]);
      // daí em diante a rodada vale, mesmo que uma desistência a deixe abaixo da meta
      await f.sale.connect(f.dave).cancel(3n);
      await f.sale.settle(0n);
      expect(await f.sale.isOpen()).to.equal(true);
      expect(await f.sale.currentTier()).to.equal(0);
      await f.sale.connect(f.manager).closeRound();
      await f.sale.settle(2n);
      expect(await f.sale.currentTier()).to.equal(1);
    });

    it("sem a meta, fechar devolve tudo do mesmo jeito", async () => {
      const f = await deployProgram({ sale: { deliverOnTarget: true } });
      await f.sale.connect(f.alice).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.manager).closeRound();
      await expect(f.sale.settle(0n)).to.changeTokenBalance(f.usdt, f.alice, USDT(21_000));
    });
  });

  describe("dinheiro retido", () => {
    it("nem o administrador toca o que está em custódia; envio por engano volta", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      const u = await f.usdt.getAddress();
      await expect(f.sale.connect(f.admin).rescueTokens(u, f.admin.address, 1n)).to.be.revertedWithCustomError(f.sale, "InsufficientSurplus").withArgs(1n, 0n);
      await f.usdt.connect(f.donor).transfer(f.saleAddress, USDT(7));
      await expect(f.sale.connect(f.donor).rescueTokens(u, f.donor.address, 1n)).to.be.revertedWithCustomError(f.sale, "AccessControlUnauthorizedAccount");
      await expect(f.sale.connect(f.admin).rescueTokens(u, ethers.ZeroAddress, 1n)).to.be.revertedWithCustomError(f.sale, "ZeroAddress");
      await expect(f.sale.connect(f.admin).rescueTokens(u, f.donor.address, 0n)).to.be.revertedWithCustomError(f.sale, "ZeroAmount");
      await expect(f.sale.connect(f.admin).rescueTokens(u, f.donor.address, USDT(7))).to.changeTokenBalance(f.usdt, f.donor, USDT(7));
    });

    it("só a venda ligada ao token abre rodada", async () => {
      const f = await loadFixture(programFixture);
      const other = await ethers.deployContract("AferiSale", [
        { token: await f.token.getAddress(), vault: f.vaultAddress, usdt: await f.usdt.getAddress(), registry: await f.registry.getAddress(), treasury: f.treasury.address, admin: f.admin.address, ...SALE_RULES },
        TIERS,
      ]);
      await other.connect(f.admin).grantRole(ethers.id("MANAGER_ROLE"), f.manager.address);
      await expect(other.connect(f.manager).openRound(TIERS[0].tokens)).to.be.revertedWithCustomError(f.sale, "NotTheProgramSale");
    });
  });

  describe("poderes do emissor do USDT", () => {
    async function issuerFixture() {
      const usdt = await ethers.deployContract("BlockableERC20");
      const f = await deployProgram({ usdt: usdt as unknown as MockUSDT });
      return { ...f, issuer: usdt };
    }
    const fill = async (f: Awaited<ReturnType<typeof issuerFixture>>, buyers: HardhatEthersSigner[]) => {
      for (const w of buyers) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS);
      await f.sale.connect(f.manager).closeRound();
      await time.increase(WINDOW + 1n);
    };

    it("se ele bloquear a tesouraria da Aferi, a entrega continua e o ágio espera um endereço novo", async () => {
      const f = await loadFixture(issuerFixture);
      await fill(f, [f.alice, f.bob, f.carol, f.dave]);
      await f.issuer.setBlocked(f.treasury.address, true);
      await f.sale.settle(0n);
      expect(await f.token.balanceOf(f.alice.address)).to.equal(AFERI(20_000));
      expect(await f.sale.premiumOwed()).to.equal(USDT(1_000));
      const u = await f.usdt.getAddress();
      await expect(f.sale.connect(f.admin).rescueTokens(u, f.donor.address, 1n)).to.be.revertedWithCustomError(f.sale, "InsufficientSurplus").withArgs(1n, 0n);
      await expect(f.sale.connect(f.manager).withdrawPremium(f.donor.address)).to.be.revertedWithCustomError(f.sale, "AccessControlUnauthorizedAccount");
      await expect(f.sale.connect(f.admin).withdrawPremium(ethers.ZeroAddress)).to.be.revertedWithCustomError(f.sale, "ZeroAddress");
      const tx = f.sale.connect(f.admin).withdrawPremium(f.donor.address);
      await expect(tx).to.changeTokenBalances(f.usdt, [f.sale, f.donor], [-USDT(1_000), USDT(1_000)]);
      await expect(tx).to.emit(f.sale, "PremiumWithdrawn").withArgs(f.donor.address, USDT(1_000));
      await expect(f.sale.connect(f.admin).withdrawPremium(f.donor.address)).to.be.revertedWithCustomError(f.sale, "ZeroAmount");
      await f.issuer.setBlocked(f.treasury.address, false);
      await expect(f.sale.settle(1n)).to.changeTokenBalance(f.usdt, f.treasury, USDT(1_000));
    });

    it("se ele bloquear o cofre, nada é entregue, e depois de 30 dias o comprador recupera tudo", async () => {
      const f = await loadFixture(issuerFixture);
      await fill(f, [f.alice, f.bob, f.carol, f.dave]);
      await f.issuer.setBlocked(f.vaultAddress, true);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.issuer, "AccountBlocked");
      await time.increase(30n * DAY);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.changeTokenBalance(f.usdt, f.alice, USDT(21_000));
    });

    it("se ele bloquear um comprador, os outros recebem normalmente", async () => {
      const f = await loadFixture(issuerFixture);
      await fill(f, [f.alice, f.bob]); // meta não atingida: devolução
      await f.issuer.setBlocked(f.alice.address, true);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.issuer, "AccountBlocked");
      await expect(f.sale.settle(1n)).to.changeTokenBalance(f.usdt, f.bob, USDT(21_000));
    });

    it("se ele passar a cobrar taxa por transferência, a compra é recusada", async () => {
      const f = await loadFixture(issuerFixture);
      await f.issuer.setFee(10);
      await expect(f.sale.connect(f.alice).buy(AFERI(100), APPROVALS)).to.be.revertedWithCustomError(f.sale, "TransferAmountMismatch");
    });
  });
});
