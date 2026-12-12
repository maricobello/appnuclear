import "server-only";
import { createPublicClient, hexToString, type Hex } from "viem";
import { bsc, bscTestnet } from "viem/chains";
import type { OnChainState } from "@/lib/types";
import { offeringAbi, plantTokenAbi } from "./abi";
import { TARGET_CHAIN_ID } from "./chains";
import { plantContracts } from "./deployments";
import { rpcTransport } from "./rpc";

// leituras agregadas no Multicall3 (uma chamada por "rodada" em vez de uma por função)
const client = createPublicClient({
  chain: TARGET_CHAIN_ID === 56 ? bsc : bscTestnet,
  transport: rpcTransport(TARGET_CHAIN_ID, { timeoutMs: 5_000 }),
  batch: { multicall: true },
});

const STATES: OnChainState["offeringState"][] = ["pending", "active", "succeeded", "failed", "finalized", "cancelled"];

/** Lê o estado on-chain da usina (para o PDF). Retorna null se não implantada ou se o RPC falhar. */
export async function readOnChainState(slug: string): Promise<OnChainState | null> {
  // o contrato da função é "null se o RPC falhar": antes a exceção vazava para quem chamava
  return readOnChainStateUnsafe(slug).catch(() => null);
}

async function readOnChainStateUnsafe(slug: string): Promise<OnChainState | null> {
  const c = plantContracts(slug);
  if (!c) return null;
  const [totalSupply, maxSupply, names] = await Promise.all([
    client.readContract({ address: c.token, abi: plantTokenAbi, functionName: "totalSupply" }),
    client.readContract({ address: c.token, abi: plantTokenAbi, functionName: "maxSupply" }),
    client.readContract({ address: c.token, abi: plantTokenAbi, functionName: "getAllDocuments" }),
  ]);
  const docs = await Promise.all(
    (names as readonly Hex[]).map(async (n) => {
      const [uri, hash, ts] = await client.readContract({ address: c.token, abi: plantTokenAbi, functionName: "getDocument", args: [n] });
      let name: string;
      try {
        name = hexToString(n, { size: 32 }).replace(/\0+$/, "");
      } catch {
        name = n;
      }
      return { name, uri, hash, timestamp: Number(ts) };
    }),
  );
  let cotasSold = 0n;
  let raised = 0n;
  let state: OnChainState["offeringState"] = "finalized";
  if (c.offering) {
    const [s, sold, r] = await Promise.all([
      client.readContract({ address: c.offering, abi: offeringAbi, functionName: "state" }),
      client.readContract({ address: c.offering, abi: offeringAbi, functionName: "cotasSold" }),
      client.readContract({ address: c.offering, abi: offeringAbi, functionName: "totalRaised" }),
    ]);
    state = STATES[Number(s)] ?? "pending";
    cotasSold = sold;
    raised = r;
  }
  return {
    chainId: c.chainId,
    tokenAddress: c.token,
    offeringAddress: c.offering,
    totalSupply,
    maxSupply,
    cotasSold,
    raisedUSDT: raised,
    offeringState: state,
    documents: docs,
  };
}
