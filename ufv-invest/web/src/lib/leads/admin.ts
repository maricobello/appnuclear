import "server-only";
import type { Address } from "viem";
import { getSession } from "@/lib/auth/session";
import { isAdminWallet } from "@/lib/prontuario/ambiente";

/**
 * Acesso ao painel de leads e à exportação: a mesma regra do prontuário — sessão SIWE de uma carteira
 * listada em ADMIN_WALLETS ou com papel administrativo/compliance no registro de investidores.
 */
export type AdminCheck = { ok: true; address: Address } | { ok: false; status: 401 | 403 };

export async function requireAdmin(): Promise<AdminCheck> {
  const s = await getSession();
  if (!s) return { ok: false, status: 401 };
  if (!(await isAdminWallet(s.address))) return { ok: false, status: 403 };
  return { ok: true, address: s.address };
}

export const ADMIN_DENIED = {
  401: "faça login com a carteira (SIWE)",
  403: "carteira sem papel administrativo (admin, admin pendente ou compliance) nem listada em ADMIN_WALLETS",
} as const;
