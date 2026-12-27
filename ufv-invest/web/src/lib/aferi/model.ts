/** Contas e fases da página do token AFERI. As mesmas do contrato (ufv-invest/contracts/src/aferi/AferiSale.sol). */

export const ONE = 10n ** 18n;

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
const min = (a: bigint, b: bigint) => (a < b ? a : b);

/** Situação de uma abertura de rodada (`AferiSale.OpeningState`). */
export const OPENING = { open: 0, confirming: 1, succeeded: 2, failed: 3 } as const;

/**
 * Fase de uma compra:
 *  - cancellable: dentro do prazo de desistência;
 *  - stopped: a entrega parou porque o cofre caiu; dá para desistir a qualquer momento;
 *  - waiting: passou o prazo de desistência e a rodada ainda não tem resultado;
 *  - deliverable / refundable: qualquer um pode concluir, entregando os tokens ou devolvendo o dinheiro;
 *  - delivered / cancelled / refunded: concluída.
 */
export type PurchaseStage = "cancellable" | "stopped" | "waiting" | "deliverable" | "refundable" | "delivered" | "cancelled" | "refunded";

const DONE: Record<number, PurchaseStage> = { 1: "delivered", 2: "cancelled", 3: "refunded" };

export function purchaseStage(p: { boughtAt: number; status: number }, openingState: number, now: number, withdrawalWindow: number, deliveryPaused: boolean): PurchaseStage {
  if (p.status !== 0) return DONE[p.status];
  if (openingState === OPENING.failed) return "refundable";
  if (now <= p.boughtAt + withdrawalWindow) return "cancellable";
  if (deliveryPaused) return "stopped";
  return openingState === OPENING.succeeded ? "deliverable" : "waiting";
}

/** Quanto se paga por `tokens` e para onde vai: o valor de hoje para o cofre, o que passa dele para a Aferi. */
export function splitPayment(tokens: bigint, price: bigint, vaultPrice: bigint) {
  const total = ceilDiv(tokens * price, ONE);
  const vault = min(total, ceilDiv(tokens * vaultPrice, ONE));
  return { total, vault, aferi: total - vault };
}

export type BuyIssue = "remaining" | "minimum" | "room" | "balance";

/** O que impede esta compra, na ordem em que o contrato confere. */
export function buyIssue(tokens: bigint, x: { minPurchase: bigint; remaining: bigint; room: bigint; price: bigint; balance: bigint }): BuyIssue | null {
  if (tokens > x.remaining) return "remaining";
  if (tokens < x.minPurchase && tokens !== x.remaining) return "minimum";
  if (tokens > x.room) return "room";
  return ceilDiv(tokens * x.price, ONE) > x.balance ? "balance" : null;
}

/** O que se recebe ao resgatar `tokens`, e a taxa de saída (que fica no cofre). */
export function redeemPreview(tokens: bigint, sharePrice: bigint, exitFeeBps: number) {
  const gross = (tokens * sharePrice) / ONE;
  const fee = ceilDiv(gross * BigInt(exitFeeBps), 10_000n);
  return { amount: gross - fee, fee };
}

/** Mínimo aceito num resgate: as usinas perdem um pouco de valor a cada segundo entre a conta e a transação. */
export const minRedeem = (amount: bigint) => (amount * 99n) / 100n;
