import { BaseError, ContractFunctionRevertedError } from "viem";
import { GuardError } from "./guard";

/**
 * Classificação dos erros de carteira/transação em categorias que a interface explica em
 * linguagem simples (e que viram o `tipo` do evento `invest_error`, sem nenhum dado pessoal).
 * Puro: testado em tests/invest.errors.test.ts.
 */
export type TxErrorKind = "rejected" | "gas" | "balance" | "allowance" | "nonce" | "wrongChain" | "network" | "revert" | "guard" | "unknown";

export interface ClassifiedError {
  kind: TxErrorKind;
  /** nome do erro customizado do contrato (ex.: "BelowMinimum"), quando houver */
  errorName?: string;
  /** mensagem original resumida (só para a categoria "unknown"; nunca vai para analytics) */
  detail?: string;
}

const codeOf = (x: unknown): number | undefined => {
  const c = (x as { code?: unknown } | null)?.code;
  return typeof c === "number" ? c : undefined;
};

function messages(e: unknown): string {
  const parts: string[] = [];
  let cur: unknown = e;
  for (let i = 0; cur && i < 8; i++) {
    const o = cur as { shortMessage?: string; message?: string; details?: string; cause?: unknown };
    parts.push(o.shortMessage ?? "", o.message ?? "", o.details ?? "");
    cur = o.cause;
  }
  if (typeof e === "string") parts.push(e);
  return parts.join(" \n ");
}

function anyCode(e: unknown, codes: number[]): boolean {
  let cur: unknown = e;
  for (let i = 0; cur && i < 8; i++) {
    const c = codeOf(cur);
    if (c !== undefined && codes.includes(c)) return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

export function classifyTxError(e: unknown): ClassifiedError {
  if (e instanceof GuardError) return { kind: "guard" };
  // 4001 = usuário rejeitou (EIP-1193)
  if (anyCode(e, [4001])) return { kind: "rejected" };
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name === "ERC20InsufficientBalance") return { kind: "balance", errorName: name };
      if (name === "ERC20InsufficientAllowance") return { kind: "allowance", errorName: name };
      return { kind: "revert", errorName: name ?? revert.reason ?? undefined };
    }
  }
  const m = messages(e);
  // ACTION_REJECTED = ethers/algumas carteiras; outras só mandam texto
  if (/user rejected|user denied|rejected the request|request rejected|denied transaction|action_rejected|user cancell?ed|cancell?ed by (the )?user/i.test(m)) return { kind: "rejected" };
  if (/insufficient funds|exceeds the balance of the account|gas required exceeds/i.test(m)) return { kind: "gas" };
  if (/nonce too low|nonce too high|nonce has already been used|replacement transaction underpriced|already known|replacement fee too low/i.test(m)) return { kind: "nonce" };
  if (anyCode(e, [4901, 4902]) || /chain mismatch|does not match the target chain|unrecognized chain|chain.*not (been )?(added|configured|supported)|switch chain/i.test(m)) return { kind: "wrongChain" };
  if (/http request failed|fetch failed|failed to fetch|timed? ?out|network error|networkerror|econnrefused|rpc request failed|load failed/i.test(m)) return { kind: "network" };
  const detail = (e instanceof BaseError ? e.shortMessage : e instanceof Error ? e.message : String(e)).slice(0, 200);
  return { kind: "unknown", detail };
}

/** Textos (do dicionário i18n) usados para montar a mensagem final. */
export interface ErrorTexts {
  kinds: Record<Exclude<TxErrorKind, "revert" | "unknown">, string> & { unknown: string };
  /** "O contrato recusou a operação ({n})." */
  refused: string;
  /** mensagens dos erros customizados dos contratos, por nome */
  named: Record<string, string>;
}

export function humanizeTxError(c: ClassifiedError, t: ErrorTexts): string {
  if (c.kind === "revert") {
    if (c.errorName && t.named[c.errorName]) return t.named[c.errorName];
    return t.refused.replace("{n}", c.errorName ?? "?");
  }
  if (c.kind === "unknown") return t.kinds.unknown;
  return t.kinds[c.kind];
}
