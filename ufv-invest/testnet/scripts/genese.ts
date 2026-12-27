import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Address, hexToBytes } from "@ethereumjs/util";
import { decodeFunctionResult, encodeFunctionData, keccak256, parseAbi, parseEther, stringToBytes, type Hex } from "viem";
import type { Bloco } from "../src/cadeia/registro.ts";
import { CHAIN_ID, contaDeRotulo, MULTICALL3, OPERADOR, SIMULADOS, TORNEIRA } from "../src/constantes.ts";
import type { DadosDaRede, Implantacao, Montagem } from "../src/dados.ts";
import { prepararBanco, type BlocoDaGenese, type Genese } from "../src/genese.ts";
import { rodarRobo } from "../src/robo.ts";
import { BancoNode } from "./banco-node.ts";
import { abrirConstrucao, codigoGravado, type Construcao } from "./construcao.ts";
import { empacotar } from "./empacotar.ts";
import { criacaoDoMulticall3 } from "./multicall3.ts";

/**
 * MONTAGEM DA GÊNESE: sobe o nó em modo de construção, publica os contratos com os scripts do Hardhat, deixa
 * o robô viver as primeiras horas da rede e despeja o estado em arquivos versionados.
 *
 *   npm run genese             monta e grava genese/*.json
 *   npm run genese:conferir    monta de novo e compara com o que está versionado (sai com 1 se diferir)
 *
 * `--sem-compilar` usa os artefatos já compilados em ../contracts.
 */
const PASTA = fileURLToPath(new URL("../genese/", import.meta.url));
const CONTRATOS = fileURLToPath(new URL("../../contracts/", import.meta.url));

/** Saldos em TGAS no bloco 0. */
const SALDOS: Record<Hex, bigint> = {
  [OPERADOR]: parseEther("1000000"),
  [TORNEIRA]: parseEther("1000000000"),
  ...Object.fromEntries(Array.from({ length: SIMULADOS }, (_, i) => [contaDeRotulo(`investidor simulado ${i + 1}`), parseEther("100")])),
};

/** Scripts do Hardhat, na ordem, e as contas que recebem os papéis de cada um; o resto fica com o operador. */
const SCRIPTS: Record<string, Record<string, string>> = {
  "scripts/deploy.ts": { TREASURY_ADDRESS: contaDeRotulo("caixa das usinas") },
  "scripts/deploy-aferi.ts": {
    TREASURY_ADDRESS: contaDeRotulo("tesouraria da Aferi"),
    AFERI_FOUNDER_ADDRESS: contaDeRotulo("fundador"),
    AFERI_AUDITOR_ADDRESS: contaDeRotulo("auditor"),
  },
};

/** De quanto em quanto tempo o robô roda, como no ar (wrangler.jsonc). */
export const PASSO_DO_ROBO = 300;

export interface Entrada {
  /** horário do bloco 0, sempre 00:00 UTC: fixo, para a mesma entrada dar sempre o mesmo arquivo */
  horario: string;
  /** horas que o robô vive antes de a rede subir */
  horasDeVida: number;
  /** o que muda em todas as ofertas do plants.json */
  ofertas: { abertasHaDias: number; encerramEmDias: number; desistenciaEmMinutos: number; maximoPorInvestidorPct: number };
  /** usinas que só existem nesta rede, no formato do plants.json */
  usinasExtras: ({ maxSupply: number; encerraEmDias: number } & Record<string, unknown>)[];
}

export const lerEntrada = (): Entrada => JSON.parse(readFileSync(join(PASTA, "entrada.json"), "utf8")) as Entrada;

export async function montarGenese(entrada: Entrada, { porta = 0, compilar = true }: { porta?: number; compilar?: boolean } = {}): Promise<Montagem> {
  const horario = Date.parse(entrada.horario) / 1000;
  const inicial: Genese = {
    versao: "construcao",
    horario,
    contas: Object.fromEntries(Object.entries(SALDOS).map(([e, saldo]) => [e.toLowerCase(), [0, saldo.toString()]])),
    armazenamento: {},
    blocos: [],
    bytes: [],
    tamanhos: [],
  };
  const c = await abrirConstrucao(inicial, porta);
  const pasta = mkdtempSync(join(tmpdir(), "aferi-genese-"));
  try {
    const multicall = await c.cadeia.chamar({ de: OPERADOR, para: null, dados: criacaoDoMulticall3(), valor: 0n });
    await c.cadeia.ajustar(async (e) => {
      const endereco = new Address(hexToBytes(MULTICALL3));
      await e.putCode(endereco, hexToBytes(multicall));
      await e.modifyAccountFields(endereco, { nonce: 1n });
    });

    const arquivos = { usinas: join(pasta, "plants.json"), implantacoes: join(pasta, "deployments.json"), registro: join(pasta, "registro.json") };
    writeFileSync(arquivos.usinas, usinasDaRede(horario, entrada));
    writeFileSync(arquivos.implantacoes, "{}");
    for (const [script, papeis] of Object.entries(SCRIPTS)) await rodarScript(script, papeis, c.url, arquivos, compilar);
    const implantacoes = JSON.parse(readFileSync(arquivos.implantacoes, "utf8")) as Record<string, Implantacao>;
    const contratos = await descreverContratos(c);

    await viver(c, { genese: inicial, ...contratos, implantacao: implantacoes[CHAIN_ID] }, horario, entrada.horasDeVida);
    const genese = despejar(c, horario);
    conferirCarga(c, genese);
    return { genese, implantacoes, contratos };
  } finally {
    await c.fechar();
    rmSync(pasta, { recursive: true, force: true });
  }
}

/** O plants.json com as datas e os prazos desta rede, mais as usinas que só existem nela. */
function usinasDaRede(horario: number, { ofertas, usinasExtras }: Entrada): string {
  const usinas = JSON.parse(readFileSync(join(CONTRATOS, "config/plants.json"), "utf8"));
  const iso = (dias: number) => new Date((horario + dias * 86_400) * 1000).toISOString();
  const plants = [...usinas.plants, ...usinasExtras].map((p) => ({
    ...p,
    startTime: iso(-ofertas.abertasHaDias),
    endTime: iso(p.encerraEmDias ?? ofertas.encerramEmDias),
    withdrawalWindowDays: ofertas.desistenciaEmMinutos / 1_440,
    maxCotasPerInvestor: Math.floor((p.maxSupply * ofertas.maximoPorInvestidorPct) / 100),
  }));
  return JSON.stringify({ ...usinas, plants });
}

/** As primeiras horas da rede, com o mesmo robô que depois roda no ar. */
async function viver({ cadeia, banco }: Construcao, dados: DadosDaRede, horario: number, horas: number) {
  const fim = horario + horas * 3_600;
  if (fim > Date.now() / 1000) throw new Error(`a montagem terminaria no futuro (${new Date(fim * 1000).toISOString()}): traga o "horario" de genese/entrada.json para trás`);
  for (let t = horario + PASSO_DO_ROBO; t <= fim; t += PASSO_DO_ROBO) {
    if (t <= cadeia.registro.ultimo.horario) continue;
    cadeia.marcarHorario(t);
    const { ok, tarefas } = await rodarRobo(banco, { cadeia, dados });
    if (!ok) throw new Error(`o robô falhou em ${new Date(t * 1000).toISOString()}: ${JSON.stringify(tarefas.filter((x) => !x.ok))}`);
  }
}

function rodarScript(script: string, papeis: Record<string, string>, url: string, arquivos: Record<"usinas" | "implantacoes" | "registro", string>, compilar: boolean): Promise<void> {
  // em branco, para um .env do pacote de contratos não mudar o resultado: o que não está em `papeis` fica com
  // quem implanta, isto é, a conta do sistema "operador da rede"
  const emBranco = [
    "DEPLOYER_PRIVATE_KEY", "ADMIN_ADDRESS", "DISTRIBUTOR_ADDRESS", "COMPLIANCE_ADDRESS", "EXTRA_COMPLIANCE_ADDRESSES", "TREASURY_ADDRESS", "PAYMENT_TOKEN_ADDRESS",
    "PLANTS", "FORCE_REDEPLOY", "AFERI_MANAGER_ADDRESS", "AFERI_AUDITOR_ADDRESS", "AFERI_FOUNDER_ADDRESS",
  ];
  const env = {
    ...process.env,
    ...Object.fromEntries(emBranco.map((v) => [v, ""])),
    ...papeis,
    AFERI_TESTNET_RPC_URL: url,
    PLANTS_FILE: arquivos.usinas,
    WRITE_WEB_DEPLOYMENTS: "true",
    WEB_DEPLOYMENTS_FILE: arquivos.implantacoes,
    DEPLOYMENTS_RECORD_FILE: arquivos.registro,
  };
  const args = ["node_modules/hardhat/internal/cli/cli.js", "run", "--network", "aferiTestnet", ...(compilar ? [] : ["--no-compile"]), script];
  return new Promise((ok, falha) => {
    const p = spawn(process.execPath, args, { cwd: CONTRATOS, env, stdio: ["ignore", "inherit", "inherit"] });
    p.once("error", falha);
    p.once("exit", (codigo) => (codigo === 0 ? ok() : falha(new Error(`${script} saiu com código ${codigo}`))));
  });
}

/** O estado inteiro e os blocos, em ordem fixa. */
function despejar({ banco, cadeia }: Construcao, horario: number): Genese {
  const itens: Hex[] = [];
  const posicoes = new Map<Hex, number>();
  const guardar = (bytes: Hex) => {
    let i = posicoes.get(bytes);
    if (i === undefined) posicoes.set(bytes, (i = itens.push(bytes) - 1));
    return i;
  };

  const blocos: Genese["blocos"] = [];
  for (let n = 1; n <= cadeia.registro.ultimo.numero; n++) {
    const { tx, recibo, horario, gasUsado } = cadeia.registro.bloco(n)!;
    if (!tx || !recibo) blocos.push({ horario });
    else if (!recibo.status) throw new Error(`a transação do bloco ${n} reverteu na montagem`);
    else {
      const b: BlocoDaGenese = { horario, de: tx.from, gas: Number(tx.gas), gasUsado, dados: guardar(tx.input) };
      if (tx.to) b.para = tx.to;
      if (tx.value !== "0x0") b.valor = BigInt(tx.value).toString();
      if (recibo.contrato) b.contrato = recibo.contrato;
      if (recibo.logs.length) b.logs = recibo.logs.map((l) => [l.address, l.topics, l.data]);
      blocos.push(b);
    }
  }

  const contas: Genese["contas"] = {};
  for (const l of banco.exec<{ endereco: Hex; nonce: number; saldo: string; codigo: Hex | null }>("SELECT * FROM contas ORDER BY endereco")) {
    contas[l.endereco] = l.codigo ? [l.nonce, l.saldo, guardar(codigoGravado(banco, l.codigo))] : [l.nonce, l.saldo];
  }
  const armazenamento: Genese["armazenamento"] = {};
  for (const l of banco.exec<{ endereco: Hex; chave: Hex; valor: Hex }>("SELECT * FROM armazenamento ORDER BY endereco, chave")) {
    (armazenamento[l.endereco] ??= {})[l.chave] = l.valor;
  }

  const conteudo = { horario, contas, armazenamento, blocos, ...empacotar(itens) };
  return { versao: keccak256(stringToBytes(JSON.stringify(conteudo))).slice(2, 12), ...conteudo };
}

/** Carrega a gênese num banco novo, como o Worker fará, e confere que é a mesma rede. */
function conferirCarga({ banco }: Construcao, genese: Genese) {
  const novo = new BancoNode();
  prepararBanco(novo, genese);
  const retrato = (b: BancoNode) => {
    const tudo = ["contas", "codigos", "armazenamento", "hashes", "presencas"].map((t) => b.exec(`SELECT * FROM ${t} ORDER BY 1, 2`));
    // `linhas` conta gravações do dia: não faz parte da rede
    const blocos = b.exec<{ dados: string }>("SELECT dados FROM blocos ORDER BY numero").map((l) => ({ ...(JSON.parse(l.dados) as Bloco), linhas: 0 }));
    return JSON.stringify([tudo, blocos], (_, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v));
  };
  if (retrato(novo) !== retrato(banco)) throw new Error("a gênese carregada não reproduz a rede montada");
}

/** Nome e ABI de cada contrato implantado, achados comparando a transação de criação com os artefatos. */
async function descreverContratos({ cadeia }: Construcao): Promise<Pick<DadosDaRede, "contratos" | "abis">> {
  const raiz = join(CONTRATOS, "artifacts/src");
  const artefatos = readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .filter((a) => a.endsWith(".json") && !a.endsWith(".dbg.json"))
    .map((a) => JSON.parse(readFileSync(join(raiz, a), "utf8")) as { contractName: string; bytecode: Hex; abi: { type: string; name?: string; stateMutability?: string }[] })
    .filter((a) => a.bytecode.length > 2);
  const leituras = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)", "function token() view returns (address)"]);
  const saida: Awaited<ReturnType<typeof descreverContratos>> = { contratos: { [MULTICALL3.toLowerCase()]: { contrato: "Multicall3" } }, abis: {} };
  for (let n = 1; n <= cadeia.registro.ultimo.numero; n++) {
    const { tx, recibo } = cadeia.registro.bloco(n)!;
    const endereco = recibo?.contrato;
    if (!tx || !endereco) continue;
    const a = artefatos.find((x) => tx.input.startsWith(x.bytecode.toLowerCase()));
    if (!a) throw new Error(`contrato ${endereco}, criado no bloco ${n}, não corresponde a nenhum artefato`);
    const tem = (nome: string) => a.abi.some((i) => i.type === "function" && i.name === nome);
    const ler = async (functionName: "name" | "symbol" | "token") =>
      decodeFunctionResult({ abi: leituras, functionName, data: await cadeia.chamar({ de: OPERADOR, para: endereco, dados: encodeFunctionData({ abi: leituras, functionName }), valor: 0n }) });
    saida.contratos[endereco] = {
      contrato: a.contractName,
      ...(tem("name") && tem("symbol") && { nome: await ler("name"), simbolo: await ler("symbol") }),
      ...(tem("token") && { cota: (await ler("token")).toLowerCase() as Hex }),
    };
    saida.abis[a.contractName] ??= a.abi.filter((i) => ["event", "error"].includes(i.type) || (i.type === "function" && !["view", "pure"].includes(i.stateMutability!))).map(enxugar);
  }
  return saida;
}

/** Item da ABI só com o que a decodificação usa. */
function enxugar(item: Record<string, unknown>): unknown {
  const parametro = ({ name, type, indexed, components }: Record<string, unknown>): unknown => ({
    ...(name !== "" && { name }),
    type,
    ...(indexed === true && { indexed }),
    ...(Array.isArray(components) && { components: components.map(parametro) }),
  });
  return { type: item.type, name: item.name, inputs: (item.inputs as Record<string, unknown>[]).map(parametro) };
}

// ─── arquivos ───────────────────────────────────────────────────────────────────────────────

/** JSON com um item por linha nas listas e tabelas do primeiro nível: compacto e legível num diff. */
function escreverPorLinhas(dados: object): string {
  const campo = (v: unknown): string => {
    if (Array.isArray(v) && v.some((x) => typeof x === "object")) return `[\n${v.map((x) => `    ${JSON.stringify(x)}`).join(",\n")}\n  ]`;
    if (typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length) {
      return `{\n${Object.entries(v).map(([k, x]) => `    ${JSON.stringify(k)}: ${JSON.stringify(x)}`).join(",\n")}\n  }`;
    }
    return JSON.stringify(v);
  };
  return `{\n${Object.entries(dados).map(([k, v]) => `  ${JSON.stringify(k)}: ${campo(v)}`).join(",\n")}\n}\n`;
}

const arquivosDe = ({ genese, contratos, implantacoes }: Montagem): Record<string, string> => ({
  "genese.json": escreverPorLinhas(genese),
  "contratos.json": escreverPorLinhas(contratos),
  "deployments.json": `${JSON.stringify(implantacoes, null, 2)}\n`,
});
/** Os arquivos de genese/ que não são iguais aos desta montagem. */
export const diferencas = (m: Montagem): string[] =>
  Object.entries(arquivosDe(m)).flatMap(([nome, conteudo]) => (existsSync(PASTA + nome) && readFileSync(PASTA + nome, "utf8") === conteudo ? [] : [nome]));
export function gravar(m: Montagem) {
  for (const [nome, conteudo] of Object.entries(arquivosDe(m))) writeFileSync(PASTA + nome, conteudo);
}
export const resumir = ({ genese }: Montagem): string =>
  `gênese ${genese.versao}: ${genese.blocos.length} blocos, ${Object.keys(genese.contas).length} contas, ${Object.values(genese.armazenamento).reduce((n, p) => n + Object.keys(p).length, 0)} posições de armazenamento`;

async function principal() {
  const args = process.argv.slice(2);
  const montagem = await montarGenese(lerEntrada(), { compilar: !args.includes("--sem-compilar") });
  if (args.includes("--conferir")) {
    const diferentes = diferencas(montagem);
    if (diferentes.length) {
      console.error(`\nA montagem de agora difere do que está versionado: ${diferentes.map((nome) => `genese/${nome}`).join(", ")}.\nSe a mudança é intencional, rode "npm run genese" e versione o resultado (a rede publicada vai recomeçar do zero).`);
      process.exitCode = 1;
    } else console.log(`\nConfere: ${resumir(montagem)}.`);
    return;
  }
  gravar(montagem);
  console.log(`\nGravado: ${resumir(montagem)} (chainId ${CHAIN_ID}).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await principal();
