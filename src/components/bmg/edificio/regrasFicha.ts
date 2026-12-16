// BMG-Services (fase 1): as contas da ficha do edifício, sem React (portadas do protótipo aprovado, vault/olyvia-edificios):
// contadores dos separadores, linha «Hoje», saúde dos equipamentos (grelhaSaude), estado legal das inspeções (vManut),
// «Hoje neste espaço» (pessoasHoje) e a ordem das ocorrências (ordemOc). Só lê o que a ficha (bmg_ler_edificio) já traz.
import { diasAte } from "@/hooks/bmg/useEquipamentos";
import type { Equipamento, FichaEdificio, Inspecao, OcorrenciaResumo, Prioridade } from "@/hooks/bmg/tipos";

const PESO_PRIO: Record<Prioridade, number> = { alta: 0, media: 1, baixa: 2 };

/** Por resolver primeiro; depois pela prioridade (alta primeiro) e pela mais antiga (ordemOc do protótipo). */
export function ordemOcorrencias(l: readonly OcorrenciaResumo[]): OcorrenciaResumo[] {
  return [...l].sort((a, b) =>
    Number(a.estado === "resolvida") - Number(b.estado === "resolvida")
    || (PESO_PRIO[a.prioridade] ?? 3) - (PESO_PRIO[b.prioridade] ?? 3)
    || String(a.criada_em).localeCompare(String(b.criada_em)));
}

export const porResolver = (l: readonly OcorrenciaResumo[]): OcorrenciaResumo[] => ordemOcorrencias(l.filter((o) => o.estado !== "resolvida"));

/** A revisão do equipamento já passou (revAtraso). */
export const revisaoEmAtraso = (e: Pick<Equipamento, "proxima_revisao">, hoje?: Date): boolean => {
  const d = diasAte(e.proxima_revisao, hoje);
  return d !== null && d < 0;
};

/** Precisa de atenção: revisão em atraso, avariado ou fora de serviço (painelResumo). */
export const equipamentoComAtencao = (e: Pick<Equipamento, "proxima_revisao" | "estado">, hoje?: Date): boolean =>
  revisaoEmAtraso(e, hoje) || e.estado === "avariado" || e.estado === "fora_servico";

export type TomSaude = "bom" | "info" | "mau";

/** A saúde do equipamento na grelha: em atraso ou avariado = mau; revisão agendada = info; operacional = bom. */
export function saudeEquipamento(e: Pick<Equipamento, "proxima_revisao" | "estado">, hoje?: Date): { tom: TomSaude; pct: number; dias: number | null } {
  const dias = diasAte(e.proxima_revisao, hoje);
  const tom: TomSaude = revisaoEmAtraso(e, hoje) || e.estado === "avariado" || e.estado === "fora_servico" ? "mau" : e.estado === "revisao_agendada" ? "info" : "bom";
  // a barra enche-se à medida que a revisão se aproxima (90 dias = vazia, hoje ou passada = cheia)
  const pct = dias === null ? 0 : Math.max(0, Math.min(100, 100 - (dias / 90) * 100));
  return { tom, pct, dias };
}

export type EstadoLegal = "em_dia" | "a_marcar" | "fora_prazo";
export const ROTULO_ESTADO_LEGAL: Record<EstadoLegal, string> = { em_dia: "Em dia", a_marcar: "A marcar", fora_prazo: "Fora de prazo" };

/** O estado legal da inspeção pela validade: fora de prazo (passou), a marcar (≤ 45 dias), em dia. Sem validade: null. */
export function estadoLegalInspecao(i: Pick<Inspecao, "validade">, hoje?: Date): EstadoLegal | null {
  const d = diasAte(i.validade, hoje);
  if (d === null) return null;
  return d < 0 ? "fora_prazo" : d <= 45 ? "a_marcar" : "em_dia";
}

/** O contador de cada separador: número e tom («alerta» vermelho, «quente» âmbar, «suave» neutro); null = sem contador. */
export type TomContador = "alerta" | "quente" | "suave";
export function contadoresSeparadores(f: Pick<FichaEdificio, "ocorrencias" | "equipamentos">, hoje?: Date): Partial<Record<"ocorrencias" | "manutencao", { n: number; tom: TomContador }>> {
  const ab = (f.ocorrencias ?? []).filter((o) => o.estado !== "resolvida").length;
  const eq = f.equipamentos ?? [];
  return {
    ...(ab ? { ocorrencias: { n: ab, tom: "alerta" as const } } : {}),
    manutencao: { n: eq.length, tom: eq.some((e) => revisaoEmAtraso(e, hoje)) ? "quente" : "suave" },
  };
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** A linha «Hoje» do herói: ocorrências abertas e (com manutenção) revisões em atraso. */
export function textoHoje(f: Pick<FichaEdificio, "ocorrencias" | "equipamentos">, hoje?: Date): { texto: string; quente: boolean } {
  const ab = (f.ocorrencias ?? []).filter((o) => o.estado !== "resolvida").length;
  const at = (f.equipamentos ?? []).filter((e) => revisaoEmAtraso(e, hoje)).length;
  const partes = [ab ? plural(ab, "ocorrência aberta", "ocorrências abertas") : "sem ocorrências abertas", at ? plural(at, "revisão em atraso", "revisões em atraso") : ""];
  return { texto: partes.filter(Boolean).join(" · "), quente: ab > 0 || at > 0 };
}

export interface PessoaHoje {
  chave: string;
  nome: string;
  empresa: string | null;
  tarefas: string[];
}

/**
 * «Hoje neste espaço» (pessoasHoje do protótipo, sem limpezas nem turnos da portaria, que são da fase 4): os responsáveis das
 * ocorrências abertas do espaço e os técnicos com revisão nos próximos 7 dias (ou já em atraso).
 */
export function pessoasHoje(espacoId: string, f: Pick<FichaEdificio, "ocorrencias" | "equipamentos">, hoje?: Date): PessoaHoje[] {
  const m = new Map<string, PessoaHoje>();
  const add = (id: string | null, nome: string | null, empresa: string | null, tarefa: string) => {
    if (!nome) return;
    const chave = id ?? nome;
    const p = m.get(chave) ?? { chave, nome, empresa, tarefas: [] };
    p.tarefas.push(tarefa);
    m.set(chave, p);
  };
  for (const o of ordemOcorrencias(f.ocorrencias ?? [])) {
    if (o.espaco_id === espacoId && o.estado !== "resolvida") add(o.responsavel_pessoa_id, o.responsavel_nome, o.empresa, `Ocorrência: ${o.titulo}`);
  }
  for (const e of f.equipamentos ?? []) {
    const d = diasAte(e.proxima_revisao, hoje);
    if (e.espaco_id === espacoId && d !== null && d <= 7) add(e.tecnico_pessoa_id, e.tecnico_nome, e.empresa, `Revisão: ${e.nome}`);
  }
  return [...m.values()];
}

/** O endereço do Google Maps (mapa e Street View) quando o edifício tem coordenadas válidas. */
export function enderecosMapa(lat: number | null | undefined, lng: number | null | undefined): { mapa: string; rua: string } | null {
  const la = Number(lat), lo = Number(lng);
  if (lat == null || lng == null || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  return {
    mapa: `https://www.google.com/maps/search/?api=1&query=${la},${lo}`,
    rua: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${la},${lo}`,
  };
}
