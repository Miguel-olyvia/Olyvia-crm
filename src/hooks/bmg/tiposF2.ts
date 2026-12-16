// BMG-Services (fase 2): os tipos do JSON das RPC das Leads de edifícios e do Método BMG, escritos à mão a partir do SQL
// (supabase/migrations/20270163000000_bmg_metodo.sql e 20270163010000_bmg_leads.sql; vault/olyvia-edificios/f2-desenho-bd.md).
// Não usa os tipos gerados (as funções bmg_* não estão lá).

export type EtapaLead =
  | "entrada" | "mql" | "r1" | "sql" | "visita_levantamento" | "diagnostico" | "orcamento" | "proposta" | "r2" | "followup_r3" | "fecho";
export type ResultadoLead = "ganha" | "perdida" | "reativavel";
export type ClassificacaoLead = "nao_qualificada" | "mql" | "sql" | "perdida" | "reativavel";
export type EstadoChecklist = "ok" | "falha" | "por";
export type CodigoServico = "S1" | "S2" | "S3" | "S4";
export type ServicoPedido = "S2" | "S3" | "S4";
export type NivelPacote = "Good" | "Better" | "Best";
export type CorSemaforo = "verde" | "amarelo" | "vermelho" | "neutro";

/** Uma condição por cumprir para a lead chegar à etapa seguinte (ou para ser ganha). */
export interface Bloqueio {
  codigo: string;
  titulo: string;
  texto: string;
  /** O separador da ficha onde se resolve (resumo, qualificacao, levantamento, diagnostico, orcamento, proposta, fecho). */
  separador: string;
  /** 16/12 (20270163200000): true = bloqueia sempre; false = aviso (pode avançar mesmo assim). Ausente = duro (como o servidor). */
  duro?: boolean;
}

/** A condição bloqueia mesmo (o espelho de coalesce(duro, true) do servidor). */
export const condicaoDura = (b: Pick<Bloqueio, "duro">): boolean => b.duro !== false;

export interface ReativacaoLead {
  id: string;
  meses: 3 | 6 | 12;
  data: string;
  feita_em: string | null;
  resultado?: string | null;
}

/** O cartão da lead no funil (bmg_op_card_json). */
export interface CartaoLead {
  id: string;
  numero: string;
  nome: string;
  organization_id: string;
  nicho: string | null;
  direcao: "inbound" | "outbound";
  origem: string | null;
  contacto_nome: string;
  decisor_cargo: string | null;
  zona: string | null;
  localizacao: string | null;
  /** Com o S1 à cabeça. */
  servicos: CodigoServico[];
  etapa: EtapaLead;
  etapa_idx: number;
  /** resultado ?? etapa: a coluna do funil. */
  coluna: EtapaLead | ResultadoLead;
  etapa_desde: string;
  classificacao: ClassificacaoLead | null;
  resultado: ResultadoLead | null;
  fechada_em: string | null;
  responsavel_pessoa_id: string | null;
  responsavel_nome: string | null;
  proxima_acao: string | null;
  gates: { icp: EstadoChecklist; sql: EstadoChecklist; ficha: boolean };
  ficha_pct: number;
  preco_mensal: number | null;
  proposta_apresentada_em: string | null;
  d_mais: number | null;
  valida_ate: string | null;
  alerta_d30: boolean;
  reativacoes: ReativacaoLead[];
  fecho_fase: EtapaLead | null;
  fecho_concorrente: string | null;
  edificio_id: string | null;
  demo: boolean;
}

export interface KpisLeads {
  em_curso: number;
  mql_sql: number;
  em_proposta: number;
  valor_mensal_proposta: number;
  ganhas: number;
  fechadas: number;
  sem_estado_d30: number;
}

export interface LeadsLidas {
  leads: CartaoLead[];
  kpis: KpisLeads;
  funil: { etapa: EtapaLead; n: number }[];
  pode_editar: boolean;
}

export interface FiltrosLeads {
  responsavel_pessoa_id?: string;
  texto?: string;
  incluir_fechadas?: boolean;
}

/* ------------------------------------------------------------------ orçamento (bmg_op_calcular) ------------------------------------------------------------------ */

export interface ServicoCalculo {
  codigo: CodigoServico;
  nome: string;
  base: string;
  /** Só com bmg.custos.ver ou bmg.metodo.ver. */
  custo_proprio?: number;
  subcontratos?: number;
}

export interface PacoteCalculo {
  nivel: NivelPacote;
  nome: string;
  descricao: string | null;
  modo: "automatica" | "escolhida";
  ajustado: boolean;
  servicos: CodigoServico[];
  custo_proprio?: number;
  subcontratos?: number;
  margem_pct: number;
  desconto_pct: number;
  preco_mensal: number;
  preco_anual: number;
  /** 0–1. Só com bmg.custos.ver ou bmg.metodo.ver. */
  margem_efetiva?: number;
  cor: CorSemaforo;
  autorizado: boolean;
  autorizacao: { por_nome: string; em: string; margem_pct: number } | null;
  precisa_autorizacao: boolean;
  abaixo_piso: boolean;
  verde: boolean;
}

export interface ContratoPrevisto {
  servico_codigo: CodigoServico;
  servico_nome: string;
  organization_id: string | null;
  empresa: string | null;
  valor_mensal: number;
  sla_urgente_h: number;
  sla_normal_h: number;
}

export type MotivoSemOrcamento = "sem_visita" | "sem_metodo" | "metodo_incompleto" | "sem_lead";

/** F2g (20270163610000): o estado de um indicador de controlo face ao intervalo normal do Método. Só aviso. */
export type EstadoIndicador = "dentro" | "abaixo" | "acima" | "sem_dados";

/** Um indicador de controlo do orçamento (bmg_op_ctl_indicador). `custo` = indicador de custo (só a quem vê custos). */
export interface IndicadorControlo {
  chave: string;
  rotulo: string;
  valor: number | null;
  unidade: string;
  min: number | null;
  max: number | null;
  estado: EstadoIndicador;
  custo: boolean;
}

export interface ServicoControlo {
  codigo: "S1" | "S3" | "S4";
  nome: string;
  pacote: NivelPacote | null;
  /** S1 e S3: a soma das zonas da ficha. */
  area_m2?: number | null;
  /** S4: horas de presença no posto (sem a cobertura de folgas). */
  horas_posto_mes?: number | null;
  /** S4: o subcontrato de segurança noturna, fora do €/h. */
  seguranca_noturna_mes?: number | null;
  indicadores: IndicadorControlo[];
}

/** Os indicadores de controlo do cálculo (chave `controlo`). Os orçamentos congelados antes da F2g não a têm. */
export interface ControloOrcamento {
  horas_eti: number | null;
  /** true = a versão do Método não tem os intervalos e usam-se os de referência. */
  intervalos_por_omissao: boolean;
  servicos: ServicoControlo[];
}

export interface CalculoOrcamento {
  disponivel: boolean;
  motivo: MotivoSemOrcamento | null;
  visita_em?: string | null;
  metodo?: { versao_id: string; versao: number; estado: EstadoVersaoMetodo; validada?: boolean; demo?: boolean };
  aviso_valores_exemplo?: boolean;
  nivel?: string;
  uplift_pct?: number;
  /** Só com bmg.custos.ver ou bmg.metodo.ver. */
  parametros?: Partial<Record<"margemAlvo" | "piso" | "margemSub" | "racio1" | "racio2" | "racio3" | "eurHoraLimpeza" | "supervisao" | "semanasMes" | "coberturaFolgas", number>>;
  servicos?: ServicoCalculo[];
  pacotes?: PacoteCalculo[];
  escolhido?: NivelPacote;
  preco_escolhido?: number | null;
  controlo_verde?: boolean;
  contratos_previstos?: ContratoPrevisto[];
  calculado_em?: string;
  custos_ocultos?: boolean;
  congelado?: boolean;
  /** F2g: indicadores de controlo (só aviso: não mudam preço, cores nem gates). */
  controlo?: ControloOrcamento;
}

/* ------------------------------------------------------------------ a ficha (bmg_ler_lead) ------------------------------------------------------------------ */

export interface DadosLead {
  id: string;
  numero: string;
  organization_id: string;
  nome: string;
  contacto_nome: string;
  contacto_funcao: string | null;
  telefone: string | null;
  email: string | null;
  origem: string | null;
  direcao: "inbound" | "outbound";
  decisor_cargo: string | null;
  nicho: string | null;
  modelo: "corporate" | "residencial";
  localizacao: string | null;
  zona: string | null;
  lat: number | null;
  lng: number | null;
  pisos: number;
  caves: number;
  fracoes_por_piso: number;
  estilo: string;
  nivel: string;
  /** Sem o S1 (sempre incluído). */
  servicos: ServicoPedido[];
  etapa: EtapaLead;
  etapa_idx: number;
  etapa_desde: string;
  coluna: EtapaLead | ResultadoLead;
  classificacao: ClassificacaoLead | null;
  motivo_classificacao: string | null;
  resultado: ResultadoLead | null;
  responsavel_pessoa_id: string | null;
  responsavel_nome: string | null;
  proxima_acao: string | null;
  r1_em: string | null;
  visita_em: string | null;
  notas: string | null;
  demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface PerguntaChecklist { chave: string; texto: string; resposta: "sim" | "nao" | null }

export interface ZonaLevantamento { id?: string; zona: string | null; area_m2: number | null; cenario: number | null; vezes_semana: number | null }
export interface TarefaFm { id?: string; tarefa: string | null; vezes_ano: number | null; horas: number | null }
export interface SistemaLevantamento {
  sistema: string;
  area?: string;
  rotulo?: string;
  existe: "sim" | "nao" | null;
  unidades: number | null;
  executa: "bm24" | "subcontrato" | null;
  visitas_ano: number | null;
  horas_visita: number | null;
  /** null sem permissão de custos. */
  euro_visita: number | null;
}
export interface FotoLevantamento { id?: string; caminho: string | null; legenda: string }

export interface ItemFicha { item: string; ok: boolean; separador: string }
export interface CompletudeFicha { itens: ItemFicha[]; pct: number; em_falta: string[] }

export interface Levantamento {
  oper: {
    utilizadores: number | null; dias: number | null; wc: number | null; cestos: number | null; contentores: number | null;
    garagem_m2: number | null; alcatifa_m2: number | null; distancia_km: number | null;
  };
  fm_reporting: string | null;
  conc: { postos: number | null; horas_dia: number | null; dias_semana: number | null; seguranca_noturna: boolean | null };
  trans: { nivel: string | null; janelas: string | null; fronteira: string | null };
  zonas: ZonaLevantamento[];
  fm_tarefas: TarefaFm[];
  sistemas: SistemaLevantamento[];
  fotos: FotoLevantamento[];
  completude: CompletudeFicha;
}

export interface FollowupProposta {
  id: string;
  dia: 3 | 6 | 9;
  canal: string;
  previsto: string;
  feito_em: string | null;
  notas: string | null;
  atrasado: boolean;
}

export interface PropostaLead {
  id: string;
  versao: number;
  estado: "preparacao" | "apresentada" | "substituida";
  slides: boolean[];
  slides_prontos: number;
  r2_em: string | null;
  apresentada_em: string | null;
  valida_ate: string | null;
  d_mais: number | null;
  alerta_d30: boolean;
  preco_mensal: number | null;
  pacote: NivelPacote | null;
  followups: FollowupProposta[];
  versoes_anteriores: number;
}

export interface ContratoDaLead {
  id: string;
  numero: string;
  servico_codigo: CodigoServico;
  servico_nome: string;
  empresa: string | null;
  valor_mensal_inicial: number | null;
  estado: string;
  inicio: string | null;
  renovacao: string | null;
}

export interface DetalheLead {
  lead: DadosLead;
  qualificacao: {
    icp: PerguntaChecklist[];
    sql: PerguntaChecklist[];
    icp_estado: EstadoChecklist;
    sql_estado: EstadoChecklist;
    pode_agendar_visita: boolean;
  };
  levantamento: Levantamento;
  diagnostico: { problemas: string | null; solucao: string | null; resultado: string | null; ok: boolean };
  orcamento: {
    margens: Record<NivelPacote, number>;
    pacote_escolhido: NivelPacote;
    pacotes_ajuste: Partial<Record<NivelPacote, ServicoPedido[]>> | null;
    congelado: boolean;
    congelado_em: string | null;
    calculo: CalculoOrcamento;
  };
  proposta: PropostaLead | null;
  fecho: {
    resultado: ResultadoLead | null;
    fechada_em: string | null;
    motivo: string | null;
    fase: EtapaLead | null;
    concorrente: string | null;
    edificio_id: string | null;
    edificio_nome: string | null;
    arranque_em: string | null;
    avaliacao_em: string | null;
    contratos: ContratoDaLead[];
  };
  reativacoes: ReativacaoLead[];
  bloqueios_avancar: Bloqueio[];
  proxima_etapa: EtapaLead | null;
  historico: { tipo: string; texto: string | null; etapa_de: string | null; etapa_para: string | null; em: string; por_nome: string | null }[];
  permissoes: { pode_editar: boolean; pode_autorizar: boolean; ve_custos: boolean; orcamento_bloqueado: boolean };
}

/** Partes da ficha de levantamento que bmg_guardar_levantamento aceita (cada parte enviada substitui a anterior). */
export interface FichaParaGuardar {
  oper?: Partial<Levantamento["oper"]>;
  fm_reporting?: string | null;
  conc?: Partial<Levantamento["conc"]>;
  trans?: Partial<Levantamento["trans"]>;
  zonas?: Omit<ZonaLevantamento, "id">[];
  fm_tarefas?: Omit<TarefaFm, "id">[];
  sistemas?: Omit<SistemaLevantamento, "area" | "rotulo">[];
  fotos?: Omit<FotoLevantamento, "id">[];
}

export interface ResultadoAvancar {
  ok: boolean; etapa: EtapaLead; alvo: EtapaLead; bloqueios: Bloqueio[];
  /** 16/12 (20270163200000): só há avisos (nenhuma condição dura) → pode avançar com p_mesmo_assim. */
  pode_avancar_mesmo_assim?: boolean;
  /** Com p_mesmo_assim: as condições em falta que ficaram registadas no histórico. */
  avisos?: Bloqueio[];
}
export interface ResultadoFecho {
  ok: boolean;
  resultado: ResultadoLead | null;
  bloqueios: Bloqueio[];
  edificio_id?: string;
  contratos?: { id: string; numero: string; servico_codigo: CodigoServico; valor_mensal: number }[];
  equipamentos?: number;
  arranque_em?: string;
  avaliacao_em?: string;
  reativacoes?: ReativacaoLead[];
}

/* ------------------------------------------------------------------ Método BMG ------------------------------------------------------------------ */

export type EstadoVersaoMetodo = "rascunho" | "validada" | "substituida";

export interface ParametroMetodo {
  chave: string;
  grupo: string;
  rotulo: string;
  unidade: string;
  minimo: number;
  maximo: number;
  valor: number | null;
  /** F2g: o valor de referência do catálogo (intervalos de controlo); null nos parâmetros sem referência. */
  omissao?: number | null;
  /** F2g: valor ?? omissao (o que o cálculo usa). */
  valor_efetivo?: number | null;
  /** F2g: a versão não tem valor e o cálculo usa o de referência. */
  por_omissao?: boolean;
}

export interface PacoteDef {
  nivel: NivelPacote;
  nome: string;
  modo: "automatica" | "escolhida";
  servicos: ServicoPedido[];
  descricao: string | null;
}

export interface VersaoMetodoResumo {
  id: string;
  versao: number;
  estado: EstadoVersaoMetodo;
  nota: string | null;
  validado_por_nome: string | null;
  validado_em: string | null;
  substituida_em: string | null;
  demo: boolean;
}

export interface VersaoMetodo extends VersaoMetodoResumo {
  organization_id: string;
  created_at: string;
  parametros: ParametroMetodo[];
  em_falta: number;
  pacotes: PacoteDef[];
}

export interface MetodoLido {
  em_vigor: string | null;
  validada: boolean;
  versoes: VersaoMetodoResumo[];
  versao: VersaoMetodo | null;
  pode_editar: boolean;
  pode_validar: boolean;
}
