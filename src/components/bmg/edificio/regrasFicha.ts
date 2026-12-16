// BMG-Services (fase 1): as contas da ficha do edifício, sem React (portadas do protótipo aprovado, vault/olyvia-edificios):
// contadores dos separadores, linha «Hoje», saúde dos equipamentos (grelhaSaude), estado legal das inspeções (vManut),
// «Hoje neste espaço» (pessoasHoje) e a ordem das ocorrências (ordemOc). Só lê o que a ficha (bmg_ler_edificio) já traz.
import { diasAte } from "@/hooks/bmg/useEquipamentos";
import type { Equipamento, FichaEdificio, Inspecao, OcorrenciaResumo, Prioridade } from "@/hooks/bmg/tipos";
import type { DeServicoHoje, LeituraConcierge, LeituraConsumiveis, LeituraLimpeza, TarefaLimpeza } from "@/hooks/bmg/tiposF4";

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

/** O que a fase 4 acrescenta à linha «Hoje»: limpezas em atraso (BMClean) e encomendas na portaria (BMConcierge). */
export interface HojeOperacao { limpezasAtraso?: number | null; encomendas?: number | null }

/** A linha «Hoje» do herói: ocorrências abertas, revisões em atraso, limpezas em atraso e encomendas na portaria. */
export function textoHoje(f: Pick<FichaEdificio, "ocorrencias" | "equipamentos">, hoje?: Date, extra: HojeOperacao = {}): { texto: string; quente: boolean } {
  const ab = (f.ocorrencias ?? []).filter((o) => o.estado !== "resolvida").length;
  const at = (f.equipamentos ?? []).filter((e) => revisaoEmAtraso(e, hoje)).length;
  const la = Math.max(0, Number(extra.limpezasAtraso) || 0);
  const en = Math.max(0, Number(extra.encomendas) || 0);
  const partes = [
    ab ? plural(ab, "ocorrência aberta", "ocorrências abertas") : "sem ocorrências abertas",
    at ? plural(at, "revisão em atraso", "revisões em atraso") : "",
    la ? plural(la, "limpeza em atraso", "limpezas em atraso") : "",
    en ? plural(en, "encomenda na portaria", "encomendas na portaria") : "",
  ];
  return { texto: partes.filter(Boolean).join(" · "), quente: ab > 0 || at > 0 || la > 0 };
}

/** Os contadores dos separadores da fase 4 e da F3 (vEdificio do protótipo): Limpeza (em atraso, âmbar; senão o total),
 *  Consumíveis (abaixo do mínimo, âmbar), Concierge (encomendas por entregar) e Contratos (quantos). Sem acesso: sem contador. */
export type SeparadorOperacao = "limpeza" | "consumiveis" | "concierge" | "contratos";
export function contadoresOperacao(x: {
  limpeza?: Pick<LeituraLimpeza, "ver" | "resumo"> | null;
  consumiveis?: Pick<LeituraConsumiveis, "ver" | "n_abaixo"> | null;
  concierge?: Pick<LeituraConcierge, "ver" | "encomendas"> | null;
  contratos?: number | null;
}): Partial<Record<SeparadorOperacao, { n: number; tom: TomContador; rotulo: string }>> {
  const r: Partial<Record<SeparadorOperacao, { n: number; tom: TomContador; rotulo: string }>> = {};
  if (x.limpeza?.ver) {
    const at = Number(x.limpeza.resumo?.atraso) || 0, tot = Number(x.limpeza.resumo?.total) || 0;
    r.limpeza = at ? { n: at, tom: "quente", rotulo: plural(at, "limpeza em atraso", "limpezas em atraso") } : { n: tot, tom: "suave", rotulo: plural(tot, "tarefa", "tarefas") };
  }
  const bx = x.consumiveis?.ver ? Number(x.consumiveis.n_abaixo) || 0 : 0;
  if (bx) r.consumiveis = { n: bx, tom: "quente", rotulo: plural(bx, "artigo abaixo do mínimo", "artigos abaixo do mínimo") };
  const en = x.concierge?.ver ? x.concierge.encomendas?.por_entregar?.length ?? 0 : 0;
  if (en) r.concierge = { n: en, tom: "suave", rotulo: plural(en, "encomenda por entregar", "encomendas por entregar") };
  if (x.contratos != null) r.contratos = { n: x.contratos, tom: "suave", rotulo: plural(x.contratos, "contrato", "contratos") };
  return r;
}

/** «Joaquim, Marta»: o primeiro nome de quem está de serviço hoje na portaria (sem repetir; turnos sem pessoa ficam de fora). */
export function nomesDeServico(l: readonly Pick<DeServicoHoje, "pessoa_id" | "nome" | "primeiro_nome">[] | null | undefined): string {
  const vistos = new Set<string>();
  const nomes: string[] = [];
  for (const t of l ?? []) {
    const n = (t.primeiro_nome?.trim() || t.nome?.trim().split(/\s+/)[0] || "").trim();
    const chave = t.pessoa_id ?? n;
    if (!n || vistos.has(chave)) continue;
    vistos.add(chave);
    nomes.push(n);
  }
  return nomes.join(", ");
}

export interface PessoaHoje {
  chave: string;
  nome: string;
  empresa: string | null;
  tarefas: string[];
}

/** O que a fase 4 acrescenta a «Hoje neste espaço»: as limpezas do espaço e (no rés-do-chão) quem está de serviço na portaria. */
export interface ExtraPessoasHoje {
  limpezas?: readonly TarefaLimpeza[];
  deServico?: readonly DeServicoHoje[];
  empresaPortaria?: string | null;
  espacoTipo?: string | null;
}

/**
 * «Hoje neste espaço» (pessoasHoje do protótipo): os responsáveis das limpezas do espaço para hoje ou em atraso, das ocorrências
 * abertas do espaço, os técnicos com revisão nos próximos 7 dias (ou já em atraso) e, no rés-do-chão, a portaria de hoje.
 */
export function pessoasHoje(espacoId: string, f: Pick<FichaEdificio, "ocorrencias" | "equipamentos">, hoje?: Date, extra: ExtraPessoasHoje = {}): PessoaHoje[] {
  const m = new Map<string, PessoaHoje>();
  const add = (id: string | null, nome: string | null, empresa: string | null, tarefa: string) => {
    if (!nome) return;
    const chave = id ?? nome;
    const p = m.get(chave) ?? { chave, nome, empresa, tarefas: [] };
    p.tarefas.push(tarefa);
    m.set(chave, p);
  };
  for (const l of extra.limpezas ?? []) {
    if (l.espaco_id === espacoId && l.estado !== "em_dia") add(l.responsavel_pessoa_id, l.responsavel_nome, l.empresa, l.tarefa);
  }
  for (const o of ordemOcorrencias(f.ocorrencias ?? [])) {
    if (o.espaco_id === espacoId && o.estado !== "resolvida") add(o.responsavel_pessoa_id, o.responsavel_nome, o.empresa, `Ocorrência: ${o.titulo}`);
  }
  for (const e of f.equipamentos ?? []) {
    const d = diasAte(e.proxima_revisao, hoje);
    if (e.espaco_id === espacoId && d !== null && d <= 7) add(e.tecnico_pessoa_id, e.tecnico_nome, e.empresa, `Revisão: ${e.nome}`);
  }
  if (extra.espacoTipo === "rc") {
    for (const t of extra.deServico ?? []) add(t.pessoa_id, t.nome, extra.empresaPortaria ?? "BMConcierge", `Portaria ${t.hora_inicio}–${t.hora_fim}`);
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
