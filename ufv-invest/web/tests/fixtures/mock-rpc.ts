import { custom, numberToHex, type Address, type Transport } from "viem";

/**
 * RPC JSON da BNB Chain simulado como transporte `custom` do viem (sem rede): responde chainId,
 * último bloco, bytecode e saldo. Usado nos testes da rota de saúde e do fallback de RPCs.
 */
export type MockRpcOptions = {
  chainId?: number;
  blockNumber?: bigint;
  /** timestamp (s) do último bloco */
  blockTimestamp?: number;
  /** endereços (minúsculos) com bytecode */
  code?: Set<string>;
  /** falha em toda chamada com esta mensagem */
  fail?: string;
  /** atraso artificial (ms) antes de responder */
  delayMs?: number;
  balances?: Record<string, bigint>;
};

export type MockRpc = { transport: Transport; calls: { method: string; params: unknown }[] };

export function mockRpc(o: MockRpcOptions = {}): MockRpc {
  const calls: MockRpc["calls"] = [];
  const transport = custom(
    {
      async request({ method, params }: { method: string; params?: unknown }) {
        calls.push({ method, params });
        if (o.delayMs) await new Promise((r) => setTimeout(r, o.delayMs));
        if (o.fail) throw new Error(o.fail);
        switch (method) {
          case "eth_chainId":
            return numberToHex(o.chainId ?? 97);
          case "eth_blockNumber":
            return numberToHex(o.blockNumber ?? 1000n);
          case "eth_getBlockByNumber":
            return {
              number: numberToHex(o.blockNumber ?? 1000n),
              hash: `0x${"ab".repeat(32)}`,
              parentHash: `0x${"cd".repeat(32)}`,
              timestamp: numberToHex(o.blockTimestamp ?? Math.floor(Date.now() / 1000)),
              transactions: [],
              gasLimit: "0x1",
              gasUsed: "0x0",
              baseFeePerGas: "0x0",
            };
          case "eth_getCode": {
            const [address] = params as [Address];
            return o.code?.has(address.toLowerCase()) ? "0x6080604052" : "0x";
          }
          case "eth_getBalance": {
            const [address] = params as [Address];
            return numberToHex(o.balances?.[address.toLowerCase()] ?? 0n);
          }
          default:
            throw new Error(`método não simulado: ${method}`);
        }
      },
    },
    { retryCount: 0 },
  );
  return { transport, calls };
}
