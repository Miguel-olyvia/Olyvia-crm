// BMG-Services (fase 1): os tipos do JSON das RPC bmg_* (supabase/rascunhos/CONTRATO-fase1.md) e os rótulos dos valores fechados.
import type { EstadoValidacao, UltimoRegisto } from "./tiposValidacao";

export type Nivel = "Standard" | "Premium" | "Luxury";
export type EstadoEdificio = "ativo" | "em_arranque" | "terminado";
export type PapelEmpresa = "gestor" | "manutencao" | "limpeza" | "concierge";
export type Servico = "limpeza" | "manutencao" | "concierge";
export type TipoEspaco = "cave" | "rc" | "piso" | "cobertura" | "maquinas" | "elevador" | "outro";
export type TipoEquipamento = "elevador" | "bomba_agua" | "portao_garagem" | "quadro_eletrico" | "avac" | "extintores" | "grupo_gerador" | "videoporteiro" | "outro";
export type EstadoEquipamento = "operacional" | "revisao_agendada" | "avariado" | "fora_servico";
export type TipoOcorrencia = "preventiva" | "corretiva" | "pedido";
export type Prioridade = "alta" | "media" | "baixa";
export type EstadoOcorrencia = "aberta" | "em_curso" | "resolvida";
export type OrigemOcorrencia = "equipa" | "concierge" | "portal" | "telefone";
export type EstadoEstimativa = "rascunho" | "enviada" | "aprovada" | "recusada" | "substituida";
/** Especialidade da ocorrência (CHECK bmg_ocorrencias_categoria_check, 20270166300000). */
export type CategoriaOcorrencia = "canalizacao" | "eletrica" | "elevador" | "avac" | "serralharia" | "limpeza" | "seguranca" | "outro";
/** Acesso ao local (CHECK bmg_ocorrencias_acesso_check, 20270166300000). */
export type AcessoOcorrencia = "chave_portaria" | "marcar_condomino" | "livre";

export interface Maquete {
  pisos: number | null;
  caves: number | null;
  fracoes_por_piso: number | null;
  estilo: string | null;
  cobertura: string | null;
  cor: string | null;
  largura: number | null;
  profundidade: number | null;
  altura_piso: number | null;
  ano: number | null;
  fachadas: Record<string, unknown> | null;
}

export interface EmpresaLigada {
  org_id: string;
  nome_curto: string;
  papel: PapelEmpresa;
  desde?: string | null;
  ate?: string | null;
  ativa?: boolean;
}

export interface EdificioCarteira {
  id: string;
  nome: string;
  morada: string | null;
  zona: string | null;
  lat: number | null;
  lng: number | null;
  tipo: string | null;
  nivel: Nivel | null;
  modelo: string | null;
  estado: EstadoEdificio | null;
  organization_id: string;
  foto_url: string | null;
  empresas: EmpresaLigada[];
  servicos: Servico[];
  ocorrencias_abertas: { total: number; urgente: number; alta: number };
  maquete: Maquete | null;
}

export interface Espaco {
  id: string;
  nome: string;
  tipo: TipoEspaco;
  nivel: number | null;
  notas: string | null;
}

export interface Equipamento {
  id: string;
  organization_id: string;
  empresa: string | null;
  espaco_id: string | null;
  espaco_nome: string | null;
  nome: string;
  tipo: TipoEquipamento | null;
  marca: string | null;
  ultima_revisao: string | null;
  proxima_revisao: string | null;
  /** 23/12: a duração prevista (minutos) e a hora marcada 'HH:MM'. null = por preencher. */
  duracao_min?: number | null;
  hora_prevista?: string | null;
  estado: EstadoEquipamento | null;
  tecnico_pessoa_id: string | null;
  tecnico_nome: string | null;
  visitas_ano: number | null;
  subcontratado: boolean | null;
  custo_visita: number | null;
  notas: string | null;
  pode_editar: boolean;
  /** 18/12 (validação): a última revisão feita (opcional). */
  ultimo_registo?: UltimoRegisto | null;
}

export interface Inspecao {
  id: string;
  organization_id: string;
  empresa: string | null;
  tipo: string;
  equipamento_id: string | null;
  equipamento_nome: string | null;
  entidade_inspetora: string | null;
  ultima: string | null;
  validade: string | null;
  /** 23/12: a duração prevista (minutos) e a hora marcada 'HH:MM'. null = por preencher. */
  duracao_min?: number | null;
  hora_prevista?: string | null;
  tecnico_pessoa_id: string | null;
  tecnico_nome: string | null;
  notas: string | null;
  pode_editar: boolean;
  /** 18/12 (validação): a última inspeção feita (opcional). */
  ultimo_registo?: UltimoRegisto | null;
}

export interface EstimativaResumo {
  id: string;
  versao: number;
  valor: number;
  estado: EstadoEstimativa;
  enviada_em: string | null;
  decidida_em: string | null;
}

export interface OcorrenciaResumo {
  id: string;
  numero: string | null;
  edificio_id: string;
  edificio_nome: string | null;
  organization_id: string;
  empresa: string | null;
  espaco_id: string | null;
  espaco_nome: string | null;
  equipamento_id: string | null;
  equipamento_nome: string | null;
  titulo: string;
  descricao: string | null;
  /** 23/12: o dia marcado para a tratar, a hora 'HH:MM' e a duração prevista (minutos). */
  data_prevista?: string | null;
  hora_prevista?: string | null;
  duracao_min?: number | null;
  tipo: TipoOcorrencia;
  prioridade: Prioridade;
  estado: EstadoOcorrencia;
  origem: OrigemOcorrencia | null;
  responsavel_pessoa_id: string | null;
  responsavel_nome: string | null;
  criada_em: string;
  resolvida_em: string | null;
  sla_horas: number | null;
  sla_limite: string | null;
  fora_contrato: boolean;
  orcamento_extra: number | null;
  estimativa: EstimativaResumo | null;
  material_n: number;
  pode_editar: boolean;
  /** Executar: avançar o estado, registar material e notas (bmg.ocorrencias.executar ou editar). O técnico só tem este. */
  pode_executar: boolean;
  pode_aprovar: boolean;
  // 20270166300000: detalhe da ocorrência
  /** Quem reportou (≤ 120). */
  reportado_por_nome: string | null;
  /** Fração/condómino de quem reportou (≤ 40). */
  reportado_por_fracao: string | null;
  /** Contacto de quem reportou (≤ 120). Vem null também para quem não pode executar/editar na executora (privacidade). */
  reportado_por_contacto: string | null;
  /** Quando foi detetada (ISO): não futura, nunca depois do registo e no máximo 1 ano antes. */
  detetada_em: string | null;
  categoria: CategoriaOcorrencia | null;
  afeta_residentes: boolean;
  risco_seguranca: boolean;
  edificio_parado: boolean;
  acesso: AcessoOcorrencia | null;
  /** Notas de acesso (≤ 500). */
  acesso_notas: string | null;
  fotos_n: number;
  /** 18/12 (validação): resolvida pelo técnico e à espera de validação = «por_validar» (opcional). */
  validacao?: EstadoValidacao | "corrigir" | null;
}

/** Fotografia da ocorrência no bucket privado bmg-fotos (oc/{ocorrencia}/{uuid}.ext): mostra-se com URL assinado. */
export interface FotoOcorrencia {
  id: string;
  caminho: string;
  bytes: number | null;
  mime: "image/jpeg" | "image/png" | "image/webp" | null;
  legenda: string | null;
  criada_em: string;
  criada_por_nome: string | null;
  /** Editar na executora, ou executar e foi o próprio a carregar. */
  pode_apagar: boolean;
}

export interface PermissoesEdificio {
  editar_edificio: boolean;
  gerir_empresas: boolean;
  editar_espacos: boolean;
  criar_ocorrencia: boolean;
  orgs_criar_ocorrencia: string[];
  editar_manutencao: boolean;
  orgs_editar_manutencao: string[];
  /** As empresas ligadas onde o utilizador executa ocorrências (executar ou editar). */
  orgs_executar_ocorrencia?: string[];
  aprovar_estimativa: boolean;
  ver_custos: boolean;
}

export interface DadosEdificio {
  id: string;
  organization_id: string;
  dono_nome_curto: string | null;
  nome: string;
  morada: string | null;
  zona: string | null;
  lat: number | null;
  lng: number | null;
  tipo: string | null;
  nivel: Nivel | null;
  modelo: string | null;
  estado: EstadoEdificio | null;
  concierge: boolean;
  admin_nome: string | null;
  contacto_nome: string | null;
  telefone: string | null;
  gestor_pessoa_id: string | null;
  gestor_nome: string | null;
  notas: string | null;
  foto_url: string | null;
  servicos: Servico[];
  maquete: Maquete | null;
}

export interface FichaEdificio {
  edificio: DadosEdificio;
  empresas: EmpresaLigada[];
  espacos: Espaco[];
  equipamentos: Equipamento[];
  inspecoes: Inspecao[];
  ocorrencias: OcorrenciaResumo[];
  ocorrencias_total: number;
  permissoes: PermissoesEdificio;
}

export interface Estimativa {
  id: string;
  versao: number;
  valor: number;
  descricao: string | null;
  estado: EstadoEstimativa;
  enviada_em: string | null;
  decidida_em: string | null;
  decidida_por_nome: string | null;
  nota_decisao: string | null;
  created_at: string;
}

export interface MaterialAplicado {
  id: string;
  product_id: string;
  produto_nome: string;
  sku: string | null;
  unidade: string | null;
  warehouse_id: string;
  armazem_nome: string | null;
  quantidade: number;
  custo_unit: number | null;
  documento: string | null;
  stock_movement_id: string | null;
  created_at: string;
  por_nome: string | null;
}

export interface EventoOcorrencia {
  id: string;
  tipo: string;
  texto: string | null;
  em: string;
  por_nome: string | null;
}

export interface DetalheOcorrencia {
  ocorrencia: OcorrenciaResumo;
  estimativas: Estimativa[];
  material: MaterialAplicado[];
  eventos: EventoOcorrencia[];
  /** 20270166300000: as fotografias, o bucket e o prefixo onde se carregam («oc/{ocorrencia}/»). */
  fotos?: FotoOcorrencia[];
  fotos_bucket?: string;
  fotos_prefixo?: string;
}

export interface KpisOcorrencias {
  abertas: number;
  sla_ultrapassado: number;
  sla_em_risco: number;
  extras_por_faturar: number;
}

export interface PessoaResumo {
  id: string;
  nome: string;
  cargo: string | null;
}

export interface ArmazemOcorrencia {
  id: string;
  nome: string;
  codigo: string | null;
  tipo: "arrecadacao" | "carrinha" | "armazem";
  do_edificio: boolean;
}

export interface StockArmazem {
  product_id: string;
  nome: string;
  sku: string | null;
  unidade: string | null;
  quantidade: number;
  livre: number;
  inteiro: boolean;
}

// ——— rótulos ———
export const ROTULO_ESTADO_EDIFICIO: Record<EstadoEdificio, string> = { ativo: "Ativo", em_arranque: "Em arranque", terminado: "Terminado" };
export const ROTULO_PAPEL: Record<PapelEmpresa, string> = { gestor: "Gestão", manutencao: "Manutenção", limpeza: "Limpeza", concierge: "Concierge" };
export const ROTULO_SERVICO: Record<Servico, string> = { limpeza: "BMClean", manutencao: "BM24", concierge: "BMConcierge" };
export const ROTULO_TIPO_ESPACO: Record<TipoEspaco, string> = {
  cave: "Cave", rc: "Rés-do-chão", piso: "Piso", cobertura: "Cobertura", maquinas: "Casa das máquinas", elevador: "Caixa do elevador", outro: "Outro",
};
export const ROTULO_TIPO_EQUIPAMENTO: Record<TipoEquipamento, string> = {
  elevador: "Elevador", bomba_agua: "Bomba de água", portao_garagem: "Portão de garagem", quadro_eletrico: "Quadro elétrico", avac: "AVAC",
  extintores: "Extintores", grupo_gerador: "Grupo gerador", videoporteiro: "Videoporteiro", outro: "Outro",
};
export const ROTULO_ESTADO_EQUIPAMENTO: Record<EstadoEquipamento, string> = {
  operacional: "Operacional", revisao_agendada: "Revisão agendada", avariado: "Avariado", fora_servico: "Fora de serviço",
};
export const ROTULO_TIPO_OCORRENCIA: Record<TipoOcorrencia, string> = { preventiva: "Preventiva", corretiva: "Corretiva", pedido: "Pedido" };
export const ROTULO_PRIORIDADE: Record<Prioridade, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };
export const ROTULO_ESTADO_OCORRENCIA: Record<EstadoOcorrencia, string> = { aberta: "Aberta", em_curso: "Em curso", resolvida: "Resolvida" };
export const ROTULO_ORIGEM: Record<OrigemOcorrencia, string> = { equipa: "Equipa", concierge: "Concierge", portal: "Portal", telefone: "Telefone" };
export const ROTULO_ESTADO_ESTIMATIVA: Record<EstadoEstimativa, string> = {
  rascunho: "Rascunho", enviada: "Enviada ao cliente", aprovada: "Aprovada", recusada: "Recusada", substituida: "Substituída",
};
export const ROTULO_CATEGORIA: Record<CategoriaOcorrencia, string> = {
  canalizacao: "Canalização", eletrica: "Elétrica", elevador: "Elevador", avac: "AVAC", serralharia: "Serralharia", limpeza: "Limpeza",
  seguranca: "Segurança", outro: "Outro",
};
export const ROTULO_ACESSO: Record<AcessoOcorrencia, string> = {
  chave_portaria: "Chave na portaria", marcar_condomino: "Marcar com o condómino", livre: "Acesso livre",
};
export const TIPOS_INSPECAO = ["Elevadores (IPO)", "Extintores", "Instalação de gás", "Instalação elétrica", "AVAC / qualidade do ar", "Para-raios", "Rede de incêndio"];

/** Ordem dos espaços (rankEsp do protótipo): máquinas, cobertura, elevador; depois por nível, de cima para baixo. */
export const ordemEspaco = (s: Pick<Espaco, "tipo" | "nivel">): number =>
  ({ maquinas: -1000, cobertura: -999, elevador: -998 } as Record<string, number>)[s.tipo] ?? -(s.nivel ?? 0);
