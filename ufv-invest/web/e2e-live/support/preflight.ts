import { alvo } from "./alvo";

/**
 * Antes da suíte ao vivo: o alvo responde? Com o site fora do ar, cada teste esgotaria o próprio
 * tempo (e as novas tentativas) — minutos de CI à toa. Aqui a suíte para logo, com o motivo.
 * O alerta de queda em si é do monitor de disponibilidade (docs/qualidade.md).
 *
 * Alvo remoto: até 3 tentativas, 10 s entre elas, só em erro de rede ou 5xx. Servidor local:
 * uma tentativa (o `test:live:local` só chega aqui depois de o servidor responder).
 */
export default async function preflight() {
  const tentativas = alvo.local ? 1 : 3;
  let ultima = "";
  for (let i = 1; i <= tentativas; i++) {
    try {
      const res = await fetch(`${alvo.baseURL}/`, { headers: { "Accept-Language": "pt-BR" }, signal: AbortSignal.timeout(20_000) });
      if (res.status < 500) return;
      const erroCf = /error code: \d+/.exec(await res.text())?.[0];
      ultima = `HTTP ${res.status}${erroCf ? ` (${erroCf})` : ""}`;
    } catch (e) {
      // "fetch failed" sozinho não diz nada: o motivo (DNS, conexão recusada, tempo) vem em `cause`
      const causa = e instanceof Error ? (e.cause as { code?: string; message?: string } | undefined) : undefined;
      ultima = e instanceof Error ? `${e.message}${causa ? ` — ${causa.code ?? causa.message}` : ""}` : String(e);
    }
    if (i < tentativas) await new Promise((r) => setTimeout(r, 10_000));
  }
  throw new Error(`${alvo.baseURL}/ não respondeu em ${tentativas} tentativa(s) (última: ${ultima}); regressão ao vivo cancelada.`);
}
