import { formatUnits } from "viem";
import { gasSymbol } from "@/lib/web3/chains";

/**
 * Custo de rede (gás) das etapas pagas pelo investidor. Quando a carteira está conectada a interface
 * estima com a própria rede (estimateContractGas × gasPrice); antes disso, ou se a estimativa falhar
 * (ex.: o aporte antes da aprovação reverte na simulação), usa estes valores típicos medidos nos
 * testes dos contratos, com folga. Sempre exibido como "≈" (estimativa).
 */
export const TYPICAL_GAS: Record<"approve" | "commit", bigint> = {
  approve: 60_000n,
  commit: 260_000n,
};

/** gás × preço, com 20% de folga (a carteira costuma reservar um pouco acima do estimado). */
export function gasCostWei(gas: bigint, gasPrice: bigint): bigint {
  if (gas <= 0n || gasPrice <= 0n) return 0n;
  return (gas * gasPrice * 12n) / 10n;
}

/** "0,000072 BNB": 2 algarismos significativos, no idioma da interface e na moeda da rede. */
export function formatGas(wei: bigint, localeTag = "pt-BR"): string {
  const v = Number(formatUnits(wei, 18));
  if (!(v > 0)) return `0 ${gasSymbol}`;
  return `${new Intl.NumberFormat(localeTag, { maximumSignificantDigits: 2 }).format(v)} ${gasSymbol}`;
}
