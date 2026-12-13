import "server-only";
import { createPublicClient, fallback, formatUnits, http, parseAbiItem, type Address } from "viem";
import { bsc, bscTestnet } from "viem/chains";
import { offeringAbi, plantTokenAbi } from "@/lib/web3/abi";
import { RPC_URLS, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { deployedSlugs, networkDeployment, plantContracts } from "@/lib/web3/deployments";
import type { AdvisorPlant, AdvisorPosition, AdvisorTx } from "./types";

/**
 * Leitura on-chain da carteira para o relatório em PDF (servidor). O endereço vem SEMPRE da
 * sessão SIWE verificada pela rota — nunca de parâmetro da requisição. Os contratos lidos vêm só
 * da allowlist `deployments.json`. Sem contratos implantados, devolve carteira vazia.
 */

const client = createPublicClient({
  chain: TARGET_CHAIN_ID === 56 ? bsc : bscTestnet,
  transport: fallback(RPC_URLS[TARGET_CHAIN_ID].map((u) => http(u, { timeout: 6000, retryCount: 1 }))),
});

const COMMITTED = parseAbiItem("event Committed(address indexed investor, uint256 cotas, uint256 amount, uint256 totalCotas, uint256 totalPaid)");
/** ~1,5 dia na BSC: RPCs públicas limitam o intervalo do getLogs (mesmo limite do extrato no navegador) */
const LOG_SPAN = 45_000n;

export async function readWalletPortfolio(address: Address, plants: AdvisorPlant[], usdtBrl: number): Promise<{ positions: AdvisorPosition[]; txs: AdvisorTx[] }> {
  const slugs = deployedSlugs().filter((s) => plants.some((p) => p.slug === s));
  if (slugs.length === 0) return { positions: [], txs: [] };
  const dec = networkDeployment().paymentTokenDecimals;
  const toBrl = (v: bigint) => Number(formatUnits(v, dec)) * usdtBrl;

  const positions: AdvisorPosition[] = [];
  const txs: AdvisorTx[] = [];
  for (const slug of slugs) {
    const c = plantContracts(slug)!;
    const plant = plants.find((p) => p.slug === slug)!;
    const [bal, claimable, claimed, commitment] = await Promise.all([
      client.readContract({ address: c.token, abi: plantTokenAbi, functionName: "balanceOf", args: [address] }),
      client.readContract({ address: c.token, abi: plantTokenAbi, functionName: "claimable", args: [address] }),
      client.readContract({ address: c.token, abi: plantTokenAbi, functionName: "claimed", args: [address] }),
      c.offering ? client.readContract({ address: c.offering, abi: offeringAbi, functionName: "commitmentOf", args: [address] }) : Promise.resolve(null),
    ]);
    const cm = commitment as readonly [bigint, bigint, bigint, boolean, boolean] | null;
    const pending = cm && !cm[3] && !cm[4] ? Number(cm[0]) : 0;
    const cotas = Number(bal);
    if (cotas + pending === 0 && claimed === 0n && claimable === 0n) continue;
    positions.push({
      slug,
      cotas,
      pendingCotas: pending,
      investedBRL: (cotas + pending) * plant.cotaPriceBRL,
      receivedBRL: toBrl(claimed),
      claimableBRL: toBrl(claimable),
    });

    // datas dos aportes recentes (para o custo de oportunidade); falha de RPC não impede o relatório
    if (c.offering) {
      try {
        const latest = await client.getBlockNumber();
        const logs = await client.getLogs({ address: c.offering, event: COMMITTED, args: { investor: address }, fromBlock: latest > LOG_SPAN ? latest - LOG_SPAN : 0n, toBlock: latest });
        for (const l of logs) {
          const b = l.blockNumber ? await client.getBlock({ blockNumber: l.blockNumber }) : null;
          if (!b) continue;
          txs.push({ at: new Date(Number(b.timestamp) * 1000).toISOString(), kind: "aporte", slug, cotas: Number(l.args.cotas ?? 0n), amountBRL: toBrl(l.args.amount ?? 0n) });
        }
      } catch {
        /* extrato parcial: o relatório segue sem as datas */
      }
    }
  }
  return { positions, txs: txs.sort((a, b) => b.at.localeCompare(a.at)) };
}
