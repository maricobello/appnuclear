type AssetsBinding = { fetch(url: string): Promise<Response> };

/**
 * Lê um arquivo que foi junto no pacote da Cloudflare (binding ASSETS: sem rede externa e sem aumentar
 * o código do Worker). Fora do Worker, ou se o arquivo não existir, devolve `null`.
 */
export async function packagedFile(path: string): Promise<Response | null> {
  const ctx = (globalThis as unknown as Record<symbol, { env?: { ASSETS?: AssetsBinding } } | undefined>)[Symbol.for("__cloudflare-context__")];
  const res = await ctx?.env?.ASSETS?.fetch(`https://assets.local/${path}`).catch(() => null);
  return res?.ok ? res : null;
}
