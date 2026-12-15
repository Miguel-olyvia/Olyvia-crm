// A antiguidade da pessoa no cabeçalho da ficha (ficha 360°). Só formatação: a data vem da ficha (`data_antiguidade`, calculada
// no servidor, ou `data_admissao` quando ainda não há antiguidade gravada ou quem olha não a pode ver); aqui conta-se o tempo
// completo até hoje.

export interface Antiguidade {
  anos: number;
  meses: number;
}

type Traduzir = (chave: string, params?: Record<string, string | number>) => string;

const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})/;

function partes(iso: string): [number, number, number] | null {
  const m = DATA_ISO.exec(iso);
  if (!m) return null;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return [ano, mes, dia];
}

/**
 * Anos e meses COMPLETOS entre `desde` e `hoje` (AAAA-MM-DD). Um mês só conta quando o dia do mês chega: de 05/09 a 04/10 são
 * 0 meses, a 05/10 é 1. `null` quando não há data, a data é inválida ou ainda não chegou (admissão futura): nunca «0».
 */
export function calcularAntiguidade(desde: string | null | undefined, hoje: string): Antiguidade | null {
  if (!desde) return null;
  const a = partes(desde);
  const b = partes(hoje);
  if (!a || !b) return null;
  if (desde.slice(0, 10) > hoje.slice(0, 10)) return null;
  const totalMeses = (b[0] - a[0]) * 12 + (b[1] - a[1]) - (b[2] < a[2] ? 1 : 0);
  if (totalMeses < 0) return null;
  return { anos: Math.floor(totalMeses / 12), meses: totalMeses % 12 };
}

/** «4 a 3 m», «4 a», «3 m» ou «menos de 1 m», na língua do ecrã. */
export function formatarAntiguidade(antiguidade: Antiguidade, t: Traduzir): string {
  const { anos, meses } = antiguidade;
  if (anos > 0 && meses > 0) return t("rhCarreira.antiguidade.anosMeses", { anos, meses });
  if (anos > 0) return t("rhCarreira.antiguidade.anos", { anos });
  if (meses > 0) return t("rhCarreira.antiguidade.meses", { meses });
  return t("rhCarreira.antiguidade.menosDeUmMes");
}

/**
 * A data que conta para a antiguidade: a gravada pelo servidor; sem ela, a de admissão. A `data_antiguidade` só se vê hoje na
 * aba Contratos (`hr.pessoas.vinculos.view`): sem essa permissão (`podeVerAntiguidade = false`) usa-se só a admissão.
 */
export function dataDaAntiguidade(
  pessoa: { data_antiguidade?: string | null; data_admissao?: string | null },
  podeVerAntiguidade = true,
): string | null {
  return (podeVerAntiguidade ? pessoa.data_antiguidade : null) ?? pessoa.data_admissao ?? null;
}
