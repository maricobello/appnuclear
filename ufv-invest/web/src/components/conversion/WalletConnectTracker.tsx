"use client";

import { useConnectionEffect } from "wagmi";
import { track } from "@/lib/analytics";

/**
 * Registra `wallet_connect` apenas quando a pessoa conecta a carteira nesta visita (reconexões
 * automáticas são ignoradas). O endereço e o conector NÃO são enviados — evento sem dados pessoais.
 */
export function WalletConnectTracker() {
  useConnectionEffect({
    onConnect({ isReconnected }) {
      if (!isReconnected) track("wallet_connect");
    },
  });
  return null;
}
