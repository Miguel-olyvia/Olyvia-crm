// BMG-Services (18/12): a «Área do técnico» (técnicos e auxiliares da BMClean, BM24 e BMConcierge). Contrato de bmg_ler_meu_dia:
// o dia da pessoa ligada à conta, com as tarefas (turnos, limpezas, ocorrências, revisões e inspeções), a mini-semana e o que a pessoa
// pode registar. Sem conta ligada a uma pessoa do RH: { sem_conta: true }.
import type { EstadoValidacao } from "./tiposValidacao";

export type TipoTarefaTecnico = "turno" | "limpeza" | "ocorrencia" | "revisao" | "inspecao";
/** 18/12: «corrigir» = quem valida devolveu o registo com um motivo; volta a poder ser marcada feita. */
export type EstadoTarefaTecnico = "por_fazer" | "em_curso" | "feita" | "corrigir";

export interface ContactoTarefa {
  papel: string | null;
  nome: string | null;
  telefone: string | null;
}

export interface OcorrenciaDaTarefa {
  numero: string | null;
  estado: "aberta" | "em_curso" | "resolvida";
  prioridade: "alta" | "media" | "baixa" | null;
  tipo: "preventiva" | "corretiva" | "pedido" | null;
  sla_limite: string | null;
  descricao: string | null;
}

export interface EquipamentoDaTarefa {
  nome: string | null;
  tipo: string | null;
  marca: string | null;
}

/** 23/12: o tempo real de uma tarefa começada e ainda por terminar. */
export interface TempoTarefa {
  comecada_em: string;
  /** Segundos já contados, sem o troço que está a correr. */
  segundos: number;
  /** null = em pausa. */
  a_contar_desde: string | null;
  /** Ficou aberta mais de 12 h: esse troço não conta. */
  por_confirmar: boolean;
}

export interface TarefaTecnico {
  /** Única no dia (tipo + ref + dia). */
  chave: string;
  tipo: TipoTarefaTecnico;
  ref_id: string;
  edificio_id: string | null;
  edificio_nome: string | null;
  morada: string | null;
  espaco: string | null;
  titulo: string;
  detalhe: string | null;
  /** HH:MM ou HH:MM:SS. */
  hora_inicio: string | null;
  hora_fim: string | null;
  /** Vinha de um dia anterior (ou já passou o prazo). */
  atraso: boolean;
  estado: EstadoTarefaTecnico;
  registo_id: string | null;
  feita_em: string | null;
  pode_anular: boolean;
  /** Caminhos no bucket bmg-fotos. */
  fotos: string[];
  contactos: ContactoTarefa[];
  ocorrencia: OcorrenciaDaTarefa | null;
  equipamento: EquipamentoDaTarefa | null;
  /** 18/12 (validação, opcionais): o estado da validação do registo feito e, se devolvido, o motivo. */
  validacao?: EstadoValidacao | "corrigir" | null;
  motivo_correcao?: string | null;
  /** 23/12: a duração prevista, o tempo a contar (null = não começou; ausente = servidor antigo) e, na feita, o tempo real. */
  duracao_min?: number | null;
  tempo?: TempoTarefa | null;
  real_min?: number | null;
}

export interface PessoaAreaTecnico {
  pessoa_id: string;
  nome: string;
  primeiro_nome: string | null;
  cargo: string | null;
  empresa: string | null;
  organization_id: string;
}

export interface PermissoesAreaTecnico {
  limpeza_registar: boolean;
  manutencao_registar: boolean;
  ocorrencias_executar: boolean;
  concierge_registar: boolean;
}

export interface DiaDaSemana {
  /** YYYY-MM-DD. */
  dia: string;
  n: number;
}

export interface MeuDia {
  sem_conta?: false;
  /** O dia pedido (YYYY-MM-DD). */
  dia: string;
  /** O dia de hoje no servidor (YYYY-MM-DD). */
  hoje: string;
  pessoa: PessoaAreaTecnico;
  tarefas: TarefaTecnico[];
  semana: DiaDaSemana[];
  permissoes: PermissoesAreaTecnico;
}

export type LeituraMeuDia = MeuDia | { sem_conta: true };

export const ehSemConta = (l: LeituraMeuDia | null | undefined): l is { sem_conta: true } => !!l && l.sem_conta === true;

export interface ResultadoManutencaoFeita {
  registo_id: string;
  proxima: string | null;
  ocorrencia_id: string | null;
}
