// BMG-Services (F2e, 16/12): os tipos do diagnóstico estruturado (problemas da lead, sugestões da biblioteca, cobertura face aos
// pacotes e a biblioteca de problemas típicos dos Parâmetros), tal como as RPC bmg_diag_* os devolvem
// (vault/olyvia-edificios/f2e-diagnostico.md; migrações 20270163400000–20270163420000).
import type { CodigoServico, DetalheLead, NivelPacote } from "./tiposF2";

export type AreaProblema = "limpeza" | "manutencao" | "gestao_fm" | "portaria" | "custos" | "outra";
export type GravidadeProblema = "alta" | "media" | "baixa";
export type OrigemProblema = "manual" | "sugestao" | "migracao";

/** Um problema da lead (bmg_diag_problema_json). */
export interface ProblemaDiag {
  id: string;
  ordem: number;
  titulo: string;
  area: AreaProblema;
  gravidade: GravidadeProblema;
  espaco_texto: string | null;
  espaco_linha_id: string | null;
  espaco_rotulo: string | null;
  prova_citacao: string | null;
  prova_foto_linha_id: string | null;
  prova_foto: { id: string; caminho: string | null; legenda: string | null } | null;
  servico: CodigoServico | null;
  solucao: string | null;
  resultado: string | null;
  na_proposta: boolean;
  origem: OrigemProblema;
  origem_codigo: string | null;
  completo: boolean;
  falta: string[];
}

/** O estado do diagnóstico: «o que falta» e a percentagem do separador. */
export interface EstadoDiag {
  n: number;
  completos: number;
  na_proposta: number;
  max_proposta: number;
  pct: number;
  ok: boolean;
  em_falta: string[];
}

/** Um problema típico da biblioteca em vigor que se aplica à lead (e que ela ainda não tem). */
export interface SugestaoDiag {
  id: string;
  codigo: string;
  titulo: string;
  area: AreaProblema;
  gravidade: GravidadeProblema;
  servico: CodigoServico | null;
  solucao: string | null;
  resultado: string | null;
  motivos: string[] | null;
}

export interface PacoteCobertura {
  nivel: NivelPacote;
  nome: string;
  servicos: CodigoServico[];
  escolhido: boolean;
  sem_problema: { codigo: CodigoServico; nome: string }[];
  fora_do_pacote: { id: string; titulo: string; servico: CodigoServico; servico_nome?: string }[];
  coberto: boolean;
}

export interface CoberturaDiag {
  fonte: "congelado" | "metodo" | "sem_metodo";
  escolhido: NivelPacote | null;
  pacotes: PacoteCobertura[];
  sem_servico: { id: string; titulo: string }[];
  avisos: string[];
}

/** As 3 respostas antigas (texto livre), só de leitura. */
export interface LegadoDiag { problemas: string | null; solucao: string | null; resultado: string | null }

/** bmg_diag_ler: tudo o que o separador precisa. */
export interface DiagLido {
  lead_id: string;
  problemas: ProblemaDiag[];
  estado: EstadoDiag;
  sugestoes: SugestaoDiag[];
  cobertura: CoberturaDiag | null;
  legado: LegadoDiag | null;
  biblioteca: { id: string; versao: number; validado_em: string | null } | null;
  espacos: { id: string; rotulo: string }[];
  fotos: { id: string; caminho: string | null; legenda: string | null }[];
  permissoes: { pode_editar: boolean; fechada: boolean };
}

/** As chaves que bmg_diag_editar / bmg_diag_adicionar aceitam ("" ou null apaga). */
export type DadosProblema = Partial<{
  titulo: string; area: AreaProblema; gravidade: GravidadeProblema; espaco_texto: string | null; espaco_linha_id: string | null;
  prova_citacao: string | null; prova_foto_linha_id: string | null; servico: CodigoServico | null; solucao: string | null;
  resultado: string | null; na_proposta: boolean;
}>;

export interface ResultadoProblema { problema: ProblemaDiag; estado: EstadoDiag }

/** O diagnóstico em bmg_ler_lead desde a F2e: o formato antigo + itens, estado e legado. */
export type DiagnosticoLeadF2e = DetalheLead["diagnostico"] & {
  itens?: { ordem: number; titulo: string; servico: CodigoServico | null; solucao: string | null; resultado: string | null }[];
  estado?: EstadoDiag;
  legado?: LegadoDiag | null;
};

/* ------------------------------------------------------------------ biblioteca ------------------------------------------------------------------ */

export type OpRegra = "igual" | "diferente" | "preenchida" | "vazia" | "contem" | "maior" | "menor";

export interface CondicaoRegra {
  variavel?: string;
  pergunta?: string;
  linha?: string;
  op: OpRegra;
  valor?: string | number | boolean | null;
}

export interface RegrasProblema {
  nichos?: string[];
  servicos?: CodigoServico[];
  perguntas?: CondicaoRegra[];
  perguntas_modo?: "todas" | "alguma";
}

export interface ItemBiblioteca {
  id: string;
  codigo: string;
  titulo: string;
  area: AreaProblema;
  gravidade: GravidadeProblema;
  servico: CodigoServico | null;
  solucao: string | null;
  resultado: string | null;
  regras: RegrasProblema | null;
  ordem: number;
  /** Quantas leads já usam este problema típico. */
  leads: number;
}

export type EstadoVersaoBib = "rascunho" | "validada" | "substituida";

export interface VersaoBibResumo {
  id: string;
  versao: number;
  estado: EstadoVersaoBib;
  nota: string | null;
  validado_por_nome: string | null;
  validado_em: string | null;
  substituida_em: string | null;
  demo: boolean;
  itens: number;
}

export interface VersaoBib extends Omit<VersaoBibResumo, "itens"> {
  itens: ItemBiblioteca[];
  /** O que impede a validação (só nos rascunhos). */
  problemas?: { codigo: string; item?: string; texto: string }[];
  validacao?: { codigo: string; item?: string; texto: string }[];
}

export interface BibliotecaLida {
  em_vigor: string | null;
  rascunho: string | null;
  versoes: VersaoBibResumo[];
  versao: VersaoBib | null;
  opcoes: {
    areas: { valor: AreaProblema; rotulo: string }[];
    gravidades: { valor: GravidadeProblema; rotulo: string }[];
    servicos: { valor: CodigoServico; rotulo: string }[];
    operadores: OpRegra[];
  } | null;
  pode_editar: boolean;
  pode_validar: boolean;
}
