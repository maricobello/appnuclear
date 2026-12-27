import { sameAddress, UNLIMITED } from "@/lib/invest/guard";
import type { AferiContracts } from "@/lib/web3/deployments";

/** Para qual contrato vai cada operação da página do token. O que não está aqui não é assinado. */
const TARGET = {
  approve: "paymentToken",
  buy: "sale",
  cancel: "sale",
  settle: "sale",
  claimBonus: "token",
  redeem: "vault",
} as const satisfies Record<string, keyof AferiContracts>;

export type AferiTxIssue = "chain" | "function" | "target" | "spender" | "amount" | "unlimited";

export interface AferiTx {
  functionName: string;
  address: string;
  args?: readonly unknown[];
  /** valor que a tela mostrou para a autorização (tem de ser idêntico ao enviado) */
  approveAmount?: bigint;
}

/** Confere uma transação do token contra a lista oficial. Lista vazia = pode ir para a simulação. */
export function checkAferiTx(contracts: AferiContracts | null, tx: AferiTx): AferiTxIssue[] {
  if (contracts?.chainId !== 202612) return ["chain"];
  if (!Object.hasOwn(TARGET, tx.functionName)) return ["function"];
  const issues: AferiTxIssue[] = [];
  if (!sameAddress(tx.address, contracts[TARGET[tx.functionName as keyof typeof TARGET]])) issues.push("target");
  if (tx.functionName === "approve") {
    const [spender, amount] = (tx.args ?? []) as [unknown, unknown];
    if (typeof spender !== "string" || !sameAddress(spender, contracts.sale)) issues.push("spender");
    if (typeof amount !== "bigint" || amount <= 0n || amount !== tx.approveAmount) issues.push("amount");
    else if (amount >= UNLIMITED) issues.push("unlimited");
  }
  return issues;
}
