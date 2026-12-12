// Configuração do OpenNext para publicar o app na Cloudflare (Workers), como espelho da Vercel.
// Guia completo: docs/cloudflare.md. Nada aqui afeta o build da Vercel (`npm run build`).
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

/**
 * Sem cache incremental persistente ("dummy", o padrão): todas as páginas do app são dinâmicas
 * (a CSP usa nonce por requisição), então não há HTML pré-renderizado para servir, e o Data Cache
 * do `fetch` (`next.revalidate`) fica a cargo do cache em memória de `lib/sources/http.ts`.
 * Zero recursos extras para criar na conta (nenhum bucket R2/KV).
 *
 * Para revalidação persistente entre instâncias, troque por `r2IncrementalCache`
 * (`@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache`) e declare o bucket
 * `NEXT_INC_CACHE_R2_BUCKET` no wrangler.jsonc (veja docs/cloudflare.md).
 */
export default defineCloudflareConfig({
  enableCacheInterception: false,
});
