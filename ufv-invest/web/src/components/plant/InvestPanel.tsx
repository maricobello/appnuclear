"use client";

import { InvestFlow, type InvestFlowProps } from "@/components/invest/InvestFlow";

/** Status de transação (reaproveitado pelo portfólio e pela administração). */
export { TxStatus } from "@/components/invest/TxStatus";

/**
 * Painel de aporte de uma usina. Mantém a API de antes (mesmas props obrigatórias) e delega ao
 * fluxo em etapas (components/invest/InvestFlow): conectar → rede → login → KYC → valor →
 * aprovação exata → aporte → recibo; modo demonstração quando os contratos não estão publicados.
 */
export function InvestPanel(props: InvestFlowProps) {
  return <InvestFlow {...props} />;
}
