/** Constantes de rede compartilhadas entre servidor e cliente (sem dependência do wagmi/viem). */

/**
 * Redes em que o site sabe operar. Cada build usa uma só (NEXT_PUBLIC_CHAIN_ID):
 *  - 56: BSC, a rede principal;
 *  - 97: BSC testnet;
 *  - 202612: rede de teste da própria Aferi (ufv-invest/testnet), com torneira e explorador.
 */
export type SupportedChainId = 56 | 97 | 202612;

const CHAIN_IDS: readonly SupportedChainId[] = [56, 97, 202612];
export const TARGET_CHAIN_ID: SupportedChainId = CHAIN_IDS.find((id) => id === Number(process.env.NEXT_PUBLIC_CHAIN_ID)) ?? 97;
/** Nada nesta rede tem valor em dinheiro. */
export const IS_TESTNET = TARGET_CHAIN_ID !== 56;
/** Rede da própria Aferi: a torneira dela entrega gás, USDT de teste e cadastro, sem pedir dados. */
export const IS_AFERI_TESTNET = TARGET_CHAIN_ID === 202612;

/**
 * Multicall3 no endereço canônico (o mesmo em todas as redes EVM, inclusive nas três daqui). O viem/wagmi
 * agrega as leituras (`useReadContracts`, `readContract` em lote) numa única chamada a ele.
 */
export const MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;

/** Nó local (Hardhat/Anvil) — usado nos testes de ponta a ponta. */
export function isLoopbackUrl(u: string): boolean {
  try {
    const h = new URL(u).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
  } catch {
    return false;
  }
}

function validHttpUrl(u: string | undefined): string | undefined {
  const v = u?.trim();
  if (!v) return undefined;
  try {
    const p = new URL(v).protocol;
    return p === "https:" || p === "http:" ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Rede de teste da Aferi: o mesmo endereço atende JSON-RPC, torneira e explorador. */
export const AFERI_TESTNET_URL = (validHttpUrl(process.env.NEXT_PUBLIC_AFERI_TESTNET_URL) ?? "https://aferi-testnet.matheusricobello.workers.dev").replace(/\/$/, "");

/** RPCs públicos padrão (em ordem de preferência); o configurado por variável de ambiente vem antes. */
export const DEFAULT_RPC_URLS: Record<SupportedChainId, readonly string[]> = {
  56: ["https://bsc-dataseed.bnbchain.org", "https://bsc-rpc.publicnode.com"],
  97: ["https://data-seed-prebsc-1-s1.bnbchain.org:8545", "https://bsc-testnet-rpc.publicnode.com"],
  202612: [AFERI_TESTNET_URL],
};

/**
 * Lista de RPCs de uma rede: o configurado (se válido) + os públicos, sem repetição.
 * Um RPC de loopback (nó local) é usado SOZINHO: cair do nó de teste para a testnet real
 * misturaria estados diferentes da "mesma" rede.
 */
export function buildRpcList(configured: string | undefined, defaults: readonly string[]): string[] {
  const custom = validHttpUrl(configured);
  if (custom && isLoopbackUrl(custom)) return [custom];
  return [...new Set([custom, ...defaults].filter(Boolean) as string[])];
}

export const RPC_URLS: Record<SupportedChainId, string[]> = {
  56: buildRpcList(process.env.NEXT_PUBLIC_BSC_RPC_URL, DEFAULT_RPC_URLS[56]),
  97: buildRpcList(process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL, DEFAULT_RPC_URLS[97]),
  202612: [...DEFAULT_RPC_URLS[202612]],
};

/** Só o nó local está configurado para a rede alvo (ambiente de teste E2E, nunca produção real). */
export const localRpcOnly = RPC_URLS[TARGET_CHAIN_ID].every(isLoopbackUrl);

/** URL pública: configurada → domínio de produção da Vercel → URL do deploy (preview) → local */
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL}` : undefined) ??
  (process.env.NEXT_PUBLIC_VERCEL_URL ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}` : undefined) ??
  "http://localhost:3000";

/** Como cada rede aparece para as pessoas. `gasPriceWei`: referência para quando a rede não responde. */
export const NETWORKS: Record<SupportedChainId, { name: string; explorer: string; gasSymbol: string; gasPriceWei: bigint }> = {
  56: { name: "BNB Smart Chain", explorer: "https://bscscan.com", gasSymbol: "BNB", gasPriceWei: 100_000_000n },
  97: { name: "BNB Smart Chain Testnet", explorer: "https://testnet.bscscan.com", gasSymbol: "BNB", gasPriceWei: 1_000_000_000n },
  202612: { name: "Aferi Testnet", explorer: AFERI_TESTNET_URL, gasSymbol: "TGAS", gasPriceWei: 1_000_000_000n },
};

export const chainName = NETWORKS[TARGET_CHAIN_ID].name;
export const gasSymbol = NETWORKS[TARGET_CHAIN_ID].gasSymbol;

export function explorerUrl(kind: "address" | "tx" | "token", value: string) {
  return `${NETWORKS[TARGET_CHAIN_ID].explorer}/${kind}/${value}`;
}

/** Carteiras recomendadas, por rdns EIP-6963, com nota de segurança exibida no seletor */
export const walletNotes: Record<string, { label: string; note: string; recommended?: boolean }> = {
  "io.rabby": { label: "Rabby", note: "Simula cada transação antes de assinar e alerta contratos suspeitos. Funciona com Ledger/Trezor.", recommended: true },
  "io.metamask": { label: "MetaMask", note: "Padrão do mercado; conecte uma Ledger/Trezor para a máxima segurança.", recommended: true },
  "com.binance.wallet": { label: "Binance Wallet", note: "Carteira Web3 da Binance (autocustódia, MPC). Nativa da BNB Chain.", recommended: true },
  "com.trustwallet.app": { label: "Trust Wallet", note: "Suporta BNB Chain nativamente." },
  "com.okex.wallet": { label: "OKX Wallet", note: "Suporta BNB Chain." },
  "app.phantom": { label: "Phantom", note: "Focada em Solana; para a BNB Chain prefira Rabby, MetaMask ou Binance Wallet." },
};
