import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Address } from "viem";
import genesis from "@/data/deployments.json";

vi.mock("server-only", () => ({}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined) }) }));

/** Regras da página fechada do token AFERI: quem entra, o que a carteira pode assinar e a fase de cada compra. */
const A = genesis["202612"].aferi as Record<"token" | "vault" | "sale" | "router" | "founderLock", Address>;
const USDT = genesis["202612"].paymentToken as Address;
const STRANGER = "0x1111111111111111111111111111111111111111" as Address;

async function onChain(id: string) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CHAIN_ID", id);
  const { aferiContracts } = await import("@/lib/web3/deployments");
  const { checkAferiTx } = await import("@/lib/aferi/guard");
  return (functionName: string, address: Address, args: readonly unknown[] = [], approveAmount?: bigint) => checkAferiTx(aferiContracts(), { functionName, address, args, approveAmount });
}

afterEach(() => {
  vi.unstubAllEnvs();
  jar.clear();
});

describe("trava das transações do token", () => {
  it("cada operação só vai para o contrato dela", async () => {
    const check = await onChain("202612");
    expect(check("buy", A.sale, [10n, 10n])).toEqual([]);
    expect(check("cancel", A.sale, [1n])).toEqual([]);
    expect(check("settle", A.sale, [1n])).toEqual([]);
    expect(check("claimBonus", A.token)).toEqual([]);
    expect(check("redeem", A.vault, [10n, 9n])).toEqual([]);
    for (const [fn, wrong] of [["buy", A.vault], ["cancel", A.token], ["settle", STRANGER], ["claimBonus", A.sale], ["redeem", A.sale]] as const) expect(check(fn, wrong), fn).toContain("target");
  });

  it("função fora da lista é recusada, mesmo no contrato certo", async () => {
    const check = await onChain("202612");
    for (const [fn, address] of [["transfer", A.token], ["approve", A.token], ["rescueTokens", A.sale]] as const) expect(check(fn, address, [STRANGER, 1n])).not.toEqual([]);
  });

  it("autoriza USDT só para a venda e só no valor mostrado", async () => {
    const check = await onChain("202612");
    expect(check("approve", USDT, [A.sale, 105n], 105n)).toEqual([]);
    expect(check("approve", USDT, [STRANGER, 105n], 105n)).toContain("spender");
    expect(check("approve", USDT, [A.vault, 105n], 105n)).toContain("spender");
    expect(check("approve", USDT, [A.sale, 106n], 105n)).toContain("amount");
    expect(check("approve", USDT, [A.sale, 0n], 0n)).toContain("amount");
    expect(check("approve", USDT, [A.sale, 2n ** 256n - 1n], 2n ** 256n - 1n)).toContain("unlimited");
  });

  it("fora da rede de teste da Aferi nada é assinado", async () => {
    for (const id of ["56", "97"]) expect((await onChain(id))("buy", A.sale, [10n, 10n])).toContain("chain");
  });
});

describe("acesso fechado", () => {
  const CODE = "codigo-de-teste-com-muita-entropia";
  const HASH = createHash("sha256").update(CODE).digest("hex");
  async function access(chain: string, hash: string | undefined, cookie?: string) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_CHAIN_ID", chain);
    vi.stubEnv("AFERI_TOKEN_ACCESS_SHA256", hash);
    const m = await import("@/lib/aferi/access");
    if (cookie !== undefined) jar.set(m.TOKEN_COOKIE, cookie);
    return m;
  }

  it("entra quem tem o código; sem código ou com outro, não", async () => {
    expect(await (await access("202612", HASH, CODE)).hasTokenAccess()).toBe(true);
    expect(await (await access("202612", HASH, "outro")).hasTokenAccess()).toBe(false);
    jar.clear();
    expect(await (await access("202612", HASH)).hasTokenAccess()).toBe(false);
  });

  it("sem o código configurado ninguém entra", async () => {
    for (const hash of [undefined, "", "abc", createHash("sha256").update("").digest("hex")]) {
      expect(await (await access("202612", hash, "")).hasTokenAccess()).toBe(false);
      expect(await (await access("202612", hash, "abc")).hasTokenAccess()).toBe(false);
    }
  });

  it("fora da rede de teste da Aferi a página não existe nem com o código", async () => {
    expect(await (await access("97", HASH, CODE)).hasTokenAccess()).toBe(false);
    expect(await (await access("56", HASH, CODE)).hasTokenAccess()).toBe(false);
  });

  it("o link troca o código por um cookie que o navegador não expõe e some do endereço", async () => {
    await access("202612", HASH);
    const { GET } = await import("@/app/token/entrar/route");
    const ok = await GET(new Request(`https://site.example/token/entrar?codigo=${CODE}`));
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe("/token");
    expect(ok.headers.get("set-cookie")).toMatch(new RegExp(`=${CODE};.*HttpOnly`, "i"));
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(ok.headers.get("referrer-policy")).toBe("no-referrer");
    const bad = await GET(new Request("https://site.example/token/entrar?codigo=outro"));
    expect(bad.status).toBe(303);
    expect(bad.headers.get("set-cookie")).toBeNull();
  });
});

describe("fase de cada compra", () => {
  const WINDOW = 600;
  const bought = { boughtAt: 1_000, status: 0 };
  async function stage(status: number, openingState: number, now: number, stopped = false) {
    const { purchaseStage } = await import("@/lib/aferi/model");
    return purchaseStage({ ...bought, status }, openingState, now, WINDOW, stopped);
  }

  it("dentro do prazo dá para desistir, com ou sem meta batida", async () => {
    expect(await stage(0, 0, 1_600)).toBe("cancellable");
    expect(await stage(0, 2, 1_600)).toBe("cancellable");
  });

  it("passado o prazo, espera a meta ou libera a entrega", async () => {
    expect(await stage(0, 0, 1_601)).toBe("waiting");
    expect(await stage(0, 1, 1_601)).toBe("waiting");
    expect(await stage(0, 2, 1_601)).toBe("deliverable");
  });

  it("rodada sem meta devolve na hora; compra encerrada não muda mais", async () => {
    expect(await stage(0, 3, 1_001)).toBe("refundable");
    expect(await stage(1, 2, 9_999)).toBe("delivered");
    expect(await stage(2, 2, 9_999)).toBe("cancelled");
    expect(await stage(3, 3, 9_999)).toBe("refunded");
  });

  it("entrega parada por queda do cofre: dá para desistir mesmo depois do prazo", async () => {
    for (const openingState of [0, 1, 2]) expect(await stage(0, openingState, 1_601, true)).toBe("stopped");
    expect(await stage(0, 2, 1_600, true)).toBe("cancellable");
    expect(await stage(0, 3, 1_601, true)).toBe("refundable");
    expect(await stage(1, 2, 1_601, true)).toBe("delivered");
  });
});

describe("conta da compra", () => {
  const E18 = 10n ** 18n;
  const PRICE = 1_050_000_000_000_000_000n;

  it("reparte o pagamento entre o cofre e a Aferi, arredondando a favor do cofre como o contrato", async () => {
    const { splitPayment } = await import("@/lib/aferi/model");
    expect(splitPayment(100n * E18, PRICE, E18)).toEqual({ total: 105n * E18, vault: 100n * E18, aferi: 5n * E18 });
    expect(splitPayment(1n, PRICE, E18 + 1n)).toEqual({ total: 2n, vault: 2n, aferi: 0n });
  });

  it("cofre valendo mais que o preço da rodada: tudo vai para o cofre", async () => {
    const { splitPayment } = await import("@/lib/aferi/model");
    expect(splitPayment(100n * E18, PRICE, 2n * E18)).toEqual({ total: 105n * E18, vault: 105n * E18, aferi: 0n });
  });

  it("diz o que impede a compra, na ordem em que o contrato confere", async () => {
    const { buyIssue } = await import("@/lib/aferi/model");
    const ok = { minPurchase: 10n * E18, remaining: 1_000n * E18, room: 200n * E18, price: PRICE, balance: 1_000n * E18 };
    expect(buyIssue(100n * E18, ok)).toBeNull();
    expect(buyIssue(1_001n * E18, ok)).toBe("remaining");
    expect(buyIssue(9n * E18, ok)).toBe("minimum");
    expect(buyIssue(201n * E18, ok)).toBe("room");
    expect(buyIssue(100n * E18, { ...ok, balance: 104n * E18 })).toBe("balance");
    // o resto da rodada pode ser menor que o mínimo, desde que seja levado inteiro
    expect(buyIssue(9n * E18, { ...ok, remaining: 9n * E18 })).toBeNull();
  });
});

describe("motivos de recusa", () => {
  it("todo erro que quem tem token pode encontrar tem uma frase própria", async () => {
    const { aferiSaleAbi, aferiTokenAbi, aferiVaultAbi } = await import("@/lib/web3/abi");
    const { AFERI_ERRORS } = await import("@/lib/aferi/errors");
    const { getDict } = await import("@/i18n/dicts");
    // só aparecem para quem administra, na publicação ou no meio de uma chamada entre contratos
    const internal =
      /^(AccessControl|SafeCast|SafeERC20|ReentrancyGuard|ERC20Invalid|Invalid|Missing|Offering|Only|Plant|Position|Performance|Program|Recovery|Capital|NothingSold|NothingToCollect|NothingToRecover|Already|TooMany|Unknown|Insufficient(Cash|Surplus))|^(ExpectedPause|NotAllowed|NotSeeded|NotTheProgramSale|RoundAlreadyOpen|RoundStillRunning|RoundTooSoon|SaleFinished|ScheduleExceedsCap|SharePriceTooLow|ZeroAddress|HurdleNotReached|PauseNotAvailable|RedemptionsAlreadyOpen|SeedTooSmall|NoPioneers|StillVerified)$/;
    const names = [...aferiSaleAbi, ...aferiTokenAbi, ...aferiVaultAbi].flatMap((x) => (x.type === "error" ? [x.name] : []));
    const known = { ...getDict("pt").tx.e, ...AFERI_ERRORS };
    expect([...new Set(names)].filter((n) => !internal.test(n) && !(n in known))).toEqual([]);
    expect(Object.keys(AFERI_ERRORS).filter((n) => !(names as string[]).includes(n)), "frase para erro que não existe").toEqual([]);
  });
});

describe("resgate", () => {
  it("mostra o que se recebe e a taxa de saída, arredondada a favor do cofre", async () => {
    const { redeemPreview } = await import("@/lib/aferi/model");
    const one = 10n ** 18n;
    expect(redeemPreview(100n * one, 2n * one, 300)).toEqual({ amount: 194n * one, fee: 6n * one });
    expect(redeemPreview(1n, one, 300)).toEqual({ amount: 0n, fee: 1n });
  });

  it("aceita receber no mínimo 99% do valor mostrado (as usinas perdem um pouco de valor a cada segundo)", async () => {
    const { minRedeem } = await import("@/lib/aferi/model");
    expect(minRedeem(1_000n)).toBe(990n);
    expect(minRedeem(1n)).toBe(0n);
  });
});
