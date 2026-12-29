/**
 * Os feriados nacionais do periodo que a organizacao nao tem carregados. Sem eles, a folha conta esses dias como faltas e as ferias
 * gastam-nos: num mes com tres feriados sao 24 horas a mais descontadas a cada pessoa. Funcao pura.
 */
import { eFeriado, type IndiceFeriados } from "@/lib/hr/ausencias";
import { feriadoDe } from "@/components/rh-exemplo/calendarioPessoa/feriados";

export interface FeriadoEmFalta {
  dia: string;
  /** A chave da traducao e `rhCal.feriado.<codigo>`. */
  codigo: string;
}

export function feriadosEmFalta(de: string, ate: string, carregados: IndiceFeriados): FeriadoEmFalta[] {
  const fim = Date.parse(`${ate}T00:00:00Z`);
  const falta: FeriadoEmFalta[] = [];
  for (let t = Date.parse(`${de}T00:00:00Z`); t <= fim; t += 86_400_000) {
    const dia = new Date(t).toISOString().slice(0, 10);
    const codigo = feriadoDe(dia);
    if (codigo && !eFeriado(dia, carregados)) falta.push({ dia, codigo });
  }
  return falta;
}
