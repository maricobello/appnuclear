import { keccak256, maxUint256, parseEther, stringToBytes, stringToHex, type Hex } from "viem";
import { contaDeRotulo, SIMULADOS, type Rotulo } from "./constantes.ts";
import { ABI } from "./contratos.ts";
import type { ContextoDoRobo, Tarefa } from "./robo.ts";

/**
 * A VIDA DA REDE: investidores simulados, usinas que se completam, receita de energia e as rodadas do
 * programa AFERI. Tudo fictício, com o relógio acelerado: um dia vale um mês. A montagem da gênese roda
 * estas mesmas tarefas (scripts/genese.ts), então a rede já sobe com história, e no ar o robô continua.
 */
const HORA = 3_600;
const DIA = 24 * HORA;
const BPS = 10_000n;
const BRASIL = 76;
const OPERADOR: Rotulo = "operador da rede";
const ATIVA = 1;
const VENDIDA = 2;
const ENCERRADA = 4;

/**
 * Cotas que os simulados compram assim que cada oferta abre: nas seis da vitrine, as mesmas que o site
 * mostra como vendidas. Depois, na ordem desta lista, uma oferta por vez recebe um aporte por hora até se
 * completar; as outras ficam para quem visita.
 */
const OFERTAS: Record<string, bigint> = {
  "ufv-petrolina-1": 7_800n, // 92 %: o resto é do cofre da Aferi e dos aportes seguintes, ainda no primeiro dia
  "ufv-vale-verde": 6_336n,
  "ufv-janauba-1": 4_810n,
  "ufv-horizonte-azul": 2_800n,
  "ufv-serra-dourada": 5_372n,
  "ufv-sol-do-cerrado": 2_227n,
  "ufv-bom-jesus-da-lapa-1": 1_610n,
};
/** O primeiro lote de cada oferta, em dez aportes: quanto do lote já foi vendido depois de cada um, em %. */
const FATIAS = [6n, 15n, 27n, 35n, 50n, 57n, 67n, 80n, 91n, 100n];

/**
 * Receita da usina por ano, sobre o que ela captou, em bps: bruta e o que sobra para os donos das cotas
 * depois de custos, impostos e da taxa da Aferi. São os números da simulação do projeto.
 */
const RECEITA_BRUTA = 2_570n;
const RECEITA_LIQUIDA = 1_870n;
const HORA_DA_RECEITA = 12;

/** tUSDT que uma conta da rede recebe quando fica sem. */
const RECARGA = parseEther("1000000");
const RESGATE_SIMULADO = parseEther("500");

const simulado = (n: number): Rotulo => `investidor simulado ${(n % SIMULADOS) + 1}`;
const menor = (...valores: bigint[]): bigint => valores.reduce((a, b) => (a < b ? a : b));
const positivo = (v: bigint): bigint => (v > 0n ? v : 0n);
/** Número entre `de` e `ate`, sempre o mesmo para a mesma semente: a montagem da gênese precisa se repetir. */
const sorteio = (semente: string, de: bigint, ate: bigint): bigint => de + (BigInt(keccak256(stringToBytes(semente))) % (ate - de + 1n));

/** Deixa a conta com tUSDT e autorização para `quem` cobrar `valor` dela. */
async function prepararPagamento({ contratos, dados }: ContextoDoRobo, de: Rotulo, quem: Hex, valor: bigint) {
  const conta = contaDeRotulo(de);
  const usdt = dados.implantacao!.paymentToken;
  if ((await contratos.ler(ABI.usdt, usdt, "balanceOf", [conta])) < valor) await contratos.agir(OPERADOR, ABI.usdt, usdt, "mint", [conta, RECARGA]);
  if ((await contratos.ler(ABI.usdt, usdt, "allowance", [conta, quem])) < valor) await contratos.agir(de, ABI.usdt, usdt, "approve", [quem, maxUint256]);
}

/** Uma vez só: cadastra os simulados, aprova as usinas para o cofre e abre o resgate. */
const abrirPrograma: Tarefa = {
  nome: "abrir-programa",
  async executar({ cadeia, contratos, dados }) {
    const { aferi, plants, identityRegistry } = dados.implantacao!;
    if (await contratos.ler(ABI.cofre, aferi.vault, "redemptionsOpenedAt", [])) return "programa em andamento";
    const contas = Array.from({ length: SIMULADOS }, (_, n) => contaDeRotulo(simulado(n)));
    const ate = BigInt(cadeia.agora() + 3_650 * DIA);
    await contratos.agir(OPERADOR, ABI.registro, identityRegistry, "setInvestors", [contas, contas.map(() => BRASIL), contas.map(() => ate)]);
    for (const { offering } of Object.values(plants)) {
      const [liberadaEm] = await contratos.ler(ABI.cofre, aferi.vault, "approvals", [offering]);
      if (!liberadaEm) await contratos.agir(OPERADOR, ABI.cofre, aferi.vault, "approveOffering", [offering, await contratos.ler(ABI.oferta, offering, "endTime", [])]);
    }
    // por último: é por ele que se sabe que o resto já foi feito
    await contratos.agir(OPERADOR, ABI.cofre, aferi.vault, "openRedemptions", [keccak256(stringToBytes("parecer fictício da rede de teste"))]);
    return "simulados cadastrados, usinas aprovadas e resgate aberto";
  },
};

/**
 * Abre, leva até a meta e fecha as rodadas do AFERI. Cada faixa sai em duas rodadas: a dos pioneiros fica
 * mais tempo aberta para quem visita, e dá para ver que uma faixa não precisa ser vendida de uma vez.
 */
const rodadas: Tarefa = {
  nome: "rodadas",
  async executar(c) {
    const { contratos } = c;
    const venda = c.dados.implantacao!.aferi.sale;
    const abertas = await contratos.ler(ABI.venda, venda, "openingCount", []);
    if (abertas > 0n) {
      const rodada = abertas - 1n;
      const { tokens, closedAt, sold, price } = await contratos.ler(ABI.venda, venda, "opening", [rodada]);
      if (!closedAt) {
        // zero também quando o prazo venceu
        const restam = await contratos.ler(ABI.venda, venda, "remaining", []);
        const noCofre = restam ? (await contratos.ler(ABI.venda, venda, "quote", [parseEther("1")]))[1] : 0n;
        if (!restam || noCofre > price) {
          await contratos.agir(OPERADOR, ABI.venda, venda, "closeRound", []);
          return restam ? "rodada fechada: o cofre já vale mais que o preço dela" : "rodada fechada";
        }
        if (sold >= (await contratos.ler(ABI.venda, venda, "targetOf", [rodada]))) return "rodada aberta, com a meta atingida";
        return comprarNaRodada(c, Number(rodada), tokens, restam);
      }
    }
    const resta = await contratos.ler(ABI.venda, venda, "tierLeft", []);
    if (!resta) return "todas as faixas já foram vendidas";
    const { tokens: faixa } = await contratos.ler(ABI.venda, venda, "tier", [await contratos.ler(ABI.venda, venda, "currentTier", [])]);
    const oferta = [resta === faixa ? faixa / 2n : resta] as const;
    const recusa = await contratos.recusa(OPERADOR, ABI.venda, venda, "openRound", oferta);
    if (recusa) return `a próxima rodada espera: ${recusa}`;
    await contratos.agir(OPERADOR, ABI.venda, venda, "openRound", oferta);
    return "rodada aberta";
  },
};

/** Cada simulado compra uma vez por rodada, de 70 % a 100 % do limite por carteira. */
async function comprarNaRodada(c: ContextoDoRobo, rodada: number, tokens: bigint, restam: bigint): Promise<string> {
  const { contratos } = c;
  const venda = c.dados.implantacao!.aferi.sale;
  const limite = (tokens * (await contratos.ler(ABI.venda, venda, "maxWalletBps", []))) / BPS;
  for (let i = 0; i < SIMULADOS; i++) {
    const quem = simulado(i + rodada * 13);
    if ((await contratos.ler(ABI.venda, venda, "walletRoom", [contaDeRotulo(quem)])) < limite) continue;
    const quantidade = menor(restam, (limite * BigInt(100 - (i % 4) * 10)) / 100n);
    const [custo] = await contratos.ler(ABI.venda, venda, "quote", [quantidade]);
    await prepararPagamento(c, quem, venda, custo);
    await contratos.agir(quem, ABI.venda, venda, "buy", [quantidade, custo]);
    return `compra do ${quem}`;
  }
  return "os simulados já compraram nesta rodada";
}

/** Conclui as compras do AFERI cujo prazo de desistência passou. */
const entregas: Tarefa = {
  nome: "entregar-compras",
  async executar({ contratos, dados, memoria }) {
    const venda = dados.implantacao!.aferi.sale;
    const inicio = BigInt(memoria.ler("compras") ?? 0);
    const prontas = await contratos.ler(ABI.venda, venda, "settleable", [inicio, 50n]);
    if (prontas.length) await contratos.agir(OPERADOR, ABI.venda, venda, "settleMany", [prontas]);
    // daqui para trás não sobra nenhuma pendente: a próxima busca começa depois delas
    const total = await contratos.ler(ABI.venda, venda, "purchaseCount", []);
    let desde = inicio;
    while (desde < total && desde - inicio < 50n && (await contratos.ler(ABI.venda, venda, "purchase", [desde])).status !== 0) desde++;
    if (desde !== inicio) memoria.gravar("compras", String(desde));
    return prontas.length ? `${prontas.length} compras concluídas` : "nenhuma compra pronta";
  },
};

/** Aportes simulados nas ofertas das usinas. */
const aportes: Tarefa = {
  nome: "aportes-simulados",
  async executar(c) {
    const { cadeia, contratos, memoria } = c;
    const hora = Math.floor(cadeia.agora() / HORA);
    let [feitos, emFoco] = [0, false];
    for (const [ordem, [slug, primeiroLote]] of Object.entries(OFERTAS).entries()) {
      const { offering } = c.dados.implantacao!.plants[slug];
      if ((await contratos.ler(ABI.oferta, offering, "state", [])) !== ATIVA) continue;
      const vendidas = await contratos.ler(ABI.oferta, offering, "cotasSold", []);
      let [vez, cotas] = [hora % FATIAS.length, 0n];
      if (vendidas < primeiroLote) {
        vez = FATIAS.findIndex((f) => vendidas < (primeiroLote * f) / 100n);
        cotas = (primeiroLote * FATIAS[vez]) / 100n - vendidas;
      } else if (!emFoco) {
        emFoco = true;
        if (memoria.ler("aporte") !== String(hora)) {
          memoria.gravar("aporte", String(hora));
          const total = await contratos.ler(ABI.oferta, offering, "hardCapCotas", []);
          cotas = menor(await contratos.ler(ABI.oferta, offering, "remainingCotas", []), (total * sorteio(`aporte ${hora}`, 15n, 35n)) / BPS);
        }
      }
      if (!cotas) continue;
      const quem = simulado(ordem * 5 + vez);
      await prepararPagamento(c, quem, offering, cotas * (await contratos.ler(ABI.oferta, offering, "pricePerCota", [])));
      await contratos.agir(quem, ABI.oferta, offering, "commit", [cotas]);
      feitos++;
    }
    return feitos ? `${feitos} aporte(s)` : "nenhum aporte agora";
  },
};

/** Oferta completa: encerra depois do último prazo de desistência e entrega as cotas. */
const encerramentos: Tarefa = {
  nome: "encerrar-ofertas",
  async executar({ cadeia, contratos, dados }) {
    const feitas: string[] = [];
    for (const [slug, { offering }] of Object.entries(dados.implantacao!.plants)) {
      const estado = await contratos.ler(ABI.oferta, offering, "state", []);
      if (estado === VENDIDA && cadeia.agora() > (await contratos.ler(ABI.oferta, offering, "withdrawalsCloseAt", []))) {
        await contratos.agir(OPERADOR, ABI.oferta, offering, "finalize", []);
      } else if (estado !== ENCERRADA || (await contratos.ler(ABI.oferta, offering, "settlementCompleted", []))) continue;
      await contratos.agir(OPERADOR, ABI.oferta, offering, "settle", [100n]);
      feitas.push(slug);
    }
    return feitas.length ? `cotas entregues: ${feitas.join(", ")}` : "nenhuma oferta para encerrar";
  },
};

/** O cofre põe em usinas o que recebeu, uma compra por vez, dentro dos limites do contrato. */
const compraDoCofre: Tarefa = {
  nome: "cofre-compra-usinas",
  async executar({ cadeia, contratos, dados }) {
    const { aferi, plants } = dados.implantacao!;
    const doCofre = (nome: "capital" | "capitalUsedAt" | "energy" | "totalAssets" | "minCashBps" | "maxPlantBps" | "maxOfferingBps") => contratos.ler(ABI.cofre, aferi.vault, nome, []);
    if (!(await doCofre("capitalUsedAt"))) return "o cofre só compra depois da primeira venda entregue";
    const patrimonio = await doCofre("totalAssets");
    const livre = (await doCofre("capital")) + positivo((await doCofre("energy")) - (patrimonio * (await doCofre("minCashBps"))) / BPS);
    const minimo = patrimonio / 100n;
    if (livre < minimo) return "sem caixa para uma compra";
    const posicoes = new Map((await contratos.ler(ABI.cofre, aferi.vault, "positions", [])).map((p) => [p.offering.toLowerCase(), p]));
    const [tetoPorUsina, tetoPorOferta] = [(patrimonio * (await doCofre("maxPlantBps"))) / BPS, await doCofre("maxOfferingBps")];
    for (const slug of Object.keys(OFERTAS)) {
      const { offering } = plants[slug];
      if ((await contratos.ler(ABI.oferta, offering, "state", [])) !== ATIVA) continue;
      const [liberadaEm] = await contratos.ler(ABI.cofre, aferi.vault, "approvals", [offering]);
      if (!liberadaEm || cadeia.agora() < liberadaEm) continue;
      const daOferta = (nome: "pricePerCota" | "remainingCotas" | "hardCapCotas" | "maxCotasPerInvestor") => contratos.ler(ABI.oferta, offering, nome, []);
      const { cotas: jaTem = 0n, cost: jaPagou = 0n } = posicoes.get(offering.toLowerCase()) ?? {};
      const preco = await daOferta("pricePerCota");
      const cotas = menor(
        menor(livre, positivo(tetoPorUsina - jaPagou)) / preco,
        await daOferta("remainingCotas"),
        positivo(((await daOferta("hardCapCotas")) * tetoPorOferta) / BPS - jaTem),
        positivo((await daOferta("maxCotasPerInvestor")) - jaTem),
      );
      if (cotas * preco < minimo) continue;
      await contratos.agir(OPERADOR, ABI.cofre, aferi.vault, "invest", [offering, cotas]);
      return `${cotas} cotas de ${slug}`;
    }
    return "caixa à espera de uma oferta com espaço";
  },
};

/** Uma vez por dia: receita das usinas em operação, o que o cofre recebe dela, a taxa de desempenho e um resgate. */
const receita: Tarefa = {
  nome: "receita",
  async executar(c) {
    const { cadeia, contratos, memoria } = c;
    const { aferi, plants } = c.dados.implantacao!;
    const agora = cadeia.agora();
    const dia = new Date(agora * 1000).toISOString().slice(0, 10);
    if (agora % DIA < HORA_DA_RECEITA * HORA) return `a receita do dia entra às ${HORA_DA_RECEITA}h UTC`;
    if (memoria.ler("receita") === dia) return "receita do dia já repassada";
    const periodo = stringToHex(dia, { size: 32 });
    const doCofre = new Set((await contratos.ler(ABI.cofre, aferi.vault, "positions", [])).map((p) => p.offering.toLowerCase()));
    let [pagas, novas] = [0, 0];
    for (const [slug, { token, offering }] of Object.entries(plants)) {
      if (!(await contratos.ler(ABI.cota, token, "mintingFinished", []))) continue;
      pagas++;
      if (await contratos.ler(ABI.cota, token, "revenueByPeriod", [periodo])) continue;
      // geração varia com o tempo: até 10 % para mais ou para menos
      const bruta = ((await contratos.ler(ABI.oferta, offering, "totalRaised", [])) * RECEITA_BRUTA * sorteio(`receita ${slug} ${dia}`, 9_000n, 11_000n)) / (12n * BPS * BPS);
      const liquida = (bruta * RECEITA_LIQUIDA) / RECEITA_BRUTA;
      const [taxa] = await contratos.ler(ABI.repasse, aferi.router, "preview", [bruta]);
      await prepararPagamento(c, OPERADOR, aferi.router, liquida + taxa);
      await contratos.agir(OPERADOR, ABI.repasse, aferi.router, "route", [token, bruta, liquida, periodo]);
      if (doCofre.has(offering.toLowerCase())) await contratos.agir(OPERADOR, ABI.cofre, aferi.vault, "collect", [offering]);
      novas++;
    }
    if (!pagas) return "nenhuma usina em operação ainda";
    if (novas) {
      if (!(await contratos.recusa(OPERADOR, ABI.cofre, aferi.vault, "crystallize", []))) await contratos.agir(OPERADOR, ABI.cofre, aferi.vault, "crystallize", []);
      await resgatar(c, simulado(Math.floor(agora / DIA)));
    }
    memoria.gravar("receita", dia);
    return `receita de ${novas} usina(s)`;
  },
};

async function resgatar({ contratos, dados }: ContextoDoRobo, quem: Rotulo) {
  const cofre = dados.implantacao!.aferi.vault;
  const [valor] = await contratos.ler(ABI.cofre, cofre, "previewRedeem", [RESGATE_SIMULADO]);
  // o valor das usinas cai um pouco a cada segundo: 1 % de folga entre a consulta e o bloco
  const pedido = [RESGATE_SIMULADO, (valor * 99n) / 100n] as const;
  if (await contratos.recusa(quem, ABI.cofre, cofre, "redeem", pedido)) return;
  await contratos.agir(quem, ABI.cofre, cofre, "redeem", pedido);
}

/** Na ordem em que rodam. */
export const VIDA: Tarefa[] = [abrirPrograma, rodadas, entregas, aportes, encerramentos, compraDoCofre, receita];
