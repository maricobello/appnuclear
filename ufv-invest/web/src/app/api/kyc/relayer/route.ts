import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { relayerInfo } from "@/lib/web3/relayer";

/**
 * Dados públicos do relayer de KYC da testnet (endereço, se tem COMPLIANCE_ROLE e saldo para gás).
 * Usado no deploy dos contratos (para dar o papel ao relayer) e no monitoramento. Nunca expõe a chave.
 * Cada chamada faz 2 leituras de RPC: limitada por IP para não virar amplificador contra o RPC.
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "relayer-info", 20, 60_000);
  if (limited) return limited;
  return NextResponse.json(await relayerInfo(), { headers: { "Cache-Control": "no-store" } });
}
