import { formatUnits, type Hex } from "viem";

export type Idioma = "pt" | "en";

/** `?lang=` manda; sem ele, vale o idioma do navegador; sem nenhum dos dois, português. */
export function escolherIdioma(pedido: Request): { idioma: Idioma; escolhido: boolean } {
  const pedidoNaUrl = new URL(pedido.url).searchParams.get("lang");
  if (pedidoNaUrl === "pt" || pedidoNaUrl === "en") return { idioma: pedidoNaUrl, escolhido: true };
  for (const preferencia of (pedido.headers.get("accept-language") ?? "").split(",")) {
    const lingua = preferencia.trim().slice(0, 2).toLowerCase();
    if (lingua === "pt" || lingua === "en") return { idioma: lingua, escolhido: false };
  }
  return { idioma: "pt", escolhido: false };
}

/** 1820000000000000000000 com 18 casas → "1.820" (pt) ou "1,820" (en); até 6 casas decimais. */
export function numero(valor: bigint | number, casas: number, idioma: Idioma): string {
  const [inteiro, fracao = ""] = formatUnits(BigInt(valor), casas).split(".");
  const [milhar, virgula] = idioma === "pt" ? [".", ","] : [",", "."];
  // valor menor que 1 aparece inteiro: cortar viraria zero
  const decimais = inteiro === "0" || inteiro === "-0" ? fracao : fracao.slice(0, 6).replace(/0+$/, "");
  return inteiro.replace(/\B(?=(\d{3})+$)/g, milhar) + (decimais && virgula + decimais);
}

/** Data em Brasília (pt) ou UTC (en). */
export function data(segundos: number, idioma: Idioma, estilo: Intl.DateTimeFormatOptions = {}): string {
  if (segundos > 8_640_000_000_000) return String(segundos); // além do que uma data representa
  return idioma === "pt"
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo", ...estilo }).format(segundos * 1000)
    : new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC", ...estilo }).format(segundos * 1000);
}
export const dataHora = (segundos: number, idioma: Idioma): string => `${data(segundos, idioma, { timeStyle: "medium" })} (${idioma === "pt" ? "Brasília" : "UTC"})`;

export function haQuantoTempo(segundos: number, idioma: Idioma): string {
  if (segundos < 1) return idioma === "pt" ? "agora" : "just now";
  const unidades: [number, string, string][] = [
    [86_400, segundos >= 2 * 86_400 ? "dias" : "dia", segundos >= 2 * 86_400 ? "days" : "day"],
    [3_600, "h", "h"],
    [60, "min", "min"],
    [1, "s", "s"],
  ];
  const [tamanho, pt, en] = unidades.find(([t]) => segundos >= t) ?? unidades[3];
  const quanto = Math.floor(segundos / tamanho);
  return idioma === "pt" ? `há ${quanto} ${pt}` : `${quanto} ${en} ago`;
}

/** "0x1234…abcd" */
export const encurtar = (h: Hex): string => `${h.slice(0, 6)}…${h.slice(-4)}`;

const PT = {
  titulo: "Explorador da Aferi Testnet",
  explorador: "Explorador",
  pular: "Pular para o conteúdo",
  faixa: "Rede de teste: nada aqui tem valor.",
  outraLingua: "English",
  buscar: "Buscar",
  buscaRotulo: "Buscar por endereço, transação ou bloco",
  buscaExemplo: "0x… ou número do bloco",
  resumo: "Rede EVM de demonstração da Aferi. As transações são de verdade, assinadas na carteira; o dinheiro, não.",
  ultimoBloco: "Último bloco",
  ultimasTransacoes: "Últimas transações",
  contratos: "Contratos da rede",
  contrato: "Contrato",
  endereco: "Endereço",
  adicionar: "Adicionar a rede à carteira",
  adicionarComo: "Na MetaMask ou na Rabby, escolha adicionar uma rede manualmente e copie os campos abaixo.",
  nomeDaRede: "Nome da rede",
  enderecoRpc: "Endereço RPC",
  idDaCadeia: "ID da cadeia",
  simbolo: "Símbolo da moeda",
  explorar: "Explorador de blocos",
  transacao: "Transação",
  bloco: "Bloco",
  carteira: "Carteira",
  contaDaRede: "Conta da rede",
  contaDaRedeExplica: "Endereço do próprio nó, sem chave privada: só a rede executa transações em nome dele.",
  horario: "Horário",
  de: "De",
  para: "Para",
  criou: "Contrato criado",
  valor: "Valor",
  taxa: "Taxa",
  gas: "Gás usado",
  gasDe: "de",
  nonce: "Nonce",
  situacao: "Situação",
  sucesso: "Concluída",
  revertida: "Revertida",
  motivo: "Motivo",
  semMotivo: "O contrato não informou o motivo (gás esgotado ou instrução inválida).",
  daRede: "transação da rede",
  daRedeExplica: "Executada pelo próprio nó (torneira, robô ou montagem da rede), sem assinatura de carteira.",
  funcao: "O que foi chamado",
  semDados: "Transferência simples, sem chamar contrato.",
  desconhecida: "Contrato fora da lista desta rede: os dados aparecem sem tradução.",
  eventos: "Eventos",
  nenhumEvento: "Nenhum evento.",
  dadosBrutos: "Dados enviados (hexadecimal)",
  bytes: "bytes",
  hash: "Hash",
  anterior: "Bloco anterior",
  proximo: "Próximo bloco",
  semTransacao: "Bloco sem transação.",
  saldos: "Saldos",
  enviadas: "Transações enviadas",
  cadastro: "Cadastro",
  cadastroAte: "verificada até",
  semCadastro: "não verificada",
  transacoes: "Transações",
  nenhuma: "Nenhuma transação ainda.",
  maisAntigas: "Mais antigas",
  maisNovas: "Voltar às mais novas",
  naoAchei: "Não encontrado",
  naoAcheiExplica: "Esta rede não tem o que você procurou. Confira se copiou inteiro; se a rede foi reiniciada, transações antigas deixam de existir.",
  buscaInvalida: "Busque por um endereço (0x e 40 caracteres), um hash (0x e 64 caracteres) ou um número de bloco.",
  muitosPedidos: "Muitos pedidos da sua conexão",
  muitosPedidosExplica: "Espere um pouco e recarregue a página.",
  inicio: "Voltar ao início",
  rodape: "Não é a BNB Chain nem outra rede pública. Pode ser reiniciada a qualquer momento.",
};
export type Textos = typeof PT;

const EN: Textos = {
  titulo: "Aferi Testnet explorer",
  explorador: "Explorer",
  pular: "Skip to content",
  faixa: "Test network: nothing here has any value.",
  outraLingua: "Português",
  buscar: "Search",
  buscaRotulo: "Search by address, transaction or block",
  buscaExemplo: "0x… or block number",
  resumo: "Aferi's EVM demo network. Transactions are real and signed in your wallet; the money is not.",
  ultimoBloco: "Latest block",
  ultimasTransacoes: "Latest transactions",
  contratos: "Network contracts",
  contrato: "Contract",
  endereco: "Address",
  adicionar: "Add the network to your wallet",
  adicionarComo: "In MetaMask or Rabby, choose to add a network manually and copy the fields below.",
  nomeDaRede: "Network name",
  enderecoRpc: "RPC URL",
  idDaCadeia: "Chain ID",
  simbolo: "Currency symbol",
  explorar: "Block explorer",
  transacao: "Transaction",
  bloco: "Block",
  carteira: "Wallet",
  contaDaRede: "Network account",
  contaDaRedeExplica: "Address of the node itself, with no private key: only the network runs transactions on its behalf.",
  horario: "Time",
  de: "From",
  para: "To",
  criou: "Contract created",
  valor: "Value",
  taxa: "Fee",
  gas: "Gas used",
  gasDe: "of",
  nonce: "Nonce",
  situacao: "Status",
  sucesso: "Completed",
  revertida: "Reverted",
  motivo: "Reason",
  semMotivo: "The contract gave no reason (out of gas or invalid instruction).",
  daRede: "network transaction",
  daRedeExplica: "Run by the node itself (faucet, robot or network setup), without a wallet signature.",
  funcao: "What was called",
  semDados: "Plain transfer, no contract call.",
  desconhecida: "This contract is not on the network's list, so its data is shown undecoded.",
  eventos: "Events",
  nenhumEvento: "No events.",
  dadosBrutos: "Input data (hexadecimal)",
  bytes: "bytes",
  hash: "Hash",
  anterior: "Previous block",
  proximo: "Next block",
  semTransacao: "Block without a transaction.",
  saldos: "Balances",
  enviadas: "Transactions sent",
  cadastro: "Registration",
  cadastroAte: "verified until",
  semCadastro: "not verified",
  transacoes: "Transactions",
  nenhuma: "No transactions yet.",
  maisAntigas: "Older",
  maisNovas: "Back to the latest",
  naoAchei: "Not found",
  naoAcheiExplica: "This network does not have what you looked for. Check that you copied all of it; after a network reset, old transactions no longer exist.",
  buscaInvalida: "Search for an address (0x and 40 characters), a hash (0x and 64 characters) or a block number.",
  muitosPedidos: "Too many requests from your connection",
  muitosPedidosExplica: "Wait a moment and reload the page.",
  inicio: "Back to start",
  rodape: "This is not BNB Chain or any other public network. It can be reset at any time.",
};

export const TEXTOS: Record<Idioma, Textos> = { pt: PT, en: EN };
