// BMG-Services (16/12): as regras e os textos fixos da jornada comercial das Leads de edifícios, tirados do protótipo aprovado
// (vault/olyvia-edificios/index.html: ETAPAS, RESULTADOS, LEAD_TABS, ICP_Q, SQL_Q, AREAS_MAN, SLIDES). Só estrutura e regras do
// manual: nenhum dado de exemplo. As leads (tabelas, etapas, ficha de levantamento, orçamento) chegam na fase 2.

/** A fase em que as leads de edifícios chegam (plano-implementacao-rh-pessoas.md). */
export const FASE_LEADS = 2;

/** As 11 etapas da jornada, pela ordem do manual. */
export const ETAPAS = [
  "Entrada", "MQL", "R1", "SQL", "Visita de levantamento", "Diagnóstico", "Orçamento", "Proposta", "R2", "Follow-up / R3", "Fecho",
] as const;

/** Os resultados do fecho (colunas no fim do funil). */
export const RESULTADOS = ["Ganha", "Perdida", "Reativável"] as const;

/** As colunas do funil: as 11 etapas e os 3 resultados. */
export const COLUNAS_FUNIL = [...ETAPAS, ...RESULTADOS] as const;

/** Os separadores da ficha da lead. */
export const SEPARADORES_LEAD = [
  { id: "resumo", rotulo: "Resumo" },
  { id: "qualificacao", rotulo: "Qualificação" },
  { id: "levantamento", rotulo: "Ficha de levantamento" },
  { id: "diagnostico", rotulo: "Diagnóstico" },
  { id: "orcamento", rotulo: "Orçamento · Método BMG" },
  { id: "proposta", rotulo: "Proposta" },
  { id: "fecho", rotulo: "Fecho" },
] as const;
export type SeparadorLead = (typeof SEPARADORES_LEAD)[number]["id"];

/** O filtro ICP: todas «sim» → MQL; alguma «não» → Não qualificada, com motivo. */
export const PERGUNTAS_ICP = [
  "O nicho está no ICP da BMG-Services?",
  "Dimensão e capacidade financeira compatíveis?",
  "A necessidade é compatível com os nossos serviços?",
  "Localização dentro da área de operação (Lisboa ou Porto)?",
  "O contacto é relevante (decide ou influencia)?",
] as const;

/** Os critérios SQL na R1: os cinco têm de ser «sim»; só com SQL se agenda a visita de levantamento. */
export const CRITERIOS_SQL = [
  "Decisão prevista em 30 a 90 dias",
  "Há urgência real",
  "O decisor está envolvido",
  "Abertura a receber proposta",
  "Próximo passo definido",
] as const;

export const ORIGENS = ["Site", "LinkedIn", "Recomendação", "Parceiro", "Evento", "Prospeção ativa"] as const;
export const CLASSIFICACOES = ["Não qualificada", "MQL", "SQL", "Perdida", "Reativável"] as const;
export const DECISORES = ["COO", "CEO", "Facility Manager", "Procurement", "Board"] as const;
export const NICHOS = [
  "Corporate", "Banca", "Seguradoras", "Hotelaria", "Logística", "Indústria", "Residências estudantes/sénior", "Promotores imobiliários",
  "Parques empresariais", "Embaixadas", "Congressos e feiras", "Stands automóveis",
] as const;
export const NIVEIS = ["Standard", "Premium", "Luxury"] as const;

/** Os serviços (S1 Facility Management está sempre incluído). */
export const SERVICOS_LEAD = [
  { cod: "S1", nome: "Facility Management", empresa: "BMGest", sempre: true },
  { cod: "S2", nome: "Manutenção", empresa: "BM24", nota: "BM24 ou subcontrato" },
  { cod: "S3", nome: "Limpeza", empresa: "BMClean" },
  { cod: "S4", nome: "Concierge", empresa: "Concierge" },
] as const;

/** As 6 áreas de manutenção da ficha de levantamento, com os sistemas de cada uma. */
export const AREAS_MANUTENCAO: readonly (readonly [string, readonly string[]])[] = [
  ["Deteção e combate a incêndio", ["Extintores", "Rede de incêndio armada", "Deteção automática (SADI)"]],
  ["Climatização", ["Chillers / bombas de calor", "Unidades de tratamento de ar", "Split / VRV"]],
  ["Acessos", ["Elevadores", "Portões e barreiras", "Controlo de acessos"]],
  ["Elétrica e energia", ["Quadros elétricos", "Posto de transformação", "Grupo gerador", "UPS"]],
  ["Águas", ["Grupos hidropressores", "Bombas de esgoto", "Tratamento de água / legionela"]],
  ["Gás", ["Rede de gás", "Caldeiras"]],
];

/** A proposta em 13 diapositivos. */
export const DIAPOSITIVOS = [
  "Capa", "Quem somos: BMG-Services", "O que ouvimos", "Problemas → Solução → Resultado", "Âmbito dos serviços",
  "Modelo de FM e interlocutor único", "Equipa e organização", "Níveis de serviço (SLA)", "Plano de arranque (90 dias)",
  "Reporting e KPIs", "Investimento: Good, Better, Best", "Condições contratuais", "Próximos passos",
] as const;

/** Os três pacotes do orçamento. */
export const PACOTES = ["Good", "Better", "Best"] as const;

/** A cadência de follow-up depois de a proposta ser apresentada na R2 (validade de 30 dias). */
export const CADENCIA_FOLLOW_UP = [
  { dias: 3, texto: "Email de follow-up" },
  { dias: 6, texto: "Chamada ou WhatsApp" },
  { dias: 9, texto: "Email de follow-up" },
] as const;
export const VALIDADE_PROPOSTA_DIAS = 30;

/** As reativações de uma lead Reativável. */
export const REATIVACOES_MESES = [3, 6, 12] as const;

/** «Visita de levantamento» → «Visita» (a legenda curta das barras do funil). */
export const rotuloCurto = (etapa: string): string => etapa.split(" ")[0] ?? etapa;
