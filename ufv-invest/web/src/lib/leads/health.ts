import { logSecurityEvent } from "@/lib/security/log";
import { checkWebhookUrl } from "@/lib/security/webhook";
import { getLeadStore } from "./store";

/**
 * A captação está guardando os contatos? Uma leitura de uma chave que não existe prova que a base de
 * verdade responde, sem gravar nem tocar em dado de ninguém:
 *  - ok: base persistente (KV ou outro LeadStore) respondendo;
 *  - degraded: sem ela, mas o CRM recebe cópia de cada contato (LEADS_WEBHOOK_URL);
 *  - down: nenhum dos dois. O formulário devolve o protocolo, mas o contato se perde no próximo deploy.
 */
export interface CaptureHealth {
  status: "ok" | "degraded" | "down";
  /** "kv" (Cloudflare), "memory" (só o servidor atual) ou o nome de outro LeadStore */
  base: string;
}

const TIMEOUT_MS = 2_500;
const NO_LEAD = "0".repeat(32);

export async function captureHealth(): Promise<CaptureHealth> {
  // strict: sem a reserva em memória, que esconderia um KV fora do ar
  const store = getLeadStore({ strict: true });
  const base = store.name;
  if (base !== "memory" && (await responds(() => store.get(NO_LEAD), base))) return { status: "ok", base };
  return { status: checkWebhookUrl(process.env.LEADS_WEBHOOK_URL).ok ? "degraded" : "down", base };
}

async function responds(read: () => Promise<unknown>, store: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException("sem resposta", "TimeoutError")), TIMEOUT_MS);
  });
  try {
    await Promise.race([read(), timeout]);
    return true;
  } catch (e) {
    logSecurityEvent("lead_store_failed", { store, action: "health", error: e instanceof Error ? e.name : "erro" });
    return false;
  } finally {
    clearTimeout(timer);
  }
}
