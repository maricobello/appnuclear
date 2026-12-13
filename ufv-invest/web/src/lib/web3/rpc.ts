import { fallback, http, type HttpTransportConfig, type Transport } from "viem";
import { RPC_URLS, type SupportedChainId } from "./chains";

/**
 * Transporte JSON-RPC com fallback entre vários provedores da BNB Chain.
 *
 * Como o `fallback` do viem funciona (e por que os números abaixo):
 *  - ele zera o `retryCount` de cada transporte interno e repete a CADEIA inteira (`retryCount`
 *    do fallback). Por isso os `http()` internos NÃO podem definir `retryCount` próprio: se
 *    definirem, um RPC fora do ar é tentado várias vezes (timeout × tentativas) antes de o
 *    próximo ser usado — com 8 s × 2 o KYC (maxDuration 30 s) estourava antes do segundo RPC;
 *  - o timeout é por requisição e por provedor: um RPC que "pendura" custa no máximo `timeoutMs`;
 *  - erros "definitivos" (revert do contrato, assinatura recusada) não passam para o próximo
 *    provedor (regra padrão `shouldThrow` do viem).
 */
export type RpcTransportOptions = {
  /** timeout por requisição, por provedor (padrão 5 s no servidor) */
  timeoutMs?: number;
  /** repetições da cadeia inteira quando todos os provedores falham (padrão 1) */
  retryCount?: number;
  /** JSON-RPC em lote (várias chamadas num só POST) */
  batch?: boolean;
  /** reordena os provedores por latência/estabilidade medidas periodicamente (navegador) */
  rank?: boolean;
  /** substitui a lista de RPCs (testes, rota de saúde) */
  urls?: readonly string[];
  /** fetch alternativo (testes) */
  fetchFn?: HttpTransportConfig["fetchFn"];
};

export const RPC_DEFAULTS = { timeoutMs: 5_000, retryCount: 1, retryDelayMs: 250 } as const;

export function rpcHttp(url: string, opts: Pick<RpcTransportOptions, "timeoutMs" | "batch" | "fetchFn"> = {}): Transport {
  return http(url, {
    timeout: opts.timeoutMs ?? RPC_DEFAULTS.timeoutMs,
    // nunca repetir no transporte individual (o viem dá prioridade a este valor sobre o do fallback
    // e sobre o padrão 3 do cliente): quem repete é o fallback, já passando para o próximo provedor
    retryCount: 0,
    // lotes pequenos: RPCs públicos da BSC limitam o tamanho do lote
    batch: opts.batch ? { batchSize: 20, wait: 16 } : false,
    ...(opts.fetchFn ? { fetchFn: opts.fetchFn } : {}),
  });
}

export function rpcTransport(chainId: SupportedChainId, opts: RpcTransportOptions = {}): Transport {
  const urls = opts.urls ?? RPC_URLS[chainId];
  if (urls.length === 0) throw new Error(`nenhum RPC configurado para a rede ${chainId}`);
  return fallback(
    urls.map((u) => rpcHttp(u, opts)),
    {
      retryCount: opts.retryCount ?? RPC_DEFAULTS.retryCount,
      retryDelay: RPC_DEFAULTS.retryDelayMs,
      // amostra a cada 60 s (não a cada bloco): um RPC caído vai para o fim da fila sem gerar tráfego
      rank: opts.rank && urls.length > 1 ? { interval: 60_000, sampleCount: 5 } : false,
    },
  );
}
