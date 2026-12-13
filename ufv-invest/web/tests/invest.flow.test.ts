import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, encodeErrorResult, parseAbi, type Address } from "viem";
import { currentStep, INVEST_STEPS, stepProgress, stepStatus, type FlowInput } from "@/lib/invest/steps";
import { checkTx, checkWiring, GuardError, sameAddress, type ExpectedContracts } from "@/lib/invest/guard";
import { amountIssue, parseCotas, projectReturn, quickPicks, suggestedCotas } from "@/lib/invest/amount";
import { classifyTxError, humanizeTxError, type ErrorTexts } from "@/lib/invest/errors";
import { clearFlow, FLOW_TTL_MS, loadFlow, saveFlow, worthResuming } from "@/lib/invest/persist";
import { formatBnb, gasCostWei } from "@/lib/invest/gas";
import { buildPayload, cotasBand, FUNNEL_EVENTS, sanitizeProps } from "@/lib/analytics";
import { EventSchema } from "@/lib/analyticsStore";
import { pt } from "@/i18n/dict/pt";

const A = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;
const X: ExpectedContracts = { chainId: 97, offering: A(1), token: A(2), paymentToken: A(3), identityRegistry: A(4) };

describe("etapas do fluxo de investimento", () => {
  const base: FlowInput = { connected: true, wrongNetwork: false, signedIn: true, verified: true, amountOk: true, approved: false, committed: false };

  it("segue conectar → rede → login → KYC → valor → aprovação → aporte → recibo", () => {
    expect(currentStep({ ...base, connected: false })).toBe("connect");
    expect(currentStep({ ...base, wrongNetwork: true })).toBe("network");
    expect(currentStep({ ...base, signedIn: false, verified: false })).toBe("siwe");
    expect(currentStep({ ...base, verified: false })).toBe("kyc");
    expect(currentStep({ ...base, amountOk: false })).toBe("amount");
    expect(currentStep(base)).toBe("approve");
    expect(currentStep({ ...base, approved: true })).toBe("commit");
    expect(currentStep({ ...base, committed: true })).toBe("receipt");
  });

  it("KYC já aprovado on-chain dispensa o login por assinatura", () => {
    expect(currentStep({ ...base, signedIn: false, verified: true })).toBe("approve");
    expect(stepStatus("siwe", "approve")).toBe("done");
  });

  it("rede errada tem prioridade (nenhuma etapa adiante com a carteira em outra rede)", () => {
    expect(currentStep({ ...base, approved: true, wrongNetwork: true })).toBe("network");
  });

  it("status e progresso", () => {
    expect(stepStatus("connect", "kyc")).toBe("done");
    expect(stepStatus("kyc", "kyc")).toBe("current");
    expect(stepStatus("commit", "kyc")).toBe("todo");
    expect(stepProgress("connect")).toEqual({ n: 1, total: INVEST_STEPS.length, pct: 0 });
    expect(stepProgress("receipt").pct).toBe(100);
  });
});

describe("trava de contratos (deployments.json)", () => {
  it("aprovação: só USDT oficial, para a oferta oficial e do valor EXATO mostrado", () => {
    const ok = { kind: "approve" as const, chainId: 97, address: X.paymentToken, functionName: "approve", args: [X.offering, 100n], approveAmount: 100n };
    expect(checkTx(X, ok)).toEqual([]);
    expect(checkTx(X, { ...ok, address: A(99) })).toContain("target");
    expect(checkTx(X, { ...ok, args: [A(99), 100n] })).toContain("spender");
    expect(checkTx(X, { ...ok, args: [X.offering, 101n] })).toContain("amount");
    expect(checkTx(X, { ...ok, args: [X.offering, 2n ** 256n - 1n], approveAmount: 2n ** 256n - 1n })).toContain("unlimited");
    expect(checkTx(X, { ...ok, args: [X.offering, 0n], approveAmount: 0n })).toContain("amount");
    expect(checkTx(X, { ...ok, approveAmount: undefined })).toContain("amount");
    expect(checkTx(X, { ...ok, chainId: 56 })).toContain("chain");
    expect(checkTx(X, { ...ok, functionName: "increaseAllowance" })).toContain("function");
  });

  it("aporte/desistência/resgate só na oferta oficial; faucet só na testnet", () => {
    expect(checkTx(X, { kind: "commit", chainId: 97, address: X.offering, functionName: "commit", args: [10n] })).toEqual([]);
    expect(checkTx(X, { kind: "commit", chainId: 97, address: X.token, functionName: "commit", args: [10n] })).toContain("target");
    expect(checkTx(X, { kind: "claim", chainId: 97, address: X.offering, functionName: "claimTokens" })).toEqual([]);
    expect(checkTx(X, { kind: "faucet", chainId: 97, address: X.paymentToken, functionName: "faucet" })).toEqual([]);
    expect(checkTx({ ...X, chainId: 56 }, { kind: "faucet", chainId: 56, address: X.paymentToken, functionName: "faucet" })).toContain("faucet_mainnet");
    expect(checkTx(null, { kind: "commit", chainId: 97, address: X.offering, functionName: "commit" })).toEqual(["target"]);
  });

  it("fiação da oferta lida na chain precisa bater com a lista", () => {
    expect(checkWiring(X, {}).status).toBe("pending");
    expect(checkWiring(X, { token: X.token, paymentToken: X.paymentToken.toUpperCase().replace("0X", "0x"), identityRegistry: X.identityRegistry, hasCode: true })).toEqual({ status: "ok" });
    expect(checkWiring(X, { token: X.token, paymentToken: A(77), identityRegistry: X.identityRegistry, hasCode: true })).toEqual({ status: "mismatch", issues: ["wiring_payment"] });
    expect(checkWiring(X, { hasCode: false })).toEqual({ status: "mismatch", issues: ["no_code"] });
    expect(checkWiring(X, { token: A(5) }).status).toBe("mismatch");
  });

  it("sameAddress ignora caixa e rejeita lixo", () => {
    expect(sameAddress(X.offering, X.offering.toLowerCase())).toBe(true);
    expect(sameAddress("0x123", "0x123")).toBe(false);
    expect(sameAddress(undefined, X.offering)).toBe(false);
  });
});

describe("valor do aporte e retorno projetado", () => {
  it("lê o campo com segurança", () => {
    expect(parseCotas("10")).toBe(10);
    expect(parseCotas("1e5")).toBe(15);
    expect(parseCotas("-3")).toBe(3);
    expect(parseCotas("9".repeat(400))).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    expect(parseCotas(undefined)).toBe(0);
  });

  it("atalhos em reais viram cotas, sem repetição e dentro dos limites", () => {
    expect(quickPicks({ minCotas: 1, cotaPriceBRL: 1000 })).toEqual([
      { cotas: 1, brl: 1000 },
      { cotas: 5, brl: 5000 },
      { cotas: 10, brl: 10000 },
      { cotas: 25, brl: 25000 },
    ]);
    expect(quickPicks({ minCotas: 1, maxCotas: 8, cotaPriceBRL: 1000 }).map((q) => q.cotas)).toEqual([1, 5, 8]);
    expect(quickPicks({ minCotas: 1, cotaPriceBRL: 0 })).toEqual([]);
    expect(suggestedCotas({ minCotas: 1, cotaPriceBRL: 1000 })).toBe(10);
    expect(suggestedCotas({ minCotas: 20, cotaPriceBRL: 1000 })).toBe(20);
  });

  it("valida mínimo, teto por investidor (somando aportes), cotas restantes e saldo", () => {
    expect(amountIssue({ cotas: 0, minCotas: 1 })).toBe("zero");
    expect(amountIssue({ cotas: 1, minCotas: 2 })).toBe("belowMin");
    expect(amountIssue({ cotas: 5, minCotas: 1, maxPerInvestor: 10, alreadyCommitted: 6 })).toBe("aboveCap");
    expect(amountIssue({ cotas: 5, minCotas: 1, remaining: 4 })).toBe("soldOut");
    expect(amountIssue({ cotas: 5, minCotas: 1, balance: 9n, cost: 10n })).toBe("balance");
    expect(amountIssue({ cotas: 5, minCotas: 1, maxPerInvestor: 10, alreadyCommitted: 5, remaining: 5, balance: 10n, cost: 10n })).toBeNull();
  });

  it("projeção = cotas × renda média por cota (mensal e 12 meses)", () => {
    expect(projectReturn({ cotas: 10, cotaPriceBRL: 1000, monthlyPerCotaBRL: 12.5 })).toEqual({ monthly: 125, year: 1500, invested: 10000 });
    expect(projectReturn({ cotas: -1, cotaPriceBRL: 1000, monthlyPerCotaBRL: 12.5 }).monthly).toBe(0);
  });

  it("textos de retorno dizem 'projetado' e nunca 'garantido' (regra CVM)", () => {
    expect(pt.ix.amt.projTitle.toLowerCase()).toContain("projetado");
    expect(pt.ix.amt.cvm.toLowerCase()).toContain("não é promessa nem garantia");
    const all = JSON.stringify(pt.ix).toLowerCase();
    expect(all).not.toMatch(/retorno garantido|rendimento garantido|garantimos/);
  });
});

describe("erros humanizados", () => {
  const texts: ErrorTexts = { kinds: pt.ix.err, refused: pt.tx.refused, named: pt.tx.e as Record<string, string> };
  const revert = (name: string) => {
    const abi = parseAbi([`error ${name}()`]);
    const data = encodeErrorResult({ abi, errorName: name });
    return new BaseError("falhou", { cause: new ContractFunctionRevertedError({ abi, data, functionName: "commit" }) });
  };

  it("classifica rejeição, gás, saldo, nonce, rede e revert", () => {
    expect(classifyTxError(new UserRejectedRequestError(new Error("User rejected the request.")))).toEqual({ kind: "rejected" });
    expect(classifyTxError(Object.assign(new Error("x"), { code: 4001 })).kind).toBe("rejected");
    expect(classifyTxError(new Error("insufficient funds for gas * price + value")).kind).toBe("gas");
    expect(classifyTxError(new Error("nonce too low: next nonce 5, tx nonce 4")).kind).toBe("nonce");
    expect(classifyTxError(new Error("replacement transaction underpriced")).kind).toBe("nonce");
    expect(classifyTxError(new Error("HTTP request failed. Status: 502")).kind).toBe("network");
    expect(classifyTxError(new Error("The current chain of the wallet (id: 1) does not match the target chain")).kind).toBe("wrongChain");
    expect(classifyTxError(new GuardError(["target"])).kind).toBe("guard");
    expect(classifyTxError(revert("ERC20InsufficientBalance")).kind).toBe("balance");
    expect(classifyTxError(revert("BelowMinimum"))).toEqual({ kind: "revert", errorName: "BelowMinimum" });
    expect(classifyTxError(new Error("algo estranho")).kind).toBe("unknown");
  });

  it("monta a mensagem no idioma, sem vazar a mensagem crua", () => {
    expect(humanizeTxError({ kind: "rejected" }, texts)).toMatch(/Nada foi enviado/);
    expect(humanizeTxError({ kind: "revert", errorName: "BelowMinimum" }, texts)).toBe(pt.tx.e.BelowMinimum);
    expect(humanizeTxError({ kind: "revert", errorName: "Desconhecido" }, texts)).toBe("O contrato recusou a operação (Desconhecido).");
    expect(humanizeTxError({ kind: "unknown", detail: "0xdeadbeef stack" }, texts)).toBe(pt.ix.err.unknown);
  });
});

describe("recuperação de abandono (localStorage)", () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };

  it("salva só cotas + etapa (sem carteira) e expira em 7 dias", () => {
    const s = mem();
    saveFlow("ufv-x", { cotas: 12, step: "kyc" }, 1000, s);
    expect(JSON.parse(s.m.get("aferi:investir:ufv-x")!)).toEqual({ v: 1, cotas: 12, step: "kyc", at: 1000 });
    expect(loadFlow("ufv-x", 2000, s)).toEqual({ v: 1, cotas: 12, step: "kyc", at: 1000 });
    expect(loadFlow("ufv-x", 1000 + FLOW_TTL_MS, s)).toBeNull();
    expect(s.m.size).toBe(0);
  });

  it("ignora formato inválido e armazenamento indisponível", () => {
    const s = mem();
    s.setItem("aferi:investir:ufv-x", '{"v":1,"cotas":"x","step":"kyc","at":1}');
    expect(loadFlow("ufv-x", 2, s)).toBeNull();
    s.setItem("aferi:investir:ufv-x", "{lixo");
    expect(loadFlow("ufv-x", 2, s)).toBeNull();
    const broken = { getItem: () => { throw new Error("bloqueado"); }, setItem: () => { throw new Error("cheio"); }, removeItem: () => { throw new Error("x"); } };
    expect(loadFlow("ufv-x", 2, broken)).toBeNull();
    expect(() => saveFlow("ufv-x", { cotas: 1, step: "amount" }, 2, broken)).not.toThrow();
    expect(() => clearFlow("ufv-x", broken)).not.toThrow();
    expect(loadFlow("ufv-x", 2, null)).toBeNull();
  });

  it("só oferece retomar quando há progresso real", () => {
    expect(worthResuming(null, 10)).toBe(false);
    expect(worthResuming({ v: 1, cotas: 10, step: "connect", at: 0 }, 10)).toBe(false);
    expect(worthResuming({ v: 1, cotas: 25, step: "connect", at: 0 }, 10)).toBe(true);
    expect(worthResuming({ v: 1, cotas: 10, step: "kyc", at: 0 }, 10)).toBe(true);
    expect(worthResuming({ v: 1, cotas: 10, step: "receipt", at: 0 }, 10)).toBe(false);
  });
});

describe("gás e funil", () => {
  it("custo de gás com folga e formatação curta", () => {
    expect(gasCostWei(60_000n, 1_000_000_000n)).toBe(72_000_000_000_000n);
    expect(formatBnb(72_000_000_000_000n)).toBe("0,000072 BNB");
    expect(formatBnb(0n)).toBe("0 BNB");
  });

  it("eventos das etapas passam na validação do servidor, sem dados pessoais", () => {
    for (const e of ["invest_view", "invest_step", "invest_error", "invest_resume", "invest_blocked"] as const) expect(FUNNEL_EVENTS).toContain(e);
    const p = buildPayload("invest_step", "/usinas/ufv-x/investir", "0123456789abcdef", { slug: "ufv-x", tipo: "approve" });
    expect(EventSchema.safeParse(p).success).toBe(true);
    // endereço de carteira nunca passa (nem como "tipo")
    expect(sanitizeProps({ slug: "ufv-x", tipo: "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01" })).toEqual({ slug: "ufv-x" });
  });
});

describe("correções da revisão de segurança", () => {
  const A = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;
  const X: ExpectedContracts = { chainId: 97, offering: A(1), token: A(2), paymentToken: A(3), identityRegistry: A(4), paymentTokenDecimals: 18 };
  const wired = { token: X.token, paymentToken: X.paymentToken, identityRegistry: X.identityRegistry, hasCode: true };

  it("decimais do USDT na rede diferentes da lista oficial bloqueiam o fluxo", () => {
    expect(checkWiring(X, { ...wired, paymentTokenDecimals: 6 })).toEqual({ status: "mismatch", issues: ["wiring_decimals"] });
    expect(checkWiring(X, { ...wired, paymentTokenDecimals: 18 })).toEqual({ status: "ok" });
    // sem a leitura de decimals ainda: não libera transações
    expect(checkWiring(X, wired)).toEqual({ status: "pending" });
  });

  it("último lote abaixo do mínimo é aceito quando completa o hardcap (como no contrato)", () => {
    expect(amountIssue({ cotas: 3, minCotas: 5, remaining: 3 })).toBeNull();
    expect(amountIssue({ cotas: 3, minCotas: 5, remaining: 10 })).toBe("belowMin");
  });

  it("eventos de transação levam faixa de cotas, nunca o número exato", () => {
    expect([1, 3, 7, 12, 40, 500].map(cotasBand)).toEqual(["1", "2-4", "5-9", "10-24", "25-99", "100+"]);
    expect(sanitizeProps({ slug: "x", faixa: "10-24" })).toEqual({ slug: "x", faixa: "10-24" });
    expect(sanitizeProps({ faixa: "11" as never })).toBeUndefined();
    expect(EventSchema.safeParse({ v: 1, e: "invest_success", p: "/usinas/x/investir", sid: "0123456789abcdef", props: { faixa: "5-9" } }).success).toBe(true);
    expect(EventSchema.safeParse({ v: 1, e: "invest_success", p: "/usinas/x/investir", sid: "0123456789abcdef", props: { faixa: "7" } }).success).toBe(false);
  });
});
