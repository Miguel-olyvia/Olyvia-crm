// BMG-Services (F2b, 16/12): os tipos do questionário das leads configurável pela Direção (RPC bmg_quest_*). Uma versão cobre os
// 4 questionários (ICP, SQL, ficha de levantamento, diagnóstico); rascunho → validada → substituída; cada lead fica presa à versão
// da 1.ª resposta. Desenho: vault/olyvia-edificios/f2b-perguntas-configuraveis.md.

export type TipoQuest = "sim_nao" | "numero" | "texto" | "texto_longo" | "escolha_unica" | "escolha_multipla" | "data" | "foto";
export type ChaveQuestionario = "icp" | "sql" | "levantamento" | "diagnostico";
export type PapelGate = "icp" | "sql" | "ficha" | "diagnostico";
export type ModoSeccao = "simples" | "linhas" | "repetivel";
export type OpCondicao = "igual" | "diferente" | "preenchida" | "vazia" | "contem";
export type EstadoVersaoQuest = "rascunho" | "validada" | "substituida";

export interface FotoQuest { caminho: string | null; legenda: string }
/** O valor de uma resposta, já normalizado pelo servidor: sim/não = boolean, número = number, múltipla = lista, foto = objeto. */
export type ValorQuest = boolean | number | string | (string | number)[] | FotoQuest | null;

/** {"servico":"S3"} ou {"pergunta":"chave","op":…,"valor":…}. null/{} = sempre. */
export type CondicaoQuest = { servico: string } | { pergunta: string; op?: OpCondicao; valor?: ValorQuest };

export interface OpcaoQuest { valor: string | number; rotulo: string }

export interface PerguntaQuest {
  id: string;
  chave: string;
  rotulo: string;
  rotulo_item: string | null;
  ajuda: string | null;
  tipo: TipoQuest;
  papel_gate: PapelGate | null;
  papel_texto: string | null;
  exige_positivo: boolean;
  unidade: string | null;
  minimo: number | null;
  maximo: number | null;
  decimais: number | null;
  opcoes: OpcaoQuest[] | null;
  so_custos: boolean;
  variavel: string | null;
  variavel_calculo: boolean;
  visivel_se: CondicaoQuest | null;
  ordem: number;
}

export interface LinhaFixaQuest {
  id: string;
  chave: string;
  rotulo: string;
  grupo: string | null;
  ordem: number;
  meta: { equipamento_tipo?: string | null; espaco_tipo?: string | null } & Record<string, unknown>;
}

export interface SeccaoQuest {
  id: string;
  questionario?: ChaveQuestionario;
  chave: string;
  titulo: string;
  ajuda: string | null;
  ordem: number;
  modo: ModoSeccao;
  separador: string | null;
  rotulo_item: string | null;
  visivel_se: CondicaoQuest | null;
  linhas: LinhaFixaQuest[];
  perguntas: PerguntaQuest[];
}

export interface QuestionarioDef {
  chave: ChaveQuestionario;
  titulo: string;
  papel: string;
  papel_gate: PapelGate;
  separador: string;
  seccoes: SeccaoQuest[];
}

export interface VersaoQuestResumo {
  id: string;
  versao: number;
  estado: EstadoVersaoQuest;
  nota: string | null;
  validado_por_nome: string | null;
  validado_em: string | null;
  substituida_em: string | null;
  demo: boolean;
  leads: number;
}

export interface ProblemaQuest { codigo: string; texto: string }

export interface VersaoQuest extends VersaoQuestResumo {
  organization_id: string;
  questionarios: QuestionarioDef[];
  /** Só em rascunho: o que impede a validação (vazio = pode validar). */
  problemas: ProblemaQuest[];
}

export interface VariavelQuest {
  chave: string;
  questionario: ChaveQuestionario;
  modo: ModoSeccao;
  grupo: string | null;
  tipos: TipoQuest[];
  servico: string | null;
  calculo: boolean;
  opcoes_permitidas: (string | number)[] | null;
  descricao: string;
}

/** bmg_quest_ler. */
export interface QuestLido {
  em_vigor: string | null;
  rascunho: string | null;
  versoes: VersaoQuestResumo[];
  versao: VersaoQuest | null;
  variaveis: VariavelQuest[];
  pode_editar: boolean;
  pode_validar: boolean;
}

/* ------------------------------------------------------------------ a lead (bmg_quest_ler_lead) ------------------------------------------------------------------ */

export type EstadoGate = "ok" | "falha" | "por";

export interface EstadosQuest {
  icp: EstadoGate;
  sql: EstadoGate;
  diagnostico: EstadoGate;
  ficha: {
    itens: { item: string; ok: boolean; separador: string | null }[]; pct: number; em_falta: string[];
    /** F2f: só quando há sistemas «a verificar na visita» (avisos, não falta). */
    avisos?: string[]; por_verificar?: string[];
  };
}

/** Uma pergunta de uma secção simples, com a resposta da lead. */
export interface PerguntaLead extends PerguntaQuest {
  visivel?: boolean;
  resposta?: ValorQuest;
  oculta?: boolean;
  ok?: boolean;
}

export interface CelulaLead { valor: ValorQuest; oculta: boolean; visivel: boolean; ok: boolean }

/** Uma linha (fixa: `chave`; repetível: `id`) com as respostas por chave de pergunta. */
export interface LinhaLead {
  id: string | null;
  chave: string | null;
  rotulo: string | null;
  grupo: string | null;
  meta: Record<string, unknown> | null;
  ordem: number;
  respostas: Record<string, CelulaLead>;
  /** F2f: um «outro sistema» acrescentado na lead (responde-se pelo `id`; `chave` null). */
  outro?: boolean;
}

export interface SeccaoLead extends Omit<SeccaoQuest, "perguntas" | "linhas"> {
  visivel: boolean;
  /** F2f: só na secção dos sistemas — aceita «+ Outro sistema» e diz quais estão «a verificar na visita». */
  aceita_outros?: boolean;
  por_verificar?: string[];
  perguntas: PerguntaLead[];
  linhas: LinhaLead[];
}

export interface QuestionarioLead {
  chave: ChaveQuestionario;
  titulo: string;
  papel: string;
  papel_gate: PapelGate;
  separador: string;
  estado: EstadoGate;
  pode_responder: boolean;
  seccoes: SeccaoLead[];
}

export interface QuestLead {
  lead_id: string;
  versao: { id: string; versao: number; estado: EstadoVersaoQuest; validado_em: string | null; fixada: boolean; fixada_em: string | null } | null;
  versao_em_vigor: string | null;
  desatualizada: boolean;
  servicos: string[];
  estados: EstadosQuest;
  questionarios: QuestionarioLead[];
  permissoes: { pode_editar: boolean; ve_custos: boolean; fechada: boolean; proposta_apresentada: boolean };
}

export interface RespostaQuest { pergunta_id: string; linha: string | null; valor: ValorQuest; estados: EstadosQuest }
