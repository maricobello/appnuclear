/**
 * Alvo da regressão ao vivo (`npm run test:live`): o site já publicado, ou um `next start` local.
 *
 *  - `BASE_URL`: endereço a testar (padrão: o espelho na Cloudflare Workers).
 *  - `CF_WORKERS_PLANO`: `free` (padrão, como no workflow do espelho) ou `paid`. No Workers Free
 *    (10 ms de CPU por pedido) as rotas pesadas — PDF e `/api/saude` — podem responder
 *    "error code: 1102"; aí o teste é marcado como pulado com o motivo, em vez de falhar. Com
 *    `paid`, 1102 é falha como qualquer outro erro.
 *  - `LIVE_USINA`: usina usada nas páginas de detalhe (padrão: a primeira do catálogo).
 */
export const ESPELHO = "https://aferi-capital.matheusricobello.workers.dev";

const url = new URL(process.env.BASE_URL?.trim() || ESPELHO);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const alvo = {
  baseURL: url.origin,
  /** pasta dos relatórios: um por alvo, para não sobrescrever o do outro na mesma execução */
  pasta: url.host.replace(/[^a-z0-9.-]+/gi, "-"),
  /** servidor local: sem rede de verdade no caminho, então nenhum teste repete */
  local: LOOPBACK.has(url.hostname),
  plano: process.env.CF_WORKERS_PLANO === "paid" ? "paid" : "free",
  usina: process.env.LIVE_USINA?.trim() || "ufv-horizonte-azul",
} as const;

/**
 * Corpo de erro da Cloudflare quando o Worker passa do limite de CPU do plano: texto puro para
 * clientes simples ("error code: 1102") ou uma página HTML para navegadores ("Error 1102 … Worker
 * exceeded resource limits").
 */
export const LIMITE_CPU = /error code: 1102|>\s*1102\s*<|exceeded resource limits/i;
