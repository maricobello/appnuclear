import { defineChain } from "viem";
import { bsc, bscTestnet } from "viem/chains";
import { AFERI_TESTNET_URL, MULTICALL3_ADDRESS, TARGET_CHAIN_ID } from "./chains";

const aferiTestnet = defineChain({
  id: 202612,
  name: "Aferi Testnet",
  nativeCurrency: { name: "Gás de teste (sem valor)", symbol: "TGAS", decimals: 18 },
  rpcUrls: { default: { http: [AFERI_TESTNET_URL] } },
  blockExplorers: { default: { name: "Explorador da Aferi Testnet", url: AFERI_TESTNET_URL } },
  contracts: { multicall3: { address: MULTICALL3_ADDRESS } },
  testnet: true,
});

/** A rede do build, no formato do viem (é também o que a carteira recebe ao adicionar a rede). */
export const targetChain = { 56: bsc, 97: bscTestnet, 202612: aferiTestnet }[TARGET_CHAIN_ID];
