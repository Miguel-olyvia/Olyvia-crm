// BMG-Services (fase 4): os tipos do JSON das RPC de limpeza, consumíveis, portaria (BMConcierge), FM, equipas e agenda, escritos
// à mão a partir das migrações 20270164010000…040000 (bmg_ler_limpeza, bmg_ler_consumiveis, bmg_ler_concierge, bmg_ler_fm,
// bmg_ler_equipas, bmg_ler_agenda, bmg_ler_operacao_carteira). Datas «YYYY-MM-DD», instantes em ISO, horas «HH:MM».

import type { TempoTarefa } from "./tiposAreaTecnico";
import type { EstadoValidacao, UltimoRegisto } from "./tiposValidacao";

/* ------------------------------------------------------------------ limpeza ------------------------------------------------------------------ */

export type EstadoLimpeza = "atraso" | "hoje" | "em_dia";

export interface TarefaLimpeza {
  id: string;
  organization_id: string;
  empresa: string | null;
  tarefa: string;
  espaco_id: string | null;
  espaco_nome: string | null;
  frequencia_dias: number;
  ultima_em: string | null;
  proxima_em: string;
  /** 23/12: a duração prevista (minutos) e a hora marcada 'HH:MM' da série. null = por preencher. */
  duracao_min?: number | null;
  hora_prevista?: string | null;
  dias_ate: number;
  estado: EstadoLimpeza;
  dias_atraso: number;
  responsavel_pessoa_id: string | null;
  responsavel_nome: string | null;
  notas: string | null;
  feita_hoje: boolean;
  /** O registo «feita» de hoje (para anular), se houver. */
  registo_hoje_id: string | null;
  pode_editar: boolean;
  pode_registar: boolean;
  /** 18/12 (validação): o último registo feito (opcional: o servidor antigo não o manda). */
  ultimo_registo?: UltimoRegisto | null;
}

export interface RegistoLimpeza {
  id: string;
  tarefa_id: string;
  tarefa: string;
  feita_em: string;
  pessoa_nome: string | null;
  registado_por_nome: string | null;
  registado_em: string;
  nota: string | null;
  anulado: boolean;
  anulado_motivo: string | null;
  pode_anular: boolean;
}

export interface EmpresaArea { org_id: string; nome_curto: string | null }

export interface LeituraLimpeza {
  edificio_id: string;
  hoje: string;
  ver: boolean;
  resumo: { total: number; atraso: number; hoje: number; em_dia: number; feitas_hoje: number };
  faixa: { atraso: number; dias: { dia: string; hoje: boolean; n: number }[] };
  tarefas: TarefaLimpeza[];
  registos_recentes: RegistoLimpeza[];
  empresas_limpeza: EmpresaArea[];
  permissoes: { editar: boolean; registar: boolean; orgs_editar: string[]; orgs_registar: string[] };
}

/* ------------------------------------------------------------------ consumíveis ------------------------------------------------------------------ */

export type EstadoReposicao = "pedido" | "em_curso" | "satisfeito" | "anulado";

export interface ReposicaoAberta {
  id: string;
  estado: EstadoReposicao;
  quantidade: number;
  pedido_em: string;
  pedido_por_nome: string | null;
  purchase_order_id: string | null;
  po_numero: string | null;
}

export interface ArtigoArrecadacao {
  product_id: string;
  nome: string;
  sku: string | null;
  unidade: string | null;
  quantidade: number;
  minimo: number | null;
  maximo: number | null;
  abaixo_minimo: boolean;
  inteiro: boolean;
  /** Só com bmg.custos.ver. */
  custo_unit: number | null;
  reposicao: ReposicaoAberta | null;
}

export interface Arrecadacao {
  id: string;
  warehouse_id: string;
  nome: string;
  codigo: string | null;
  ativo: boolean;
  organization_id: string;
  empresa: string | null;
  pode_editar: boolean;
  pode_registar: boolean;
  artigos: ArtigoArrecadacao[];
  n_abaixo: number;
}

export interface PedidoReposicao {
  id: string;
  estado: EstadoReposicao;
  product_id: string;
  produto_nome: string;
  quantidade: number;
  arrecadacao_id: string;
  pedido_em: string;
  pedido_por_nome: string | null;
  nota: string | null;
  tratado_em: string | null;
  tratado_por_nome: string | null;
  nota_tratamento: string | null;
  purchase_order_id: string | null;
  po_numero: string | null;
  pode_tratar: boolean;
  pode_anular: boolean;
}

export interface ConsumoArrecadacao {
  id: string;
  documento: string | null;
  product_id: string;
  produto_nome: string;
  quantidade: number;
  nota: string | null;
  created_at: string;
  por_nome: string | null;
  custo_unit: number | null;
}

export interface MaterialOcorrenciaEdificio {
  ocorrencia_id: string;
  numero: string | null;
  titulo: string;
  empresa: string | null;
  produto_nome: string;
  quantidade: number;
  custo: number | null;
  created_at: string;
}

export interface LeituraConsumiveis {
  edificio_id: string;
  ver: boolean;
  arrecadacoes: Arrecadacao[];
  n_abaixo: number;
  pedidos: PedidoReposicao[];
  consumos: ConsumoArrecadacao[];
  material_ocorrencias: { total: number | null; itens: MaterialOcorrenciaEdificio[] } | null;
  permissoes: { criar_arrecadacao: boolean; orgs_editar: string[]; orgs_registar: string[]; ver_custos: boolean };
}

/* ------------------------------------------------------------------ portaria (BMConcierge) ------------------------------------------------------------------ */

export type TipoLivro = "registo" | "incidente" | "passagem_turno";

export interface TurnoPortaria {
  id: string;
  organization_id: string;
  empresa: string | null;
  /** 1 = segunda … 7 = domingo. */
  dia_semana: number;
  hora_inicio: string;
  hora_fim: string;
  atravessa_meia_noite: boolean;
  pessoa_id: string | null;
  pessoa_nome: string | null;
  valido_de: string | null;
  valido_ate: string | null;
  em_vigor: boolean;
  notas: string | null;
  pode_editar: boolean;
}

export interface DeServicoHoje {
  turno_id: string;
  pessoa_id: string | null;
  nome: string | null;
  primeiro_nome: string | null;
  hora_inicio: string;
  hora_fim: string;
}

export interface EncomendaPorEntregar {
  id: string;
  destinatario: string;
  transportadora: string | null;
  referencia: string | null;
  recebida_em: string;
  dias_na_portaria: number;
  recebida_por_nome: string | null;
  notas: string | null;
  pode_registar: boolean;
  pode_apagar: boolean;
}

export interface EncomendaEntregue {
  id: string;
  destinatario: string;
  transportadora: string | null;
  recebida_em: string;
  entregue_em: string;
  entregue_a: string | null;
}

export interface VisitaPortaria {
  id: string;
  visitante_nome: string;
  fracao: string | null;
  data: string;
  hora: string | null;
  motivo: string | null;
  notas: string | null;
  registado_por_nome: string | null;
  pode_registar: boolean;
  pode_apagar: boolean;
}

export interface EntradaLivro {
  id: string;
  registado_em: string;
  tipo: TipoLivro;
  texto: string;
  pessoa_id: string | null;
  pessoa_nome: string | null;
  registado_por_nome: string | null;
  anulado: boolean;
  anulado_motivo: string | null;
  pode_anular: boolean;
}

export interface LeituraConcierge {
  edificio_id: string;
  tem_concierge: boolean;
  ver: boolean;
  hoje?: string;
  dia_semana_hoje?: number;
  empresas_concierge?: (EmpresaArea & { retencao_meses: number | null })[];
  turnos?: TurnoPortaria[];
  hoje_de_servico?: DeServicoHoje[];
  kpis?: {
    horas_semana: number; horas_com_cobertura: number; postos_simultaneos: number; ocorrencias_mes: number;
    encomendas_total: number; visitas_total: number; pedidos_atendidos: number;
  };
  encomendas?: { por_entregar: EncomendaPorEntregar[]; entregues_recentes: EncomendaEntregue[] };
  visitas?: VisitaPortaria[];
  livro?: EntradaLivro[];
  permissoes?: { editar: boolean; registar: boolean; orgs_editar: string[]; orgs_registar: string[]; definir_retencao: boolean };
}

/* ------------------------------------------------------------------ FM (BMGest) ------------------------------------------------------------------ */

export type HorizonteBacklog = "imediato" | "30_dias" | "90_dias" | "12_meses";
export type EstadoBacklog = "planeada" | "aguarda_aprovacao" | "aguarda_3_propostas" | "aprovada" | "em_curso" | "concluida";
export type TipoPrazoFm = "prazo_legal" | "contrato_prestador";
export type DecisaoPrazo = "renovar" | "renegociar" | "terminar";

export interface IntervencaoBacklog {
  id: string;
  intervencao: string;
  espaco_id: string | null;
  espaco_nome: string | null;
  prioridade: "alta" | "media" | "baixa";
  horizonte: HorizonteBacklog;
  estado: EstadoBacklog;
  estimativa: number | null;
  data_prevista: string | null;
  /** 23/12: a duração prevista (minutos) e a hora marcada 'HH:MM'. */
  duracao_min?: number | null;
  hora_prevista?: string | null;
  atrasada: boolean;
  responsavel_pessoa_id: string | null;
  responsavel_nome: string | null;
  concluida_em: string | null;
  notas: string | null;
}

export interface PrazoFm {
  id: string;
  tipo: TipoPrazoFm;
  descricao: string;
  entidade: string | null;
  termo: string;
  dias_ate: number;
  decisao: DecisaoPrazo | null;
  decidida_em: string | null;
  decidida_por_nome: string | null;
  notas: string | null;
  alerta: boolean;
}

export interface LeituraFm {
  edificio_id: string;
  ver: boolean;
  hoje?: string;
  gestor?: { pessoa_id: string | null; nome: string | null; telefone: string | null };
  backlog?: IntervencaoBacklog[];
  backlog_por_concluir?: number;
  prazos?: PrazoFm[];
  prazos_sem_decisao_60?: number;
  permissoes?: { editar: boolean };
}

/* ------------------------------------------------------------------ equipas e agenda ------------------------------------------------------------------ */

export type FuncaoAtribuicao = "afeta" | "substituta" | "tecnico" | "concierge" | "supervisor" | "outro";
/** As funções vindas das outras tabelas (limpezas, equipamentos, turnos, gestor) não são atribuições: não se terminam aqui. */
export type FuncaoEdificio = FuncaoAtribuicao | "limpeza" | "gestor";
export type FaseCertificacao = "em_formacao" | "formado" | "acompanhado" | "autonomo";

export interface HorarioDia { dia_semana: number; hora_inicio: string | null; hora_fim: string | null; nao_trabalha: boolean | null }

export interface AtribuicaoEdificio { id: string; funcao: FuncaoAtribuicao; formado_em: string | null; desde: string }

export interface EdificioDaPessoa { edificio_id: string; nome: string; funcoes: FuncaoEdificio[]; atribuicoes: AtribuicaoEdificio[] }

export interface Certificacao {
  id: string;
  programa: string;
  inicio: string;
  dias: number;
  testes: { modulo: string; nota: number | null }[];
  roleplays: boolean[];
  execucoes: number;
  meta_execucoes: number;
  recertificacao: string | null;
  notas: string | null;
  fase: FaseCertificacao;
}

export interface PessoaEquipa {
  pessoa_id: string;
  nome: string;
  primeiro_nome: string | null;
  cargo: string | null;
  telefone: string | null;
  email: string | null;
  horario: HorarioDia[];
  horas_semanais: number | null;
  oficios: string[];
  edificios: EdificioDaPessoa[];
  blocos_semana: number;
  carga_pct: number;
  /** 23/12: a carga em horas (opcionais: o servidor antigo não os manda). */
  minutos_marcados?: number;
  sem_duracao?: number;
  /** Minutos por semana no RH (null = sem horário nem horas registadas). */
  minutos_semana?: number | null;
  certificacao: Certificacao | null;
}

export interface LeituraEquipas {
  organization_id: string;
  empresa: string | null;
  hoje: string;
  semana_inicio: string;
  pessoas: PessoaEquipa[];
  permissoes: { editar: boolean };
}

export type TipoBlocoAgenda = "turno" | "limpeza" | "revisao" | "inspecao" | "ocorrencia" | "backlog" | "prazo_fm" | "contrato";

export interface BlocoAgendaF4 {
  dia: string;
  /** null = turno vago (sem pessoa; aparece na linha «Turnos vagos» e em Equipas › Por atribuir). */
  pessoa_id: string | null;
  tipo: TipoBlocoAgenda;
  ref_id: string;
  edificio_id: string | null;
  edificio_nome: string | null;
  titulo: string;
  detalhe: string | null;
  atraso: boolean;
  ordem: string;
  // Gantt editável (18/12). Opcionais: o servidor antigo não os manda (ausente = sem hora / não editável).
  /** 'HH:MM' (turnos e, desde 23/12, tarefas com hora marcada); hora_fim <= hora_inicio = termina no dia seguinte. */
  hora_inicio?: string | null;
  hora_fim?: string | null;
  /** O dia do plano antes de ajuste (em não-série = dia). É o p_dia de bmg_mover_bloco. */
  dia_original?: string;
  /** Turno e limpeza: a instância vem de um plano que se repete. */
  serie?: boolean;
  /** A instância foi movida só neste dia. */
  ajustado?: boolean;
  /** O tipo permite e a sessão tem permissão para mudar o dia / a pessoa. */
  pode_dia?: boolean;
  pode_pessoa?: boolean;
  /** 18/12 (validação, opcional): o bloco feito está por validar, validado ou devolvido para correção. */
  validacao?: EstadoValidacao | "corrigir" | null;
  /** 23/12: a duração prevista em minutos (com hora, a diferença das horas). null = por preencher. */
  duracao_min?: number | null;
  /** A zona do edifício e a prioridade (ocorrência e backlog FM). */
  espaco?: string | null;
  prioridade?: "alta" | "media" | "baixa" | null;
  /** 23/12: a tarefa começada pela pessoa do bloco e ainda por terminar. */
  tempo?: TempoTarefa | null;
}

/** bmg_ler_bloco: o detalhe de uma tarefa da agenda. Cada tipo traz só os campos que tem. */
export interface DetalheBloco {
  edificio: string | null;
  morada: string | null;
  espaco?: string | null;
  notas?: string | null;
  ultima_em?: string | null;
  ultima_por?: string | null;
  ultima_nota?: string | null;
  frequencia_dias?: number | null;
  equipamento?: string | null;
  marca?: string | null;
  equipamento_estado?: string | null;
  visitas_ano?: number | null;
  subcontratado?: string | null;
  validade?: string | null;
  entidade?: string | null;
  prioridade?: "alta" | "media" | "baixa" | null;
  estado?: string | null;
  horizonte?: string | null;
  /** Só vem para quem já vê o FM. */
  estimativa?: number | null;
  origem?: string | null;
  categoria?: string | null;
  criada_em?: string | null;
  sla_limite?: string | null;
  acesso_notas?: string | null;
  fotos?: string[];
  /** 23/12: o tempo a contar (e de quem), o da última vez e o habitual (mediana de 3 a 10 vezes; só a quem gere). */
  tempo?: (TempoTarefa & { pessoa?: string | null }) | null;
  ultimo_real_min?: number | null;
  habitual_min?: number | null;
  habitual_n?: number | null;
}

export interface PessoaAgendaF4 {
  pessoa_id: string;
  nome: string;
  primeiro_nome: string | null;
  cargo: string | null;
  organization_id: string;
  empresa: string | null;
  n_blocos: number;
  carga_pct: number;
  /** 23/12: a carga em horas (opcionais: o servidor antigo não os manda). */
  minutos?: number;
  sem_duracao?: number;
  minutos_semana?: number | null;
  /** Os minutos do horário no RH, de segunda a domingo (null = sem horário). */
  minutos_dia?: number[] | null;
}

export interface LeituraAgenda {
  inicio: string;
  fim: string;
  hoje: string;
  dias: string[];
  so_proprio: boolean;
  pessoas: PessoaAgendaF4[];
  blocos: BlocoAgendaF4[];
  /** Turnos vagos na semana (opcional: o servidor antigo não o manda). */
  vagos_n?: number;
}

/** bmg_ler_operacao_carteira: um valor null = o utilizador não tem acesso a essa área. */
export interface OperacaoEdificio {
  edificio_id: string;
  nome: string;
  concierge: boolean;
  gestor_nome: string | null;
  limpeza: { atraso: number; hoje: number; total: number } | null;
  consumiveis_abaixo: number | null;
  encomendas_por_entregar: number | null;
  backlog_aberto: number | null;
  prazos_alerta: number | null;
}

export interface LeituraOperacaoCarteira { hoje: string; edificios: OperacaoEdificio[] }

/* ------------------------------------------------------------------ rótulos ------------------------------------------------------------------ */

export const ROTULO_ESTADO_LIMPEZA: Record<EstadoLimpeza, string> = { atraso: "Em atraso", hoje: "Para hoje", em_dia: "Em dia" };
export const ROTULO_ESTADO_REPOSICAO: Record<EstadoReposicao, string> = { pedido: "Pedido", em_curso: "Em curso", satisfeito: "Satisfeito", anulado: "Anulado" };
export const ROTULO_TIPO_LIVRO: Record<TipoLivro, string> = { registo: "Registo", incidente: "Incidente", passagem_turno: "Passagem de turno" };
export const ROTULO_HORIZONTE: Record<HorizonteBacklog, string> = { imediato: "Imediato", "30_dias": "30 dias", "90_dias": "90 dias", "12_meses": "12 meses" };
export const ROTULO_ESTADO_BACKLOG: Record<EstadoBacklog, string> = {
  planeada: "Planeada", aguarda_aprovacao: "Aguarda aprovação", aguarda_3_propostas: "Aguarda 3 propostas", aprovada: "Aprovada", em_curso: "Em curso", concluida: "Concluída",
};
export const ROTULO_TIPO_PRAZO: Record<TipoPrazoFm, string> = { prazo_legal: "Prazo legal", contrato_prestador: "Contrato de prestador" };
export const ROTULO_DECISAO: Record<DecisaoPrazo, string> = { renovar: "Renovar", renegociar: "Renegociar", terminar: "Terminar" };
export const ROTULO_FUNCAO: Record<FuncaoEdificio, string> = {
  afeta: "Afeta", substituta: "Substituta", tecnico: "Técnico", concierge: "Concierge", supervisor: "Supervisão", outro: "Outra", limpeza: "Limpeza", gestor: "Gestor FM",
};
export const ROTULO_FASE_CERT: Record<FaseCertificacao, string> = { em_formacao: "Em formação", formado: "Formado", acompanhado: "Acompanhado", autonomo: "Autónomo" };
export const DIAS_SEMANA = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"] as const;
export const DIAS_CURTOS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"] as const;
