import { isAddress, type Address } from "viem";
import type { SupportedChainId } from "@/lib/web3/chains";

/**
 * Trava de segurança das transações do fluxo de investimento.
 *
 * Os endereços SÓ vêm de src/data/deployments.json (via lib/web3/deployments). Antes de abrir a
 * carteira, cada escrita é conferida contra essa lista:
 *  - o contrato chamado é o esperado para a operação (USDT para `approve`/`faucet`, a oferta da
 *    usina para `commit`/`withdraw`/`claimTokens`/`refund`);
 *  - a aprovação de USDT é para a oferta da usina e do valor EXATO do aporte (nunca ilimitada);
 *  - a rede é a do site.
 * E, ao abrir a tela, a "fiação" do contrato de oferta lido na chain (token, USDT e registro de KYC
 * para os quais ele aponta) precisa bater com o deployments.json; se não bater, o fluxo é bloqueado.
 * Puro (sem wagmi): testado em tests/invest.guard.test.ts.
 */

export interface ExpectedContracts {
  chainId: SupportedChainId;
  offering: Address;
  token: Address;
  paymentToken: Address;
  identityRegistry: Address;
  /** decimais do token de pagamento segundo a lista oficial (conferidos contra `decimals()` na rede) */
  paymentTokenDecimals?: number;
}

export type GuardIssue =
  | "chain"
  | "target"
  | "function"
  | "spender"
  | "amount"
  | "unlimited"
  | "faucet_mainnet"
  | "wiring_token"
  | "wiring_payment"
  | "wiring_registry"
  | "wiring_decimals"
  | "no_code";

export type TxKind = "approve" | "commit" | "withdraw" | "claim" | "refund" | "faucet";

/** Função de contrato permitida para cada tipo de operação do fluxo. */
export const TX_FUNCTION: Record<TxKind, string> = {
  approve: "approve",
  commit: "commit",
  withdraw: "withdraw",
  claim: "claimTokens",
  refund: "refund",
  faucet: "faucet",
};

/** Acima disto a aprovação é tratada como "ilimitada" (2^255): nunca pedimos. */
export const UNLIMITED = 2n ** 255n;

export function sameAddress(a: string | undefined | null, b: string | undefined | null): boolean {
  return Boolean(a && b && isAddress(a, { strict: false }) && isAddress(b, { strict: false }) && a.toLowerCase() === b.toLowerCase());
}

export interface TxCheck {
  kind: TxKind;
  chainId: number;
  address: string;
  functionName: string;
  args?: readonly unknown[];
  /** valor que a interface mostrou para a aprovação (deve ser idêntico ao enviado) */
  approveAmount?: bigint;
}

/** Confere uma escrita contra a lista oficial. Lista vazia = pode seguir para a simulação. */
export function checkTx(expected: ExpectedContracts | null, tx: TxCheck): GuardIssue[] {
  if (!expected) return ["target"];
  const issues: GuardIssue[] = [];
  if (tx.chainId !== expected.chainId) issues.push("chain");
  if (tx.functionName !== TX_FUNCTION[tx.kind]) issues.push("function");
  const target = tx.kind === "approve" || tx.kind === "faucet" ? expected.paymentToken : expected.offering;
  if (!sameAddress(tx.address, target)) issues.push("target");
  if (tx.kind === "faucet" && expected.chainId === 56) issues.push("faucet_mainnet");
  if (tx.kind === "approve") {
    const [spender, amount] = (tx.args ?? []) as [unknown, unknown];
    if (typeof spender !== "string" || !sameAddress(spender, expected.offering)) issues.push("spender");
    if (typeof amount !== "bigint" || amount <= 0n) issues.push("amount");
    else if (amount >= UNLIMITED) issues.push("unlimited");
    else if (tx.approveAmount === undefined || amount !== tx.approveAmount) issues.push("amount");
  }
  return issues;
}

export interface OnchainWiring {
  token?: string;
  paymentToken?: string;
  identityRegistry?: string;
  /** `decimals()` do token de pagamento lido na rede */
  paymentTokenDecimals?: number;
  /** o endereço da oferta tem bytecode (false = não há contrato ali) */
  hasCode?: boolean;
}

export type WiringResult = { status: "pending" } | { status: "ok" } | { status: "mismatch"; issues: GuardIssue[] };

/**
 * Compara a fiação lida da oferta na chain com o deployments.json. "pending" enquanto as leituras
 * não chegaram (a interface não libera transações nesse meio-tempo).
 */
export function checkWiring(expected: ExpectedContracts | null, onchain: OnchainWiring): WiringResult {
  if (!expected) return { status: "mismatch", issues: ["target"] };
  const issues: GuardIssue[] = [];
  if (onchain.hasCode === false) issues.push("no_code");
  if (onchain.token !== undefined && !sameAddress(onchain.token, expected.token)) issues.push("wiring_token");
  if (onchain.paymentToken !== undefined && !sameAddress(onchain.paymentToken, expected.paymentToken)) issues.push("wiring_payment");
  if (onchain.identityRegistry !== undefined && !sameAddress(onchain.identityRegistry, expected.identityRegistry)) issues.push("wiring_registry");
  // decimais errados na lista fariam a prévia mostrar um valor 10^n vezes diferente do que a carteira assina
  if (expected.paymentTokenDecimals !== undefined && onchain.paymentTokenDecimals !== undefined && onchain.paymentTokenDecimals !== expected.paymentTokenDecimals) issues.push("wiring_decimals");
  if (issues.length) return { status: "mismatch", issues };
  if (onchain.hasCode === undefined || onchain.token === undefined || onchain.paymentToken === undefined || onchain.identityRegistry === undefined) return { status: "pending" };
  if (expected.paymentTokenDecimals !== undefined && onchain.paymentTokenDecimals === undefined) return { status: "pending" };
  return { status: "ok" };
}

/** Erro lançado pela trava (vira a mensagem "operação bloqueada por segurança" na tela). */
export class GuardError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`transação bloqueada pela verificação de contratos: ${issues.join(", ")}`);
    this.name = "GuardError";
  }
}
