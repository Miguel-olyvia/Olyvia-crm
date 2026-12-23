// BMG-Services (fase 4): as contas das Equipas e da Agenda (puras, para os testes): o horário do RH em texto curto, o destino de
// cada bloco da agenda e as funções que se podem terminar (as atribuições; as outras vêm das limpezas, revisões e turnos).
import { DIAS_CURTOS, type BlocoAgendaF4, type HorarioDia } from "@/hooks/bmg/tiposF4";
import type { ServicoEquipa, TipoServico } from "@/hooks/bmg/tiposServicos";
import type { EmpresaEquipa } from "./regrasDistribuicao";

/** «Seg–Sex 08:00–17:00 · Sáb 09:00–13:00»: dias seguidos com o mesmo horário juntam-se; vários períodos no dia com «+». */
export function textoHorario(h: readonly HorarioDia[] | null | undefined): string {
  const porDia = new Map<number, string>();
  for (const x of h ?? []) {
    if (x.nao_trabalha || !x.hora_inicio || !x.hora_fim) continue;
    const p = `${x.hora_inicio}–${x.hora_fim}`;
    porDia.set(x.dia_semana, porDia.has(x.dia_semana) ? `${porDia.get(x.dia_semana)} + ${p}` : p);
  }
  if (!porDia.size) return "";
  const grupos: { de: number; ate: number; p: string }[] = [];
  for (let d = 1; d <= 7; d++) {
    const p = porDia.get(d);
    if (!p) continue;
    const ult = grupos[grupos.length - 1];
    if (ult && ult.p === p && ult.ate === d - 1) ult.ate = d;
    else grupos.push({ de: d, ate: d, p });
  }
  const dia = (n: number) => DIAS_CURTOS[n - 1] ?? "";
  return grupos.map((g) => `${g.de === g.ate ? dia(g.de) : `${dia(g.de)}–${dia(g.ate)}`} ${g.p}`).join(" · ");
}

/** Para onde leva o clique num bloco da agenda (null = não abre nada). */
export function destinoBloco(b: Pick<BlocoAgendaF4, "tipo" | "ref_id" | "edificio_id">): string | null {
  const ed = b.edificio_id ? `/edificios/${encodeURIComponent(b.edificio_id)}` : null;
  switch (b.tipo) {
    case "ocorrencia": return `/edificios/ocorrencias?ocorrencia=${encodeURIComponent(b.ref_id)}`;
    case "contrato": return `/edificios/contratos?contrato=${encodeURIComponent(b.ref_id)}`;
    case "turno": return ed ? `${ed}?separador=concierge` : null;
    case "limpeza": return ed ? `${ed}?separador=limpeza` : null;
    case "revisao": case "inspecao": return ed ? `${ed}?separador=manutencao` : null;
    case "backlog": case "prazo_fm": return ed ? `${ed}?separador=fm` : null;
    default: return null;
  }
}

const SEPARADOR_SERVICO: Record<TipoServico, string> = {
  ocorrencia: "ocorrencias", revisao: "manutencao", inspecao: "manutencao", limpeza: "limpeza", turno: "concierge", backlog: "fm",
};

/**
 * 23/12: para onde leva o clique num serviço das Equipas: o próprio item dentro da ficha do edifício. `verEdificio` = bmg.edificios.ver
 * (a permissão da rota /edificios/:id); sem ela, só a ocorrência abre (na lista geral). A Agenda continua com `destinoBloco`.
 */
export function destinoServico(s: Pick<ServicoEquipa, "tipo" | "ref_id" | "edificio_id">, verEdificio: boolean): string | null {
  const ref = encodeURIComponent(s.ref_id);
  if (!verEdificio || !s.edificio_id) return s.tipo === "ocorrencia" ? `/edificios/ocorrencias?ocorrencia=${ref}` : null;
  return `/edificios/${encodeURIComponent(s.edificio_id)}?separador=${SEPARADOR_SERVICO[s.tipo]}&${s.tipo === "ocorrencia" ? "ocorrencia" : "item"}=${ref}`;
}

export const ROTULO_TIPO_BLOCO: Record<BlocoAgendaF4["tipo"], string> = {
  turno: "turno", limpeza: "limpeza", revisao: "revisão", inspecao: "inspeção", ocorrencia: "ocorrência", backlog: "backlog FM",
  prazo_fm: "prazo FM", contrato: "contrato",
};

/** A segunda-feira (YYYY-MM-DD) da semana `deslocamento` semanas depois da de `hoje`. */
export function segundaDaSemana(deslocamento: number, hoje: Date = new Date()): string {
  const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + deslocamento * 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** As empresas a mostrar: a ativa primeiro; na gestora, também as ligadas aos edifícios (sem repetir). */
export function empresasDasEquipas(ativa: EmpresaEquipa | null, gestora: boolean, ligadas: readonly { org_id: string; nome_curto: string }[]): EmpresaEquipa[] {
  const m = new Map<string, EmpresaEquipa>();
  if (ativa) m.set(ativa.id, ativa);
  if (gestora) for (const e of ligadas) if (!m.has(e.org_id)) m.set(e.org_id, { id: e.org_id, nome: e.nome_curto });
  return [...m.values()];
}
