// BMG-Services (fase 1): contas e textos do formulário da ocorrência (só ecrã; o servidor volta a verificar tudo).
//  - o limite do SLA é sempre o registo + sla_horas (como bmg_ler_ocorrencia: criada_em + make_interval(hours => sla_horas));
//  - o texto do limite («hoje às 14:00», «amanhã às 09:30», «sexta-feira, 19/12 às 10:00»);
//  - o valor do extra: lê-se como o formulário sempre leu (a primeira vírgula passa a ponto) e mostra-se com duas casas.
import type { EstadoOcorrencia, OcorrenciaResumo } from "@/hooks/bmg/tipos";

/** As horas do SLA escritas no campo, se forem válidas (inteiro 1–720); null se vazio ou inválido. */
export function horasSlaValidas(texto: string): number | null {
  if (!texto.trim()) return null;
  const n = Number(texto);
  return Number.isInteger(n) && n >= 1 && n <= 720 ? n : null;
}

/** O limite do SLA: o início (registo) + as horas. */
export const limiteSla = (inicio: number, horas: number): Date => new Date(inicio + horas * 3600_000);

const hhmm = (d: Date) => d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const meiaNoite = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** «hoje às 14:00», «amanhã às 14:00», «ontem às 14:00», «sexta-feira, 19/12 às 14:00» ou «19/12/2026 às 14:00». */
export function textoLimite(d: Date, agora: number = Date.now()): string {
  const dias = Math.round((meiaNoite(d) - meiaNoite(new Date(agora))) / 86_400_000);
  if (dias === 0) return `hoje às ${hhmm(d)}`;
  if (dias === 1) return `amanhã às ${hhmm(d)}`;
  if (dias === -1) return `ontem às ${hhmm(d)}`;
  if (dias > 1 && dias < 7) {
    const semana = d.toLocaleDateString("pt-PT", { weekday: "long" });
    return `${semana}, ${d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" })} às ${hhmm(d)}`;
  }
  return `${d.toLocaleDateString("pt-PT")} às ${hhmm(d)}`;
}

/** O valor do extra como o formulário o lê (vazio = null; a primeira vírgula passa a ponto). */
export const lerExtra = (texto: string): number | null => (texto.trim() ? Number(texto.replace(",", ".")) : null);

/** Ao sair do campo: «12,5» → «12,50». Inválido ou negativo fica como está (a validação explica). Sem separador de milhares. */
export function formatarExtra(texto: string): string {
  const v = lerExtra(texto);
  if (v === null || !Number.isFinite(v) || v < 0) return texto;
  return v.toFixed(2).replace(".", ",");
}

/** A ocorrência «de ensaio» para o anel e o selo do SLA no resumo (criar: registo agora; editar: o registo original). */
export function slaDeEnsaio(
  horas: number | null,
  base: { estado: EstadoOcorrencia; criada_em: string; resolvida_em: string | null },
): Pick<OcorrenciaResumo, "estado" | "sla_horas" | "sla_limite" | "criada_em" | "resolvida_em"> {
  return {
    ...base,
    sla_horas: horas,
    sla_limite: horas ? limiteSla(new Date(base.criada_em).getTime(), horas).toISOString() : null,
  };
}
