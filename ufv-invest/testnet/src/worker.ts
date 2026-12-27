import type { Rede } from "./rede.ts";
import { CORS, MAX_CORPO, json } from "./servico.ts";

export { Rede } from "./rede.ts";

interface Env {
  REDE: DurableObjectNamespace<Rede>;
}

const rede = (env: Env) => env.REDE.get(env.REDE.idFromName("rede"), { locationHint: "sam" });

/** Navegadores e buscadores pedem estes sozinhos; um buscador seguindo o explorador gastaria a cota diária da rede. */
const AVULSOS: Record<string, () => Response> = {
  "/robots.txt": () => new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain", "cache-control": "public, max-age=86400" } }),
  "/favicon.ico": () => new Response(null, { status: 404, headers: { "cache-control": "public, max-age=86400" } }),
};

/**
 * Porta de entrada. O plano grátis dá 10 ms de processador por pedido aqui, então ela só responde o que não
 * precisa chegar à rede e repassa o resto ao Durable Object, que tem 30 s.
 */
export default {
  async fetch(pedido, env) {
    if (pedido.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const avulso = AVULSOS[new URL(pedido.url).pathname];
    if (avulso) return avulso();
    if (Number(pedido.headers.get("content-length") ?? 0) > MAX_CORPO) return json({ erro: `O pedido passa de ${MAX_CORPO / 1024} KiB.` }, 413);
    return rede(env).fetch(pedido);
  },

  async scheduled(_evento, env) {
    await rede(env).rodarRobo();
  },
} satisfies ExportedHandler<Env>;
