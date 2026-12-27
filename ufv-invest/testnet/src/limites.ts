import { ERRO, ErroRpc } from "./cadeia/erros.ts";

/**
 * Limites de uso por IP, só em memória: o endereço de quem usa nunca é gravado, e a conta zera quando o
 * objeto dorme. Cada IP tem dois baldes que enchem com o tempo:
 *
 * - `trabalho`: processador. Um pedido custa 1 unidade, mais 1 a cada 100 mil de gás executado.
 * - `linhas`: cota diária do banco no plano grátis (100 mil linhas gravadas e 5 milhões lidas por dia para a
 *   rede inteira). Uma linha gravada custa 1; cinquenta lidas custam 1.
 *
 * Um pedido pode deixar o balde no negativo (o custo só se sabe no fim); o seguinte espera voltar a encher.
 */
export const BALDES = {
  trabalho: { capacidade: 3_000, porSegundo: 25 },
  linhas: { capacidade: 5_000, porSegundo: 10_000 / 86_400 },
} as const;
type Balde = keyof typeof BALDES;
const GAS_POR_UNIDADE = 100_000;
const LIDAS_POR_GRAVADA = 50;
/** IPs acompanhados ao mesmo tempo: passou disso, saem os que já encheram os baldes. */
const MAX_IPS = 5_000;

export interface Consumo {
  gas: number;
  gravadas: number;
  lidas: number;
}

/** Recusa por excesso de uso, com o tempo de espera em segundos. */
export class ErroDeLimite extends ErroRpc {
  readonly espera: number;
  constructor(mensagem: string, espera: number) {
    super(ERRO.limite, mensagem);
    this.espera = espera;
  }
}

export class Limites {
  private readonly ips = new Map<string, { quando: number } & Record<Balde, number>>();
  private readonly relogio: () => number;

  constructor(relogio: () => number) {
    this.relogio = relogio;
  }

  private de(ip: string) {
    const agora = this.relogio();
    const chave = agrupar(ip);
    let uso = this.ips.get(chave);
    if (!uso) {
      if (this.ips.size >= MAX_IPS) this.limpar();
      this.ips.set(chave, (uso = { quando: agora, trabalho: BALDES.trabalho.capacidade, linhas: BALDES.linhas.capacidade }));
    }
    const passou = Math.max(0, agora - uso.quando);
    for (const b of ["trabalho", "linhas"] as const) uso[b] = Math.min(BALDES[b].capacidade, uso[b] + passou * BALDES[b].porSegundo);
    uso.quando = agora;
    return uso;
  }

  /** Lança `ErroDeLimite` se o IP já gastou o que tinha. */
  conferir(ip: string) {
    const uso = this.de(ip);
    for (const b of ["trabalho", "linhas"] as const) {
      if (uso[b] > 0) continue;
      const espera = Math.ceil((1 - uso[b]) / BALDES[b].porSegundo);
      throw new ErroDeLimite(`rate limit exceeded: muitos pedidos deste endereço; tente de novo em ${espera} s`, espera);
    }
  }

  cobrar(ip: string, { gas, gravadas, lidas }: Consumo) {
    const uso = this.de(ip);
    uso.trabalho -= 1 + gas / GAS_POR_UNIDADE;
    uso.linhas -= gravadas + lidas / LIDAS_POR_GRAVADA;
  }

  private limpar() {
    for (const [ip, uso] of this.ips) {
      const passou = this.relogio() - uso.quando;
      if (uso.trabalho + passou * BALDES.trabalho.porSegundo >= BALDES.trabalho.capacidade && uso.linhas + passou * BALDES.linhas.porSegundo >= BALDES.linhas.capacidade) this.ips.delete(ip);
    }
    // todos em uso: esquece o mais antigo para não crescer sem fim
    if (this.ips.size >= MAX_IPS) this.ips.delete(this.ips.keys().next().value!);
  }
}

/** Um assinante de IPv6 recebe um bloco /64 inteiro: conta como um endereço só. */
export function agrupar(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [inicio, fim] = ip.toLowerCase().split("::");
  const a = inicio ? inicio.split(":") : [];
  const b = fim ? fim.split(":") : [];
  const grupos = ip.includes("::") ? [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return grupos.slice(0, 4).map((g) => Number.parseInt(g, 16).toString(16)).join(":");
}
