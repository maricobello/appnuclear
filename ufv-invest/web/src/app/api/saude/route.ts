import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { cachedHealth } from "@/lib/web3/health";

/**
 * Saúde da integração com a BNB Chain, para monitoramento (uptime check) e diagnóstico:
 * rede alvo, cada RPC (alcançável, chainId, último bloco e atraso), bytecode do Multicall3 e de
 * cada contrato do deployments.json, formato do deployments.json, relayer de KYC (testnet) e versão.
 *
 * - Nunca expõe segredos (RPC só pela origem; relayer só pelo endereço público).
 * - Timeouts curtos (3 s por verificação, em paralelo) e resultado em cache por 10 s: um monitor
 *   batendo a cada segundo não multiplica as chamadas aos RPCs (lib/web3/health.ts).
 * - HTTP 200 para "ok"/"degraded" e 503 para "down" (nenhum RPC responde na rede certa).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "saude", 30, 60_000);
  if (limited) return limited;
  try {
    const report = await cachedHealth();
    return NextResponse.json(report, { status: report.status === "down" ? 503 : 200, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "down", problems: ["falha interna na verificação"] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
