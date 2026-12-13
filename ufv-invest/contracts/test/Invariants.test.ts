/**
 * Testes de propriedade e invariantes (fast-check + Hardhat), baseados em MODELO.
 *
 * Cada execução gera uma sequência aleatória de ações (aportes, desistências, reembolsos, pausas,
 * KYC revogado/renovado, doações de USDT, resgates, finalize, settle/claimTokens, distribuições,
 * transferências — inclusive para carteiras sem KYC —, transferFrom, saques e recuperações),
 * executa cada uma num bloco com timestamp escolhido pelo teste e compara com um modelo em
 * TypeScript que:
 *   - prevê se a ação deve ter SUCESSO ou REVERTER (qualquer divergência é falha);
 *   - reimplementa a matemática "magnified" da receita bit a bit (BigInt) e compara exatamente;
 *   - mantém o modelo racional exato (receita × supply) para checar a parte pró-rata.
 *
 * Invariantes verificados depois de cada ação:
 *   oferta: Σ pago = totalRaised; Σ cotas = cotasSold ≤ hardcap; pago = cotas × preço;
 *           Σ tranches = posição; posição ≤ teto por investidor; investorCount coerente;
 *           saldo de USDT do escrow = totalRaised + excedente (≥ reembolsos devidos);
 *           supply do token = cotas entregues ≤ cotasSold ≤ maxSupply.
 *   token:  saldos, sacado e sacável iguais ao modelo; Σ saldos = supply;
 *           Σ sacado + Σ sacável + poeira = distribuído, 0 ≤ poeira ≤ nº de contas;
 *           ninguém recebe mais que a parte pró-rata exata (e no máximo 1 unidade a menos);
 *           saldo de USDT do token = distribuído − sacado + excedente;
 *           carteiras que nunca tiveram KYC nunca têm cotas.
 *   fim:    oferta que falhou/cancelada devolve 100 % a todos; finalizada entrega exatamente
 *           o captado à tesouraria e as cotas a cada investidor.
 *
 * Reprodução/estresse: FC_SEED=<semente> FC_RUNS=<n> npx hardhat test test/Invariants.test.ts
 */
import { expect } from "chai";
import fc from "fast-check";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { ContractTransactionResponse } from "ethers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { COUNTRY_BR, DAY, USDT, deployOffering } from "./helpers";
import type { OfferingParams } from "./helpers";

const M = 2n ** 128n;
const GRACE = 30n * DAY;
const GAS = { gasLimit: 6_000_000 };
const MAX_UINT = ethers.MaxUint256;

const RUNS_LIFECYCLE = Number(process.env.FC_RUNS ?? 30);
const RUNS_REVENUE = Number(process.env.FC_RUNS ?? 30);
const SEED = process.env.FC_SEED ? Number(process.env.FC_SEED) : undefined;

// ─── Configurações de oferta exploradas ─────────────────────────────────────────────────────

/** Caps pequenos: hardcap, softcap, teto por investidor e mínimo atingíveis com 6 investidores. */
const CONFIG_A: Partial<OfferingParams> = {
  maxSupply: 10_000n,
  minCotas: 10n,
  maxCotasPerInvestor: 400n,
  softCapCotas: 800n,
  hardCapCotas: 1_500n,
  duration: 30n * DAY,
  withdrawalWindow: 5n * DAY,
};
/** Bordas: preço de 1 wei, mínimo 1, janela de desistência 0, teto = hardcap. */
const CONFIG_B: Partial<OfferingParams> = {
  maxSupply: 1_000n,
  price: 1n,
  minCotas: 1n,
  maxCotasPerInvestor: 1_000n,
  softCapCotas: 1n,
  hardCapCotas: 1_000n,
  duration: 10n * DAY,
  withdrawalWindow: 0n,
};
/** Números grandes: supply 2^64, janela máxima (30 dias). */
const CONFIG_C: Partial<OfferingParams> = {
  maxSupply: 2n ** 64n,
  price: 3n,
  minCotas: 1_000n,
  maxCotasPerInvestor: 2n ** 62n,
  softCapCotas: 2n ** 62n,
  hardCapCotas: 2n ** 64n,
  duration: 7n * DAY,
  withdrawalWindow: 30n * DAY,
};

async function setup(overrides: Partial<OfferingParams>) {
  const f = await deployOffering(overrides);
  const signers = await ethers.getSigners();
  const outsider2 = signers[12];
  const donor = signers[13];
  // muito USDT para o distribuidor (distribuições enormes) e para o doador (ataque de doação)
  await f.usdt.connect(f.admin).mint(f.distributor.address, 2n ** 120n);
  await f.usdt.connect(f.admin).mint(donor.address, 2n ** 100n);
  return { ...f, outsider2, donor };
}
const fixtureA = () => setup(CONFIG_A);
const fixtureB = () => setup(CONFIG_B);
const fixtureC = () => setup(CONFIG_C);
const FIXTURES = { A: fixtureA, B: fixtureB, C: fixtureC } as const;
type Fx = Awaited<ReturnType<typeof setup>>;
type FixtureName = keyof typeof FIXTURES;

// ─── Modelo ─────────────────────────────────────────────────────────────────────────────────

interface Tranche {
  at: bigint;
  cotas: bigint;
}
interface Position {
  cotas: bigint;
  paid: bigint;
  tranches: Tranche[];
  settled: boolean;
  refunded: boolean;
}

class Model {
  // tempo e KYC
  clock: bigint;
  kycExpiry = new Map<string, bigint>(); // 0 = não cadastrado

  // oferta
  pos = new Map<string, Position>();
  hasWithdrawn = new Set<string>();
  listed: string[] = [];
  sold = 0n;
  raised = 0n;
  latestCommitAt = 0n;
  finalized = false;
  cancelled = false;
  offeringPaused = false;
  settleCursor = 0n;
  delivered = 0n;
  settlementCompleted = false;
  offeringSurplus = 0n;
  treasuryReceived = 0n;

  // token (matemática exata do contrato)
  bal = new Map<string, bigint>();
  supply = 0n;
  mRPS = 0n;
  rem = 0n;
  corr = new Map<string, bigint>();
  claimed = new Map<string, bigint>();
  totalDistributed = 0n;
  totalClaimed = 0n;
  tokenPaused = false;
  tokenSurplus = 0n;
  allowance = new Map<string, bigint>();
  /** modelo racional: receita × supply (supply é constante depois da emissão) */
  entTimesS = new Map<string, bigint>();

  constructor(
    public p: {
      price: bigint;
      min: bigint;
      maxPer: bigint;
      soft: bigint;
      hard: bigint;
      start: bigint;
      end: bigint;
      w: bigint;
      maxSupply: bigint;
    },
    clock: bigint,
  ) {
    this.clock = clock;
  }

  get = (m: Map<string, bigint>, a: string) => m.get(a) ?? 0n;
  position(a: string): Position {
    let p = this.pos.get(a);
    if (!p) {
      p = { cotas: 0n, paid: 0n, tranches: [], settled: false, refunded: false };
      this.pos.set(a, p);
    }
    return p;
  }
  verified(a: string, t: bigint) {
    const e = this.get(this.kycExpiry, a);
    return e > 0n && t < e;
  }

  // ── oferta ──
  finalizeDeadline() {
    return this.p.end + this.p.w + 2n * GRACE;
  }
  closesAt() {
    return (this.sold >= this.p.hard ? this.latestCommitAt : this.p.end) + this.p.w;
  }
  state(t: bigint): bigint {
    if (this.cancelled) return 5n;
    if (this.finalized) return 4n;
    if (t < this.p.start) return 0n;
    if (t > this.finalizeDeadline()) return 3n;
    if (this.sold >= this.p.hard) return 2n;
    if (t <= this.p.end) return 1n;
    return this.sold >= this.p.soft ? 2n : 3n;
  }
  withdrawable(a: string, t: bigint) {
    const p = this.position(a);
    let cotas = 0n;
    let k = p.tranches.length;
    while (k > 0 && t <= p.tranches[k - 1].at + this.p.w) {
      cotas += p.tranches[k - 1].cotas;
      k--;
    }
    return { cotas, keep: k };
  }

  // ── token ──
  accum(a: string) {
    return (this.mRPS * this.get(this.bal, a) + this.get(this.corr, a)) / M;
  }
  claimable(a: string) {
    return this.accum(a) - this.get(this.claimed, a);
  }
  move(from: string | null, to: string, v: bigint) {
    const c = this.mRPS * v;
    if (from) {
      this.bal.set(from, this.get(this.bal, from) - v);
      this.corr.set(from, this.get(this.corr, from) + c);
    } else {
      this.supply += v;
    }
    this.bal.set(to, this.get(this.bal, to) + v);
    this.corr.set(to, this.get(this.corr, to) - c);
  }
}

// ─── Execução com timestamp controlado ──────────────────────────────────────────────────────

/** Envia a tx num bloco com timestamp `t` (minerado mesmo se reverter) e devolve se teve sucesso. */
async function exec(t: bigint, send: () => Promise<ContractTransactionResponse>): Promise<{ ok: boolean; err: string }> {
  await time.setNextBlockTimestamp(t);
  let ok = true;
  let err = "";
  try {
    await (await send()).wait();
  } catch (e) {
    ok = false;
    err = (e as Error).message.split("\n")[0].slice(0, 300);
  }
  const mined = BigInt(await time.latest());
  if (mined !== t) throw new Error(`bloco não minerado em ${t} (último ${mined}): ${err}`);
  return { ok, err };
}

/** Contagem de sucessos/reverts por ação (FC_STATS=true imprime no fim) — mostra a cobertura real. */
const STATS = new Map<string, number>();

function expectOutcome(label: string, expected: boolean, r: { ok: boolean; err: string }) {
  const key = `${label.split("(")[0]}:${r.ok ? "ok" : "revert"}`;
  STATS.set(key, (STATS.get(key) ?? 0) + 1);
  expect(r.ok, `${label}: esperado ${expected ? "sucesso" : "revert"}, obtido ${r.ok ? "sucesso" : `revert (${r.err})`}`).to.equal(
    expected,
  );
}

// ─── Geradores ──────────────────────────────────────────────────────────────────────────────

const N_INV = 6; // investidores com KYC inicial; índice 6/7 = carteiras que nunca têm KYC
const dtArb = fc.oneof(
  { weight: 5, arbitrary: fc.bigInt(1n, 3_600n) },
  { weight: 4, arbitrary: fc.bigInt(1n, 3n * DAY) },
  { weight: 1, arbitrary: fc.bigInt(4n * DAY, 25n * DAY) },
);
/** passos curtos (durante a captação): minutos a alguns dias */
const dtShortArb = fc.oneof(
  { weight: 5, arbitrary: fc.bigInt(1n, 3_600n) },
  { weight: 3, arbitrary: fc.bigInt(1n, DAY) },
  { weight: 1, arbitrary: fc.bigInt(DAY, 4n * DAY) },
);
const invArb = fc.integer({ min: 0, max: N_INV - 1 });
const anyAccArb = fc.integer({ min: 0, max: N_INV + 1 });
/** quantidade relativa: fração (‰) do espaço disponível, o espaço todo, o restante do hardcap ou absoluto pequeno */
const qtyArb = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("frac" as const), n: fc.bigInt(0n, 1000n) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("room" as const), n: fc.constant(0n) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("remaining" as const), n: fc.constant(0n) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("abs" as const), n: fc.bigInt(0n, 25n) }) },
);

/** `true` (75 %): a ação mira um investidor que tem posição (se houver), senão o índice sorteado. */
const holderArb = fc.oneof({ weight: 3, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) });

const makeOfferingActionArb = (dtArb: fc.Arbitrary<bigint>, jumpWeight: number) =>
  fc.oneof(
  { weight: 40, arbitrary: fc.record({ k: fc.constant("commit" as const), i: fc.integer({ min: 0, max: N_INV }), q: qtyArb, dt: dtArb }) },
  { weight: 16, arbitrary: fc.record({ k: fc.constant("withdraw" as const), i: fc.integer({ min: 0, max: N_INV }), holder: holderArb, dt: dtArb }) },
  { weight: 8, arbitrary: fc.record({ k: fc.constant("refund" as const), i: invArb, holder: holderArb, self: fc.boolean(), dt: dtArb }) },
  { weight: 8, arbitrary: fc.record({ k: fc.constant("finalize" as const), admin: fc.boolean(), dt: dtArb }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("cancel" as const), dt: dtArb }) },
  { weight: 4, arbitrary: fc.record({ k: fc.constant("pause" as const), on: fc.boolean(), dt: dtArb }) },
  { weight: 8, arbitrary: fc.record({ k: fc.constant("kyc" as const), i: invArb, revoke: fc.boolean(), validity: fc.bigInt(1n, 40n * DAY), dt: dtArb }) },
  { weight: 4, arbitrary: fc.record({ k: fc.constant("donate" as const), amount: fc.bigInt(1n, 10n ** 21n), dt: dtArb }) },
  { weight: 4, arbitrary: fc.record({ k: fc.constant("rescue" as const), extra: fc.bigInt(-3n, 3n), dt: dtArb }) },
  {
    weight: 8,
    arbitrary: fc.record({ k: fc.constant("settle" as const), n: fc.oneof(fc.bigInt(0n, 4n), fc.constant(MAX_UINT)), dt: dtArb }),
  },
  { weight: 8, arbitrary: fc.record({ k: fc.constant("claimTokens" as const), i: invArb, holder: holderArb, dt: dtArb }) },
  { weight: 4, arbitrary: fc.record({ k: fc.constant("warp" as const), dt: dtArb }) },
  {
    // salta para perto de uma fronteira de tempo (± 2 s): onde mora a maioria dos bugs de estado
    weight: jumpWeight,
    arbitrary: fc.record({
      k: fc.constant("jump" as const),
      to: fc.constantFrom("start" as const, "end" as const, "closes" as const, "grace" as const, "deadline" as const),
      off: fc.bigInt(-2n, 2n),
    }),
  },
);
/** durante a captação: passos curtos, saltos raros */
const offeringDuringArb = makeOfferingActionArb(dtShortArb, 1);
/** depois: passos longos e saltos frequentes para as fronteiras (fim, janelas, carência, prazo final) */
const offeringAfterArb = makeOfferingActionArb(dtArb, 12);
type OfferingAction = typeof offeringDuringArb extends fc.Arbitrary<infer T> ? T : never;

const settlementActionArb = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      k: fc.constant("settle" as const),
      n: fc.oneof(fc.bigInt(0n, 3n), fc.constant(MAX_UINT), fc.constant(MAX_UINT - 1n)),
      dt: fc.bigInt(1n, 3_600n),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ k: fc.constant("claimTokens" as const), i: invArb, holder: holderArb, dt: fc.bigInt(1n, 3_600n) }),
  },
);
type SettlementAction = typeof settlementActionArb extends fc.Arbitrary<infer T> ? T : never;

const amountArb = fc.oneof(
  { weight: 3, arbitrary: fc.bigInt(0n, 5_000n) }, // poucos wei: estresse de arredondamento
  { weight: 4, arbitrary: fc.bigInt(1n, 10n ** 24n) },
  { weight: 1, arbitrary: fc.bigInt(10n ** 24n, 2n ** 110n) },
);
const fracArb = fc.oneof(
  { weight: 6, arbitrary: fc.bigInt(0n, 1000n) },
  { weight: 1, arbitrary: fc.constant(1001n) }, // saldo + 1: deve reverter
);
const revenueActionArb = fc.oneof(
  { weight: 5, arbitrary: fc.record({ k: fc.constant("distribute" as const), amount: amountArb, dt: dtArb }) },
  { weight: 6, arbitrary: fc.record({ k: fc.constant("transfer" as const), from: anyAccArb, to: anyAccArb, frac: fracArb, dt: dtArb }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("approve" as const), owner: anyAccArb, spender: anyAccArb, amount: fc.oneof(fc.bigInt(0n, 2n ** 64n), fc.constant(MAX_UINT)), dt: dtArb }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant("transferFrom" as const), spender: anyAccArb, from: anyAccArb, to: anyAccArb, frac: fracArb, dt: dtArb }) },
  { weight: 4, arbitrary: fc.record({ k: fc.constant("claim" as const), i: anyAccArb, dt: dtArb }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("recover" as const), lost: anyAccArb, to: anyAccArb, dt: dtArb }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("pause" as const), on: fc.boolean(), dt: dtArb }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant("kyc" as const), i: invArb, revoke: fc.boolean(), validity: fc.bigInt(1n, 40n * DAY), dt: dtArb }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("donate" as const), amount: fc.bigInt(1n, 10n ** 21n), dt: dtArb }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("rescue" as const), extra: fc.bigInt(-3n, 3n), dt: dtArb }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("warp" as const), dt: dtArb }) },
);
type RevenueAction = typeof revenueActionArb extends fc.Arbitrary<infer T> ? T : never;

// ─── Ambiente de uma execução ───────────────────────────────────────────────────────────────

class Run {
  accounts: HardhatEthersSigner[];
  m: Model;
  initialUsdt = new Map<string, bigint>();
  log: string[] = [];

  constructor(
    public f: Fx,
    clock: bigint,
  ) {
    // 6 investidores com KYC + 2 carteiras que nunca recebem KYC
    this.accounts = [...f.investors, f.outsider, f.outsider2];
    this.m = new Model(
      {
        price: f.params.price,
        min: f.params.minCotas,
        maxPer: f.params.maxCotasPerInvestor,
        soft: f.params.softCapCotas,
        hard: f.params.hardCapCotas,
        start: f.startTime,
        end: f.endTime,
        w: f.params.withdrawalWindow,
        maxSupply: f.params.maxSupply,
      },
      clock,
    );
  }

  static async create(name: FixtureName) {
    const f = await loadFixture(FIXTURES[name]);
    const r = new Run(f, BigInt(await time.latest()));
    for (const inv of f.investors) {
      const [registered, , expiresAt] = await f.registry.investorOf(inv.address);
      r.m.kycExpiry.set(inv.address, registered ? expiresAt : 0n);
    }
    for (const a of r.accounts) r.initialUsdt.set(a.address, await f.usdt.balanceOf(a.address));
    return r;
  }

  addr = (i: number) => this.accounts[i].address;
  /** Com `holder`, troca o índice por um investidor com posição na oferta (se existir). */
  target(i: number, holder: boolean) {
    if (!holder) return i;
    const holders = this.accounts.map((_, k) => k).filter((k) => this.m.position(this.addr(k)).cotas > 0n);
    return holders.length ? holders[i % holders.length] : i;
  }
  next(dt: bigint) {
    this.m.clock += dt;
    return this.m.clock;
  }

  // ── KYC (comum às duas fases) ──
  async kyc(a: { i: number; revoke: boolean; validity: bigint; dt: bigint }) {
    const { f, m } = this;
    const who = this.addr(a.i);
    const t = this.next(a.dt);
    if (a.revoke) {
      const r = await exec(t, () => f.registry.connect(f.compliance).removeInvestor(who, GAS));
      expectOutcome(`removeInvestor(${a.i})`, m.get(m.kycExpiry, who) > 0n, r);
      if (r.ok) m.kycExpiry.set(who, 0n);
    } else {
      const exp = t + a.validity;
      const r = await exec(t, () => f.registry.connect(f.compliance).setInvestor(who, COUNTRY_BR, exp, GAS));
      expectOutcome(`setInvestor(${a.i})`, true, r);
      m.kycExpiry.set(who, exp);
    }
  }

  // ── Fase 1: oferta ──
  async offeringStep(a: OfferingAction) {
    const { f, m } = this;
    const o = f.offering;
    this.log.push(JSON.stringify(a, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
    switch (a.k) {
      case "commit": {
        const who = this.addr(a.i);
        const t = this.next(a.dt);
        const p = m.position(who);
        const remaining = m.p.hard - m.sold;
        const room = m.p.maxPer - p.cotas;
        const space = room < remaining ? room : remaining;
        const cotas =
          a.q.kind === "abs" ? a.q.n : a.q.kind === "room" ? space : a.q.kind === "remaining" ? remaining : (space * a.q.n) / 1000n;
        const okExpected =
          !m.offeringPaused &&
          m.state(t) === 1n &&
          m.verified(who, t) &&
          !m.hasWithdrawn.has(who) &&
          cotas > 0n &&
          cotas <= remaining &&
          (cotas >= m.p.min || cotas === remaining) &&
          p.cotas + cotas <= m.p.maxPer;
        const r = await exec(t, () => o.connect(this.accounts[a.i]).commit(cotas, GAS));
        expectOutcome(`commit(${a.i}, ${cotas})`, okExpected, r);
        if (r.ok) {
          const cost = cotas * m.p.price;
          if (!m.listed.includes(who)) m.listed.push(who);
          p.cotas += cotas;
          p.paid += cost;
          p.tranches.push({ at: t, cotas });
          m.sold += cotas;
          m.raised += cost;
          m.latestCommitAt = t;
        }
        break;
      }
      case "withdraw": {
        const i = this.target(a.i, a.holder);
        const who = this.addr(i);
        const t = this.next(a.dt);
        const s = m.state(t);
        const p = m.position(who);
        const { cotas, keep } = m.withdrawable(who, t);
        const okExpected = s !== 4n && s !== 5n && p.cotas > 0n && cotas > 0n;
        const r = await exec(t, () => o.connect(this.accounts[i]).withdraw(GAS));
        expectOutcome(`withdraw(${i})`, okExpected, r);
        if (r.ok) {
          p.tranches = p.tranches.slice(0, keep);
          p.cotas -= cotas;
          p.paid -= cotas * m.p.price;
          m.sold -= cotas;
          m.raised -= cotas * m.p.price;
          m.hasWithdrawn.add(who);
        }
        break;
      }
      case "refund": {
        const i = this.target(a.i, a.holder);
        const who = this.addr(i);
        const t = this.next(a.dt);
        const s = m.state(t);
        const p = m.position(who);
        const okExpected = (s === 3n || s === 5n) && p.paid > 0n;
        const r = await exec(t, () =>
          a.self ? o.connect(this.accounts[i]).refund(GAS) : o.connect(f.outsider).refundFor(who, GAS),
        );
        expectOutcome(`refund(${i})`, okExpected, r);
        if (r.ok) {
          m.sold -= p.cotas;
          m.raised -= p.paid;
          p.cotas = 0n;
          p.paid = 0n;
          p.refunded = true;
        }
        break;
      }
      case "finalize": {
        const t = this.next(a.dt);
        const closes = m.closesAt();
        const okExpected = m.state(t) === 2n && t > closes && (a.admin || t > closes + GRACE);
        const r = await exec(t, () => o.connect(a.admin ? f.admin : f.outsider).finalize(GAS));
        expectOutcome(`finalize(admin=${a.admin})`, okExpected, r);
        if (r.ok) {
          m.finalized = true;
          m.treasuryReceived = m.raised;
        }
        break;
      }
      case "cancel": {
        const t = this.next(a.dt);
        const r = await exec(t, () => o.connect(f.admin).cancel(GAS));
        expectOutcome("cancel", !m.finalized && !m.cancelled, r);
        if (r.ok) m.cancelled = true;
        break;
      }
      case "pause": {
        const t = this.next(a.dt);
        const r = await exec(t, () => (a.on ? o.connect(f.pauser).pause(GAS) : o.connect(f.pauser).unpause(GAS)));
        expectOutcome(`offering.pause(${a.on})`, a.on !== m.offeringPaused, r);
        if (r.ok) m.offeringPaused = a.on;
        break;
      }
      case "kyc":
        await this.kyc(a);
        break;
      case "donate": {
        const t = this.next(a.dt);
        const r = await exec(t, () => f.usdt.connect(f.donor).transfer(o.getAddress(), a.amount, GAS));
        expectOutcome("doação à oferta", true, r);
        m.offeringSurplus += a.amount;
        break;
      }
      case "rescue": {
        const t = this.next(a.dt);
        const amount = m.offeringSurplus + a.extra;
        const okExpected = amount > 0n && amount <= m.offeringSurplus;
        if (amount < 0n) break;
        const r = await exec(t, () => o.connect(f.admin).rescueTokens(f.usdt.getAddress(), f.admin.address, amount, GAS));
        expectOutcome(`offering.rescueTokens(${amount})`, okExpected, r);
        if (r.ok) m.offeringSurplus -= amount;
        break;
      }
      case "settle": {
        const t = this.next(a.dt);
        const okExpected = m.finalized && !m.settlementCompleted && a.n > 0n;
        const r = await exec(t, () => o.connect(f.outsider).settle(a.n, GAS));
        expectOutcome(`settle(${a.n})`, okExpected, r);
        if (r.ok) {
          const len = BigInt(m.listed.length);
          const end = a.n >= len - m.settleCursor ? len : m.settleCursor + a.n;
          for (let k = m.settleCursor; k < end; k++) this.deliver(m.listed[Number(k)]);
          m.settleCursor = end;
          this.maybeComplete();
        }
        break;
      }
      case "claimTokens": {
        const i = this.target(a.i, a.holder);
        const who = this.addr(i);
        const t = this.next(a.dt);
        const p = m.position(who);
        const okExpected = m.finalized && p.cotas > 0n && !p.settled;
        const r = await exec(t, () => o.connect(this.accounts[i]).claimTokens(GAS));
        expectOutcome(`claimTokens(${i})`, okExpected, r);
        if (r.ok) {
          this.deliver(who);
          this.maybeComplete();
        }
        break;
      }
      case "warp": {
        const t = this.next(a.dt);
        await time.increaseTo(t);
        break;
      }
      case "jump": {
        const base = {
          start: m.p.start,
          end: m.p.end,
          closes: m.closesAt(),
          grace: m.closesAt() + GRACE,
          deadline: m.finalizeDeadline(),
        }[a.to];
        // a próxima ação roda em clock + dt (dt ≥ 1): deixa o relógio 1 s antes do alvo
        const target = base + a.off - 1n;
        if (target > m.clock) {
          m.clock = target;
          await time.increaseTo(target);
        }
        break;
      }
    }
    await this.checkOffering();
  }

  deliver(who: string) {
    const p = this.m.position(who);
    if (p.cotas === 0n || p.settled) return;
    p.settled = true;
    this.m.delivered += p.cotas;
    this.m.move(null, who, p.cotas);
  }
  maybeComplete() {
    if (!this.m.settlementCompleted && this.m.delivered === this.m.sold) this.m.settlementCompleted = true;
  }

  async checkOffering() {
    const { f, m } = this;
    const o = f.offering;
    const oAddr = await o.getAddress();
    const [sold, raised, count, delivered, finalized, cancelled, completed, cursor, escrow, supply, treasury] =
      await Promise.all([
        o.cotasSold(),
        o.totalRaised(),
        o.investorCount(),
        o.cotasDelivered(),
        o.finalized(),
        o.cancelled(),
        o.settlementCompleted(),
        o.settleCursor(),
        f.usdt.balanceOf(oAddr),
        f.token.totalSupply(),
        f.usdt.balanceOf(f.treasury.address),
      ]);
    let sumCotas = 0n;
    let sumPaid = 0n;
    let active = 0n;
    const views = await Promise.all(
      this.accounts.map((s) => Promise.all([o.commitmentOf(s.address), o.tranchesOf(s.address), f.token.balanceOf(s.address)])),
    );
    views.forEach(([c, tranches, bal], idx) => {
      const who = this.addr(idx);
      const p = m.position(who);
      expect(c.cotas, `cotas(${idx})`).to.equal(p.cotas);
      expect(c.paid, `paid(${idx})`).to.equal(p.paid);
      expect(c.paid).to.equal(c.cotas * m.p.price);
      expect(c.settled).to.equal(p.settled);
      expect(c.cotas <= m.p.maxPer, "posição acima do teto por investidor").to.equal(true);
      expect(tranches.reduce((acc, tr) => acc + tr.cotas, 0n), `Σ tranches(${idx})`).to.equal(c.cotas);
      expect(bal, `cotas emitidas a ${idx}`).to.equal(m.get(m.bal, who));
      if (idx >= N_INV) expect(bal, "carteira sem KYC com cotas").to.equal(0n);
      sumCotas += c.cotas;
      sumPaid += c.paid;
      if (c.cotas > 0n) active++;
    });
    expect(sold).to.equal(m.sold);
    expect(sold).to.equal(sumCotas);
    expect(raised).to.equal(m.raised);
    expect(raised).to.equal(sumPaid);
    expect(count).to.equal(active);
    expect(sold <= m.p.hard, "cotasSold > hardcap").to.equal(true);
    expect(finalized).to.equal(m.finalized);
    expect(cancelled).to.equal(m.cancelled);
    expect(completed).to.equal(m.settlementCompleted);
    expect(cursor).to.equal(m.settleCursor);
    expect(delivered).to.equal(m.delivered);
    expect(supply, "supply = cotas entregues").to.equal(delivered);
    expect(supply <= sold && supply <= m.p.maxSupply).to.equal(true);
    expect(await f.token.mintingFinished()).to.equal(m.settlementCompleted);
    // o escrow sempre cobre todos os reembolsos devidos (+ excedente doado, resgatável)
    expect(escrow, "saldo do escrow").to.equal((m.finalized ? 0n : m.raised) + m.offeringSurplus);
    expect(treasury, "tesouraria recebe exatamente o captado, uma vez").to.equal(m.treasuryReceived);
    expect(await o.state()).to.equal(m.state(BigInt(await time.latest())));
  }

  /** Encerra a oferta de forma determinística: finaliza e liquida, ou reembolsa todos. */
  async drainOffering(settlementPlan: SettlementAction[] = []) {
    const { f, m } = this;
    const o = f.offering;
    if (m.offeringPaused) await this.offeringStep({ k: "pause", on: false, dt: 1n });
    for (let guard = 0; guard < 8 && !m.finalized; guard++) {
      const t = m.clock + 1n;
      const s = m.state(t);
      if (s === 3n || s === 5n) break;
      if (s === 0n) await this.offeringStep({ k: "warp", dt: m.p.start - m.clock });
      else if (s === 1n) await this.offeringStep({ k: "warp", dt: m.p.end - m.clock + 1n });
      else if (t <= m.closesAt()) await this.offeringStep({ k: "warp", dt: m.closesAt() - m.clock });
      else await this.offeringStep({ k: "finalize", admin: true, dt: 1n });
    }
    if (m.finalized) {
      // entrega em ordem aleatória: lotes pequenos, autoliquidação individual, lote "infinito"
      for (const a of settlementPlan) await this.offeringStep(a);
      if (!m.settlementCompleted) await this.offeringStep({ k: "settle", n: MAX_UINT, dt: 1n });
      expect(m.settlementCompleted).to.equal(true);
      for (let i = 0; i < N_INV; i++) {
        const p = m.position(this.addr(i));
        expect(await f.token.balanceOf(this.addr(i))).to.equal(p.cotas);
        // cada investidor pagou exatamente cotas × preço
        expect(await f.usdt.balanceOf(this.addr(i))).to.equal(this.initialUsdt.get(this.addr(i))! - p.paid);
      }
      expect(await f.token.totalSupply()).to.equal(m.sold);
    } else {
      const s = m.state(m.clock + 1n);
      expect(s === 3n || s === 5n, `estado inesperado no fim: ${s}`).to.equal(true);
      for (let i = 0; i < N_INV; i++) {
        if (m.position(this.addr(i)).paid > 0n) await this.offeringStep({ k: "refund", i, holder: false, self: false, dt: 1n });
      }
      // oferta que falhou: 100 % devolvido a todos, escrow só com o excedente doado
      for (let i = 0; i < N_INV; i++) {
        expect(await f.usdt.balanceOf(this.addr(i)), `reembolso integral(${i})`).to.equal(this.initialUsdt.get(this.addr(i)));
      }
      expect(await f.usdt.balanceOf(await o.getAddress())).to.equal(m.offeringSurplus);
      expect(await f.token.totalSupply()).to.equal(0n);
    }
  }

  // ── Fase 2: receita ──
  async revenueStep(a: RevenueAction) {
    const { f, m } = this;
    const tk = f.token;
    this.log.push(JSON.stringify(a, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
    switch (a.k) {
      case "distribute": {
        const t = this.next(a.dt);
        const okExpected = !m.tokenPaused && a.amount > 0n && m.supply > 0n;
        const r = await exec(t, () => tk.connect(f.distributor).distribute(a.amount, ethers.ZeroHash, GAS));
        expectOutcome(`distribute(${a.amount})`, okExpected, r);
        if (r.ok) {
          const mag = a.amount * M + m.rem;
          m.mRPS += mag / m.supply;
          m.rem = mag % m.supply;
          m.totalDistributed += a.amount;
          for (const acc of this.accounts) {
            m.entTimesS.set(acc.address, m.get(m.entTimesS, acc.address) + a.amount * m.get(m.bal, acc.address));
          }
        }
        break;
      }
      case "transfer":
      case "transferFrom": {
        const from = this.addr(a.from);
        const to = this.addr(a.to);
        const t = this.next(a.dt);
        const bal = m.get(m.bal, from);
        const v = a.frac > 1000n ? bal + 1n : (bal * a.frac) / 1000n;
        let okExpected = !m.tokenPaused && m.verified(from, t) && m.verified(to, t) && v <= bal;
        let r;
        if (a.k === "transfer") {
          r = await exec(t, () => tk.connect(this.accounts[a.from]).transfer(to, v, GAS));
        } else {
          const spender = this.addr(a.spender);
          const key = `${from}>${spender}`;
          okExpected = okExpected && m.get(m.allowance, key) >= v;
          r = await exec(t, () => tk.connect(this.accounts[a.spender]).transferFrom(from, to, v, GAS));
          if (r.ok && m.get(m.allowance, key) !== MAX_UINT) m.allowance.set(key, m.get(m.allowance, key) - v);
        }
        expectOutcome(`${a.k}(${a.from}→${a.to}, ${v})`, okExpected, r);
        if (r.ok) m.move(from, to, v);
        break;
      }
      case "approve": {
        const t = this.next(a.dt);
        const r = await exec(t, () => tk.connect(this.accounts[a.owner]).approve(this.addr(a.spender), a.amount, GAS));
        expectOutcome("approve", true, r);
        m.allowance.set(`${this.addr(a.owner)}>${this.addr(a.spender)}`, a.amount);
        break;
      }
      case "claim": {
        const who = this.addr(a.i);
        const t = this.next(a.dt);
        const amount = m.claimable(who);
        const okExpected = !m.tokenPaused && m.verified(who, t) && amount > 0n;
        const r = await exec(t, () => tk.connect(this.accounts[a.i]).claim(GAS));
        expectOutcome(`claim(${a.i})`, okExpected, r);
        if (r.ok) {
          m.claimed.set(who, m.get(m.claimed, who) + amount);
          m.totalClaimed += amount;
        }
        break;
      }
      case "recover": {
        const lost = this.addr(a.lost);
        const to = this.addr(a.to);
        const t = this.next(a.dt);
        const v = m.get(m.bal, lost);
        const okExpected = lost !== to && m.verified(to, t) && (v > 0n || m.claimable(lost) > 0n);
        const r = await exec(t, () => tk.connect(f.admin).recover(lost, to, GAS));
        expectOutcome(`recover(${a.lost}→${a.to})`, okExpected, r);
        if (r.ok) {
          if (v > 0n) m.move(lost, to, v);
          const keep = m.get(m.claimed, lost) * M;
          const moved = m.get(m.corr, lost) - keep;
          m.corr.set(lost, keep);
          m.corr.set(to, m.get(m.corr, to) + moved);
          const S = m.supply;
          m.entTimesS.set(to, m.get(m.entTimesS, to) + m.get(m.entTimesS, lost) - m.get(m.claimed, lost) * S);
          m.entTimesS.set(lost, m.get(m.claimed, lost) * S);
        }
        break;
      }
      case "pause": {
        const t = this.next(a.dt);
        const r = await exec(t, () => (a.on ? tk.connect(f.pauser).pause(GAS) : tk.connect(f.pauser).unpause(GAS)));
        expectOutcome(`token.pause(${a.on})`, a.on !== m.tokenPaused, r);
        if (r.ok) m.tokenPaused = a.on;
        break;
      }
      case "kyc":
        await this.kyc(a);
        break;
      case "donate": {
        const t = this.next(a.dt);
        const r = await exec(t, () => f.usdt.connect(f.donor).transfer(tk.getAddress(), a.amount, GAS));
        expectOutcome("doação ao token", true, r);
        m.tokenSurplus += a.amount;
        break;
      }
      case "rescue": {
        const t = this.next(a.dt);
        const amount = m.tokenSurplus + a.extra;
        if (amount < 0n) break;
        const r = await exec(t, () => tk.connect(f.admin).rescueTokens(f.usdt.getAddress(), f.admin.address, amount, GAS));
        expectOutcome(`token.rescueTokens(${amount})`, amount > 0n && amount <= m.tokenSurplus, r);
        if (r.ok) m.tokenSurplus -= amount;
        break;
      }
      case "warp": {
        await time.increaseTo(this.next(a.dt));
        break;
      }
    }
    await this.checkToken();
  }

  async checkToken() {
    const { f, m } = this;
    const tk = f.token;
    const [td, tc, supply, rps, usdtInToken] = await Promise.all([
      tk.totalDistributed(),
      tk.totalClaimed(),
      tk.totalSupply(),
      tk.magnifiedRevenuePerShare(),
      f.usdt.balanceOf(tk.getAddress()),
    ]);
    expect(td).to.equal(m.totalDistributed);
    expect(tc).to.equal(m.totalClaimed);
    expect(supply).to.equal(m.supply);
    expect(rps).to.equal(m.mRPS);
    expect(supply <= m.p.maxSupply, "supply > maxSupply").to.equal(true);
    const rows = await Promise.all(
      this.accounts.map((s) =>
        Promise.all([tk.balanceOf(s.address), tk.claimed(s.address), tk.claimable(s.address), tk.accumulativeRevenueOf(s.address)]),
      ),
    );
    let sumBal = 0n;
    let sumClaimed = 0n;
    let sumClaimable = 0n;
    rows.forEach(([bal, claimed, claimable, accum], idx) => {
      const who = this.addr(idx);
      expect(bal, `saldo(${idx})`).to.equal(m.get(m.bal, who));
      expect(claimed, `claimed(${idx})`).to.equal(m.get(m.claimed, who));
      expect(claimable, `claimable(${idx})`).to.equal(m.claimable(who));
      expect(accum).to.equal(claimable + claimed);
      if (idx >= N_INV) expect(bal, "carteira sem KYC com cotas").to.equal(0n);
      if (supply > 0n) {
        // parte pró-rata exata (arredondada para baixo): nunca mais, no máximo 1 unidade a menos
        const exact = m.get(m.entTimesS, who) / supply;
        expect(accum <= exact, `conta ${idx} recebeu mais que a parte pró-rata (${accum} > ${exact})`).to.equal(true);
        expect(accum + 1n >= exact, `conta ${idx} perdeu mais de 1 unidade (${accum} vs ${exact})`).to.equal(true);
      }
      sumBal += bal;
      sumClaimed += claimed;
      sumClaimable += claimable;
    });
    expect(sumBal, "Σ saldos = supply").to.equal(supply);
    expect(sumClaimed).to.equal(tc);
    const dust = td - sumClaimed - sumClaimable;
    expect(dust >= 0n, "Σ sacado + Σ sacável > distribuído").to.equal(true);
    expect(dust <= BigInt(this.accounts.length), `poeira ${dust} > nº de contas`).to.equal(true);
    // a receita reservada está sempre no contrato; doações ficam como excedente resgatável
    expect(usdtInToken, "saldo de USDT do token").to.equal(td - tc + m.tokenSurplus);
  }

  /** Todos renovam o KYC e sacam: no contrato sobra só poeira + excedente. */
  async drainRevenue() {
    const { m } = this;
    if (m.tokenPaused) await this.revenueStep({ k: "pause", on: false, dt: 1n });
    for (let i = 0; i < N_INV; i++) await this.kyc({ i, revoke: false, validity: 365n * DAY, dt: 1n });
    for (let i = 0; i < N_INV; i++) {
      if (m.claimable(this.addr(i)) > 0n) await this.revenueStep({ k: "claim", i, dt: 1n });
    }
    const left = (await this.f.usdt.balanceOf(this.f.token.getAddress())) - m.tokenSurplus;
    expect(left >= 0n && left <= BigInt(this.accounts.length), `sobra ${left}`).to.equal(true);
  }
}

// ─── Propriedades ───────────────────────────────────────────────────────────────────────────

function params<T>(runs: number): fc.Parameters<T> {
  return { numRuns: runs, seed: SEED, verbose: 1, endOnFailure: process.env.FC_SHRINK !== "true" };
}

describe("Invariantes (fast-check, baseados em modelo)", function () {
  this.timeout(600_000);

  after(() => {
    if (process.env.FC_STATS !== "true") return;
    console.log([...STATS.entries()].sort().map(([k, v]) => `    ${k}: ${v}`).join("\n"));
  });

  it("ciclo de vida completo: oferta (aportes/desistências/pausa/KYC/doações) → finalize/settle ou reembolso → receita", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<FixtureName>("A", "A", "B", "C"),
        fc.boolean(),
        fc.array(offeringDuringArb, { minLength: 5, maxLength: 35 }),
        fc.array(offeringAfterArb, { maxLength: 12 }),
        fc.array(settlementActionArb, { maxLength: 6 }),
        fc.array(revenueActionArb, { maxLength: 20 }),
        async (name, startOpen, during, after, settlementPlan, revenueActions) => {
          const run = await Run.create(name);
          try {
            // metade das execuções começa já com a captação aberta (a outra explora o estado Pending)
            if (startOpen) await run.offeringStep({ k: "warp", dt: run.m.p.start - run.m.clock });
            for (const a of [...during, ...after]) await run.offeringStep(a);
            await run.drainOffering(settlementPlan);
            if (run.m.settlementCompleted) {
              for (const a of revenueActions) await run.revenueStep(a);
              await run.drainRevenue();
            }
          } catch (e) {
            (e as Error).message += `\n  config ${name}; últimas ações:\n  ${run.log.slice(-8).join("\n  ")}`;
            throw e;
          }
        },
      ),
      params(RUNS_LIFECYCLE),
    );
  });

  it("receita: distribuições (1 wei a 2^110), transferências, transferFrom, saques, recuperações, pausa e KYC", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<FixtureName>("A", "C"),
        fc.array(fc.tuple(invArb, fc.bigInt(0n, 1000n)), { minLength: 1, maxLength: 6 }),
        fc.array(revenueActionArb, { minLength: 10, maxLength: 45 }),
        async (name, buys, revenueActions) => {
          const run = await Run.create(name);
          try {
            // posições aleatórias (cada investidor aporta uma fração do teto) e liquidação
            await run.offeringStep({ k: "warp", dt: run.m.p.start - run.m.clock });
            for (const [i, n] of buys) await run.offeringStep({ k: "commit", i, q: { kind: "frac" as const, n }, dt: 1n });
            // completa o softcap se preciso (a propriedade é sobre a receita, não sobre a captação)
            for (let i = 0; i < N_INV && run.m.sold < run.m.p.soft; i++) {
              if (run.m.position(run.addr(i)).cotas < run.m.p.maxPer) {
                await run.offeringStep({ k: "commit", i, q: { kind: "room", n: 0n }, dt: 1n });
              }
            }
            await run.drainOffering();
            expect(run.m.settlementCompleted).to.equal(true);
            for (const a of revenueActions) await run.revenueStep(a);
            await run.drainRevenue();
          } catch (e) {
            (e as Error).message += `\n  config ${name}; últimas ações:\n  ${run.log.slice(-8).join("\n  ")}`;
            throw e;
          }
        },
      ),
      params(RUNS_REVENUE),
    );
  });
});
