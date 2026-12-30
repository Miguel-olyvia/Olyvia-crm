// BMLar Beta (18/12/2026): a operação da especificação «Grupo BMG 4 empresas» (v1.6), secções 7 a 11.
// Contratos › Rotinas › Tarefas, Pedidos do cliente, Atribuir técnico, Pulse (check-in e check-out) e o levantamento para o 3D.
// Tabelas bmg_beta_* da migração 20270168000000_bmg_beta_operacao.sql. ESTE FICHEIRO É O CONTRATO DE DADOS: a base e os ecrãs seguem-no.
import type { Servico } from "./tipos";

// ---------------------------------------------------------------------------------------------------------------- contratos (secção 8)
export type EstadoContrato = "rascunho" | "por_assinar" | "assinado" | "ativo" | "suspenso" | "terminado";
export const ESTADOS_CONTRATO: readonly { id: EstadoContrato; nome: string }[] = [
  { id: "rascunho", nome: "Rascunho" },
  { id: "por_assinar", nome: "Por assinar" },
  { id: "assinado", nome: "Assinado" },
  { id: "ativo", nome: "Ativo" },
  { id: "suspenso", nome: "Suspenso" },
  { id: "terminado", nome: "Terminado" },
];
/** Vêm da resposta do cliente à proposta (percurso): à mão só se pode terminar. */
export const contratoNoPercurso = (e: EstadoContrato): boolean => e === "por_assinar" || e === "assinado";
/** Sugestões; a periodicidade de pagamento é texto livre (a especificação pede «qualquer periodicidade»). */
export const PERIODICIDADES_PAGAMENTO = ["Mensal", "Trimestral", "Semestral", "Anual"] as const;

export interface Contrato {
  id: string;
  organization_id: string; // a BMG Services (a mãe)
  cliente_id: string;
  negocio_id: string | null;
  titulo: string;
  estado: EstadoContrato;
  data_inicio: string; // date
  data_fim: string | null;
  tem_avenca: boolean;
  valor_avenca: number | null;
  periodicidade_pagamento: string | null;
  notas: string | null;
  created_at: string;
  /** O que o cliente aceitou (só nos contratos que nasceram de uma proposta). */
  conteudo?: { linhas?: unknown } | null;
  // Começou sem assinatura, porque já estava combinado (migração 20270191000000: faltam enquanto o SQL não correr).
  combinado_em?: string | null;
  combinado_nome?: string | null;
}

// ---------------------------------------------------------------------------------------------------------------- rotinas (secção 8)
export type Frequencia = "diaria" | "semanal" | "quinzenal" | "mensal" | "trimestral" | "semestral" | "anual";
export const FREQUENCIAS: readonly { id: Frequencia; nome: string }[] = [
  { id: "diaria", nome: "Todos os dias úteis" },
  { id: "semanal", nome: "Todas as semanas" },
  { id: "quinzenal", nome: "De 15 em 15 dias" },
  { id: "mensal", nome: "Todos os meses" },
  { id: "trimestral", nome: "De 3 em 3 meses" },
  { id: "semestral", nome: "De 6 em 6 meses" },
  { id: "anual", nome: "Todos os anos" },
];
/** 1 = segunda … 7 = domingo (ISO). */
export const DIAS_SEMANA: readonly { id: number; curto: string; nome: string }[] = [
  { id: 1, curto: "Seg", nome: "Segunda" },
  { id: 2, curto: "Ter", nome: "Terça" },
  { id: 3, curto: "Qua", nome: "Quarta" },
  { id: 4, curto: "Qui", nome: "Quinta" },
  { id: 5, curto: "Sex", nome: "Sexta" },
  { id: 6, curto: "Sáb", nome: "Sábado" },
  { id: 7, curto: "Dom", nome: "Domingo" },
];

export interface Rotina {
  id: string;
  organization_id: string;
  contrato_id: string;
  edificio_id: string;
  ativo_id: string | null; // o equipamento, espaço ou posto
  servico: Servico;
  nome: string;
  descricao: string | null;
  frequencia: Frequencia;
  /** Só para «diaria» (por omissão 1 a 5) e «semanal»/«quinzenal» (os dias em que se faz). 1 = segunda … 7 = domingo. */
  dias_semana: number[];
  hora_inicio: string; // "HH:MM:SS"
  duracao_min: number;
  especialidade: string | null; // o nome do ofício (ops_skill.nome), por exemplo «Manutenção AVAC»
  empresa_responsavel_id: string | null; // a subempresa do serviço
  /** O técnico fixo: as tarefas novas nascem na agenda dele. Não vêm numa base sem a migração 20270169850000. */
  tecnico_pessoa_id?: string | null;
  tecnico_nome?: string | null;
  /** Marca-se trabalho nos feriados, e quantos minutos pára para almoço. Não vêm numa base sem a migração 20270191100000. */
  feriados?: boolean;
  pausa_min?: number;
  /** A versão dos passos em vigor (bmg_beta_passos). Não vem numa base sem a migração 20270192100000. */
  passos_id?: string | null;
  data_inicio: string; // date: a primeira ocorrência conta a partir daqui
  data_fim: string | null;
  ativa: boolean;
  created_at: string;
}

// ---------------------------------------------------------------------------------------------------------------- pedidos (secção 9)
export type TipoPedido = "rotina_nova" | "servico_pontual" | "avaria";
export const TIPOS_PEDIDO: readonly { id: TipoPedido; nome: string }[] = [
  { id: "rotina_nova", nome: "Rotina nova" },
  { id: "servico_pontual", nome: "Serviço de uma só vez" },
  { id: "avaria", nome: "Avaria ou problema" },
];
/** Secção 9.3. */
export type EstadoPedido = "recebido" | "em_analise" | "incluido" | "a_orcamentar" | "proposta_enviada" | "aceite" | "recusado" | "tarefa_criada";
export const ESTADOS_PEDIDO: readonly { id: EstadoPedido; nome: string; fechado: boolean }[] = [
  { id: "recebido", nome: "Recebido", fechado: false },
  { id: "em_analise", nome: "Em análise", fechado: false },
  { id: "incluido", nome: "Incluído no contrato", fechado: false },
  { id: "a_orcamentar", nome: "A orçamentar", fechado: false },
  { id: "proposta_enviada", nome: "Proposta enviada", fechado: false },
  { id: "aceite", nome: "Aceite", fechado: false },
  { id: "recusado", nome: "Recusado", fechado: true },
  { id: "tarefa_criada", nome: "Tarefa criada", fechado: true },
];
/** As passagens permitidas (a base valida as mesmas num gatilho: BMS106). */
export const PASSAGENS_PEDIDO: Record<EstadoPedido, readonly EstadoPedido[]> = {
  recebido: ["em_analise", "recusado"],
  em_analise: ["incluido", "a_orcamentar", "recusado"],
  incluido: ["tarefa_criada"],
  a_orcamentar: ["proposta_enviada", "recusado"],
  proposta_enviada: ["aceite", "recusado"],
  aceite: ["tarefa_criada"],
  recusado: [],
  tarefa_criada: [],
};

export interface Pedido {
  id: string;
  organization_id: string;
  cliente_id: string;
  edificio_id: string | null;
  ativo_id: string | null;
  tipo: TipoPedido;
  servico: Servico | null;
  titulo: string;
  descricao: string | null;
  origem: "portal" | "interno";
  estado: EstadoPedido;
  valor_proposto: number | null; // só a BMG Services vê; o cliente nunca vê preços fora da proposta
  /** Depois de aceite: entra na avença (recorrente) ou fatura-se (uma só vez). */
  destino: "avenca" | "fatura" | null;
  motivo_recusa: string | null;
  fotos: string[]; // caminhos no bucket bmg-beta
  tarefa_id: string | null;
  /** O pedido foi criado pela equipa na pré-visualização do portal, não pelo cliente (só com origem «portal»). */
  pre_visualizacao: boolean;
  /** A proposta foi aceite ou recusada pela equipa na pré-visualização do portal, não pelo cliente. */
  resposta_pre_visualizacao: boolean;
  /** Quem respondeu à proposta e quando: posto pela base (gatilho), não pelo ecrã. */
  respondido_por: string | null;
  respondido_em: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------------------------------------------- tarefas (secções 10 e 11)
/** «ordem»: dada diretamente por um supervisor (migração 20270169600000). */
export type OrigemTarefa = "rotina" | "pedido" | "avaria" | "ordem";
/** Secção 10.2. */
export type EstadoTarefa = "por_atribuir" | "atribuida" | "em_curso" | "concluida" | "cancelada";
export const ESTADOS_TAREFA: readonly { id: EstadoTarefa; nome: string }[] = [
  { id: "por_atribuir", nome: "Por atribuir" },
  { id: "atribuida", nome: "Atribuída" },
  { id: "em_curso", nome: "Em curso" },
  { id: "concluida", nome: "Concluída" },
  { id: "cancelada", nome: "Cancelada" },
];
export const NOME_ESTADO_TAREFA: Record<EstadoTarefa, string> = Object.fromEntries(ESTADOS_TAREFA.map((e) => [e.id, e.nome])) as Record<EstadoTarefa, string>;

export interface Tarefa {
  id: string;
  organization_id: string; // a BMG Services (a mãe): só ela atribui
  cliente_id: string;
  edificio_id: string;
  ativo_id: string | null;
  origem: OrigemTarefa;
  rotina_id: string | null;
  pedido_id: string | null;
  servico: Servico;
  titulo: string;
  descricao: string | null;
  especialidade: string | null;
  empresa_responsavel_id: string | null; // a subempresa do técnico atribuído (ou a sugerida pelo serviço)
  inicio_previsto: string; // timestamptz
  duracao_min: number;
  estado: EstadoTarefa;
  tecnico_pessoa_id: string | null; // pessoas.id
  tecnico_nome: string | null;
  /** Quem disse que não podia ir, e porquê, enquanto não há outro técnico. Não vêm numa base sem a migração 20270170800000. */
  devolvida_em?: string | null;
  devolvida_por?: string | null;
  devolvida_motivo?: string | null;
  /** Um técnico a mais aponta para a primeira tarefa. O dia de onde saiu, se alguém a mudou. Não vêm numa base sem a migração 20270190000000. */
  reforco_de?: string | null;
  rotina_dia?: string | null;
  atribuida_em: string | null;
  /** Quando o técnico abriu a ordem no Pulse. Não vem numa base sem a migração 20270169600000. */
  recebida_em?: string | null;
  checkin_em: string | null;
  /** A posição do técnico não se guarda: só a distância à morada no momento do check-in (privacidade, secção 11.3). */
  checkin_distancia_m: number | null;
  checkout_em: string | null;
  notas_fecho: string | null;
  fotos_fecho: string[]; // caminhos no bucket bmg-beta
  motivo_cancelamento: string | null;
  created_at: string;
}

/** O que a RPC bmg_beta_tecnicos(p_org) devolve por técnico. Para a mãe: os das subempresas. Para uma subempresa: os seus. */
export interface TecnicoBeta {
  pessoa_id: string;
  nome: string;
  empresa_id: string;
  empresa_nome: string;
  cargo: string | null;
  oficios: string[]; // nomes dos ofícios (especialidades)
  zona: string | null; // pessoas.local_trabalho
  telefone: string | null;
  subcontratado: boolean; // contrato de prestação de serviços
  /** Só vem para a mãe e para a própria empresa; null se não houver retribuição. */
  custo_hora: number | null;
  /** A conta ligada (pessoas_contas) é a de quem chama a RPC: é «o meu» técnico. */
  sou_eu: boolean;
}

// ---------------------------------------------------------------------------------------------------------------- levantamento e 3D (secção 7)
export type TipoLevantamento = "video" | "foto" | "modelo";
export interface Levantamento {
  id: string;
  organization_id: string;
  edificio_id: string;
  tipo: TipoLevantamento; // «modelo» = o 3D gerado do vídeo (.glb), entregue pelo Rúben e pelo Claude
  caminho: string; // no bucket bmg-beta
  nome_ficheiro: string;
  tamanho_bytes: number | null;
  notas: string | null;
  created_at: string;
}

/** O bucket privado dos ficheiros do Beta. Caminhos: `{organization_id}/edificios/{edificio_id}/levantamento/{uuid}-{nome}`,
 *  `{organization_id}/tarefas/{tarefa_id}/{uuid}.jpg` e `{organization_id}/pedidos/{pedido_id}/{uuid}.jpg`. */
/** As imagens que o possível cliente manda pelo portal (migração 20270169700000). */
export const BUCKET_ENVIOS = "bmg-beta-envios";
export const BUCKET_BETA = "bmg-beta";
/** As fotos dos técnicos de fora, que não têm conta (migração 20270170800000). Os caminhos começam por «externas/». */
export const BUCKET_FOTOS = "bmg-beta-fotos";

/** A distância máxima, em metros, entre o técnico e a morada para o check-in (secção 11.3). */
export const RAIO_CHECKIN_M = 50;

/** Distância em metros entre dois pontos (haversine). A base faz a mesma conta em bmg_beta_tarefa_checkin. */
export function distanciaMetros(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(a))));
}
