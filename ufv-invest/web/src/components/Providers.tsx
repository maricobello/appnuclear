"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { WagmiProvider, type State } from "wagmi";
import { getWagmiConfig } from "@/lib/web3/config";
import { SiweProvider } from "@/components/wallet/useSiwe";
import { WalletConnectTracker } from "@/components/conversion/WalletConnectTracker";

export function Providers({ children, initialState }: { children: ReactNode; initialState?: State }) {
  // no servidor, um config por requisição: o estado da carteira (cookie) não vaza entre visitantes
  const [wagmiConfig] = useState(getWagmiConfig);
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false } } }));
  return (
    <WagmiProvider config={wagmiConfig} initialState={initialState}>
      <QueryClientProvider client={queryClient}>
        <SiweProvider>
          <WalletConnectTracker />
          {children}
        </SiweProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
