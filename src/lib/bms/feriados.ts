// Os feriados nacionais (24/12/2026): para não propor uma visita, uma chamada ou o primeiro dia de um trabalho no Natal.
// Só os nacionais, que se calculam; os municipais estão nos calendários dos recursos humanos.
const FIXOS = new Set(["01-01", "04-25", "05-01", "06-10", "08-15", "10-05", "11-01", "12-01", "12-08", "12-25"]);
const somar = (dia: string, n: number): string => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** O domingo de Páscoa (cálculo gregoriano de Meeus). */
export function pascoa(ano: number): string {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433), mes = Math.floor((h + l - 7 * m + 90) / 25), dia = (h + l - 7 * m + 33 * mes + 19) % 32;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}
export function eFeriado(dia: string): boolean {
  if (FIXOS.has(dia.slice(5))) return true;
  const p = pascoa(Number(dia.slice(0, 4)));
  return dia === somar(p, -2) || dia === p || dia === somar(p, 60); // Sexta-feira Santa, Páscoa e Corpo de Deus
}
const contados = new Map<string, number>();
/** Quantos feriados calham nestes dias da semana (1 = segunda … 7 = domingo), nos doze meses a partir de `inicio`. */
export function feriadosPorAno(inicio: string, dias: readonly number[]): number {
  const k = `${inicio}|${[...new Set(dias)].sort().join("")}`, ja = contados.get(k);
  if (ja !== undefined) return ja;
  const t = Date.parse(`${inicio}T00:00:00Z`), fim = `${Number(inicio.slice(0, 4)) + 1}${inicio.slice(4)}`;
  let n = 0;
  if (!Number.isNaN(t)) for (let d = inicio; d < fim; d = somar(d, 1)) if (eFeriado(d) && dias.includes(new Date(`${d}T00:00:00Z`).getUTCDay() || 7)) n++;
  contados.set(k, n);
  return n;
}
/** O próprio dia, ou o dia útil a seguir. */
export function diaUtil(dia: string): string {
  let d = dia;
  while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || eFeriado(d)) d = somar(d, 1);
  return d;
}
