import { createConfig, createStorage, cookieStorage } from "wagmi";
import { bsc, bscTestnet } from "wagmi/chains";
import { injected, walletConnect } from "wagmi/connectors";
import { siteUrl, TARGET_CHAIN_ID } from "./chains";
import { rpcTransport } from "./rpc";

export { TARGET_CHAIN_ID };

/**
 * Configuração Web3 (wagmi + viem).
 *
 * Segurança da conexão:
 *  - Carteiras de extensão são descobertas por EIP-6963 (cada carteira se anuncia com nome, ícone
 *    e rdns), então a pessoa escolhe exatamente qual carteira usar — sem a "corrida" pelo
 *    `window.ethereum` em que uma extensão maliciosa ou concorrente se passa por outra.
 *  - WalletConnect (carteiras móveis e Ledger Live) só é ativado se houver projectId.
 *  - Só as redes BNB Smart Chain (56) e BNB Testnet (97) existem para o app; qualquer outra
 *    rede é recusada antes de assinar.
 *  - RPCs com fallback (vários provedores públicos) e override por variável de ambiente; timeout
 *    curto por provedor e ranking por estabilidade, para um RPC fora do ar não travar a tela.
 *  - Leituras agregadas no Multicall3 canônico (padrão do wagmi: `batch.multicall`).
 *  - Carteira em rede errada (inclusive redes que o app não conhece, ex.: Ethereum) é detectada por
 *    `useWrongNetwork` (lib/web3/useNetwork.ts), que olha a rede da CONEXÃO e não a do config.
 */

const isBrowser = typeof window !== "undefined";
const wcProjectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
export const walletConnectEnabled = Boolean(wcProjectId);

export const wagmiConfig = createConfig({
  // as duas redes existem no config (para trocar de rede), mas toda escrita exige TARGET_CHAIN_ID;
  // a rede alvo vem primeiro (é a rede "padrão" do wagmi antes de a carteira conectar)
  chains: TARGET_CHAIN_ID === 56 ? [bsc, bscTestnet] : [bscTestnet, bsc],
  multiInjectedProviderDiscovery: true,
  connectors: [
    // fallback genérico para navegadores-carteira (Binance app, Trust) que não anunciam EIP-6963
    injected({ shimDisconnect: true }),
    ...(wcProjectId
      ? [
          walletConnect({
            projectId: wcProjectId,
            showQrModal: true,
            metadata: {
              name: "Aferi Capital",
              description: "Cotas tokenizadas de usinas solares na BNB Chain",
              url: siteUrl,
              icons: [`${siteUrl}/icon.svg`],
            },
          }),
        ]
      : []),
  ],
  // ranking só no navegador: no servidor (SSR) o laço de amostragem ficaria pingando os RPCs à toa
  transports: {
    [bsc.id]: rpcTransport(56, { batch: true, timeoutMs: 8_000, rank: isBrowser }),
    [bscTestnet.id]: rpcTransport(97, { batch: true, timeoutMs: 8_000, rank: isBrowser }),
  },
  // agrega leituras independentes (useReadContract de vários componentes) no Multicall3
  batch: { multicall: { wait: 16 } },
  ssr: true,
  storage: createStorage({ storage: cookieStorage }),
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
