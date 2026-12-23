// BMG-Services (18/12): a validação das tarefas dos técnicos (bmg.tarefas.validar). Contrato das RPC (migração em paralelo):
//  - bmg_ler_por_validar(p_org, p_estado 'por_validar'|'correcao'|'validada') → { itens, contagens };
//  - bmg_validar_tarefa(p_tipo, p_id), bmg_validar_tarefas(p_itens [{tipo,id}]), bmg_pedir_correcao(p_tipo, p_id, p_motivo);
//  - bmg_contar_por_validar(p_org) → int;
//  - bmg_ler_historico_registos(p_tipo 'equipamento'|'inspecao'|'limpeza', p_ref, p_limite) → RegistoHistorico[].
// Campos novos tratados como opcionais: um servidor sem eles continua a desenhar.

export type TipoValidavel = "limpeza" | "revisao" | "inspecao" | "ocorrencia";
/** O estado da validação de um registo feito. «corrigir» aceite como sinónimo de «correcao» (o dia do técnico usa-o no estado). */
export type EstadoValidacao = "por_validar" | "validada" | "correcao";
export type SeparadorValidacao = "por_validar" | "correcao" | "validada";

export interface ItemPorValidar {
  tipo: TipoValidavel;
  registo_id: string;
  ref_id: string;
  edificio_id: string | null;
  edificio_nome: string | null;
  organization_id: string | null;
  empresa_nome: string | null;
  titulo: string;
  espaco: string | null;
  pessoa_id: string | null;
  pessoa_nome: string | null;
  feita_em: string | null;
  /** YYYY-MM-DD. */
  dia: string | null;
  nota: string | null;
  /** Caminhos no bucket bmg-fotos. */
  fotos: string[] | null;
  resultado: "ok" | "anomalia" | null;
  ocorrencia_criada_id: string | null;
  validacao: EstadoValidacao | "corrigir" | null;
  motivo_correcao: string | null;
  validado_por_nome: string | null;
  validado_em: string | null;
  horas_espera: number | null;
  /** 23/12: a duração prevista e o tempo real (null = não começou pela app, ou por confirmar). */
  previsto_min?: number | null;
  real_min?: number | null;
  tempo_por_confirmar?: boolean | null;
  supervisor_nome: string | null;
  sou_supervisor: boolean | null;
}

export interface ContagensValidacao {
  por_validar: number;
  correcao: number;
  validadas_hoje: number;
}

export interface LeituraPorValidar {
  itens: ItemPorValidar[];
  contagens: ContagensValidacao;
}

export type TipoHistorico = "equipamento" | "inspecao" | "limpeza";

export interface RegistoHistorico {
  registo_id: string;
  pessoa_nome: string | null;
  feita_em: string | null;
  dia: string | null;
  nota: string | null;
  fotos: string[] | null;
  resultado: "ok" | "anomalia" | null;
  validacao: EstadoValidacao | "corrigir" | null;
  validado_por_nome: string | null;
  validado_em: string | null;
  motivo_correcao: string | null;
}

/** O último registo de um equipamento / inspeção / tarefa de limpeza (leituras da ficha do edifício). */
export interface UltimoRegisto {
  registo_id: string;
  pessoa_nome: string | null;
  feita_em: string | null;
  validacao: EstadoValidacao | "corrigir" | null;
  fotos_n: number | null;
}

/** Um pedido do lote. */
export interface AlvoValidacao {
  tipo: TipoValidavel;
  id: string;
}

/** «corrigir» → «correcao»; desconhecido → null. */
export function normalizarValidacao(v: string | null | undefined): EstadoValidacao | null {
  if (v === "por_validar" || v === "validada" || v === "correcao") return v;
  if (v === "corrigir") return "correcao";
  return null;
}

export const ROTULO_VALIDACAO: Record<EstadoValidacao, string> = { por_validar: "Por validar", validada: "Validada", correcao: "A corrigir" };
export const ROTULO_TIPO_VALIDAVEL: Record<TipoValidavel, string> = { limpeza: "Limpeza", revisao: "Revisão", inspecao: "Inspeção", ocorrencia: "Ocorrência" };
