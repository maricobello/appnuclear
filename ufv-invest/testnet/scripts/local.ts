import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dadosDaRede, type DadosDaRede } from "../src/dados.ts";
import { json, Servico } from "../src/servico.ts";
import { BancoNode } from "./banco-node.ts";
import { lerEntrada, montarGenese, PASSO_DO_ROBO } from "./genese.ts";
import { horarioFresco } from "./renovar.ts";

/**
 * A REDE NO COMPUTADOR, com uma gênese de hoje: para desenvolver o site e para os testes dele no navegador.
 *
 *   npm run local                       http://127.0.0.1:8787, com o robô a cada 5 minutos
 *   npm run local -- --porta 8601 --sem-robo --sem-compilar
 *
 * Além do que a rede publicada atende, `POST /local/avancar {"segundos":900}` adianta o relógio e faz o robô
 * trabalhar o tempo que passou; com `"robo":false`, só o relógio anda.
 */
export interface RedeLocal {
  url: string;
  servico: Servico;
  fechar: () => Promise<void>;
}

const MAXIMO = 40 * 86_400;

export async function abrirLocal(dados: DadosDaRede, { porta, relogio = () => Math.floor(Date.now() / 1000) }: { porta: number; relogio?: () => number }): Promise<RedeLocal> {
  let adianto = 0;
  const servico = new Servico(new BancoNode(), dados, () => relogio() + adianto);

  const avancar = async (pedido: Request): Promise<Response> => {
    const { segundos, robo = true } = (await pedido.json()) as { segundos: number; robo?: boolean };
    if (!Number.isInteger(segundos) || segundos <= 0 || segundos > MAXIMO) return json({ erro: `"segundos" vai de 1 a ${MAXIMO}.` }, 400);
    const passo = robo ? PASSO_DO_ROBO : segundos;
    for (let falta = segundos; falta > 0; falta -= passo) {
      adianto += Math.min(falta, passo);
      const { ok, tarefas } = robo ? await servico.rodarRobo() : { ok: true, tarefas: {} };
      if (!ok) return json({ erro: "o robô falhou", tarefas }, 500);
    }
    return json({ agora: servico.cadeia.agora() });
  };

  const servidor = createServer(async (entrada, saida) => {
    const partes: Buffer[] = [];
    for await (const p of entrada) partes.push(p as Buffer);
    const corpo = Buffer.concat(partes);
    const pedido = new Request(`http://${entrada.headers.host}${entrada.url}`, { method: entrada.method, headers: entrada.headers as Record<string, string>, ...(corpo.length > 0 && { body: corpo }) });
    // cada conexão conta como um visitante: os testes do site rodam vários ao mesmo tempo nesta máquina
    const visitante = `${entrada.socket.remoteAddress}:${entrada.socket.remotePort}`;
    const r = pedido.method === "POST" && entrada.url === "/local/avancar" ? await avancar(pedido) : await servico.atender(pedido, visitante);
    saida.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise<void>((ok, falha) => servidor.once("error", falha).listen(porta, "127.0.0.1", ok));
  const { port } = servidor.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    servico,
    fechar: () =>
      new Promise((ok) => {
        servidor.close(() => ok());
        servidor.closeAllConnections();
      }),
  };
}

async function principal() {
  const args = process.argv.slice(2);
  const entrada = lerEntrada();
  const horario = new Date(horarioFresco(Date.now() / 1000, entrada.horasDeVida) * 1000).toISOString();
  const montagem = await montarGenese({ ...entrada, horario }, { compilar: !args.includes("--sem-compilar") });
  const { url, servico } = await abrirLocal(dadosDaRede(montagem), { porta: args.includes("--porta") ? Number(args[args.indexOf("--porta") + 1]) : 8787 });
  if (!args.includes("--sem-robo")) setInterval(() => void servico.rodarRobo().then(({ ok, tarefas }) => ok || console.error(tarefas)), PASSO_DO_ROBO * 1000);
  console.log(`\nRede de teste em ${url}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await principal();
