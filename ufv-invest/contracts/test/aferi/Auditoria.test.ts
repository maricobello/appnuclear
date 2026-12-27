import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { DAY, USDT } from "../helpers";
import {
  AFERI, APPROVALS, QUICK_DELIVERY, ROUNDS, SALE_RULES, SEED, VAULT_RULES, WAD, YEAR, deployPlant, deployProgram, deployVault, mulDivUp, vaultFixture,
  type ProgramFixture, type VaultFixture,
} from "./helpers";

/** Ataques e armadilhas achados pela auditoria de dezembro de 2026. Cada teste guarda a regra que os impede. */
const REPORT = ethers.id("laudo");
const OPINION = ethers.id("parecer jurídico");
const WINDOW = SALE_RULES.withdrawalWindow;
const GRACE = 30n * DAY;

/** Alice já dentro (20.000), 25 % do patrimônio numa usina em oferta e a compra do Bob paga, por entregar. */
async function pendingFixture() {
  const f = await deployProgram({ sale: QUICK_DELIVERY });
  await f.buyAndSettle(f.alice, AFERI(20_000));
  const p = await deployPlant(f, { symbol: "BAIXA", price: USDT(1), maxSupply: 20_000n });
  await f.vault.connect(f.admin).approveOffering(p.address, p.endTime + 540n * DAY);
  await time.increase(2n * DAY + 1n);
  await f.vault.connect(f.manager).invest(p.address, 5_000n);
  await f.sale.connect(f.bob).buy(AFERI(20_000), APPROVALS);
  await time.increase(WINDOW + 1n);
  return { ...f, plant: p, bobId: 1n };
}
const appraise = (f: ProgramFixture & { plant: { address: string } }, bps: bigint) => f.vault.connect(f.auditor).setAppraisal(f.plant.address, bps, REPORT);
const worth = async (f: { vault: VaultFixture["vault"]; token: VaultFixture["token"] }, who: { address: string }) =>
  ((await f.token.balanceOf(who.address)) * (await f.vault.sharePrice())) / WAD;

describe("Auditoria: entrega com o valor do cofre caído", () => {
  it("baixar e restaurar uma usina não entrega tokens baratos: a entrega espera, e o comprador pode desistir", async () => {
    const f = await loadFixture(pendingFixture);
    const alice = await worth(f, f.alice);
    await appraise(f, 0n); // o cofre passa a valer 24 % menos
    await expect(f.sale.settle(f.bobId)).to.be.revertedWithCustomError(f.sale, "SharePriceDropped");
    expect(await f.sale.deliveryPaused(0n)).to.equal(true);
    expect(await f.sale.settleable(0n, 10n)).to.deep.equal([]);

    await appraise(f, 10_000n);
    expect(await f.sale.deliveryPaused(0n)).to.equal(false);
    expect(await f.sale.settleable(0n, 10n)).to.deep.equal([f.bobId]);
    await expect(f.sale.settle(f.bobId)).to.changeTokenBalances(f.usdt, [f.vault, f.treasury, f.bob], [USDT(20_000), USDT(1_000), 0]);
    expect(await worth(f, f.alice)).to.equal(alice);
  });

  it("com a entrega parada o comprador desiste a qualquer momento e recebe 100 %", async () => {
    const f = await loadFixture(pendingFixture);
    await expect(f.sale.connect(f.bob).cancel(f.bobId)).to.be.revertedWithCustomError(f.sale, "CancelWindowClosed");
    await appraise(f, 0n);
    await expect(f.sale.connect(f.bob).cancel(f.bobId)).to.changeTokenBalance(f.usdt, f.bob, USDT(21_000));
  });

  it("queda de até 3 % não para a entrega: o comprador paga o valor menor", async () => {
    const f = await loadFixture(pendingFixture);
    await time.increaseTo((await f.plant.offering.withdrawalsCloseAt()) + 1n);
    await f.plant.offering.connect(f.admin).finalize();
    const drop = async (bps: bigint) => {
      await appraise(f, bps);
      return f.sale.deliveryPaused(0n);
    };
    // 21.000 USDT no cofre, 5.000 deles na usina: 3 % são 630 USDT, ou 12,6 % da usina
    expect(await drop(8_730n)).to.equal(true);
    expect(await drop(8_750n)).to.equal(false);
    const tx = f.sale.settle(f.bobId);
    await expect(tx).to.changeTokenBalance(f.usdt, f.bob, (v: bigint) => v > USDT(500) && v < USDT(700));
    expect(await f.token.balanceOf(f.bob.address)).to.equal(AFERI(20_000));
  });

  it("se o valor não voltar até o fim do prazo de entrega, qualquer um devolve o dinheiro", async () => {
    const f = await loadFixture(pendingFixture);
    await appraise(f, 0n);
    await f.sale.connect(f.manager).closeRound();
    const { closedAt } = await f.sale.opening(0n);
    await time.increaseTo(closedAt + WINDOW + GRACE);
    await expect(f.sale.settle.staticCall(f.bobId)).to.be.revertedWithCustomError(f.sale, "SharePriceDropped");
    await time.increase(1n);
    expect(await f.sale.settleable(0n, 10n)).to.deep.equal([f.bobId]);
    await expect(f.sale.connect(f.outsider).settle(f.bobId)).to.changeTokenBalance(f.usdt, f.bob, USDT(21_000));
    expect((await f.sale.purchase(f.bobId)).status).to.equal(3n); // devolvida
  });

  it("numa rodada que venceu sem ninguém fechar, as devoluções saem todas no mesmo lote", async () => {
    const f = await deployProgram({ sale: { deliverOnTarget: true, minTargetBps: 3_500n } });
    await f.firstWei();
    const plant = await deployPlant(f, { symbol: "BAIXA", price: USDT(1), maxSupply: 1_000n });
    await f.vault.connect(f.admin).approveOffering(plant.address, plant.endTime + 540n * DAY);
    await time.increase(2n * DAY + 1n);
    await f.vault.connect(f.manager).invest(plant.address, 250n);
    for (const w of [f.alice, f.bob]) await f.sale.connect(w).buy(AFERI(20_000), APPROVALS); // juntas batem a meta, sozinhas não
    await appraise({ ...f, plant }, 0n); // o cofre passa a valer 25 % menos e não volta
    const { openedAt } = await f.sale.opening(0n);
    await time.increaseTo(openedAt + SALE_RULES.maxRoundDuration + WINDOW + GRACE + 1n);
    const ids = await f.sale.settleable(0n, 10n);
    expect(ids).to.deep.equal([0n, 1n]);
    await expect(f.sale.connect(f.outsider).settleMany([...ids])).to.changeTokenBalances(f.usdt, [f.alice, f.bob], [USDT(21_000), USDT(21_000)]);
  });

  it("uma compra parada pela queda não esconde as que estão prontas depois dela", async () => {
    const f = await deployProgram({
      rounds: ROUNDS.slice(0, 2).map((r) => ({ ...r, minSharePrice: USDT("0.5") })), sale: { ...QUICK_DELIVERY, minRoundInterval: WINDOW + 1n },
    });
    await f.buyAndSettle(f.alice, AFERI(20_000));
    const plant = await deployPlant(f, { symbol: "BAIXA", price: USDT(1), maxSupply: 20_000n });
    await f.vault.connect(f.admin).approveOffering(plant.address, plant.endTime + 540n * DAY);
    await time.increase(2n * DAY + 1n);
    await f.vault.connect(f.manager).invest(plant.address, 5_000n);
    await f.sale.connect(f.bob).buy(AFERI(20_000), APPROVALS);
    await f.sale.connect(f.manager).closeRound();
    await appraise({ ...f, plant }, 0n);
    await time.increase(WINDOW + 1n);
    await f.sale.connect(f.manager).openRound(); // já pelo valor menor: esta não está parada
    await f.sale.connect(f.carol).buy(AFERI(1_000), APPROVALS);
    await time.increase(WINDOW + 1n);
    expect([await f.sale.deliveryPaused(0n), await f.sale.deliveryPaused(1n)]).to.deep.equal([true, false]);
    expect(await f.sale.settleable(0n, 10n)).to.deep.equal([2n]);
    await time.increase(GRACE);
    expect(await f.sale.settleable(0n, 10n)).to.deep.equal([1n, 2n]); // a primeira agora pode ser devolvida
    await f.sale.settleMany([1n, 2n]);
    expect((await f.sale.purchase(1n)).status).to.equal(3n);
    expect(await f.token.balanceOf(f.carol.address)).to.equal(AFERI(1_000));
  });
});

describe("Auditoria: oferta falsa aprovada por engano", () => {
  /** Oferta falsa aprovada, com o prazo cumprido. */
  async function fakeFixture() {
    const f = await vaultFixture();
    const fake = await ethers.deployContract("GreedyOffering", [await f.usdt.getAddress()]);
    const address = await fake.getAddress();
    await f.vault.connect(f.admin).approveOffering(address, await fake.endTime());
    await time.increase(2n * DAY + 1n);
    return { ...f, fake, address };
  }

  it("a receita que uma usina declara conta só até o que ela custou", async () => {
    const f = await loadFixture(fakeFixture);
    await f.fake.setPrice(1n);
    await f.vault.connect(f.manager).invest(f.address, 1n); // “compra de teste” de 1 wei
    const before = await f.vault.totalAssets();
    await f.fake.setClaimable(USDT(1_000_000_000));
    expect(await f.vault.totalAssets()).to.be.at.most(before + 1n);
  });

  it("vale a usina conferida na aprovação: trocar depois não dá acesso às cotas do cofre", async () => {
    const f = await loadFixture(fakeFixture);
    const real = await deployPlant(f);
    await f.approveAndInvest(real, 100n);
    await f.finishOffering(real);
    await f.vault.collect(real.address);
    const plant = await real.plant.getAddress();
    await f.fake.setPrice(0n);
    await f.fake.setToken(plant);
    await f.vault.connect(f.manager).invest(f.address, 1n);
    expect((await f.vault.positions()).map((x) => x.plant)).to.deep.equal([plant, f.address]);
    await expect(f.vault.connect(f.admin).rescueTokens(plant, f.donor.address, 1n)).to.be.revertedWithCustomError(f.vault, "InsufficientSurplus").withArgs(1n, 0n);
  });

  it("a mesma usina não entra duas vezes, por ofertas diferentes", async () => {
    const f = await loadFixture(fakeFixture);
    const real = await deployPlant(f);
    await f.approveAndInvest(real, 100n);
    const plant = await real.plant.getAddress();
    const again = await ethers.deployContract("GreedyOffering", [await f.usdt.getAddress()]);
    await expect(real.plant.connect(f.admin).setMinter(await again.getAddress())).to.be.revertedWithCustomError(real.plant, "MinterAlreadySet");
    await again.setToken(plant);
    await expect(f.vault.connect(f.admin).approveOffering(await again.getAddress(), await again.endTime())).to.be.revertedWithCustomError(f.vault, "InvalidOffering");
  });

  it("o auditor também pode retirar uma aprovação, dentro das 48 horas ou depois", async () => {
    const f = await loadFixture(fakeFixture);
    await expect(f.vault.connect(f.manager).revokeOffering(f.address)).to.be.revertedWithCustomError(f.vault, "NotAllowed");
    await expect(f.vault.connect(f.auditor).revokeOffering(f.address)).to.emit(f.vault, "OfferingRevoked").withArgs(f.address);
    await expect(f.vault.connect(f.manager).invest(f.address, 1n)).to.be.revertedWithCustomError(f.vault, "OfferingNotApproved");
  });
});

describe("Auditoria: recuperação de carteira", () => {
  it("contrato não perde chave: as cotas do cofre não saem pela recuperação da usina", async () => {
    const f = await loadFixture(vaultFixture);
    const p = await deployPlant(f);
    await f.approveAndInvest(p, 100n);
    await f.finishOffering(p);
    await f.vault.collect(p.address);
    await expect(p.plant.connect(f.admin).recover(f.vaultAddress, f.carol.address)).to.be.revertedWithCustomError(p.plant, "InvalidRecovery");
    expect(await p.plant.balanceOf(f.vaultAddress)).to.equal(100n);
  });
});

describe("Auditoria: dinheiro parado", () => {
  /** 75.000 de capital sem usina para comprar e 25.000 numa usina, com 99.000 AFERI da Alice. */
  async function idleFixture() {
    const f = await deployVault();
    await f.buy(f.alice, AFERI(99_000));
    const p = await deployPlant(f);
    await f.approveAndInvest(p, 250n);
    return { ...f, plant: p, last: BigInt(await time.latest()) };
  }

  it("um ano sem comprar usina nem vender: o capital passa a pagar resgates, mesmo sem o administrador", async () => {
    const f = await loadFixture(idleFixture);
    await time.increaseTo(f.last + YEAR - 1n);
    await expect(f.vault.releaseIdleCapital.staticCall()).to.be.revertedWithCustomError(f.vault, "CapitalNotIdle").withArgs(f.last + YEAR);
    await time.increaseTo(f.last + YEAR);
    const price = await f.vault.sharePrice();
    await expect(f.vault.connect(f.outsider).releaseIdleCapital()).to.emit(f.vault, "IdleCapitalReleased").withArgs(USDT(75_000));
    expect([await f.vault.capital(), await f.vault.energy()]).to.deep.equal([0n, USDT(75_000)]);
    expect(await f.vault.totalCapitalReleased()).to.equal(USDT(75_000));
    expect(await f.vault.redemptionsOpenedAt()).to.equal(BigInt(await time.latest()));
    expect(await f.vault.sharePrice()).to.be.closeTo(price, 10n ** 9n);
    await expect(f.vault.connect(f.alice).redeem(AFERI(5_000), 0n)).to.changeTokenBalance(f.usdt, f.alice, (v: bigint) => v > USDT(4_800) && v < USDT(4_860));
  });

  it("venda entregue ou compra de usina recomeça a contagem: dinheiro novo nunca paga a saída de outro", async () => {
    const f = await loadFixture(idleFixture);
    const next = await deployPlant(f, { symbol: "NOVA", duration: 3n * YEAR });
    await f.vault.connect(f.admin).approveOffering(next.address, next.endTime);
    for (const use of [() => f.buy(f.bob, AFERI(1_000)), () => f.vault.connect(f.manager).invest(next.address, 1n)]) {
      await time.increaseTo((await f.vault.capitalUsedAt()) + YEAR - 100n);
      await use();
      expect(await f.vault.capitalUsedAt()).to.be.closeTo(BigInt(await time.latest()), 1n);
      await time.increase(200n);
      await expect(f.vault.releaseIdleCapital()).to.be.revertedWithCustomError(f.vault, "CapitalNotIdle");
    }
    await time.increase(YEAR);
    await f.vault.releaseIdleCapital();
    await expect(f.vault.releaseIdleCapital()).to.be.revertedWithCustomError(f.vault, "ZeroAmount");
  });

  it("não reabre a contagem de quem já abriu o resgate", async () => {
    const f = await loadFixture(idleFixture);
    await f.vault.connect(f.admin).openRedemptions(OPINION);
    const openedAt = await f.vault.redemptionsOpenedAt();
    await time.increase(YEAR);
    await f.vault.releaseIdleCapital();
    expect(await f.vault.redemptionsOpenedAt()).to.equal(openedAt);
  });

  it("a semente não é investida nem liberada antes da primeira venda", async () => {
    const f = await deployVault();
    const p = await deployPlant(f, { price: USDT(1) });
    await f.vault.connect(f.admin).approveOffering(p.address, p.endTime);
    await time.increase(2n * DAY + 1n);
    await expect(f.vault.connect(f.manager).invest(p.address, 1n)).to.be.revertedWithCustomError(f.vault, "NothingSoldYet");
    await time.increase(2n * YEAR);
    await expect(f.vault.releaseIdleCapital()).to.be.revertedWithCustomError(f.vault, "NothingSoldYet");
    expect(await f.vault.capital()).to.equal(SEED);
  });

  it("programa parado antes da primeira rodada não emite token do fundador, e a rodada ainda abre", async () => {
    // a tabela de rodadas soma o teto exato: um só token do fundador antes da hora impediria a venda para sempre
    const f = await deployProgram({ open: false });
    await time.increase(2n * YEAR);
    await f.usdt.connect(f.donor).transfer(await f.vault.getAddress(), USDT(50_000));
    await expect(f.vault.crystallize()).to.be.revertedWithCustomError(f.vault, "HurdleNotReached");
    await expect(f.sale.connect(f.manager).openRound()).to.emit(f.sale, "RoundOpened");
  });
});

describe("Auditoria: o VPT já desconta a taxa devida ao fundador", () => {
  /** Cofre de 100.000 USDT que ganhou 20.000 e completou o prazo da apuração. */
  async function gainFixture() {
    const f = await deployVault();
    await f.buy(f.alice, AFERI(99_000));
    const p = await deployPlant(f);
    await f.approveAndInvest(p, 250n, p.endTime + VAULT_RULES.maxConstruction);
    await f.finishOffering(p);
    await p.plant.connect(f.distributor).distribute(USDT(20_000), ethers.ZeroHash);
    await f.vault.collect(p.address);
    await time.increase(VAULT_RULES.performancePeriod);
    return { ...f, plant: p };
  }

  it("apurar a taxa não muda o VPT nem o que um resgate paga", async () => {
    const f = await loadFixture(gainFixture);
    await f.vault.connect(f.admin).openRedemptions(OPINION);
    const at = BigInt(await time.latest()) + 10n;
    const read = () => Promise.all([f.vault.sharePrice(), f.vault.costOf(AFERI(1_000)), f.vault.tokensFor(USDT(1_000)), f.vault.previewRedeem(AFERI(1_000)).then((r) => r.amount)]);
    const snapshot = await ethers.provider.send("evm_snapshot", []);
    await time.increaseTo(at);
    const before = await read();
    const gross = ((await f.vault.totalAssets()) * WAD) / (await f.token.totalSupply());
    await ethers.provider.send("evm_revert", [snapshot]);
    await time.setNextBlockTimestamp(at);
    await f.vault.crystallize();
    const after = await read();
    before.forEach((v, i) => expect(after[i]).to.be.closeTo(v, 2n));
    expect(before[0]).to.be.lessThan(gross - USDT("0.02")); // 20 % do que passou do piso, dividido por 100.000
  });

  it("apurar antes ou depois de entregar uma compra dá no mesmo para todos", async () => {
    const f = await loadFixture(gainFixture);
    const at = BigInt(await time.latest()) + 100n;
    const run = async (steps: ("buy" | "fee")[]) => {
      const snapshot = await ethers.provider.send("evm_snapshot", []);
      let cost = 0n;
      for (const [i, step] of steps.entries()) {
        await time.setNextBlockTimestamp(at + BigInt(i) * 10n);
        if (step === "fee") await f.vault.crystallize();
        else cost = await f.buy(f.bob, AFERI(500_000));
      }
      await time.increaseTo(at + 1_000n);
      const out = [cost, await worth(f, f.alice), await worth(f, f.bob), await worth(f, { address: await f.lock.getAddress() })];
      await ethers.provider.send("evm_revert", [snapshot]);
      return out;
    };
    const [feeFirst, buyFirst] = [await run(["fee", "buy"]), await run(["buy", "fee"])];
    feeFirst.forEach((v, i) => expect(buyFirst[i]).to.be.closeTo(v, USDT("0.05")));
  });

  it("quem resgata paga a sua parte da taxa, e ela continua devida ao fundador", async () => {
    const f = await loadFixture(gainFixture);
    await f.vault.connect(f.admin).openRedemptions(OPINION);
    const due = async () => ((await f.vault.totalAssets()) - (await f.vault.hurdleAssets())) / 5n;
    const before = await due();
    await f.vault.connect(f.alice).redeem(AFERI(5_000), 0n);
    expect(await due()).to.be.closeTo(before, USDT("0.05"));
  });

  it("com o teto do fundador quase no fim, o VPT desconta só o que ainda pode ser emitido", async () => {
    const f = await deployVault({ performanceCap: AFERI(100) });
    await f.buy(f.alice, AFERI(99_000));
    const p = await deployPlant(f);
    await f.approveAndInvest(p, 250n);
    await f.finishOffering(p);
    await p.plant.connect(f.distributor).distribute(USDT(50_000), ethers.ZeroHash);
    const assets = await f.vault.totalAssets();
    expect(await f.vault.sharePrice()).to.be.closeTo((assets * WAD) / AFERI(100_100), 2n);
  });
});

describe("Auditoria: venda", () => {
  it("entregar em lote pula o que outra pessoa já concluiu", async () => {
    const f = await deployProgram({ sale: QUICK_DELIVERY });
    for (const w of [f.alice, f.bob]) await f.sale.connect(w).buy(AFERI(1_000), APPROVALS);
    await time.increase(WINDOW + 1n);
    await f.sale.connect(f.outsider).settle(0n);
    await f.sale.settleMany([0n, 1n]);
    expect(await f.token.balanceOf(f.bob.address)).to.equal(AFERI(1_000));
  });

  it("o intervalo entre rodadas é maior que o prazo de desistência, nunca igual", async () => {
    await expect(deployProgram({ sale: { minRoundInterval: WINDOW } })).to.be.rejectedWith("InvalidRules");
    await deployProgram({ sale: { minRoundInterval: WINDOW + 1n } });
  });
});

describe("Auditoria: preço líquido", () => {
  it("o custo de comprar usa o mesmo VPT que o site mostra", async () => {
    const f = await deployProgram({ sale: QUICK_DELIVERY });
    await f.earn(USDT(300)); // 1.000 viram 1.300: a taxa do fundador já existe e ainda não foi emitida
    const net = await f.vault.sharePrice();
    expect(net).to.be.lessThan(((await f.vault.totalAssets()) * WAD) / (await f.token.totalSupply()));
    expect(await f.vault.costOf(AFERI(1))).to.be.closeTo(mulDivUp(AFERI(1), net, WAD), 1n);
  });
});
