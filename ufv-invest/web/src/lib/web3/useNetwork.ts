"use client";

import { useConnection } from "wagmi";
import { TARGET_CHAIN_ID } from "./chains";

/**
 * A carteira conectada está numa rede diferente da BNB Chain alvo?
 *
 * Usa a rede da CONEXÃO (`useConnection().chainId`). O `useChainId()` do wagmi não serve para isso:
 * ele ignora redes que não estão no config, então uma carteira na Ethereum (1) ou na Polygon (137)
 * continuaria aparecendo como "BSC" e o botão "Trocar para a BNB Chain" nunca surgiria.
 */
export function useWrongNetwork(): boolean {
  const { isConnected, chainId } = useConnection();
  return isConnected && chainId !== undefined && chainId !== TARGET_CHAIN_ID;
}
