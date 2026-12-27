import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { DAY, USDT } from "../helpers";
import type { MockUSDT } from "../../typechain-types";
import { AFERI, APPROVALS, ROUNDS, SALE_RULES, SEED, WAD, deployProgram, mulDivUp, programFixture } from "./helpers";

const REPORT = ethers.id("relatorio");
const Status = { Pending: 0n, Settled: 1n, Cancelled: 2n } as const;

describe("AferiSale", () => {
  describe("tabela de rodadas", () => {
    it("é pública, fixa, e cada rodada custa mais que a anterior", async () => {
      const { sale } = await loadFixture(programFixture);
      expect(await sale.roundCount()).to.equal(3);
      for (let i = 0; i < ROUNDS.length; i++) {
        const r = await sale.round(i);
        expect([r.tokens, r.minSharePrice, r.premiumBps]).to.deep.equal([ROUNDS[i].tokens, ROUNDS[i].minSharePrice, ROUNDS[i].premiumBps]);
      }
    });

    it("recusa tabela em que quem chega depois paga menos, ágio acima de 30 % e rodada vazia", async () => {
      const f = await loadFixture(programFixture);
      const deploy = (rounds: typeof ROUNDS) => deployProgram({ rounds, seed: false });
      const [a, b] = ROUNDS;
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
        await expect(factory.deploy({ ...base, [key]: ethers.ZeroAddress }, ROUNDS)).to.be.revertedWithCustomError(f.sale, "ZeroAddress");
      }
      for (const bad of [{ minPurchase: 0n }, { maxWalletBps: 0n }, { maxWalletBps: 10_001n }, { maxRoundDuration: 0n }]) {
        await expect(factory.deploy({ ...base, ...bad }, ROUNDS)).to.be.revertedWithCustomError(f.sale, "InvalidRules");
      }
    });

    it("só abre com o cofre semeado, pelo gestor, e se tudo couber no teto de tokens", async () => {
      const f = await deployProgram({ seed: false });
      await expect(f.sale.connect(f.manager).openRound()).to.be.revertedWithCustomError(f.sale, "NotSeeded");
      await f.vault.connect(f.admin).seed(SEED);
      await expect(f.sale.connect(f.alice).openRound()).to.be.revertedWithCustomError(f.sale, "AccessControlUnauthorizedAccount");
      await expect(f.sale.connect(f.manager).openRound()).to.emit(f.sale, "RoundOpened").withArgs(0n, ROUNDS[0].tokens, 500n, (v: bigint) => v > 0n);
      await expect(f.sale.connect(f.manager).openRound()).to.be.revertedWithCustomError(f.sale, "RoundAlreadyOpen");
      // 170.000 das rodadas + 100.000 de desempenho + 1.000 de semente = 271.000
      const exact = await deployProgram({ maxSupply: AFERI(271_000) });
      expect(await exact.sale.isOpen()).to.equal(true);
      await expect(deployProgram({ maxSupply: AFERI(271_000) - 1n })).to.be.revertedWithCustomError(f.sale, "ScheduleExceedsCap");
    });

    it("a rodada seguinte exige intervalo e que o VPT já tenha subido com energia", async () => {
      const f = await loadFixture(programFixture);
      await f.buyAndSettle(f.alice, AFERI(20_000));
      await f.sale.connect(f.manager).closeRound();
      await expect(f.sale.connect(f.manager).openRound()).to.be.revertedWithCustomError(f.sale, "RoundTooSoon");
      await time.increase(120n * DAY);
      await expect(f.sale.connect(f.manager).openRound()).to.be.revertedWithCustomError(f.sale, "SharePriceTooLow");
      await f.earn(USDT(2_000));
      expect(await f.vault.sharePrice()).to.be.greaterThan(USDT("1.05"));
      await f.sale.connect(f.manager).openRound();
      expect(await f.sale.currentRound()).to.equal(1);
      expect(await f.sale.isPioneerRound()).to.equal(false);
    });

    it("fecha pelo gestor quando ele quiser, e por qualquer um se venceu ou se tudo foi entregue; a sobra é cancelada", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(20_000), APPROVALS);
      await expect(f.sale.connect(f.outsider).closeRound()).to.be.revertedWithCustomError(f.sale, "RoundStillRunning");
      await time.increase(180n * DAY + 1n);
      await expect(f.sale.connect(f.bob).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
      await expect(f.sale.connect(f.outsider).closeRound()).to.emit(f.sale, "RoundClosed").withArgs(0n, AFERI(20_000), AFERI(80_000));
      await expect(f.sale.connect(f.manager).closeRound()).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
      await expect(f.sale.connect(f.bob).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "RoundNotOpen");
      await f.sale.settle(0n); // a compra feita a tempo continua valendo
      expect(await f.token.balanceOf(f.alice.address)).to.equal(AFERI(20_000));
    });

    it("ninguém encerra a rodada de graça: comprar o resto, fechar e desistir não funciona", async () => {
      const f = await deployProgram({ sale: { maxWalletBps: 10_000n } });
      await f.sale.connect(f.alice).buy(ROUNDS[0].tokens, APPROVALS);
      expect(await f.sale.remaining()).to.equal(0);
      await expect(f.sale.connect(f.alice).closeRound()).to.be.revertedWithCustomError(f.sale, "RoundStillRunning");
      await f.sale.connect(f.alice).cancel(0n);
      expect(await f.sale.remaining()).to.equal(ROUNDS[0].tokens);
      await f.buyAndSettle(f.bob, ROUNDS[0].tokens);
      await f.sale.connect(f.outsider).closeRound();
    });

    it("acabou a última rodada, acabou a venda para sempre", async () => {
      const f = await deployProgram({ rounds: [ROUNDS[0]] });
      await f.sale.connect(f.manager).closeRound();
      await time.increase(1_000n * DAY);
      await expect(f.sale.connect(f.manager).openRound()).to.be.revertedWithCustomError(f.sale, "SaleFinished");
    });
  });

  describe("compra", () => {
    it("custa o VPT mais o ágio da rodada, e o dinheiro fica retido no contrato", async () => {
      const f = await loadFixture(programFixture);
      const [total, toVault] = await f.sale.quote(AFERI(1_000));
      expect([total, toVault]).to.deep.equal([USDT(1_050), USDT(1_000)]);
      await expect(f.sale.connect(f.alice).buy(AFERI(1_000), USDT(1_050) - 1n)).to.be.revertedWithCustomError(f.sale, "SlippageExceeded").withArgs(USDT(1_050), USDT(1_050) - 1n);
      const tx = f.sale.connect(f.alice).buy(AFERI(1_000), USDT(1_050));
      await expect(tx).to.changeTokenBalances(f.usdt, [f.alice, f.sale, f.vault, f.treasury], [-USDT(1_050), USDT(1_050), 0, 0]);
      await expect(tx).to.emit(f.sale, "Purchased").withArgs(0n, f.alice.address, 0n, AFERI(1_000), USDT(1_050));
      expect(await f.sale.escrowed()).to.equal(USDT(1_050));
      expect(await f.token.balanceOf(f.alice.address)).to.equal(0);
      expect(await f.vault.sharePrice()).to.equal(USDT(1));
      const p = await f.sale.purchase(0n);
      expect([p.buyer, p.round, p.status, p.tokens, p.paid]).to.deep.equal([f.alice.address, 0n, Status.Pending, AFERI(1_000), USDT(1_050)]);
      expect(await f.sale.purchasesOf(f.alice.address)).to.deep.equal([0n]);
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
    });

    it("não vende de graça se o cofre estiver zerado", async () => {
      const f = await deployProgram({ rules: { minCashBps: 0n, maxPlantBps: 10_000n, maxOfferingBps: 10_000n } });
      const fake = await ethers.deployContract("GreedyOffering", [await f.usdt.getAddress()]);
      const address = await fake.getAddress();
      await f.vault.connect(f.admin).approveOffering(address, await fake.endTime());
      await time.increase(2n * DAY + 1n);
      await fake.setCharge(USDT(1_000));
      await f.vault.connect(f.manager).invest(address, 1_000n);
      await f.vault.connect(f.auditor).setAppraisal(address, 0n, REPORT);
      expect(await f.vault.sharePrice()).to.equal(0);
      await expect(f.sale.connect(f.alice).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "ZeroAmount");
    });

    it("pausa só para compras novas: desistir e liquidar continuam funcionando", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(100), APPROVALS);
      await f.sale.connect(f.bob).buy(AFERI(100), APPROVALS);
      await expect(f.sale.connect(f.alice).pause()).to.be.revertedWithCustomError(f.sale, "AccessControlUnauthorizedAccount");
      await f.sale.connect(f.pauser).pause();
      await expect(f.sale.connect(f.carol).buy(AFERI(100), APPROVALS)).to.be.revertedWithCustomError(f.sale, "EnforcedPause");
      await f.sale.connect(f.alice).cancel(0n);
      await time.increase(5n * DAY + 1n);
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
      await time.increase(5n * DAY - 2n);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.changeTokenBalances(f.usdt, [f.sale, f.alice], [-USDT(1_050), USDT(1_050)]);
      expect(await f.sale.escrowed()).to.equal(0);
      expect(await f.sale.remaining()).to.equal(ROUNDS[0].tokens);
      expect((await f.sale.purchase(0n)).status).to.equal(Status.Cancelled);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.be.revertedWithCustomError(f.sale, "NotPending");
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "NotPending");
      await expect(f.sale.connect(f.alice).buy(AFERI(10), APPROVALS)).to.be.revertedWithCustomError(f.sale, "CancelledThisRound");
      expect(await f.sale.walletRoom(f.alice.address)).to.equal(0);
    });

    it("depois do prazo não dá mais, a não ser que ninguém liquide em 30 dias: aí o dinheiro volta", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      await time.increase(5n * DAY + 1n);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.be.revertedWithCustomError(f.sale, "CancelWindowClosed");
      await time.increase(30n * DAY);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.changeTokenBalance(f.usdt, f.alice, USDT(1_050));
    });
  });

  describe("liquidação", () => {
    it("só depois do prazo, por qualquer um: tokens ao comprador, VPT ao cofre, ágio à Aferi", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "StillCancellable");
      await time.increase(5n * DAY + 1n);
      const tx = f.sale.connect(f.outsider).settle(0n);
      await expect(tx).to.changeTokenBalances(f.usdt, [f.sale, f.vault, f.treasury, f.alice], [-USDT(1_050), USDT(1_000), USDT(50), 0]);
      await expect(tx).to.emit(f.sale, "PurchaseSettled").withArgs(0n, f.alice.address, AFERI(1_000), USDT(1_000), USDT(50), 0n);
      expect(await f.token.balanceOf(f.alice.address)).to.equal(AFERI(1_000));
      expect(await f.token.pioneerPoints(f.alice.address)).to.equal(AFERI(1_000));
      expect(await f.vault.sharePrice()).to.equal(USDT(1));
      expect(await f.sale.escrowed()).to.equal(0);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.sale, "NotPending");
    });

    it("liquida várias de uma vez", async () => {
      const f = await loadFixture(programFixture);
      for (const w of [f.alice, f.bob, f.carol]) await f.sale.connect(w).buy(AFERI(100), APPROVALS);
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([]);
      await time.increase(5n * DAY + 1n);
      await f.sale.settle(1n);
      expect(await f.sale.settleable(0n, 10n)).to.deep.equal([0n, 2n]);
      expect(await f.sale.settleable(1n, 10n)).to.deep.equal([2n]);
      expect(await f.sale.settleable(0n, 1n)).to.deep.equal([0n]);
      await f.sale.settleMany([0n, 2n]);
      expect(await f.token.balanceOf(f.carol.address)).to.equal(AFERI(100));
    });

    it("se o VPT subiu, quem comprou fica com o preço antigo e a diferença sai do ágio da Aferi, não do cofre", async () => {
      const f = await loadFixture(programFixture);
      await f.buyAndSettle(f.bob, AFERI(19_000));
      const p = await f.earn(USDT(1));
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      const paid = (await f.sale.purchase(1n)).paid;
      await p.plant.connect(f.distributor).distribute(USDT(1_000), ethers.ZeroHash); // +500 no cofre: VPT +2,5 %
      await time.increase(5n * DAY + 1n);
      const before = await f.vault.sharePrice();
      const cost = await f.vault.costOf(AFERI(1_000));
      expect(cost).to.be.greaterThan(USDT(1_024));
      await expect(f.sale.settle(1n)).to.changeTokenBalances(f.usdt, [f.vault, f.treasury, f.alice], [cost, paid - cost, 0]);
      expect(await f.vault.sharePrice()).to.be.at.least(before);
    });

    it("se o VPT caiu, o comprador paga o preço menor e recebe a diferença de volta", async () => {
      const f = await loadFixture(programFixture);
      await f.buyAndSettle(f.bob, AFERI(19_000));
      const p = await f.earn(USDT(1_000));
      await f.vault.collect(p.address);
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      const paid = (await f.sale.purchase(1n)).paid;
      await f.vault.connect(f.auditor).setAppraisal(p.address, 0n, REPORT);
      await time.increase(5n * DAY + 1n);
      const cost = await f.vault.costOf(AFERI(1_000));
      const due = mulDivUp(cost, 10_500n, 10_000n);
      expect(due).to.be.lessThan(paid);
      await expect(f.sale.settle(1n)).to.changeTokenBalances(f.usdt, [f.vault, f.treasury, f.alice], [cost, due - cost, paid - due]);
    });

    it("se o VPT subiu mais que o ágio, entrega menos tokens em vez de diluir quem já estava", async () => {
      const f = await loadFixture(programFixture);
      await f.buyAndSettle(f.bob, AFERI(19_000));
      const p = await f.earn(USDT(1));
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      const paid = (await f.sale.purchase(1n)).paid;
      await p.plant.connect(f.distributor).distribute(USDT(8_000), ethers.ZeroHash); // +4.000: VPT +20 %
      await time.increase(5n * DAY + 1n);
      const [before, remaining] = [await f.vault.sharePrice(), await f.sale.remaining()];
      await expect(f.sale.settle(1n)).to.changeTokenBalances(f.usdt, [f.vault, f.treasury, f.alice], [paid, 0, 0]);
      const got = await f.token.balanceOf(f.alice.address);
      expect(got).to.equal((paid * WAD) / before).and.to.be.lessThan(AFERI(1_000));
      expect(await f.token.pioneerPoints(f.alice.address)).to.equal(got);
      expect(await f.vault.sharePrice()).to.be.at.least(before);
      expect(await f.sale.remaining()).to.equal(remaining + AFERI(1_000) - got);
    });

    it("só a primeira rodada dá pontos de pioneiro", async () => {
      const f = await loadFixture(programFixture);
      await f.buyAndSettle(f.alice, AFERI(20_000));
      await f.sale.connect(f.manager).closeRound();
      await f.earn(USDT(3_000));
      await time.increase(120n * DAY);
      await f.sale.connect(f.manager).openRound();
      await f.buyAndSettle(f.bob, AFERI(1_000));
      expect(await f.token.balanceOf(f.bob.address)).to.equal(AFERI(1_000));
      expect(await f.token.pioneerPoints(f.bob.address)).to.equal(0);
      expect(await f.token.totalPioneerPoints()).to.equal(AFERI(20_000));
    });

    it("cadastro vencido no meio do caminho não prende o dinheiro", async () => {
      const f = await loadFixture(programFixture);
      await f.sale.connect(f.alice).buy(AFERI(1_000), APPROVALS);
      await f.registry.connect(f.compliance).removeInvestor(f.alice.address);
      await time.increase(5n * DAY + 1n);
      await f.sale.settle(0n);
      expect(await f.token.balanceOf(f.alice.address)).to.equal(AFERI(1_000));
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
        ROUNDS,
      ]);
      await other.connect(f.admin).grantRole(ethers.id("MANAGER_ROLE"), f.manager.address);
      await expect(other.connect(f.manager).openRound()).to.be.revertedWithCustomError(f.sale, "NotTheProgramSale");
    });
  });

  describe("poderes do emissor do USDT", () => {
    async function issuerFixture() {
      const usdt = await ethers.deployContract("BlockableERC20");
      return { ...(await deployProgram({ usdt: usdt as unknown as MockUSDT })), issuer: usdt };
    }

    it("se ele bloquear a tesouraria da Aferi, a liquidação para, mas o comprador recupera tudo", async () => {
      const f = await loadFixture(issuerFixture);
      await f.sale.connect(f.alice).buy(AFERI(100), APPROVALS);
      await f.issuer.setBlocked(f.treasury.address, true);
      await time.increase(5n * DAY + 1n);
      await expect(f.sale.settle(0n)).to.be.revertedWithCustomError(f.issuer, "AccountBlocked");
      await time.increase(30n * DAY);
      await expect(f.sale.connect(f.alice).cancel(0n)).to.changeTokenBalance(f.usdt, f.alice, USDT(105));
    });

    it("se ele passar a cobrar taxa por transferência, a compra é recusada", async () => {
      const f = await loadFixture(issuerFixture);
      await f.issuer.setFee(10);
      await expect(f.sale.connect(f.alice).buy(AFERI(100), APPROVALS)).to.be.revertedWithCustomError(f.sale, "TransferAmountMismatch");
    });
  });
});
