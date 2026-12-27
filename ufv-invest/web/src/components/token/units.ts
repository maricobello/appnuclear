import { formatUnits } from "viem";

/** Quantidade de AFERI ou de USDT (os dois com 18 casas nesta rede) como número, só para mostrar. */
export const units = (v: bigint) => Number(formatUnits(v, 18));

/** Casas para mostrar um percentual do contrato (gravado em centésimos de 1 %) sem arredondar. */
export const decimals = (pct: number) => (Math.round(pct * 100) % 100 === 0 ? 0 : Math.round(pct * 100) % 10 === 0 ? 1 : 2);

/** "10 minutos", "5 dias": prazos do contrato, em segundos. */
export function duration(seconds: number): string {
  const [n, one, many] = seconds >= 86_400 ? [seconds / 86_400, "dia", "dias"] : seconds >= 3_600 ? [seconds / 3_600, "hora", "horas"] : [seconds / 60, "minuto", "minutos"];
  const v = Math.round(n);
  return `${v} ${v === 1 ? one : many}`;
}
