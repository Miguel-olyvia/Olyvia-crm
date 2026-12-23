// BMG-Services (18/12): a distribuição de serviços pelas pessoas (Equipas › Quadro). Tipos do JSON de bmg_ler_servicos e
// bmg_atribuir_servico, escritos à mão a partir do contrato da migração (o mesmo p_org de bmg_ler_agenda/bmg_ler_equipas: null na
// gestora). Datas «YYYY-MM-DD», horas «HH:MM».

export type TipoServico = "limpeza" | "turno" | "revisao" | "inspecao" | "backlog" | "ocorrencia";

/** Um serviço que se atribui a uma pessoa (a origem é a tabela do tipo: tarefa, turno, equipamento, inspeção, backlog, ocorrência). */
export interface ServicoEquipa {
  tipo: TipoServico;
  ref_id: string;
  edificio_id: string;
  edificio_nome: string;
  /** A empresa da linha: só pessoas desta empresa o podem receber. */
  organization_id: string;
  empresa_nome: string | null;
  titulo: string;
  detalhe: string | null;
  /** null = por atribuir (no turno: vago). */
  pessoa_id: string | null;
  pessoa_nome: string | null;
  frequencia_dias: number | null;
  /** 1 = segunda … 7 = domingo (turnos). */
  dia_semana: number | null;
  hora_inicio: string | null;
  hora_fim: string | null;
  /** A próxima vez (limpeza), a próxima revisão/validade, a data prevista (backlog) ou o limite (ocorrência). */
  proxima: string | null;
  /** 23/12: a duração prevista em minutos (no turno, a diferença das horas). null = por preencher. */
  duracao_min?: number | null;
  /** Ocorrência: o dia marcado para a tratar (null = ainda sem dia). */
  marcada_para?: string | null;
  atraso: boolean;
  pode_atribuir: boolean;
}

export type FuncaoAfetacao = "afeta" | "substituta";

/** As afetações (papel no edifício) por empresa: a afeta é a responsável por omissão das tarefas novas de limpeza. */
export interface AfetacaoServico {
  edificio_id: string;
  organization_id: string;
  pessoa_id: string;
  funcao: FuncaoAfetacao;
}

export interface LeituraServicos {
  servicos: ServicoEquipa[];
  afetacoes: AfetacaoServico[];
}

export const ROTULO_TIPO_SERVICO: Record<TipoServico, string> = {
  limpeza: "Limpeza", turno: "Turno", revisao: "Revisão", inspecao: "Inspeção", backlog: "Backlog FM", ocorrencia: "Ocorrência",
};
export const TIPOS_SERVICO = Object.keys(ROTULO_TIPO_SERVICO) as TipoServico[];
