import { after } from "next/server";

/**
 * Trabalho que não precisa atrasar a resposta (e-mails, webhook do CRM): roda depois dela com
 * `after()` (na Cloudflare, via waitUntil do OpenNext). Fora do escopo de uma requisição do Next
 * (testes de unidade, scripts) `after` lança — aí a tarefa roda na hora e a chamada espera por ela.
 *
 * A tarefa nunca derruba a resposta: erros são engolidos aqui (cada tarefa registra o seu próprio
 * evento, sem dado pessoal).
 */
export async function runAfterResponse(task: () => Promise<unknown>): Promise<void> {
  const safe = async () => {
    try {
      await task();
    } catch {
      /* a tarefa já registrou o motivo; a resposta ao usuário não depende dela */
    }
  };
  try {
    after(safe);
  } catch {
    await safe();
  }
}
