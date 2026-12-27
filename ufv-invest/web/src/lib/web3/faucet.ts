import type { Address, Hash } from "viem";
import { AFERI_TESTNET_URL } from "./chains";

/** O que a torneira da rede de teste entregou (ufv-invest/testnet, src/torneira.ts). */
export interface FaucetGift {
  endereco: Address;
  transacoes: { etapa: "gas" | "tusdt" | "cadastro"; hash: Hash }[];
  saldos: { gas: string; tusdt: string };
  verificada: boolean;
  /** quando a carteira pode pedir de novo (segundos desde 1970) */
  proximoUso: number;
}

/** Recusa da torneira. `code` é estável: a tela traduz por ele. */
export class FaucetError extends Error {
  constructor(
    readonly code: string,
    readonly nextAt?: number,
  ) {
    super(`torneira: ${code}`);
    this.name = "FaucetError";
  }
}

/** Gás, USDT de teste e cadastro para uma carteira. Só o endereço sai do navegador. */
export async function requestFaucet(address: Address): Promise<FaucetGift> {
  let ok: boolean;
  let body: FaucetGift & { codigo?: string; proximoUso?: number };
  try {
    const r = await fetch(`${AFERI_TESTNET_URL}/torneira`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endereco: address }) });
    ok = r.ok;
    body = await r.json();
  } catch {
    throw new FaucetError("indisponivel");
  }
  if (!ok) throw new FaucetError(body.codigo ?? "indisponivel", body.proximoUso);
  return body;
}
