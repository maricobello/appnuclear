import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { DAY, ROLES, USDT, now } from "../helpers";
import type { MockUSDT } from "../../typechain-types";
import {
  AFERI, BPS, NO_FEE, SEED, SEED_HOLDER, VAULT_RULES, WAD, YEAR, deployPlant, deployProgram, deployVault, vaultFixture, type VaultRules,
} from "./helpers";

const REPORT = ethers.id("relatorio-de-auditoria.pdf");
const OPINION = ethers.id("parecer-juridico.pdf");
const ONE = USDT(1);
const boxes = async (f: { vault: { capital(): Promise<bigint>; energy(): Promise<bigint> } }) => [await f.vault.capital(), await f.vault.energy()];

/** Cofre com 25.000 USDT em uma usina já entregue (250 cotas de 100 USDT). */
async function investedFixture() {
  const f = await vaultFixture();
  const plant = await deployPlant(f, { symbol: "UFVA" });
  await f.approveAndInvest(plant, 250n);
  await f.usdt.connect(f.bob).approve(plant.address, ethers.MaxUint256);
  await plant.offering.connect(f.bob).commit(750n);
  await f.finishOffering(plant);
  const distribute = async (amount: bigint) => {
    await plant.plant.connect(f.distributor).distribute(amount, ethers.encodeBytes32String("2027-01"));
  };
  return { ...f, plant, distribute };
}

/**
 * 100.000 AFERI; 75.000 USDT de capital, 25.000 numa usina que ainda não amortiza e 20.000 de energia
 * já recolhida, com o resgate aberto.
 */
async function deployEnergy(rules: Partial<VaultRules>) {
  const f = await deployVault(rules);
  await f.buy(f.alice, AFERI(99_000));
  const plant = await deployPlant(f, { symbol: "UFVE" });
  await f.approveAndInvest(plant, 250n, plant.endTime + VAULT_RULES.maxConstruction);
  await f.usdt.connect(f.bob).approve(plant.address, ethers.MaxUint256);
  await plant.offering.connect(f.bob).commit(750n);
  await f.finishOffering(plant);
  await plant.plant.connect(f.distributor).distribute(USDT(80_000), ethers.encodeBytes32String("2027-01"));
  await f.vault.collect(plant.address);
  await f.vault.connect(f.admin).openRedemptions(OPINION);
  return { ...f, plant };
}
/** Sem taxa do fundador: VPT de exatamente 1,20, para as contas ficarem redondas. */
const energyFixture = () => deployEnergy(NO_FEE);
/** Com a taxa de verdade, já devida sobre os 20.000. */
const energyFeeFixture = () => deployEnergy({});

describe("AferiVault", () => {
  describe("semente e valor por token (VPT)", () => {
    it("antes da semente o VPT é o preço inicial", async () => {
      const f = await deployVault({}, { seed: false });
      expect(await f.vault.sharePrice()).to.equal(ONE);
      expect(await f.vault.costOf(AFERI(10))).to.equal(USDT(10));
      expect(await f.vault.totalAssets()).to.equal(0);
    });

    it("a semente é paga pela Aferi, uma vez só, e fica num endereço sem dono", async () => {
      const f = await deployVault({}, { seed: false });
      await expect(f.vault.connect(f.alice).seed(SEED)).to.be.revertedWithCustomError(f.vault, "AccessControlUnauthorizedAccount");
      await expect(f.vault.connect(f.admin).seed(AFERI(99))).to.be.revertedWithCustomError(f.vault, "SeedTooSmall");
      await expect(f.vault.connect(f.admin).seed(SEED)).to.changeTokenBalances(f.usdt, [f.admin, f.vault], [-USDT(1_000), USDT(1_000)]);
      expect(await f.token.balanceOf(SEED_HOLDER)).to.equal(SEED);
      expect(await f.vault.cash()).to.equal(USDT(1_000));
      expect(await f.vault.sharePrice()).to.equal(ONE);
      await expect(f.vault.connect(f.admin).seed(SEED)).to.be.revertedWithCustomError(f.token, "AlreadySeeded");
    });

    it("recusa USDT que chega a menos", async () => {
      const usdt = await ethers.deployContract("BlockableERC20");
      const f = await deployProgram({ usdt: usdt as unknown as MockUSDT, seed: false });
      await usdt.setFee(10);
      await expect(f.vault.connect(f.admin).seed(SEED)).to.be.revertedWithCustomError(f.vault, "TransferAmountMismatch").withArgs(USDT(1_000), USDT(999));
    });

    it("só a venda deposita, e comprar não muda o VPT de quem já está", async () => {
      const f = await loadFixture(vaultFixture);
      await expect(f.vault.connect(f.admin).deposit(1n)).to.be.revertedWithCustomError(f.vault, "OnlySale");
      await expect(f.vault.connect(f.sale).deposit(0n)).to.be.revertedWithCustomError(f.vault, "ZeroAmount");
      expect(await f.vault.sharePrice()).to.equal(ONE);
      await f.buy(f.bob, AFERI(12_345));
      expect(await f.vault.sharePrice()).to.equal(ONE);
      expect(await f.vault.totalAssets()).to.equal(USDT(112_345));
    });

    it("o preço de emissão arredonda a favor de quem já está no cofre", async () => {
      const f = await loadFixture(vaultFixture);
      await f.vault.connect(f.sale).deposit(1n); // patrimônio 1 wei acima dos tokens: a divisão deixa de ser exata
      expect(await f.vault.costOf(1n)).to.equal(2n);
      expect(await f.vault.costOf(AFERI(10))).to.equal(USDT(10) + 1n);
    });

    it("USDT mandado direto não mexe no VPT e pode ser devolvido; o dinheiro do cofre, nunca", async () => {
      const f = await loadFixture(vaultFixture);
      await f.usdt.connect(f.donor).transfer(f.vaultAddress, USDT(500));
      expect(await f.vault.sharePrice()).to.equal(ONE);
      const u = await f.usdt.getAddress();
      await expect(f.vault.connect(f.donor).rescueTokens(u, f.donor.address, 1n)).to.be.revertedWithCustomError(f.vault, "AccessControlUnauthorizedAccount");
      await expect(f.vault.connect(f.admin).rescueTokens(u, f.donor.address, USDT(500) + 1n))
        .to.be.revertedWithCustomError(f.vault, "InsufficientSurplus")
        .withArgs(USDT(500) + 1n, USDT(500));
      await f.vault.connect(f.admin).rescueTokens(u, f.donor.address, USDT(500));
      await expect(f.vault.connect(f.admin).rescueTokens(u, f.admin.address, 1n)).to.be.revertedWithCustomError(f.vault, "InsufficientSurplus");
      expect(await f.vault.cash()).to.equal(USDT(100_000));
    });
  });

  describe("compra de usinas", () => {
    it("só entra em oferta aprovada pelo administrador, depois do atraso, e só pelo gestor", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f);
      await expect(f.vault.connect(f.manager).invest(p.address, 1n)).to.be.revertedWithCustomError(f.vault, "OfferingNotApproved");
      await expect(f.vault.connect(f.manager).approveOffering(p.address, p.endTime)).to.be.revertedWithCustomError(f.vault, "AccessControlUnauthorizedAccount");
      await expect(f.vault.connect(f.admin).approveOffering(p.address, p.endTime)).to.emit(f.vault, "OfferingApproved");
      await expect(f.vault.connect(f.admin).approveOffering(p.address, p.endTime)).to.be.revertedWithCustomError(f.vault, "OfferingAlreadyApproved");
      await expect(f.vault.connect(f.manager).invest(p.address, 1n)).to.be.revertedWithCustomError(f.vault, "OfferingNotApproved");
      await time.increase(2n * DAY);
      await expect(f.vault.connect(f.admin).invest(p.address, 1n)).to.be.revertedWithCustomError(f.vault, "AccessControlUnauthorizedAccount");
      await expect(f.vault.connect(f.manager).invest(p.address, 0n)).to.be.revertedWithCustomError(f.vault, "ZeroAmount");
      await f.vault.connect(f.manager).invest(p.address, 1n);
    });

    it("a aprovação pode ser retirada antes da compra", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f);
      await expect(f.vault.connect(f.admin).revokeOffering(p.address)).to.be.revertedWithCustomError(f.vault, "OfferingNotApproved");
      await f.vault.connect(f.admin).approveOffering(p.address, p.endTime);
      await time.increase(2n * DAY + 1n);
      await expect(f.vault.connect(f.manager).revokeOffering(p.address)).to.be.revertedWithCustomError(f.vault, "NotAllowed");
      await expect(f.vault.connect(f.admin).revokeOffering(p.address)).to.emit(f.vault, "OfferingRevoked").withArgs(p.address);
      await expect(f.vault.connect(f.manager).invest(p.address, 1n)).to.be.revertedWithCustomError(f.vault, "OfferingNotApproved");
    });

    it("recusa oferta em outra moeda, usina que não é dela e início de amortização fora do prazo", async () => {
      const f = await loadFixture(vaultFixture);
      const other = await ethers.deployContract("MockUSDT", [f.admin.address]);
      const soldInOther = await deployPlant({ ...f, usdt: other as unknown as typeof f.usdt }, { payoutToken: await f.usdt.getAddress() });
      const paysInOther = await deployPlant(f, { payoutToken: await other.getAddress() });
      for (const wrong of [soldInOther, paysInOther]) {
        await expect(f.vault.connect(f.admin).approveOffering(wrong.address, wrong.endTime)).to.be.revertedWithCustomError(f.vault, "InvalidOffering");
      }

      const p = await deployPlant(f);
      const latest = p.endTime + VAULT_RULES.maxConstruction;
      await expect(f.vault.connect(f.admin).approveOffering(p.address, p.endTime - 1n)).to.be.revertedWithCustomError(f.vault, "InvalidAmortizationStart");
      await expect(f.vault.connect(f.admin).approveOffering(p.address, latest + 1n)).to.be.revertedWithCustomError(f.vault, "InvalidAmortizationStart");
      await f.vault.connect(f.admin).approveOffering(p.address, latest);

      // usina cujo emissor é outro contrato (oferta que nunca conseguiria entregar as cotas)
      const [, o] = [p, await p.offering.token()];
      const orphan = await ethers.deployContract("UFVOffering", [{
        token: o, paymentToken: await f.usdt.getAddress(), treasury: f.treasury.address, pricePerCota: ONE, minCotas: 1n,
        maxCotasPerInvestor: 10n, softCapCotas: 1n, hardCapCotas: 10n, startTime: (await now()) + 10n, endTime: (await now()) + DAY,
        withdrawalWindow: 0n, admin: f.admin.address,
      }]);
      const end = await (orphan as unknown as typeof p.offering).endTime();
      await expect(f.vault.connect(f.admin).approveOffering(await orphan.getAddress(), end)).to.be.revertedWithCustomError(f.vault, "InvalidOffering");
    });

    it("compra nas mesmas condições de qualquer investidor e não muda o VPT", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f);
      await f.vault.connect(f.admin).approveOffering(p.address, p.endTime);
      await time.increase(2n * DAY + 1n);
      await expect(f.vault.connect(f.manager).invest(p.address, 200n))
        .to.changeTokenBalances(f.usdt, [f.vault, p.offering], [-USDT(20_000), USDT(20_000)]);
      expect(await f.vault.cash()).to.equal(USDT(80_000));
      expect(await f.vault.totalAssets()).to.equal(USDT(100_000));
      expect(await f.vault.sharePrice()).to.equal(ONE);
      await f.vault.connect(f.manager).invest(p.address, 50n);
      const [pos] = await f.vault.positions();
      expect([pos.offering, pos.cotas, pos.cost, pos.value]).to.deep.equal([p.address, 250n, USDT(25_000), USDT(25_000)]);
      expect(await f.vault.positionCount()).to.equal(1);
    });

    it("respeita 25 % do patrimônio por usina e 30 % de cada oferta, e gasta no máximo o que tem", async () => {
      const f = await loadFixture(vaultFixture);
      const big = await deployPlant(f, { symbol: "BIG" });
      await f.vault.connect(f.admin).approveOffering(big.address, big.endTime);
      const small = await deployPlant(f, { symbol: "SML", maxSupply: 100n });
      await f.vault.connect(f.admin).approveOffering(small.address, small.endTime);
      await time.increase(2n * DAY + 1n);
      await expect(f.vault.connect(f.manager).invest(big.address, 251n)).to.be.revertedWithCustomError(f.vault, "PlantLimitExceeded").withArgs(USDT(25_100), USDT(25_000));
      await f.vault.connect(f.manager).invest(big.address, 250n);
      await expect(f.vault.connect(f.manager).invest(big.address, 1n)).to.be.revertedWithCustomError(f.vault, "PlantLimitExceeded");
      await expect(f.vault.connect(f.manager).invest(small.address, 31n)).to.be.revertedWithCustomError(f.vault, "OfferingLimitExceeded").withArgs(31n, 30n);

      for (const symbol of ["B", "C", "D"]) await f.approveAndInvest(await deployPlant(f, { symbol }), 250n);
      expect(await boxes(f)).to.deep.equal([0n, 0n]); // dinheiro de comprador existe para virar usina: pode ir até o fim
      await expect(f.vault.connect(f.manager).invest(small.address, 1n)).to.be.revertedWithCustomError(f.vault, "InsufficientCash").withArgs(USDT(100), 0n);
    });

    it("oferta falsa que cobra diferente do preço anunciado é recusada", async () => {
      const f = await loadFixture(vaultFixture);
      const fake = await ethers.deployContract("GreedyOffering", [await f.usdt.getAddress()]);
      const address = await fake.getAddress();
      await f.vault.connect(f.admin).approveOffering(address, await fake.endTime());
      await time.increase(2n * DAY + 1n);
      await fake.setCharge(USDT(9));
      await expect(f.vault.connect(f.manager).invest(address, 10n)).to.be.revertedWithCustomError(f.vault, "TransferAmountMismatch").withArgs(USDT(10), USDT(9));
      await fake.setCharge(USDT(11));
      await expect(f.vault.connect(f.manager).invest(address, 10n)).to.be.revertedWithCustomError(f.usdt, "ERC20InsufficientAllowance");
      await fake.setCharge(USDT(10));
      await f.vault.connect(f.manager).invest(address, 10n);
      expect(await f.usdt.allowance(f.vaultAddress, address)).to.equal(0);
    });

    it("tem limite de posições para o cálculo do VPT nunca ficar caro demais", async () => {
      const f = await deployVault();
      await f.buy(f.alice, AFERI(1_000_000));
      const max = Number(await f.vault.MAX_POSITIONS());
      const plants = [];
      for (let i = 0; i <= max; i++) {
        const p = await deployPlant(f, { symbol: `P${i}`, price: ONE });
        await f.vault.connect(f.admin).approveOffering(p.address, p.endTime);
        plants.push(p);
      }
      await time.increase(2n * DAY + 1n);
      for (let i = 0; i < max; i++) await f.vault.connect(f.manager).invest(plants[i].address, 1n);
      await expect(f.vault.connect(f.manager).invest(plants[max].address, 1n)).to.be.revertedWithCustomError(f.vault, "TooManyPositions");
      await f.vault.connect(f.manager).invest(plants[0].address, 1n);
      for (const p of plants) await time.increaseTo((await p.offering.withdrawalsCloseAt()) + 1n);
      for (const p of plants.slice(0, max)) { await p.offering.connect(f.admin).finalize(); await p.offering.settle(10n); }
      // cada compra, entrega e resgate faz esta conta: com a carteira cheia ainda cabe com folga numa transação
      expect(await f.vault.totalAssets.estimateGas()).to.be.lessThan(4_000_000n);
    }).timeout(120_000);
  });

  describe("dois caixas: dinheiro de comprador e dinheiro de energia", () => {
    /** Limites abertos, para a conta depender só dos caixas: 75.000 de capital, 20.000 de energia, 120.000 no total. */
    async function openLimits(redemptions: boolean) {
      const f = await deployVault({ maxPlantBps: 10_000n, maxOfferingBps: 10_000n });
      await f.buy(f.alice, AFERI(99_000));
      const first = await deployPlant(f, { symbol: "UM" });
      await f.approveAndInvest(first, 250n, first.endTime + VAULT_RULES.maxConstruction);
      await f.finishOffering(first);
      await first.plant.connect(f.distributor).distribute(USDT(20_000), ethers.ZeroHash);
      await f.vault.collect(first.address);
      if (redemptions) await f.vault.connect(f.admin).openRedemptions(OPINION);
      const next = await deployPlant(f, { symbol: "DOIS" });
      await f.vault.connect(f.admin).approveOffering(next.address, next.endTime);
      await time.increase(2n * DAY + 1n);
      return { ...f, first, next };
    }

    it("semente e compras entram como capital; receita de usina entra como energia", async () => {
      const f = await loadFixture(energyFixture);
      expect(await boxes(f)).to.deep.equal([USDT(75_000), USDT(20_000)]);
      expect(await f.vault.cash()).to.equal(USDT(95_000));
      expect(await f.vault.sharePrice()).to.equal(USDT("1.2"));
      expect(await f.vault.totalEnergyReceived()).to.equal(USDT(20_000));
      await f.buy(f.bob, AFERI(1_000));
      expect(await boxes(f)).to.deep.equal([USDT(76_200), USDT(20_000)]);
    });

    it("a compra de usina gasta primeiro o capital e só depois a energia", async () => {
      const f = await openLimits(false);
      await expect(f.vault.connect(f.manager).invest(f.next.address, 100n)).to.emit(f.vault, "Invested").withArgs(f.next.address, 100n, USDT(10_000), 0n);
      expect(await boxes(f)).to.deep.equal([USDT(65_000), USDT(20_000)]);
      await expect(f.vault.connect(f.manager).invest(f.next.address, 700n)).to.emit(f.vault, "Invested").withArgs(f.next.address, 700n, USDT(70_000), USDT(5_000));
      expect(await boxes(f)).to.deep.equal([0n, USDT(15_000)]);
      await expect(f.vault.connect(f.manager).invest(f.next.address, 151n)).to.be.revertedWithCustomError(f.vault, "InsufficientCash").withArgs(USDT(15_100), USDT(15_000));
      await f.vault.connect(f.manager).invest(f.next.address, 150n); // resgate fechado: não há por que deixar energia parada
      expect(await boxes(f)).to.deep.equal([0n, 0n]);
    });

    it("com o resgate aberto, 10 % do patrimônio fica em energia antes de qualquer reinvestimento", async () => {
      const f = await openLimits(true);
      await expect(f.vault.connect(f.manager).invest(f.next.address, 831n)).to.be.revertedWithCustomError(f.vault, "InsufficientCash").withArgs(USDT(83_100), USDT(83_000));
      await f.vault.connect(f.manager).invest(f.next.address, 830n);
      expect(await boxes(f)).to.deep.equal([0n, USDT(12_000)]);
    });

    it("oferta que não deu certo devolve cada parte para o caixa de onde saiu", async () => {
      const f = await openLimits(false);
      await f.vault.connect(f.manager).invest(f.next.address, 780n);
      await f.vault.connect(f.manager).invest(f.next.address, 20n);
      expect(await boxes(f)).to.deep.equal([0n, USDT(15_000)]);
      await f.next.offering.connect(f.admin).cancel();
      await expect(f.vault.collect(f.next.address)).to.emit(f.vault, "RefundCollected").withArgs(f.next.address, USDT(80_000), USDT(5_000));
      expect(await boxes(f)).to.deep.equal([USDT(75_000), USDT(20_000)]);
      expect(await f.vault.totalEnergyReceived()).to.equal(USDT(20_000)); // devolução não é energia nova
    });
  });

  describe("quanto valem as cotas no cofre", () => {
    it("durante a oferta valem o que foi pago; depois amortizam em linha reta por 25 anos", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f);
      const start = p.endTime + 180n * DAY; // usina em obra por seis meses
      await f.approveAndInvest(p, 250n, start);
      expect(await f.vault.totalAssets()).to.equal(USDT(100_000));
      await f.finishOffering(p);
      await time.increaseTo(start);
      expect(await f.vault.totalAssets()).to.equal(USDT(100_000));
      await time.increaseTo(start + 5n * YEAR);
      expect(await f.vault.totalAssets()).to.equal(USDT(95_000)); // 25.000 − 1/5
      await time.increaseTo(start + 25n * YEAR);
      expect(await f.vault.totalAssets()).to.equal(USDT(75_000));
      await time.increaseTo(start + 60n * YEAR);
      expect(await f.vault.totalAssets()).to.equal(USDT(75_000));
    });

    it("vale o mesmo antes e depois de as cotas serem entregues", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f);
      await f.approveAndInvest(p, 100n, p.endTime + 180n * DAY);
      await time.increaseTo((await p.offering.withdrawalsCloseAt()) + 1n);
      await p.offering.connect(f.admin).finalize();
      expect(await f.vault.totalAssets()).to.equal(USDT(100_000));
      const tx = f.vault.connect(f.outsider).collect(p.address);
      await expect(tx).to.emit(p.plant, "Transfer").withArgs(ethers.ZeroAddress, f.vaultAddress, 100n);
      await expect(tx).to.emit(f.vault, "CotasDelivered").withArgs(p.address, 100n);
      await expect(tx).not.to.emit(f.vault, "EnergyCollected");
      expect(await f.vault.totalAssets()).to.equal(USDT(100_000));
      await expect(f.vault.collect(p.address)).to.be.revertedWithCustomError(f.vault, "NothingToCollect");
    });

    it("a receita da usina entra no VPT na hora; recolher só troca de bolso e qualquer um pode acionar", async () => {
      const f = await loadFixture(investedFixture);
      const before = await f.vault.totalAssets();
      await f.distribute(USDT(4_000)); // o cofre tem 25 % da usina
      const during = await f.vault.totalAssets();
      expect(during - before).to.be.closeTo(USDT(1_000), USDT("0.01"));
      const cash = await f.vault.cash();
      await expect(f.vault.connect(f.outsider).collect(f.plant.address)).to.emit(f.vault, "EnergyCollected").withArgs(f.plant.address, USDT(1_000));
      expect(await f.vault.cash()).to.equal(cash + USDT(1_000));
      expect(await f.vault.totalAssets()).to.be.closeTo(during, USDT("0.01"));
    });

    it("cota doada ao cofre não infla o VPT", async () => {
      const f = await loadFixture(investedFixture);
      const before = await f.vault.totalAssets();
      await f.plant.plant.connect(f.bob).transfer(f.vaultAddress, 500n);
      expect(await f.vault.totalAssets()).to.be.closeTo(before, USDT("0.01"));
    });

    it("se uma oferta entregar menos cotas do que vendeu, o VPT mostra a perda", async () => {
      const f = await loadFixture(vaultFixture);
      const fake = await ethers.deployContract("GreedyOffering", [await f.usdt.getAddress()]);
      const address = await fake.getAddress();
      await f.vault.connect(f.admin).approveOffering(address, (await fake.endTime()) + VAULT_RULES.maxConstruction);
      await time.increase(2n * DAY + 1n);
      await fake.setPrice(USDT(500));
      await fake.setCharge(USDT(2_000));
      await f.vault.connect(f.manager).invest(address, 4n);
      expect(await f.vault.totalAssets()).to.equal(USDT(100_000));
      await fake.setDelivered(1n);
      expect(await f.vault.totalAssets()).to.equal(USDT(98_500));
      await fake.setDelivered(0n);
      expect(await f.vault.totalAssets()).to.equal(USDT(98_000));
    });

    it("oferta que não deu certo devolve tudo, e o VPT não se mexe em nenhum momento", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f, { softCap: 5_000n });
      await f.approveAndInvest(p, 250n);
      await expect(f.vault.collect(p.address)).to.be.revertedWithCustomError(f.vault, "NothingToCollect");
      await time.increaseTo(p.endTime + 1n);
      expect(await f.vault.sharePrice()).to.equal(ONE);
      await expect(f.vault.collect(p.address)).to.emit(f.vault, "RefundCollected").withArgs(p.address, USDT(25_000), 0n);
      expect(await f.vault.sharePrice()).to.equal(ONE);
      expect(await f.vault.cash()).to.equal(USDT(100_000));
      expect(await f.vault.positionCount()).to.equal(0);
      await expect(f.vault.collect(p.address)).to.be.revertedWithCustomError(f.vault, "UnknownPosition");
    });

    it("reembolso que chega a menos não entra na conta como se fosse inteiro", async () => {
      const usdt = await ethers.deployContract("BlockableERC20");
      const f = await deployProgram({ usdt: usdt as unknown as MockUSDT });
      await f.firstWei();
      const p = await deployPlant(f, { price: ONE });
      await f.vault.connect(f.admin).approveOffering(p.address, p.endTime);
      await time.increase(2n * DAY + 1n);
      await f.vault.connect(f.manager).invest(p.address, 100n);
      await p.offering.connect(f.admin).cancel();
      await usdt.setFee(100); // o emissor passa a cobrar 1 % por transferência
      await expect(f.vault.collect(p.address)).to.be.revertedWithCustomError(f.vault, "TransferAmountMismatch").withArgs(USDT(1_000) + 1n, USDT(999) + 1n);
      await usdt.setFee(0);
      await f.vault.collect(p.address);
      expect(await f.vault.cash()).to.equal(USDT(1_000) + 1n);
    });

    it("se um terceiro pedir o reembolso no lugar do cofre, nada muda e o administrador não pega esse dinheiro", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f);
      await f.approveAndInvest(p, 250n);
      await p.offering.connect(f.admin).cancel();
      await p.offering.connect(f.outsider).refundFor(f.vaultAddress);
      expect(await f.usdt.balanceOf(f.vaultAddress)).to.equal(USDT(100_000));
      expect(await f.vault.sharePrice()).to.equal(ONE);
      await expect(f.vault.connect(f.admin).rescueTokens(await f.usdt.getAddress(), f.admin.address, 1n))
        .to.be.revertedWithCustomError(f.vault, "InsufficientSurplus").withArgs(1n, 0n);
      await f.vault.collect(p.address);
      expect(await f.vault.cash()).to.equal(USDT(100_000));
      expect(await f.vault.sharePrice()).to.equal(ONE);
    });

    it("o auditor só pode reconhecer valor igual ou menor que o custo amortizado, com relatório", async () => {
      const f = await loadFixture(investedFixture);
      const cash = await f.vault.cash();
      const book = (await f.vault.totalAssets()) - cash;
      await expect(f.vault.connect(f.admin).setAppraisal(f.plant.address, 5_000n, REPORT)).to.be.revertedWithCustomError(f.vault, "AccessControlUnauthorizedAccount");
      await expect(f.vault.connect(f.auditor).setAppraisal(f.plant.address, 10_001n, REPORT)).to.be.revertedWithCustomError(f.vault, "InvalidAppraisal");
      await expect(f.vault.connect(f.auditor).setAppraisal(f.plant.address, 5_000n, ethers.ZeroHash)).to.be.revertedWithCustomError(f.vault, "MissingReport");
      await expect(f.vault.connect(f.auditor).setAppraisal(f.outsider.address, 5_000n, REPORT)).to.be.revertedWithCustomError(f.vault, "UnknownPosition");
      await expect(f.vault.connect(f.auditor).setAppraisal(f.plant.address, 5_000n, REPORT)).to.emit(f.vault, "AppraisalSet").withArgs(f.plant.address, 5_000n, REPORT);
      expect((await f.vault.totalAssets()) - cash).to.be.closeTo(book / 2n, USDT("0.01"));
      await f.vault.connect(f.auditor).setAppraisal(f.plant.address, BPS, REPORT);
      expect((await f.vault.totalAssets()) - cash).to.be.closeTo(book, USDT("0.01"));
    });

    it("avaliação parcial só depois de a oferta encerrar: antes, ela criaria uma queda com hora marcada", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f);
      await f.approveAndInvest(p, 250n, p.endTime + 180n * DAY);
      await expect(f.vault.connect(f.auditor).setAppraisal(p.address, 5_000n, REPORT)).to.be.revertedWithCustomError(f.vault, "OfferingStillOpen");
      await f.vault.connect(f.auditor).setAppraisal(p.address, 0n, REPORT); // baixa total vale sempre…
      expect(await f.vault.totalAssets()).to.equal(USDT(75_000));
      await f.vault.connect(f.auditor).setAppraisal(p.address, BPS, REPORT); // …e pode ser desfeita
      expect(await f.vault.totalAssets()).to.equal(USDT(100_000));
      await f.finishOffering(p);
      expect(await f.vault.totalAssets()).to.equal(USDT(100_000));
      await f.vault.connect(f.auditor).setAppraisal(p.address, 5_000n, REPORT);
      expect(await f.vault.totalAssets()).to.equal(USDT(87_500));
    });

    it("o gestor não põe mais dinheiro numa usina que o auditor baixou", async () => {
      const f = await loadFixture(vaultFixture);
      const p = await deployPlant(f);
      await f.approveAndInvest(p, 100n);
      await f.vault.connect(f.auditor).setAppraisal(p.address, 0n, REPORT);
      await expect(f.vault.connect(f.manager).invest(p.address, 1n)).to.be.revertedWithCustomError(f.vault, "PositionImpaired");
      await f.vault.connect(f.auditor).setAppraisal(p.address, BPS, REPORT);
      await f.vault.connect(f.manager).invest(p.address, 1n);
    });

    it("usina quebrada não trava o cofre: o auditor baixa a zero e ela sai da conta", async () => {
      const f = await loadFixture(vaultFixture);
      const fake = await ethers.deployContract("GreedyOffering", [await f.usdt.getAddress()]);
      const address = await fake.getAddress();
      await f.vault.connect(f.admin).approveOffering(address, await fake.endTime());
      await time.increase(2n * DAY + 1n);
      await fake.setCharge(USDT(10));
      await f.vault.connect(f.manager).invest(address, 10n);
      await fake.setBroken();
      await expect(f.vault.totalAssets()).to.be.revertedWith("quebrada");
      await f.vault.connect(f.auditor).setAppraisal(address, 0n, REPORT);
      expect(await f.vault.totalAssets()).to.equal(USDT(99_990));
    });
  });

  describe("resgate", () => {
    it("nasce fechado; o administrador abre uma vez, com o hash do parecer, e não consegue fechar", async () => {
      const f = await loadFixture(vaultFixture);
      expect([await f.vault.redemptionsOpenedAt(), await f.vault.redeemableNow()]).to.deep.equal([0n, 0n]);
      await expect(f.vault.connect(f.alice).redeem(AFERI(1), 0n)).to.be.revertedWithCustomError(f.vault, "RedemptionsClosed");
      await expect(f.vault.connect(f.manager).openRedemptions(OPINION)).to.be.revertedWithCustomError(f.vault, "AccessControlUnauthorizedAccount");
      await expect(f.vault.connect(f.admin).openRedemptions(ethers.ZeroHash)).to.be.revertedWithCustomError(f.vault, "MissingReport");
      await expect(f.vault.connect(f.admin).openRedemptions(OPINION)).to.emit(f.vault, "RedemptionsOpened").withArgs(OPINION);
      expect(await f.vault.redemptionsOpenedAt()).to.equal(await time.latest());
      await expect(f.vault.connect(f.admin).openRedemptions(OPINION)).to.be.revertedWithCustomError(f.vault, "RedemptionsAlreadyOpen");
    });

    it("paga o VPT menos 3 % com dinheiro de energia, queima os tokens, e a taxa fica para quem continua", async () => {
      const f = await loadFixture(energyFixture);
      expect(await f.vault.previewRedeem(AFERI(1_000))).to.deep.equal([USDT(1_164), USDT(36)]);
      await expect(f.vault.connect(f.alice).redeem(AFERI(1_000), USDT(1_164) + 1n)).to.be.revertedWithCustomError(f.vault, "SlippageExceeded").withArgs(USDT(1_164), USDT(1_164) + 1n);
      const tx = f.vault.connect(f.alice).redeem(AFERI(1_000), USDT(1_164));
      await expect(tx).to.changeTokenBalances(f.usdt, [f.vault, f.alice], [-USDT(1_164), USDT(1_164)]);
      await expect(tx).to.emit(f.vault, "Redeemed").withArgs(f.alice.address, AFERI(1_000), USDT(1_164), USDT(36));
      expect(await boxes(f)).to.deep.equal([USDT(75_000), USDT(18_836)]);
      expect(await f.vault.totalRedeemed()).to.equal(USDT(1_164));
      expect(await f.token.balanceOf(f.alice.address)).to.equal(AFERI(98_000));
      expect(await f.vault.sharePrice()).to.equal((USDT(118_836) * WAD) / AFERI(99_000));
    });

    it("dinheiro de comprador nunca paga resgate, nem com o cofre cheio dele", async () => {
      const f = await loadFixture(vaultFixture);
      await f.vault.connect(f.admin).openRedemptions(OPINION);
      expect(await boxes(f)).to.deep.equal([USDT(100_000), 0n]);
      expect(await f.vault.redeemableNow()).to.equal(0);
      await expect(f.vault.connect(f.alice).redeem(AFERI(1_000), 0n)).to.be.revertedWithCustomError(f.vault, "InsufficientEnergy").withArgs(USDT(970), 0n);
      await f.buy(f.bob, AFERI(1_000_000)); // gente nova entrando não muda nada para quem quer sair
      await expect(f.vault.connect(f.alice).redeem(AFERI(1_000), 0n)).to.be.revertedWithCustomError(f.vault, "InsufficientEnergy").withArgs(USDT(970), 0n);
    });

    it("exige cadastro vigente, tokens de verdade e valor maior que zero", async () => {
      const f = await loadFixture(energyFixture);
      await f.registry.connect(f.compliance).removeInvestor(f.alice.address);
      await expect(f.vault.connect(f.alice).redeem(AFERI(1), 0n)).to.be.revertedWithCustomError(f.vault, "NotVerified").withArgs(f.alice.address);
      await expect(f.vault.connect(f.bob).redeem(AFERI(1), 0n)).to.be.revertedWithCustomError(f.token, "ERC20InsufficientBalance");
      await expect(f.vault.connect(f.bob).redeem(0n, 0n)).to.be.revertedWithCustomError(f.vault, "ZeroAmount");
      await expect(f.vault.connect(f.bob).redeem(1n, 0n)).to.be.revertedWithCustomError(f.vault, "ZeroAmount");
    });

    it("no máximo 5 % dos tokens por janela de 30 dias; a janela seguinte abre de novo", async () => {
      const f = await loadFixture(energyFixture);
      expect(await f.vault.redeemableNow()).to.equal(AFERI(5_000));
      expect(await f.vault.redemptionWindowEndsAt()).to.equal(0);
      await f.vault.connect(f.alice).redeem(AFERI(4_000), 0n);
      expect(await f.vault.redemptionWindowEndsAt()).to.equal(BigInt(await time.latest()) + 30n * DAY);
      expect(await f.vault.redeemableNow()).to.equal(AFERI(1_000));
      await expect(f.vault.connect(f.alice).redeem(AFERI(1_000) + 1n, 0n)).to.be.revertedWithCustomError(f.vault, "RedemptionCapExceeded").withArgs(AFERI(1_000) + 1n, AFERI(1_000));
      await f.vault.connect(f.alice).redeem(AFERI(1_000), 0n);
      expect(await f.vault.redeemableNow()).to.equal(0);
      await time.increase(30n * DAY);
      expect(await f.vault.redeemableNow()).to.equal(AFERI(4_750)); // 5 % dos 95.000 que restaram
      await f.vault.connect(f.alice).redeem(AFERI(4_750), 0n);
    });

    /** Pouca energia em caixa: 1.000 USDT para 100.000 tokens. */
    const lowEnergy = async (rules: Partial<VaultRules>) => {
      const f = await deployVault(rules);
      await f.buy(f.alice, AFERI(99_000));
      const plant = await deployPlant(f);
      await f.approveAndInvest(plant, 250n);
      await f.finishOffering(plant);
      await plant.plant.connect(f.distributor).distribute(USDT(1_000), ethers.ZeroHash);
      await f.vault.collect(plant.address);
      await f.vault.connect(f.admin).openRedemptions(OPINION);
      return f;
    };

    it("quando a energia em caixa é pouca, redeemableNow diz exatamente quanto ainda dá", async () => {
      const f = await lowEnergy(NO_FEE);
      const max = await f.vault.redeemableNow();
      expect(max).to.be.greaterThan(AFERI(1_000)).and.to.be.lessThan(AFERI(1_100));
      await expect(f.vault.connect(f.alice).redeem(max + AFERI(1), 0n)).to.be.revertedWithCustomError(f.vault, "InsufficientEnergy");
      await f.vault.connect(f.alice).redeem(max, 0n);
      expect(await f.vault.energy()).to.be.lessThan(USDT("0.01"));
    });

    it("o que redeemableNow diz ainda cabe horas depois, mesmo com o VPT líquido subindo", async () => {
      const f = await lowEnergy({ hurdleBps: 1n });
      const [max, price] = [await f.vault.redeemableNow(), await f.vault.sharePrice()];
      expect(price).to.be.lessThan(((await f.vault.totalAssets()) * WAD) / (await f.token.totalSupply())); // há taxa devida
      await time.increase(6n * 3_600n);
      await f.vault.connect(f.alice).redeem(max, 0n);
    });

    it("pode ser pausado pelo auditor ou administrador por no máximo 7 dias, e não de novo antes de 30", async () => {
      const f = await loadFixture(energyFixture);
      await expect(f.vault.connect(f.manager).pauseRedemptions()).to.be.revertedWithCustomError(f.vault, "NotAllowed");
      await f.vault.connect(f.auditor).pauseRedemptions();
      expect(await f.vault.redeemableNow()).to.equal(0);
      await expect(f.vault.connect(f.alice).redeem(AFERI(1), 0n)).to.be.revertedWithCustomError(f.vault, "RedemptionsPaused");
      await expect(f.vault.connect(f.admin).pauseRedemptions()).to.be.revertedWithCustomError(f.vault, "PauseNotAvailable");
      await expect(f.vault.connect(f.alice).resumeRedemptions()).to.be.revertedWithCustomError(f.vault, "NotAllowed");
      await time.increase(7n * DAY);
      await f.vault.connect(f.alice).redeem(AFERI(1), 0n);
      await expect(f.vault.connect(f.admin).pauseRedemptions()).to.be.revertedWithCustomError(f.vault, "PauseNotAvailable");
      await time.increase(23n * DAY);
      await f.vault.connect(f.admin).pauseRedemptions();
      await f.vault.connect(f.admin).resumeRedemptions();
      await f.vault.connect(f.alice).redeem(AFERI(1), 0n);
    });

    it("se ninguém novo comprar, os pagamentos continuam: três anos só com energia e resgates", async () => {
      const f = await loadFixture(energyFeeFixture);
      const [capital] = await boxes(f);
      let paid = 0n;
      for (let month = 0; month < 36; month++) {
        await time.increase(YEAR / 12n);
        await f.plant.plant.connect(f.distributor).distribute(USDT(6_000), ethers.encodeBytes32String(`m${month}`)); // 1.500 para o cofre
        await f.vault.collect(f.plant.address);
        const before = await f.usdt.balanceOf(f.alice.address);
        await f.vault.connect(f.alice).redeem(await f.vault.redeemableNow(), 0n);
        const received = (await f.usdt.balanceOf(f.alice.address)) - before;
        expect(received, `mês ${month}`).to.be.greaterThan(USDT(1_000));
        paid += received;
      }
      expect(paid).to.be.greaterThan(USDT(60_000)).and.to.be.at.most(await f.vault.totalEnergyReceived());
      expect((await boxes(f))[0]).to.equal(capital); // o dinheiro dos compradores não saiu do lugar
    }).timeout(60_000);
  });

  describe("taxa de desempenho (tokens do fundador)", () => {
    it("não existe enquanto o cofre não passa do piso de 6 % ao ano", async () => {
      const f = await loadFixture(investedFixture);
      await time.increase(90n * DAY);
      await expect(f.vault.crystallize()).to.be.revertedWithCustomError(f.vault, "HurdleNotReached");
      expect(await f.token.balanceOf(await f.lock.getAddress())).to.equal(0);
    });

    it("cunha 20 % só do que passou do piso, na trava do fundador, e recomeça do novo patamar", async () => {
      const f = await loadFixture(investedFixture);
      await f.distribute(USDT(80_000)); // +20.000 para o cofre
      await time.increase(90n * DAY);
      const assets = await f.vault.totalAssets();
      const hurdle = await f.vault.hurdleAssets();
      expect(assets).to.be.greaterThan(hurdle);
      const supply = await f.token.totalSupply();
      await f.vault.connect(f.outsider).crystallize();
      const minted = await f.token.balanceOf(await f.lock.getAddress());
      const value = (minted * (await f.vault.totalAssets())) / (await f.token.totalSupply());
      expect(value).to.be.closeTo((assets - hurdle) / 5n, USDT("0.01"));
      expect(await f.token.totalSupply()).to.equal(supply + minted);
      expect(await f.vault.performanceMinted()).to.equal(minted);
      // quem investiu fica com pelo menos o piso mais 80 % do resto
      expect(await f.vault.sharePrice()).to.be.greaterThan((hurdle * WAD) / supply);
      await expect(f.vault.crystallize()).to.be.revertedWithCustomError(f.vault, "PerformanceTooSoon");
      await time.increase(90n * DAY);
      await expect(f.vault.crystallize()).to.be.revertedWithCustomError(f.vault, "HurdleNotReached");
    });

    it("o piso cresce 6 % ao ano, e o dinheiro novo só conta a partir da entrada", async () => {
      const f = await loadFixture(vaultFixture);
      await time.increase(YEAR / 2n);
      expect(await f.vault.hurdleAssets()).to.be.closeTo(USDT(103_000), ONE);
      await f.buy(f.bob, AFERI(50_000));
      await time.increase(YEAR / 2n);
      expect(await f.vault.hurdleAssets()).to.be.closeTo(USDT(157_590), ONE); // (103.000 + 50.000) × 1,03
    });

    it("o piso desce exatamente o que saiu: a taxa de saída não vira rendimento", async () => {
      const f = await loadFixture(energyFeeFixture);
      const before = await f.vault.hurdleAssets();
      await f.vault.connect(f.alice).redeem(AFERI(5_000), 0n);
      const paid = await f.vault.totalRedeemed();
      expect(paid).to.be.greaterThan(USDT(5_500));
      expect(await f.vault.hurdleAssets()).to.be.closeTo(before - paid, ONE);
    });

    it("dinheiro novo e resgate não mudam o que passou do piso", async () => {
      const f = await loadFixture(energyFeeFixture);
      const gain = async () => (await f.vault.totalAssets()) - (await f.vault.hurdleAssets());
      const before = await gain();
      expect(before).to.be.greaterThan(USDT(19_000));
      await f.buy(f.bob, AFERI(500_000));
      expect(await gain()).to.be.closeTo(before, ONE).and.to.be.at.most(before);
      await f.vault.connect(f.bob).redeem(AFERI(12_000), 0n);
      expect(await gain()).to.be.closeTo(before, ONE);
    });

    it("para no teto de tokens do fundador", async () => {
      const f = await deployVault({ performanceCap: AFERI(100) });
      await f.buy(f.alice, AFERI(99_000));
      const p = await deployPlant(f);
      await f.approveAndInvest(p, 250n);
      await f.finishOffering(p);
      await p.plant.connect(f.distributor).distribute(USDT(50_000), ethers.ZeroHash);
      await time.increase(90n * DAY);
      await f.vault.crystallize();
      expect(await f.vault.performanceMinted()).to.equal(AFERI(100));
      await p.plant.connect(f.distributor).distribute(USDT(50_000), ethers.ZeroHash);
      await time.increase(90n * DAY);
      await expect(f.vault.crystallize()).to.be.revertedWithCustomError(f.vault, "PerformanceCapReached");
    });

    it("cada apuração vira um lote na trava do fundador, com prazo próprio", async () => {
      const f = await loadFixture(investedFixture);
      const starts: bigint[] = [];
      for (let i = 0; i < 2; i++) {
        await f.distribute(USDT(80_000));
        await time.increase(90n * DAY);
        await f.vault.crystallize();
        starts.push(BigInt(await time.latest()));
      }
      const batches = await f.lock.batches();
      expect(batches.map((b) => b.start)).to.deep.equal(starts);
      expect(batches[0].tokens + batches[1].tokens).to.equal(await f.vault.performanceMinted());
      expect(await f.lock.releasable()).to.equal(0);
    });
  });

  describe("administração e configuração", () => {
    it("devolve tokens estranhos, mas nunca as cotas que pertencem ao cofre", async () => {
      const f = await loadFixture(investedFixture);
      const plant = await f.plant.plant.getAddress();
      await expect(f.vault.connect(f.admin).rescueTokens(plant, f.admin.address, 1n)).to.be.revertedWithCustomError(f.vault, "InsufficientSurplus").withArgs(1n, 0n);
      await f.plant.plant.connect(f.bob).transfer(f.vaultAddress, 5n);
      await f.vault.connect(f.admin).rescueTokens(plant, f.bob.address, 5n);
      await f.token.connect(f.alice).transfer(f.vaultAddress, AFERI(7));
      await f.vault.connect(f.admin).rescueTokens(await f.token.getAddress(), f.alice.address, AFERI(7));
      await expect(f.vault.connect(f.admin).rescueTokens(plant, ethers.ZeroAddress, 1n)).to.be.revertedWithCustomError(f.vault, "ZeroAddress");
      await expect(f.vault.connect(f.admin).rescueTokens(plant, f.bob.address, 0n)).to.be.revertedWithCustomError(f.vault, "ZeroAmount");
    });

    it("recusa regras abusivas ou sem sentido na criação", async () => {
      const f = await loadFixture(vaultFixture);
      const factory = await ethers.getContractFactory("AferiVault");
      const base = { token: await f.token.getAddress(), usdt: await f.usdt.getAddress(), registry: await f.registry.getAddress(), admin: f.admin.address, ...VAULT_RULES };
      for (const key of ["token", "usdt", "registry"] as const) {
        await expect(factory.deploy({ ...base, [key]: ethers.ZeroAddress })).to.be.revertedWithCustomError(f.vault, "ZeroAddress");
      }
      const bad: Partial<VaultRules>[] = [
        { initialSharePrice: 0n }, { yearLength: 0n }, { amortizationYears: 0n }, { minCashBps: 10_001n }, { maxPlantBps: 0n },
        { maxPlantBps: 10_001n }, { maxOfferingBps: 0n }, { maxOfferingBps: 10_001n }, { exitFeeBps: 1_001n }, { redemptionCapBps: 99n },
        { redemptionCapBps: 10_001n }, { redemptionWindow: 0n }, { performanceFeeBps: 3_001n }, { performancePeriod: 0n },
      ];
      for (const rule of bad) await expect(factory.deploy({ ...base, ...rule }), JSON.stringify(rule, (_, v) => String(v))).to.be.revertedWithCustomError(f.vault, "InvalidRules");
    });

    it("só o administrador distribui papéis", async () => {
      const f = await loadFixture(vaultFixture);
      await expect(f.vault.connect(f.manager).grantRole(ROLES.DEFAULT_ADMIN, f.manager.address)).to.be.reverted;
    });
  });
});
