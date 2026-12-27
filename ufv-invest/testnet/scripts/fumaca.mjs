/**
 * Fumaça: confere, de fora, uma rede já publicada. Só precisa do Node (sem `npm ci`) e não gasta nada dela:
 * são leituras, sem transação e sem usar a torneira.
 *
 *   node scripts/fumaca.mjs https://endereco-da-rede
 *
 * Sai com código 1 e o motivo na primeira conferência que falhar.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const CHAIN_ID = 202612;
const MULTICALL3 = "0xca11bde05977b3631167028862be2a173976ca11";
/** quanto esperar a publicação nova chegar */
const ESPERA_S = Number(process.env.FUMACA_ESPERA ?? 60);
/** e a primeira volta do robô: ele roda a cada 5 minutos, mas um agendamento novo leva até 15 para valer na Cloudflare */
const ESPERA_DO_ROBO_S = Number(process.env.FUMACA_ESPERA_ROBO ?? 1200);

const url = process.argv[2]?.replace(/\/+$/, "");
if (!/^https?:\/\/\S+$/.test(url ?? "")) {
  console.error("Uso: node scripts/fumaca.mjs <url da rede>");
  process.exit(1);
}

const esperado = JSON.parse(readFileSync(new URL("../genese/genese.json", import.meta.url), "utf8")).versao;
const exigir = (certo, motivo) => {
  if (!certo) throw new Error(motivo);
};
const pedir = async (caminho, init) => {
  try {
    return await fetch(url + caminho, { signal: AbortSignal.timeout(20_000), ...init });
  } catch (e) {
    throw new Error(`${caminho} não respondeu: ${e.cause?.message ?? e.message}`);
  }
};
const json = async (caminho, init) => {
  const r = await pedir(caminho, init);
  const texto = await r.text();
  try {
    return { status: r.status, corpo: JSON.parse(texto) };
  } catch {
    throw new Error(`${caminho} respondeu ${r.status} sem ser JSON: ${texto.slice(0, 120)}`);
  }
};

async function saude() {
  const { status, corpo } = await json("/saude");
  exigir(status === 200 && corpo.ok, `/saude respondeu ${status}: ${JSON.stringify(corpo).slice(0, 300)}`);
  exigir(corpo.chainId === CHAIN_ID, `/saude diz chainId ${corpo.chainId}, e devia ser ${CHAIN_ID}`);
  exigir(corpo.genese === esperado, `a rede no ar usa a gênese ${corpo.genese}, e a deste código é ${esperado}`);
  return corpo;
}

const CONFERENCIAS = {
  async "saúde"() {
    const limite = Date.now() + ESPERA_S * 1000;
    for (;;) {
      try {
        const s = await saude();
        return `gênese ${s.genese}, bloco ${s.bloco.numero}, ${s.contratos.length} contratos`;
      } catch (e) {
        if (Date.now() > limite) throw e;
        await new Promise((ok) => setTimeout(ok, 3_000));
      }
    }
  },

  async "JSON-RPC"() {
    const lote = [
      ["eth_chainId"],
      ["eth_getBlockByNumber", ["latest", false]],
      // getChainId() do Multicall3: prova que a EVM executa
      ["eth_call", [{ to: MULTICALL3, data: "0x3408e470" }, "latest"]],
      ["eth_sendTransaction", [{}]],
    ].map(([method, params = []], id) => ({ jsonrpc: "2.0", id, method, params }));
    const { status, corpo } = await json("/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(lote) });
    exigir(status === 200 && Array.isArray(corpo) && corpo.length === lote.length, `o lote respondeu ${status}: ${JSON.stringify(corpo).slice(0, 300)}`);
    const [id, bloco, chamada, proibido] = lote.map((p) => corpo.find((r) => r.id === p.id));
    exigir(Number(id.result) === CHAIN_ID, `eth_chainId respondeu ${JSON.stringify(id.error ?? id.result)}`);
    exigir(Number(bloco.result?.number) > 0 && /^0x[0-9a-f]{64}$/.test(bloco.result.hash), `bloco inesperado: ${JSON.stringify(bloco).slice(0, 200)}`);
    exigir(Number(chamada.result) === CHAIN_ID, `eth_call respondeu ${JSON.stringify(chamada.error ?? chamada.result)}`);
    exigir(proibido.error?.code === -32601, `eth_sendTransaction devia não existir, e respondeu ${JSON.stringify(proibido).slice(0, 200)}`);
    return `chainId ${CHAIN_ID}, bloco ${Number(bloco.result.number)}, contrato respondendo`;
  },

  // só pergunta se uma carteira nova pode usar: não gasta a cota do dia
  async torneira() {
    const endereco = `0x${randomBytes(20).toString("hex")}`;
    const { status, corpo } = await json(`/torneira?endereco=${endereco}`);
    exigir(status === 200 && corpo.pode === true, `uma carteira nova não pode usar a torneira: ${status} ${JSON.stringify(corpo)}`);
    exigir((await json("/torneira?endereco=0x12")).status === 400, "um endereço inválido devia ser recusado");
    return "aceita carteira nova e recusa endereço inválido";
  },

  async explorador() {
    const r = await pedir("/", { headers: { "accept-language": "pt-BR" } });
    const pagina = await r.text();
    exigir(r.status === 200, `a página inicial respondeu ${r.status}`);
    exigir(r.headers.get("content-security-policy")?.startsWith("default-src 'none'"), "a página inicial veio sem a política de conteúdo");
    exigir(pagina.includes("Rede de teste: nada aqui tem valor") && pagina.includes("Últimas transações"), "a página inicial não é a do explorador");
    return "página inicial no ar";
  },

  // sem o robô a rede responde, mas congela: nenhuma compra é entregue e nenhuma usina paga
  async "robô"() {
    const limite = Date.now() + ESPERA_DO_ROBO_S * 1000;
    for (;;) {
      const { robo, agora } = await saude();
      const minutos = robo && Math.floor((agora - robo.inicio) / 60);
      if (robo && minutos < 15) {
        const falhas = robo.tarefas.filter((t) => !t.ok).map((t) => `${t.nome} (${t.resumo})`);
        // quem visita também mexe na rede: uma tarefa que falhou é para olhar, não para derrubar a publicação
        if (falhas.length > 0) console.log(`${process.env.GITHUB_ACTIONS ? "::warning title=robô da rede de teste::" : "  atenção: "}tarefas com falha: ${falhas.join(", ")}`);
        return `rodou há ${minutos} min, ${robo.tarefas.length} tarefas`;
      }
      if (Date.now() > limite) throw new Error(robo ? `parado há ${minutos} min` : "ainda não rodou: o agendamento de 5 em 5 minutos não está valendo");
      await new Promise((ok) => setTimeout(ok, 10_000));
    }
  },
};

console.log(`Conferindo ${url}`);
for (const [nome, conferir] of Object.entries(CONFERENCIAS)) {
  try {
    console.log(`  ok  ${nome}: ${await conferir()}`);
  } catch (e) {
    console.error(`  FALHOU  ${nome}: ${e.message}`);
    process.exit(1);
  }
}
console.log("Rede no ar.");
