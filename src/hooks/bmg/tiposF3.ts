// BMG-Services (fase 3): os tipos do JSON das RPC de contratos e faturação, escritos à mão a partir das migrações
// 20270162000000_bmg_contratos.sql (bmg_contrato_json, bmg_ler_contratos, bmg_ler_contrato, bmg_ler_prazos_contratos) e
// 20270162010000_bmg_faturacao.sql (bmg_ler_faturacao, bmg_fatura_json, bmg_ler_faturas, bmg_ler_fatura). Datas «YYYY-MM-DD»,
// instantes em ISO; números em euros sem IVA, salvo `valor_total` da fatura (com IVA, como no software certificado).

export type ServicoCodigo = "S1" | "S2" | "S3" | "S4";
export type Periodicidade = "mensal" | "trimestral" | "anual";
export type IndiceAtualizacao = "cct" | "smn" | "ipc_ine";
export type ConsumiveisModo = "incluido" | "extra";
/** Estado gravado. «em_renovacao» não se grava: é um ativo a 60 dias ou menos da renovação (estado_vista). */
export type EstadoContrato = "proposta" | "ativo" | "denunciado" | "terminado";
export type EstadoContratoVista = EstadoContrato | "em_renovacao";
export type FiltroEstadoContrato = "vigentes" | EstadoContratoVista | "todos";
export type TipoEventoContrato =
  | "criado" | "editado" | "ativado" | "renovado" | "renovacao_automatica" | "denunciado" | "denuncia_retirada" | "terminado"
  | "atualizado" | "atualizacao_anulada";

export interface UltimaAtualizacao {
  data_efeito: string;
  indice: IndiceAtualizacao;
  pct: number;
  valor_anterior: number;
  valor_novo: number;
}

/** bmg_contrato_json. */
export interface Contrato {
  id: string;
  numero: string;
  edificio_id: string;
  edificio_nome: string | null;
  organization_id: string;
  empresa: string | null;
  servico_codigo: ServicoCodigo;
  servico_nome: string;
  service_id: string | null;
  valor_mensal_inicial: number;
  /** Valor em vigor hoje (inicial + atualizações não anuladas). */
  valor_mensal: number;
  periodicidade: Periodicidade;
  inicio: string;
  duracao_meses: number;
  renovacao: string;
  dias_para_renovacao: number;
  renovacao_automatica: boolean;
  aviso_denuncia_dias: number;
  denuncia_ate: string | null;
  dias_para_denuncia: number | null;
  sla_urgente_h: number | null;
  sla_normal_h: number | null;
  consumiveis_modo: ConsumiveisModo;
  atualizacao_indice: IndiceAtualizacao;
  atualizacao_pct_prevista: number | null;
  estado: EstadoContrato;
  estado_vista: EstadoContratoVista;
  ativado_em: string | null;
  denunciado_em: string | null;
  denuncia_por: "cliente" | "bmg" | null;
  denuncia_motivo: string | null;
  fim_em: string | null;
  terminado_motivo: string | null;
  origem: "manual" | "lead_ganha";
  oportunidade_id: string | null;
  notas: string | null;
  ultima_atualizacao: UltimaAtualizacao | null;
  /** bmg.contratos.editar na dona do edifício e o contrato não está terminado. */
  pode_editar: boolean;
}

export interface KpisContratos {
  ativos: number;
  valor_mensal: number;
  valor_anual: number;
  renovacoes_60d: number;
  denuncias_15d: number;
  denunciados?: number;
  propostas: number;
}

/** Linha de «Renovações a tratar» (ativos a ≤ 60 dias da renovação). */
export interface RenovacaoATratar {
  id: string;
  edificio_nome: string | null;
  empresa: string | null;
  servico_nome: string;
  renovacao: string;
  dias: number;
  denuncia_ate: string | null;
  valor_mensal: number;
  valor_atualizado: number;
  atualizacao_pct_prevista: number | null;
}

/** bmg_ler_contratos. */
export interface PaginaContratos {
  total: number;
  limite: number;
  offset: number;
  pode_criar: boolean;
  kpis: KpisContratos;
  renovacoes: RenovacaoATratar[];
  itens: Contrato[];
}

export interface AtualizacaoContrato {
  id: string;
  data_efeito: string;
  indice: IndiceAtualizacao;
  pct: number;
  valor_anterior: number;
  valor_novo: number;
  comunicada_em: string;
  comunicada_ref: string | null;
  nota: string | null;
  anulada_em: string | null;
  anulada_motivo: string | null;
  por_nome: string | null;
}

export interface EventoContrato {
  tipo: TipoEventoContrato;
  em: string;
  texto: string | null;
  dados: Record<string, unknown> | null;
  por_nome: string | null;
}

export type EstadoAvenca = "por_faturar" | "faturada" | "anulada";

export interface AvencaContrato {
  id: string;
  mes: string;
  meses: number;
  valor: number;
  estado: EstadoAvenca;
  fatura_id: string | null;
  fatura_numero: string | null;
}

/** bmg_ler_contrato. */
export interface DetalheContrato extends Contrato {
  atualizacoes: AtualizacaoContrato[];
  eventos: EventoContrato[];
  avencas: AvencaContrato[];
}

/** bmg_ler_prazos_contratos: só prazos, SEM valores (o gestor FM vê assim os contratos das outras empresas). */
export interface PrazoContrato {
  id: string;
  numero: string;
  edificio_id: string;
  edificio_nome: string | null;
  gestor_pessoa_id: string | null;
  organization_id: string;
  empresa: string | null;
  servico_codigo: ServicoCodigo;
  servico_nome: string;
  estado: EstadoContrato;
  estado_vista: EstadoContratoVista;
  renovacao: string;
  dias_para_renovacao: number;
  renovacao_automatica: boolean;
  denuncia_ate: string | null;
  dias_para_denuncia: number | null;
  fim_em: string | null;
}

/* ------------------------------------------------------------------ faturação ------------------------------------------------------------------ */

/** Avença do mês (bmg_ler_faturacao.avencas). */
export interface AvencaMes {
  id: string;
  contrato_id: string;
  contrato_numero: string;
  edificio_id: string;
  edificio_nome: string | null;
  organization_id: string;
  empresa: string | null;
  servico_codigo: ServicoCodigo;
  servico_nome: string;
  periodicidade: Periodicidade;
  meses: number;
  valor: number;
  limite_faturacao: string | null;
  estado: EstadoAvenca;
  fatura_id: string | null;
  fatura_numero: string | null;
  fatura_data: string | null;
  anulada_motivo: string | null;
  pode_editar: boolean;
}

/** Extra fora de contrato (bmg_ler_faturacao.extras): por faturar (todos) e faturados nos últimos 90 dias. */
export interface ExtraFaturacao {
  ocorrencia_id: string;
  numero: string | null;
  titulo: string;
  edificio_id: string;
  edificio_nome: string | null;
  organization_id: string;
  empresa: string | null;
  estado: "aberta" | "em_curso" | "resolvida";
  /** Orçamento extra da ocorrência (sem IVA). */
  orcamento: number;
  faturado_valor: number | null;
  faturado_em: string | null;
  /** NULL = por faturar (o mesmo critério do KPI «Extras por faturar»). */
  fatura_id: string | null;
  fatura_numero: string | null;
  pode_editar: boolean;
}

export type EstadoCobrancaCondominio = "em_atraso" | "por_vencer" | "pago";

export interface CobrancaCondominio {
  edificio_id: string;
  edificio_nome: string | null;
  faturado: number;
  cobrado: number;
  em_atraso: number;
  estado: EstadoCobrancaCondominio;
}

export interface KpisFaturacao {
  a_faturar: number;
  avencas_por_faturar: number;
  avencas_por_gerar: number;
  extras_por_faturar: number;
  extras_por_faturar_valor: number;
  em_atraso: number;
}

/** bmg_ler_faturacao. */
export interface PaginaFaturacao {
  mes: string;
  limite_faturacao: string | null;
  pode_editar: boolean;
  kpis: KpisFaturacao;
  avencas: AvencaMes[];
  extras: ExtraFaturacao[];
  cobranca: CobrancaCondominio[];
}

export type EstadoCobranca = "por_vencer" | "parcial" | "em_atraso" | "pago" | "anulada";
export type TipoFatura = "avenca" | "extra" | "misto";

/** bmg_fatura_json. */
export interface Fatura {
  id: string;
  numero: string;
  organization_id: string;
  empresa: string | null;
  edificio_id: string;
  edificio_nome: string | null;
  data_emissao: string;
  data_vencimento: string;
  valor_sem_iva: number;
  valor_total: number;
  cobrado: number;
  em_divida: number;
  estado: "registada" | "anulada";
  estado_cobranca: EstadoCobranca;
  tipo: TipoFatura;
  meses: string[] | null;
  anulada_em: string | null;
  anulada_motivo: string | null;
  notas: string | null;
  created_by_nome: string | null;
  pode_editar: boolean;
}

export interface PaginaFaturas {
  total: number;
  limite?: number;
  offset?: number;
  itens: Fatura[];
}

export type MeioPagamento = "transferencia" | "multibanco" | "debito_direto" | "numerario" | "cheque" | "outro";

export interface CobrancaFatura {
  id: string;
  data: string;
  valor: number;
  meio: MeioPagamento;
  referencia: string | null;
  notas: string | null;
  anulada_em: string | null;
  anulada_motivo: string | null;
  por_nome: string | null;
}

/** bmg_ler_fatura. */
export interface DetalheFatura extends Fatura {
  avencas: { id: string; mes: string; meses: number; valor: number; contrato_id: string; contrato_numero: string; servico_nome: string }[];
  extras: { id: string; ocorrencia_id: string; numero: string | null; titulo: string; valor: number; estado: "faturado" | "anulado" }[];
  cobrancas: CobrancaFatura[];
}
