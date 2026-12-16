// BMG-Services (F2f, 16/12): os tipos dos sistemas da manutenção na ficha da lead e no editor da Direção (migração
// 20270163500000_bmg_sistemas_manutencao.sql). Desenho e RPC: vault/olyvia-edificios/f2f-sistemas-manutencao.md.

/** Uma condição de uma regra de sugestão: sobre um campo da lead, um serviço pedido ou uma resposta do questionário. */
export type CondicaoSugerir =
  | { campo: string; op?: string; valor?: unknown }
  | { servico: string }
  | { variavel?: string; pergunta?: string; linha?: string; op?: string; valor?: unknown };

/** meta.sugerir de uma linha de sistema. `condicoes: []` = sugerir sempre; `null` (na meta) = nunca. */
export interface RegraSugerir {
  modo?: "alguma" | "todas";
  motivo?: string | null;
  condicoes: CondicaoSugerir[];
}

/** bmg_quest_sistemas_sugestoes: uma sugestão («provável»). `pendente` = sem resposta ou «a verificar». */
export interface SugestaoSistema {
  linha: string;
  rotulo: string;
  grupo: string | null;
  motivos: string[];
  origem: "versao" | "fabrica";
  resposta: boolean | string | null;
  pendente: boolean;
}

export interface SugestoesSistemas {
  seccao_id: string | null;
  visivel: boolean;
  versao_regras: { id: string; versao: number } | null;
  sugestoes: SugestaoSistema[];
}

export interface OpcaoValor { valor: string; rotulo: string }

export interface CampoRegra { campo: string; rotulo: string; tipo: "numero" | "texto"; valores?: string[] }

export interface ColunaSistemas { id: string; chave: string; rotulo: string; variavel: string | null; protegida: boolean; aceita_verificar: boolean }

export interface LinhaCatalogo {
  id: string;
  chave: string;
  rotulo: string;
  grupo: string | null;
  ordem: number;
  equipamento_tipo: string | null;
  espaco_tipo: string | null;
  /** A regra que vale agora (da versão ou de fábrica); null = nunca sugerido. */
  sugerir: RegraSugerir | null;
  sugerir_origem: "versao" | "fabrica" | null;
}

/** bmg_quest_sistemas_catalogo. */
export interface CatalogoSistemas {
  versao: { id: string; versao: number; estado: string };
  seccao_id: string | null;
  editavel: boolean;
  areas: string[];
  equipamento_tipos: OpcaoValor[];
  espaco_tipos: OpcaoValor[];
  regras_campos: CampoRegra[];
  colunas: ColunaSistemas[];
  linhas: LinhaCatalogo[];
}

/** bmg_quest_sistema_adicionar / bmg_quest_sistema_editar. */
export interface DadosOutroSistema {
  rotulo?: string;
  grupo?: string | null;
  equipamento_tipo?: string | null;
  espaco_tipo?: string | null;
  existe?: boolean | "verificar" | null;
}
