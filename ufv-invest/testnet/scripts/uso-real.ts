import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseAbi, type Abi, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, MOEDA, NOME_DA_REDE } from "../src/constantes.ts";
import { REDE } from "../src/dados.ts";

/**
 * Uso de verdade: faz numa rede no ar o que um visitante faz. Uma carteira descartável (a chave só existe na
 * memória) pega dinheiro de teste na torneira, compra uma cota de usina e o mínimo de AFERI.
 *
 *   npm run uso-real -- https://endereco-da-rede
 *
 * Gasta um dos usos do dia da torneira e deixa as duas compras na rede. Sai com código 1 e o motivo se um passo
 * falhar. O que a rede não oferece na hora (entre uma rodada e outra, por exemplo) vira aviso.
 */
const OFERTA = parseAbi([
  "function state() view returns (uint8)",
  "function token() view returns (address)",
  "function minCotas() view returns (uint256)",
  "function remainingCotas() view returns (uint256)",
  "function pricePerCota() view returns (uint256)",
  "function commit(uint256 cotas)",
]);
const VENDA = parseAbi([
  "function isOpen() view returns (bool)",
  "function currentRound() view returns (uint256)",
  "function minPurchase() view returns (uint256)",
  "function remaining() view returns (uint256)",
  "function quote(uint256 tokens) view returns (uint256 total, uint256 toVault)",
  "function buy(uint256 tokens, uint256 maxCost)",
]);
const USDT = parseAbi(["function approve(address spender, uint256 value)"]);
/** para a falha dizer o motivo que o contrato deu */
const ERROS = (Object.values(REDE.abis).flat() as Abi[number][]).filter((i) => i.type === "error");
const ABERTA = 1;

interface Resultado {
  carteira: Address;
  passos: string[];
  /** o que não deu para testar agora */
  avisos: string[];
}

export async function usarRede(url: string): Promise<Resultado> {
  const conta = privateKeyToAccount(generatePrivateKey());
  const rede = defineChain({ id: CHAIN_ID, name: NOME_DA_REDE, nativeCurrency: { name: MOEDA.nome, symbol: MOEDA.simbolo, decimals: MOEDA.casas }, rpcUrls: { default: { http: [url] } } });
  const cliente = createPublicClient({ chain: rede, transport: http(url, { batch: true }), pollingInterval: 500 });
  const assinante = createWalletClient({ account: conta, chain: rede, transport: http(url) });
  const passos: string[] = [];
  const avisos: string[] = [];

  const { contratos } = (await (await fetch(`${url}/saude`)).json()) as { contratos: { endereco: Address; contrato: string; nome?: string }[] };
  const achar = (tipo: string) => contratos.filter((c) => c.contrato === tipo).map((c) => c.endereco);
  const enviar = async (address: Address, abi: Abi, functionName: string, args: unknown[]) => {
    const hash = await assinante.writeContract({ address, abi: [...abi, ...ERROS], functionName, args });
    const { status } = await cliente.waitForTransactionReceipt({ hash });
    if (status !== "success") throw new Error(`a transação ${hash} (${functionName}) reverteu`);
  };
  /** autoriza o valor exato e compra, como o site */
  const pagar = async (vendedor: Address, valor: bigint, abi: Abi, functionName: string, args: unknown[]) => {
    await enviar(achar("MockUSDT")[0], USDT, "approve", [vendedor, valor]);
    await enviar(vendedor, abi, functionName, args);
  };

  await passo("torneira", async () => {
    const r = await fetch(`${url}/torneira`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endereco: conta.address }) });
    const uso = (await r.json()) as { erro?: string; saldos: { gas: string; tusdt: string }; verificada: boolean };
    if (r.status === 429) return void avisos.push(`torneira: ${uso.erro}`);
    if (!r.ok) throw new Error(`respondeu ${r.status}: ${uso.erro}`);
    if (!uso.verificada) throw new Error("a carteira ficou sem o cadastro de teste");
    passos.push(`torneira: ${uso.saldos.gas} ${MOEDA.simbolo}, ${uso.saldos.tusdt} tUSDT e cadastro de teste`);
  });
  if (passos.length === 0) return { carteira: conta.address, passos, avisos };

  await passo("usina", async () => {
    const ofertas = await Promise.all(
      achar("UFVOffering").map(async (address) => {
        const ler = (functionName: "state" | "minCotas" | "remainingCotas" | "pricePerCota") => cliente.readContract({ address, abi: OFERTA, functionName });
        const [estado, minimo, restam, preco] = (await Promise.all([ler("state"), ler("minCotas"), ler("remainingCotas"), ler("pricePerCota")])).map(BigInt);
        const cotas = minimo < restam ? minimo : restam;
        return { address, aberta: Number(estado) === ABERTA && restam > 0n, cotas, custo: cotas * preco };
      }),
    );
    const oferta = ofertas.filter((o) => o.aberta).sort((a, b) => Number(a.custo - b.custo))[0];
    if (!oferta) return void avisos.push("usina: nenhuma oferta aberta agora");
    await pagar(oferta.address, oferta.custo, OFERTA, "commit", [oferta.cotas]);
    const cota = await cliente.readContract({ address: oferta.address, abi: OFERTA, functionName: "token" });
    const nome = contratos.find((c) => c.endereco.toLowerCase() === cota.toLowerCase())?.nome?.replace(/^Cota /, "") ?? cota;
    passos.push(`usina: ${oferta.cotas} ${oferta.cotas === 1n ? "cota" : "cotas"} de ${nome} por ${dinheiro(oferta.custo)}`);
  });

  await passo("AFERI", async () => {
    const venda = { address: achar("AferiSale")[0], abi: VENDA };
    if (!(await cliente.readContract({ ...venda, functionName: "isOpen" }))) return void avisos.push("AFERI: nenhuma rodada aberta agora");
    const [rodada, minimo, restam] = await Promise.all([
      cliente.readContract({ ...venda, functionName: "currentRound" }),
      cliente.readContract({ ...venda, functionName: "minPurchase" }),
      cliente.readContract({ ...venda, functionName: "remaining" }),
    ]);
    const tokens = minimo < restam ? minimo : restam;
    const [custo, noCofre] = await cliente.readContract({ ...venda, functionName: "quote", args: [tokens] });
    // o cofre já vale mais que o preço da rodada: o contrato recusa compras até ela fechar
    if (noCofre > custo) return void avisos.push(`AFERI: a rodada ${rodada + 1n} está para fechar`);
    await pagar(venda.address, custo, VENDA, "buy", [tokens, custo]);
    passos.push(`AFERI: ${formatEther(tokens)} na rodada ${rodada + 1n} por ${dinheiro(custo)}`);
  });

  return { carteira: conta.address, passos, avisos };
}

const dinheiro = (valor: bigint) => `${Number(formatEther(valor)).toFixed(2)} tUSDT`;

async function passo(nome: string, fazer: () => Promise<void>): Promise<void> {
  try {
    await fazer();
  } catch (e) {
    throw new Error(`${nome}: ${(e as Error).message}`, { cause: e });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.argv[2]?.replace(/\/+$/, "");
  if (!/^https?:\/\/\S+$/.test(url ?? "")) {
    console.error("Uso: npm run uso-real -- <url da rede>");
    process.exit(1);
  }
  try {
    const { carteira, passos, avisos } = await usarRede(url);
    console.log(`Usando ${url} como um visitante, com a carteira descartável ${carteira}`);
    for (const p of passos) console.log(`  ok  ${p}`);
    for (const a of avisos) console.log(`${process.env.GITHUB_ACTIONS ? "::warning title=uso real da rede de teste::" : "  não testado  "}${a}`);
  } catch (e) {
    console.error(`  FALHOU  ${(e as Error).message}`);
    process.exit(1);
  }
}
