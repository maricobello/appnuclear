"use client";

import { useQuery } from "@tanstack/react-query";
import type { MarketRates } from "@/lib/types";

/**
 * Cotação do USDT em reais, agora. A análise da usina tem a data da publicação do site; quem está
 * pagando ou olhando a carteira precisa da cotação do dia. Enquanto ela não chega, ou se a fonte
 * falhar, vale a da análise.
 */
export function useUsdtBrl(fromAnalysis: number, enabled = true): number {
  const { data } = useQuery({
    queryKey: ["market-rates"],
    queryFn: async () => {
      const r = await fetch("/api/mercado");
      if (!r.ok) throw new Error(String(r.status));
      return (await r.json()) as MarketRates;
    },
    enabled,
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
  });
  return data?.usdtBrl ?? fromAnalysis;
}
