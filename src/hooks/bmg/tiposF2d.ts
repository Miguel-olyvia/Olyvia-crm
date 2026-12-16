// BMG-Services (F2d, 16/12): a proposta guardada na base, congelada na R2 e publicada no portal do prospect
// (supabase/migrations/20270163300000_bmg_proposta_portal.sql; vault/olyvia-edificios/f2d-proposta-portal.md).
import type { DetalheLead, NivelPacote } from "./tiposF2";

export type NivelPacoteProposta = NivelPacote;

/** bmg_ler_proposta_textos(p_id). */
export interface TextosProposta {
  textos: Record<string, string>;
  revisao: number;
  guardado_em: string | null;
  guardado_por_nome: string | null;
  bloqueado: boolean;
  pode_editar: boolean;
}

/** bmg_guardar_proposta_textos(p_id, p_textos, p_substituir, p_gerados). */
export interface TextosGuardados { revisao: number; guardado_em: string; n: number }

/** O estado efetivo de uma publicação (calculado pela base). */
export type EstadoPublicacao = "publicada" | "aceite" | "recusada" | "expirada" | "revogada" | "encerrada" | "substituida";

export type MotivoNaoPublicar = "lead_fechada" | "sem_r2" | "expirada" | "ja_publicada" | "sem_email" | "sem_telemovel";

export interface PublicacaoProposta {
  id: string;
  proposta_id: string;
  proposta_atual: boolean;
  estado: EstadoPublicacao;
  estado_gravado: string;
  publicada_em: string;
  publicada_por_nome: string | null;
  vista_em: string | null;
  ultima_vista_em: string | null;
  vistas: number;
  expira_em: string | null;
  decidida_em: string | null;
  decidida_por_nome: string | null;
  pacote_aceite: NivelPacote | null;
  preco_aceite: number | null;
  motivo_recusa: string | null;
  prova: string | null;
  otp_id: string | null;
  revogada_em: string | null;
  revogada_motivo: string | null;
}

export interface AcessoProspect {
  utilizador_id: string;
  nome: string;
  email: string;
  estado: string;
  tem_conta: boolean;
  convidado_em: string | null;
  conta_ligada_em: string | null;
  ultimo_acesso_em: string | null;
  prospect: boolean;
  edificios: number;
}

/** bmg_ler_proposta_portal(p_id). */
export interface PropostaNoPortal {
  pode_publicar: boolean;
  motivo_nao_publicar: MotivoNaoPublicar | null;
  pode_despublicar: boolean;
  congelado: boolean;
  valida_ate: string | null;
  pacote_para_fecho: NivelPacote | null;
  publicacao: PublicacaoProposta | null;
  acesso: AcessoProspect | null;
  pode_passar_a_cliente: boolean;
  anteriores: number;
}

/** Resposta da Edge Function bmg-portal, ação publicar_proposta. */
export interface RespostaPublicar {
  success: true;
  publicacao_id: string;
  ja_publicada: boolean;
  conta_nova: boolean;
  email: string;
  login_url: string;
  smtp_status: "sent" | "not_found" | "send_failed";
  smtp_warning?: boolean;
  message: string;
}

/** Um pacote no conteúdo congelado (só preços: nunca custos nem margens). */
export interface PacoteCongelado {
  nivel: NivelPacote;
  nome: string;
  descricao: string | null;
  servicos: string[];
  preco_mensal: number;
  preco_anual: number;
  desconto_pct: number;
  recomendado: boolean;
  pode_aceitar: boolean;
}

/** O conteúdo do cliente congelado na R2 (formato 1). `detalhe` = o subconjunto de bmg_ler_lead que o gerador usa. */
export interface ConteudoProposta {
  formato: 1;
  marca?: string;
  congelado_em?: string;
  resumo: {
    numero: string; nome: string; morada: string | null; contacto_nome: string | null; contacto_funcao: string | null;
    servicos: string[]; recomendado: NivelPacote | null; preco_recomendado: number | null; pacotes: PacoteCongelado[];
    proposta_versao: number; r2_em: string | null; apresentada_em: string | null; valida_ate: string | null; responsavel_nome: string | null;
  };
  aceitaveis: NivelPacote[];
  condicoes: Record<string, unknown>;
  textos: Record<string, string>;
  gerados: Record<string, string> | null;
  detalhe: DeepPartial<DetalheLead>;
}

export type DeepPartial<T> = T extends (infer U)[] ? DeepPartial<U>[] : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> | null } : T;

/** bmg_portal_ler_proposta(p_publicacao). */
export interface LeituraPropostaPortal {
  modo: "cliente" | "gestao";
  pre_visualizacao: boolean;
  marca: string;
  publicacao_id: string;
  estado: EstadoPublicacao;
  publicada_em: string;
  valida_ate: string | null;
  decidida_em: string | null;
  pacote_aceite: NivelPacote | null;
  motivo_recusa: string | null;
  aceitaveis: NivelPacote[];
  pode_aceitar: boolean;
  pode_recusar: boolean;
  telefone_mascarado: string | null;
  conteudo: ConteudoProposta | null;
}

/** Uma proposta em bmg_portal_eu().propostas. */
export interface PropostaPortalEu {
  publicacao_id: string;
  nome: string;
  morada: string | null;
  estado: EstadoPublicacao;
  publicada_em: string;
  valida_ate: string | null;
  pacote_aceite: NivelPacote | null;
  decidida_em: string | null;
}

export const ROTULO_ESTADO_PUBLICACAO: Record<EstadoPublicacao, string> = {
  publicada: "Publicada, por decidir",
  aceite: "Aceite pelo cliente",
  recusada: "Recusada pelo cliente",
  expirada: "Expirada",
  revogada: "Acesso revogado",
  encerrada: "Encerrada",
  substituida: "Substituída por outra versão",
};

export const MOTIVO_NAO_PUBLICAR: Record<MotivoNaoPublicar, string> = {
  lead_fechada: "A lead está fechada.",
  sem_r2: "Só se publica depois de registar a apresentação na R2.",
  expirada: "A proposta expirou: recue a lead e apresente uma nova versão.",
  ja_publicada: "Esta proposta já está publicada no portal.",
  sem_email: "Falta o email do contacto na ficha da lead.",
  sem_telemovel: "Falta um telemóvel válido do contacto na ficha da lead (o cliente aceita com código SMS).",
};
