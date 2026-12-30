// BMLar Beta (16/12/2026): os tipos e os nomes da estrutura da especificação «Grupo BMG 4 empresas» (v1.6), secções 3 e 5.
// Tabelas bmg_beta_* (migrações 20270166100000 e 20270166200000): Cliente › Edifícios e lugares › Ativos, e o Pipeline da venda.

export type FaseNegocio = "lead" | "qualificacao" | "orcamento" | "proposta" | "contrato" | "levantamento" | "em_servico" | "perdido";

/** As fases pela ordem do fluxo (secção 3). «Perdido» fica fora do quadro. */
export const FASES: readonly { id: Exclude<FaseNegocio, "perdido">; nome: string; depoisDoContrato: boolean }[] = [
  { id: "lead", nome: "Lead", depoisDoContrato: false },
  { id: "qualificacao", nome: "Qualificação", depoisDoContrato: false },
  { id: "orcamento", nome: "Orçamento", depoisDoContrato: false },
  { id: "proposta", nome: "Proposta enviada", depoisDoContrato: false },
  { id: "contrato", nome: "Contrato", depoisDoContrato: false },
  { id: "levantamento", nome: "Visita e levantamento", depoisDoContrato: true },
  { id: "em_servico", nome: "Em serviço", depoisDoContrato: true },
];

export const NOME_FASE: Record<FaseNegocio, string> = {
  ...(Object.fromEntries(FASES.map((f) => [f.id, f.nome])) as Record<Exclude<FaseNegocio, "perdido">, string>),
  perdido: "Perdido",
};

export type Servico = "limpeza" | "manutencao" | "concierge";
export const SERVICOS: readonly { id: Servico; nome: string; empresa: string }[] = [
  { id: "limpeza", nome: "Limpeza", empresa: "BMClean" },
  { id: "manutencao", nome: "Manutenção", empresa: "BM24" },
  { id: "concierge", nome: "Front desk", empresa: "BMConcierge" },
];

export type TipoAtivo = "equipamento" | "espaco" | "posto";
export const TIPOS_ATIVO: readonly { id: TipoAtivo; nome: string; servico: Servico }[] = [
  { id: "equipamento", nome: "Equipamento", servico: "manutencao" },
  { id: "espaco", nome: "Espaço", servico: "limpeza" },
  { id: "posto", nome: "Posto", servico: "concierge" },
];
export const NOME_TIPO: Record<TipoAtivo, string> = { equipamento: "Equipamento", espaco: "Espaço", posto: "Posto" };

/** O tipo de negócio (org_perfil) de cada subempresa pelo serviço: a empresa responsável sugerida para cada tipo de ativo. */
export const TIPO_NEGOCIO_DO_SERVICO: Record<Servico, string> = { limpeza: "limpeza", manutencao: "manutencao", concierge: "concierge" };

/** A empresa responsável sugerida para um tipo de ativo: a subempresa do serviço desse tipo (pelo tipo de negócio do org_perfil). */
export function empresaSugerida(tipo: TipoAtivo, empresas: readonly { id: string; tipoNegocio: string | null }[]): string {
  const servico = TIPOS_ATIVO.find((t) => t.id === tipo)?.servico;
  const alvo = servico ? TIPO_NEGOCIO_DO_SERVICO[servico] : null;
  return empresas.find((e) => e.tipoNegocio === alvo)?.id ?? "";
}

export type Criticidade = "alta" | "media" | "baixa";
export const CRITICIDADES: readonly { id: Criticidade; nome: string }[] = [
  { id: "alta", nome: "Alta" },
  { id: "media", nome: "Média" },
  { id: "baixa", nome: "Baixa" },
];

export type EstadoAtivo = "ok" | "avaria" | "reparacao" | "fora_servico";
export const ESTADOS_ATIVO: readonly { id: EstadoAtivo; nome: string }[] = [
  { id: "ok", nome: "Ok" },
  { id: "avaria", nome: "Com avaria" },
  { id: "reparacao", nome: "Em reparação" },
  { id: "fora_servico", nome: "Fora de serviço" },
];
export const NOME_ESTADO: Record<EstadoAtivo, string> = Object.fromEntries(ESTADOS_ATIVO.map((e) => [e.id, e.nome])) as Record<EstadoAtivo, string>;

export const USOS_ESPACO = ["Escritório", "Casa de banho", "Copa", "Corredor", "Escada", "Receção", "Sala de reuniões", "Armazém", "Sala comum", "Ginásio", "Piscina", "Balneário", "Garagem", "Exterior"] as const;
export const TIPOS_CHAO = ["Vinílico", "Mosaico", "Alcatifa", "Madeira", "Betão", "Pedra"] as const;

export interface Cliente {
  id: string;
  organization_id: string;
  nome: string;
  nif: string | null;
  morada_faturacao: string | null;
  contacto_nome: string | null;
  contacto_email: string | null;
  contacto_telefone: string | null;
  tem_avenca: boolean;
  notas: string | null;
  created_at: string;
  /** O número na BMG Services e o tipo (migração 20270171200000). Sem ela, não vêm. */
  codigo?: string | null;
  tipo?: TipoCliente | null;
}
export type TipoCliente = "condominio" | "empresa" | "particular" | "instituicao";
export const NOME_TIPO_CLIENTE: Record<TipoCliente, string> = { condominio: "Condomínio", empresa: "Empresa", particular: "Particular", instituicao: "Instituição" };

export interface Edificio {
  id: string;
  organization_id: string;
  cliente_id: string;
  nome: string;
  sigla: string;
  morada: string | null;
  latitude: number | null;
  longitude: number | null;
  /** 28/12/2026: o lugar conferido só para o mapa «Ao vivo». O check-in não o usa. Falta enquanto o «BMG 26» não correr. */
  mapa_latitude?: number | null;
  mapa_longitude?: number | null;
  mapa_precisao?: "porta" | "rua" | "zona" | null;
  mapa_concelho?: string | null;
  notas: string | null;
  created_at: string;
}

export interface Ativo {
  id: string;
  organization_id: string;
  edificio_id: string;
  codigo: string | null;
  nome: string;
  tipo: TipoAtivo;
  categoria: string | null;
  subcategoria: string | null;
  piso: string | null;
  espaco_id: string | null;
  pos_x: number | null;
  pos_y: number | null;
  pos_z: number | null;
  empresa_responsavel_id: string | null;
  incluido_contrato: boolean;
  criticidade: Criticidade;
  estado: EstadoAtivo;
  tem_qr: boolean;
  marca: string | null;
  modelo: string | null;
  numero_serie: string | null;
  ano_instalacao: number | null;
  fim_garantia: string | null;
  caracteristicas: string | null;
  inspecao_obrigatoria: string | null;
  proxima_inspecao: string | null;
  consumiveis: string | null;
  uso: string | null;
  area_m2: number | null;
  tipo_chao: string | null;
  ocupacao: number | null;
  notas_acesso: string | null;
  tipo_posto: "rececao" | "portaria" | null;
  horario: string | null;
  pessoas_por_turno: number | null;
  tarefas_posto: string | null;
  notas: string | null;
  /** O negócio que vai pôr este equipamento no contrato (migração 20270169500000: falta enquanto o SQL não correr). */
  negocio_id?: string | null;
  /** A empresa de fora que lhe dá assistência (migração 20270192000000: falta enquanto o SQL não correr). */
  fornecedor_id?: string | null;
  /** As fotografias, no bucket bmg-beta. Não vêm numa base sem a migração 20270192100000. */
  fotos?: { caminho: string; legenda?: string }[];
}

export interface Negocio {
  id: string;
  organization_id: string;
  cliente_id: string | null;
  titulo: string;
  contacto_nome: string | null;
  contacto_email: string | null;
  contacto_telefone: string | null;
  servicos: Servico[];
  fase: FaseNegocio;
  valor_mensal: number | null;
  /** O preço de um trabalho que se faz uma só vez; nesses, `valor_mensal` fica vazio (migração 20270188000000: faltam enquanto o SQL não correr). */
  valor_unico?: number | null;
  /** Quem fecha o negócio (migração 20270191200000). */
  fecha_pessoa_id?: string | null;
  /** Esse trabalho já se fez e está pago: deixa de contar em «Em serviço». */
  concluido_em?: string | null;
  notas: string | null;
  created_at: string;
  updated_at: string;
  /** O edifício que se orçamenta e, se nasceu de um equipamento registado no 3D, a origem (migração 20270169500000: faltam enquanto o SQL não correr). */
  edificio_id?: string | null;
  origem?: "edificio" | null;
  // As chamadas do comercial (migração 20270169200000): faltam enquanto o SQL não correr.
  chamadas?: number;
  ultima_chamada_em?: string | null;
  ultima_chamada?: "atendeu" | "nao_atendeu" | null;
  proximo_contacto?: string | null;
  // De onde veio, que edifício é e como se faz o levantamento (migração 20270169700000): faltam enquanto o SQL não correr.
  canal?: Canal | null;
  tipo_edificio?: TipoEdificio | null;
  levantamento_via?: "visita" | "cliente" | null;
  visita_em?: string | null;
  visita_quem?: string | null;
  visita_onde?: string | null;
  levantamento_pedido_em?: string | null;
  levantamento_enviado_em?: string | null;
  levantamento_validado_em?: string | null;
  /** O que o cliente escreveu ao enviar. */
  levantamento_nota?: string | null;
  /** O que a BMG Services pediu a mais. */
  levantamento_falta?: string | null;
  // Os pedidos de contacto que chegaram sozinhos (migração 20270169900000): faltam enquanto o SQL não correr.
  entrada_em?: string | null;
  entradas?: number;
  // Porque se perdeu e que contrato renova (migração 20270170300000): faltam enquanto o SQL não correr. Num perdido, `proximo_contacto` é quando se volta a falar.
  perdido_motivo?: "preco" | "concorrente" | "sem_resposta" | "sem_necessidade" | "mais_tarde" | "outro" | null;
  perdido_em?: string | null;
  renova_contrato_id?: string | null;
  /** O negócio que continuou este: deixa de contar no Pipeline. */
  renovado_por?: string | null;
}

export type Canal = "site" | "redes" | "formulario" | "recomendacao" | "direto";
export const CANAIS: readonly { id: Canal; nome: string }[] = [
  { id: "site", nome: "Site" }, { id: "redes", nome: "Redes sociais" }, { id: "formulario", nome: "Formulário online" }, { id: "recomendacao", nome: "Recomendação" }, { id: "direto", nome: "Contacto direto" },
];
export type TipoEdificio = "escritorio" | "predio" | "escola" | "ginasio" | "hotel" | "saude" | "comercio" | "restaurante" | "industria" | "outro";
export const TIPOS_EDIFICIO: readonly { id: TipoEdificio; nome: string }[] = [
  { id: "escritorio", nome: "Escritório" }, { id: "predio", nome: "Prédio" }, { id: "escola", nome: "Escola" }, { id: "ginasio", nome: "Ginásio" }, { id: "hotel", nome: "Hotel" },
  { id: "saude", nome: "Clínica" }, { id: "comercio", nome: "Loja" }, { id: "restaurante", nome: "Restaurante" }, { id: "industria", nome: "Armazém" }, { id: "outro", nome: "Outro" },
];
export const NOME_TIPO_EDIFICIO = Object.fromEntries(TIPOS_EDIFICIO.map((t) => [t.id, t.nome])) as Record<TipoEdificio, string>;

/** A sigla do edifício a partir do nome curto: «Sede Lisboa» → «SEDE». Só letras e números, até 8, em maiúsculas. */
export function siglaDoNome(nome: string): string {
  const limpo = nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();
  const primeira = limpo.split(/[^A-Z0-9]+/).find((p) => p.length > 0) ?? "";
  return primeira.slice(0, 8);
}

/** Texto vazio → null (os campos opcionais da base). */
export const ouNulo = (v: string | null | undefined): string | null => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};

/** «12,5» ou «12.5» → 12.5; vazio ou inválido → null. */
export function numeroOuNulo(v: string | null | undefined): number | null {
  const t = (v ?? "").trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** O campo tem texto, mas não é um número: não se grava como vazio em silêncio (apagaria o valor anterior). */
export const numeroInvalido = (v: string | null | undefined): boolean => (v ?? "").trim() !== "" && numeroOuNulo(v) === null;

export const euros = (n: number | null | undefined): string =>
  n == null ? "" : new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(n);
