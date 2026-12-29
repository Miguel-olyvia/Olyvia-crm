/**
 * As datas da fila escritas como se dizem: «11 a 15 de janeiro de 2027», «segunda a sexta-feira», «começa daqui a 13 dias».
 * So apresentacao: nada aqui decide nem recalcula dias (os dias de um pedido sao os que a base gravou).
 */
import type { Traduzir } from "./aspectoTipoFila";

const DIA_MS = 86_400_000;

const comoData = (iso: string): Date | null => {
  const ms = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(ms) ? null : new Date(ms);
};

const locale = (lingua: string): string => (lingua === "pt" ? "pt-PT" : lingua);

const formatar = (data: Date, lingua: string, opcoes: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(locale(lingua), { ...opcoes, timeZone: "UTC" }).format(data);

/** «segunda-feira, 11 de janeiro de 2027». */
export function diaPorExtenso(iso: string, lingua: string): string {
  const data = comoData(iso);
  return data ? formatar(data, lingua, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : iso;
}

/** «11 de janeiro de 2027», «11 a 15 de janeiro de 2027», «28 de dezembro de 2026 a 2 de janeiro de 2027». */
export function periodoPorExtenso(inicio: string, fim: string, lingua: string): string {
  const de = comoData(inicio);
  const ate = comoData(fim);
  if (!de || !ate) return inicio === fim ? inicio : `${inicio} – ${fim}`;
  const completa: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };
  if (de.getTime() === ate.getTime()) return formatar(de, lingua, completa);
  if (lingua !== "pt") {
    // `formatRange` existe nos browsers, mas ainda não na versão dos tipos do projeto.
    const formato = new Intl.DateTimeFormat(locale(lingua), { ...completa, timeZone: "UTC" }) as Intl.DateTimeFormat & { formatRange(a: Date, b: Date): string };
    return formato.formatRange(de, ate);
  }
  const mesmoAno = de.getUTCFullYear() === ate.getUTCFullYear();
  const mesmoMes = mesmoAno && de.getUTCMonth() === ate.getUTCMonth();
  const primeira = mesmoMes ? String(de.getUTCDate()) : formatar(de, lingua, mesmoAno ? { day: "numeric", month: "long" } : completa);
  return `${primeira} a ${formatar(ate, lingua, completa)}`;
}

/** «segunda a sexta-feira», «quarta-feira»; vazio quando passa de uma semana (os dias da semana deixam de ajudar). */
export function diasDaSemana(inicio: string, fim: string, lingua: string): string {
  const de = comoData(inicio);
  const ate = comoData(fim);
  if (!de || !ate || ate.getTime() - de.getTime() > 6 * DIA_MS) return "";
  const primeiro = formatar(de, lingua, { weekday: "long" });
  if (de.getTime() === ate.getTime()) return primeiro;
  const ultimo = formatar(ate, lingua, { weekday: "long" });
  if (lingua !== "pt") return `${primeiro} – ${ultimo}`;
  return `${ultimo.endsWith("-feira") ? primeiro.replace("-feira", "") : primeiro} a ${ultimo}`;
}

/** Quantos dias faltam (positivo) ou ja passaram (negativo) ate uma data. */
export function diasAte(iso: string, hoje: string): number {
  const data = comoData(iso);
  const base = comoData(hoje);
  return data && base ? Math.round((data.getTime() - base.getTime()) / DIA_MS) : 0;
}

/** «daqui a 13 dias», «amanhã», «hoje», «há 3 dias». */
export function textoDeQuando(t: Traduzir, iso: string, hoje: string): string {
  const dias = diasAte(iso, hoje);
  if (dias === 0) return t("rhFila.quando.hoje");
  if (dias === 1) return t("rhFila.quando.amanha");
  if (dias > 1) return t("rhFila.quando.daqui", { n: String(dias) });
  return dias === -1 ? t("rhFila.quando.um") : t("rhFila.quando.varios", { n: String(-dias) });
}

/** «Começa daqui a 13 dias», «Começa hoje», «Já começou há 3 dias». */
export function textoDoInicio(t: Traduzir, iso: string, hoje: string): string {
  return t(diasAte(iso, hoje) < 0 ? "rhFila.item.jaComecou" : "rhFila.item.comeca", { quando: textoDeQuando(t, iso, hoje) });
}
