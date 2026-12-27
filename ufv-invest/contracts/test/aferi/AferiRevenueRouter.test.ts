import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { AferiRevenueRouter } from "../../typechain-types";
import { ROLES, USDT, now } from "../helpers";
import { AFERI, APPROVALS, QUICK_DELIVERY, YEAR, deployPlant, deployProgram } from "./helpers";

const OPERATOR = ethers.id("OPERATOR_ROLE");
const PERIOD = ethers.encodeBytes32String("2027-03");

/** Programa com o cofre dono de 25 % de uma usina entregue, e o repasse ligado a ela. */
async function routerFixture() {
  const f = await deployProgram({ sale: QUICK_DELIVERY });
  await f.buyAndSettle(f.alice, AFERI(20_000));
  const p = await deployPlant(f, { symbol: "UFVR", price: USDT(10), maxSupply: 1_000n });
  await f.vault.connect(f.admin).approveOffering(p.address, p.endTime + 540n * 86_400n);
  await time.increase(2n * 86_400n + 1n);
  await f.vault.connect(f.manager).invest(p.address, 250n);
  await f.usdt.connect(f.bob).approve(p.address, APPROVALS);
  await p.offering.connect(f.bob).commit(750n);
  await time.increaseTo((await p.offering.withdrawalsCloseAt()) + 1n);
  await p.offering.connect(f.admin).finalize();
  await p.offering.settle(10n);

  const router = (await ethers.deployContract("AferiRevenueRouter", [
    await f.token.getAddress(), await f.usdt.getAddress(), f.treasury.address, 800n, 100n, (await now()) + 10n * YEAR, f.admin.address,
  ])) as unknown as AferiRevenueRouter;
  const operator = f.distributor;
  await router.connect(f.admin).grantRole(OPERATOR, operator.address);
  await p.plant.connect(f.admin).grantRole(ROLES.DISTRIBUTOR, await router.getAddress());
  await f.usdt.connect(operator).approve(await router.getAddress(), APPROVALS);
  return { ...f, p, plant: await p.plant.getAddress(), router, operator };
}

describe("AferiRevenueRouter", () => {
  it("divide a receita: taxa de 8 % à Aferi, 1 % dela aos pioneiros, líquido às cotas", async () => {
    const f = await loadFixture(routerFixture);
    expect(await f.router.preview(USDT(1_000))).to.deep.equal([USDT(80), USDT(10)]);
    const before = await f.vault.totalAssets();
    const tx = f.router.connect(f.operator).route(f.plant, USDT(1_000), USDT(700), PERIOD);
    await expect(tx).to.changeTokenBalances(f.usdt, [f.operator, f.treasury, f.token, f.p.plant, f.router], [-USDT(780), USDT(70), USDT(10), USDT(700), 0]);
    await expect(tx).to.emit(f.router, "RevenueRouted").withArgs(f.plant, PERIOD, USDT(1_000), USDT(700), USDT(80), USDT(10));
    expect(await f.p.plant.revenueByPeriod(PERIOD)).to.equal(USDT(700));
    expect(await f.vault.totalAssets()).to.equal(before + USDT(175)); // 25 % do líquido
    const wallet = await f.usdt.balanceOf(f.alice.address);
    await f.token.connect(f.alice).claimBonus();
    expect((await f.usdt.balanceOf(f.alice.address)) - wallet).to.be.closeTo(USDT(10), 1n); // arredonda para baixo
    expect([await f.router.totalGross(), await f.router.totalNet(), await f.router.totalFees(), await f.router.totalToPioneers()])
      .to.deep.equal([USDT(1_000), USDT(700), USDT(80), USDT(10)]);
  });

  it("sem nenhum pioneiro, ou depois de 10 anos, a taxa inteira é da Aferi", async () => {
    const f = await loadFixture(routerFixture);
    await time.increaseTo(await f.router.pioneerEnd());
    await expect(f.router.connect(f.operator).route(f.plant, USDT(1_000), USDT(700), PERIOD)).to.changeTokenBalances(f.usdt, [f.treasury, f.token], [USDT(80), 0]);

    const g = await loadFixture(routerFixture);
    await g.token.connect(g.alice).transfer(g.bob.address, AFERI(20_000));
    expect(await g.token.totalPioneerPoints()).to.equal(0);
    await expect(g.router.connect(g.operator).route(g.plant, USDT(1_000), USDT(700), PERIOD)).to.changeTokenBalances(g.usdt, [g.treasury, g.token], [USDT(80), 0]);
  });

  it("mês sem sobra líquida ainda paga a taxa; conta que não fecha é recusada", async () => {
    const f = await loadFixture(routerFixture);
    await expect(f.router.connect(f.operator).route(f.plant, USDT(100), 0n, PERIOD)).to.changeTokenBalances(f.usdt, [f.operator, f.p.plant], [-USDT(8), 0]);
    await f.router.connect(f.operator).route(f.plant, USDT(100), USDT(92), PERIOD);
    await expect(f.router.connect(f.operator).route(f.plant, USDT(100), USDT(92) + 1n, PERIOD)).to.be.revertedWithCustomError(f.router, "NetExceedsGross");
    await expect(f.router.connect(f.operator).route(f.plant, 0n, 0n, PERIOD)).to.be.revertedWithCustomError(f.router, "ZeroAmount");
  });

  it("só o operador repassa, e só para usina que autorizou este contrato e paga em USDT", async () => {
    const f = await loadFixture(routerFixture);
    await expect(f.router.connect(f.admin).route(f.plant, USDT(1), 0n, PERIOD)).to.be.revertedWithCustomError(f.router, "AccessControlUnauthorizedAccount");
    const other = await deployPlant(f, { symbol: "OUT", price: USDT(1), maxSupply: 10n });
    await expect(f.router.connect(f.operator).route(await other.plant.getAddress(), USDT(100), USDT(50), PERIOD)).to.be.revertedWithCustomError(other.plant, "AccessControlUnauthorizedAccount");
    const usdt2 = await ethers.deployContract("MockUSDT", [f.admin.address]);
    const wrong = await deployPlant({ ...f, usdt: usdt2 as unknown as typeof f.usdt }, { symbol: "WRG" });
    await expect(f.router.connect(f.operator).route(await wrong.plant.getAddress(), USDT(100), USDT(50), PERIOD)).to.be.revertedWithCustomError(f.router, "InvalidPlant");
  });

  it("nasce com limites: taxa de até 20 %, bônus nunca maior que a taxa", async () => {
    const f = await loadFixture(routerFixture);
    const factory = await ethers.getContractFactory("AferiRevenueRouter");
    const [t, u, end] = [await f.token.getAddress(), await f.usdt.getAddress(), (await now()) + YEAR];
    const zero = ethers.ZeroAddress;
    await expect(factory.deploy(t, u, f.treasury.address, 2_001n, 100n, end, f.admin.address)).to.be.revertedWithCustomError(f.router, "InvalidFees");
    await expect(factory.deploy(t, u, f.treasury.address, 800n, 801n, end, f.admin.address)).to.be.revertedWithCustomError(f.router, "InvalidFees");
    await expect(factory.deploy(zero, u, f.treasury.address, 800n, 100n, end, f.admin.address)).to.be.revertedWithCustomError(f.router, "ZeroAddress");
    await expect(factory.deploy(t, zero, f.treasury.address, 800n, 100n, end, f.admin.address)).to.be.revertedWithCustomError(f.router, "ZeroAddress");
    await expect(factory.deploy(t, u, zero, 800n, 100n, end, f.admin.address)).to.be.revertedWithCustomError(f.router, "ZeroAddress");
  });

  it("não guarda dinheiro; o que chegar por engano o administrador devolve", async () => {
    const f = await loadFixture(routerFixture);
    const u = await f.usdt.getAddress();
    await f.usdt.connect(f.donor).transfer(await f.router.getAddress(), USDT(3));
    await expect(f.router.connect(f.donor).rescueTokens(u, f.donor.address, USDT(3))).to.be.revertedWithCustomError(f.router, "AccessControlUnauthorizedAccount");
    await expect(f.router.connect(f.admin).rescueTokens(u, ethers.ZeroAddress, USDT(3))).to.be.revertedWithCustomError(f.router, "ZeroAddress");
    await expect(f.router.connect(f.admin).rescueTokens(u, f.donor.address, USDT(3))).to.changeTokenBalance(f.usdt, f.donor, USDT(3));
  });
});
