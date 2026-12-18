// BMG-Services (fase 5): os tipos do JSON das RPC do relatório mensal, do portal do cliente (gestão e cliente) e das fotografias,
// escritos à mão a partir das migrações 20270165000000 (relatório), …010000 (portal) e …020000 (fotos). Datas «YYYY-MM-DD»,
// instantes em ISO. O que o cliente recebe vem já filtrado pelo servidor (sem custos internos, responsáveis, notas nem outras empresas).

import type { PropostaPortalEu } from "./tiposF2d";
/* ------------------------------------------------------------------ relatório mensal ------------------------------------------------------------------ */

export type EstadoRelatorio = "sem_rascunho" | "rascunho" | "enviado";
export type TipoItemRelatorio = "destaque" | "risco" | "decisao" | "proximo";

export const ROTULO_ESTADO_RELATORIO: Record<EstadoRelatorio, string> = { sem_rascunho: "Por preparar", rascunho: "Rascunho", enviado: "Enviado" };
export const ROTULO_TIPO_ITEM: Record<TipoItemRelatorio, string> = { destaque: "Destaque", risco: "Risco", decisao: "Decisão pendente", proximo: "Próximo mês" };

export interface KpiRelatorio {
  chave: string;
  titulo: string;
  unidade: string;
  alvo: string;
  valor: number | null;
  cumprido: boolean | null;
  nota?: string | null;
}

export interface LinhaDocumento {
  id?: string;
  texto?: string;
  titulo?: string;
  detalhe?: string | null;
  data?: string | null;
  valor?: number | null;
  origem: "auto" | "manual";
  ref?: string;
}

export interface DocumentoRelatorio {
  marca: string;
  mes: string;
  referencia?: string;
  edificio: { id: string; nome: string; morada: string | null; cliente: string | null; maquete: Record<string, unknown> | null };
  gestor: { nome: string | null; telefone: string | null };
  resumo_auto: string;
  numeros: {
    resolvidas: number; em_tratamento: number; prioridades: number; prioridades_concluidas: number; decisoes: number; material_linhas: number;
    tem_concierge: boolean; encomendas: number | null; visitas: number | null;
  };
  kpis: KpiRelatorio[];
  espacos: { id: string; nome: string; estado: "conforme" | "acompanhamento" | "atencao" }[];
  ocorrencias: { id: string; numero: string | null; titulo: string; servico: string; espaco: string | null; criada_em: string; resolvida_em: string | null; estado: string }[];
  riscos: LinhaDocumento[];
  decisoes: LinhaDocumento[];
  proximo_mes: LinhaDocumento[];
  resumo_gestor: string | null;
  destaques: LinhaDocumento[];
  /** Só no documento congelado (envio). */
  versao?: number;
  enviado_em?: string;
  retificacao?: string | null;
}

export interface ItemRelatorio { id: string; tipo: TipoItemRelatorio; texto: string; detalhe: string | null; ordem: number }

export interface EnvioRelatorio {
  versao: number;
  enviado_em: string;
  enviado_por_nome: string | null;
  motivo_retificacao: string | null;
  substituido_em: string | null;
}

export interface LeituraRelatorio {
  relatorio_id: string | null;
  edificio_id: string;
  edificio_nome: string;
  mes: string;
  estado: EstadoRelatorio;
  ao_vivo: boolean;
  versao: number;
  resumo: string | null;
  satisfacao: number | null;
  reaberto_motivo: string | null;
  enviado_em: string | null;
  enviado_por_nome: string | null;
  cliente_ve_versao: number | null;
  itens: ItemRelatorio[];
  documento: DocumentoRelatorio | null;
  envios: EnvioRelatorio[];
  permissoes: { editar: boolean; enviar: boolean; reabrir: boolean };
}

export interface RelatorioCarteira {
  edificio_id: string;
  nome: string;
  relatorio_id: string | null;
  estado: EstadoRelatorio;
  versao: number | null;
  enviado_em: string | null;
  gestor_nome: string | null;
}

export interface LeituraRelatorios { mes: string; edificios: RelatorioCarteira[]; pode_publicar: boolean }

/* ------------------------------------------------------------------ portal: gestão ------------------------------------------------------------------ */

export type EstadoAcessoPortal = "convidado" | "ativo" | "suspenso" | "revogado";
export type EstadoPedidoPortal = "pendente" | "convertido" | "respondido" | "recusado";
export type ServicoPortal = "fm" | "manutencao" | "limpeza" | "concierge";

export const ROTULO_ESTADO_ACESSO: Record<EstadoAcessoPortal, string> = { convidado: "Convidado", ativo: "Ativo", suspenso: "Suspenso", revogado: "Revogado" };
export const ROTULO_ESTADO_PEDIDO: Record<EstadoPedidoPortal, string> = { pendente: "Pendente", convertido: "Convertido em ocorrência", respondido: "Respondido", recusado: "Recusado" };
export const ROTULO_SERVICO_PORTAL: Record<ServicoPortal, string> = { fm: "Facility Management", manutencao: "Manutenção", limpeza: "Limpeza", concierge: "Concierge" };

export interface AcessoPortal {
  id: string;
  nome: string;
  email: string;
  telefone: string | null;
  entidade: string | null;
  cargo: string | null;
  pode_aprovar: boolean;
  estado: EstadoAcessoPortal;
  tem_conta: boolean;
  convidado_em: string | null;
  conta_ligada_em: string | null;
  ultimo_acesso_em: string | null;
  privacidade_em: string | null;
  revogado_em: string | null;
  revogado_motivo: string | null;
  demo: boolean;
  edificios: { edificio_id: string; nome: string; desde: string; ate: string | null }[];
  pedidos_pendentes: number;
}

export interface PedidoPortalGestao {
  id: string;
  edificio_id: string;
  edificio_nome: string;
  autor_nome: string | null;
  tipo: "avaria" | "pedido";
  titulo: string;
  descricao: string | null;
  espaco_nome: string | null;
  servico: ServicoPortal | null;
  urgente: boolean;
  estado: EstadoPedidoPortal;
  resposta: string | null;
  criado_em: string;
  tratado_em: string | null;
  tratado_por_nome: string | null;
  ocorrencia_id: string | null;
  ocorrencia_numero: string | null;
}

export interface PortalPorAtribuir {
  ocorrencia_id: string;
  numero: string | null;
  titulo: string;
  edificio_id: string;
  edificio_nome: string;
  empresa: string | null;
  criada_em: string;
  gestor_nome: string | null;
}

export interface LeituraPortalAcessos {
  utilizadores: AcessoPortal[];
  pedidos: PedidoPortalGestao[];
  por_atribuir: PortalPorAtribuir[];
  permissoes: { gerir: boolean };
}

export interface DadosAcessoPortal {
  id?: string;
  organization_id?: string;
  nome: string;
  email: string;
  telefone: string | null;
  entidade: string | null;
  cargo: string | null;
  pode_aprovar: boolean;
  edificios: string[];
}

/** Resposta da ação «convidar» da Edge Function bmg-portal. */
export interface RespostaConvite {
  success?: boolean;
  conta_nova?: boolean;
  email?: string;
  login_url?: string;
  smtp_status?: "sent" | "not_found" | "send_failed";
  smtp_warning?: boolean;
  message?: string;
  temp_password?: string;
  credentials_for_manual_delivery?: boolean;
}

/* ------------------------------------------------------------------ portal: cliente ------------------------------------------------------------------ */

export interface PortalEu {
  acesso: boolean;
  /** F2d: «sem_proposta» = acesso só de prospect sem nenhuma proposta visível. */
  estado?: EstadoAcessoPortal | "sem_proposta" | null;
  marca?: string;
  utilizador?: {
    id: string; nome: string; email: string; telefone: string | null; entidade: string | null; cargo: string | null;
    pode_aprovar: boolean; privacidade_em: string | null;
  };
  edificios?: { id: string; nome: string; morada: string | null }[];
  /** F2d: cliente de edifício, prospect (só propostas) ou os dois. */
  tipo?: "cliente" | "prospect" | "cliente_e_prospect";
  propostas?: PropostaPortalEu[];
}

export type EstadoEstimativaPortal = "enviada" | "aprovada" | "recusada";

export interface EstimativaPortal {
  id: string;
  versao: number;
  valor: number;
  descricao: string | null;
  estado: EstadoEstimativaPortal;
  enviada_em: string | null;
  decidida_em: string | null;
  pode_decidir: boolean;
}

export interface OcorrenciaPortal {
  id: string;
  numero: string | null;
  titulo: string;
  servico: string;
  espaco: string | null;
  criada_em: string;
  resolvida_em: string | null;
  origem_portal: boolean;
  /** 18/12: «em_verificacao» = resolvida pelo técnico, ainda por validar pela equipa (o cliente vê «Em verificação»). */
  estado: "aberta" | "em_curso" | "em_verificacao" | "resolvida";
  estado_cliente: string;
  resposta_ate: string | null;
  estimativa: EstimativaPortal | null;
}

export interface PedidoPortalCliente {
  id: string;
  tipo: "avaria" | "pedido";
  titulo: string;
  estado: EstadoPedidoPortal;
  urgente: boolean;
  criado_em: string;
  resposta: string | null;
  tratado_em: string | null;
  ocorrencia_numero: string | null;
}

export interface ContratoPortal {
  id: string;
  numero: string | null;
  servico: string;
  servico_nome: string | null;
  valor_mensal: number | null;
  periodicidade: string | null;
  inicio: string | null;
  renovacao: string | null;
  renovacao_automatica: boolean | null;
  duracao_meses: number | null;
  sla_urgente_h: number | null;
  sla_normal_h: number | null;
  estado: string;
  fim_em: string | null;
}

export interface FaturaPortal {
  id: string;
  numero: string;
  servico: string;
  data_emissao: string;
  data_vencimento: string | null;
  valor: number;
  referente: string | null;
  extras: number;
  em_divida: number;
  estado: string;
}

export interface LeituraPortal {
  modo: "cliente" | "gestao";
  pre_visualizacao: boolean;
  marca: string;
  edificio: { id: string; nome: string; morada: string | null; cliente: string | null; maquete: Record<string, unknown> | null };
  gestor: { nome: string; telefone: string | null };
  espacos: { id: string; nome: string }[];
  servicos: ServicoPortal[];
  ocorrencias: OcorrenciaPortal[];
  em_tratamento: number;
  pedidos: PedidoPortalCliente[];
  contratos: ContratoPortal[];
  faturas: FaturaPortal[];
  relatorios: { mes: string; versao: number; enviado_em: string; retificado: boolean }[];
  permissoes: { pedir: boolean; aprovar_estimativas: boolean };
}

export interface DadosPedidoPortal {
  tipo: "avaria" | "pedido";
  titulo: string;
  descricao: string | null;
  espaco_id: string | null;
  urgente: boolean;
  servico: ServicoPortal | null;
}

export interface RespostaPedidoPortal { pedido_id: string; estado: EstadoPedidoPortal; ocorrencia_id: string | null; ocorrencia_numero: string | null }

export interface RelatorioPortal {
  modo: "cliente" | "gestao";
  mes: string;
  versao: number;
  enviado_em: string;
  retificacao: string | null;
  documento: DocumentoRelatorio;
}

/* ------------------------------------------------------------------ fotografias ------------------------------------------------------------------ */

export type FaceFachada = "frente" | "traseira" | "esq" | "dir";
export const FACES: readonly { v: FaceFachada; l: string }[] = [
  { v: "frente", l: "Frente" }, { v: "traseira", l: "Traseira" }, { v: "esq", l: "Lateral esquerda" }, { v: "dir", l: "Lateral direita" },
];

export interface CorteFachada { t: number; b: number; l: number; r: number }

export interface FotoParagem { id: string; caminho: string | null; bytes: number | null; legenda: string | null; tirada_em: string | null }

export interface Paragem {
  id: string;
  nome: string;
  ordem: number;
  espaco_id: string | null;
  espaco_nome: string | null;
  foto: FotoParagem | null;
  pontos: { tipo: "ocorrencia" | "equipamento"; id: string; texto: string }[];
}

export interface FotoNormal {
  id: string;
  caminho: string | null;
  bytes: number | null;
  legenda: string | null;
  tirada_em: string | null;
  espaco_id: string | null;
  marcador: boolean;
  criada_em: string;
  criada_por_nome: string | null;
}

export interface LeituraFotos {
  edificio_id: string;
  bucket: string;
  prefixo: string;
  paragens: Paragem[];
  fotos: FotoNormal[];
  fachadas: Partial<Record<FaceFachada, { foto_id: string; caminho: string | null; corte: CorteFachada }>>;
  fotos_360_sem_paragem: { id: string; caminho: string | null; legenda: string | null }[];
  permissoes: { editar: boolean };
}
