// BMG-Services (16/12): a estrutura dos Parâmetros do Método BMG, tirada do protótipo aprovado (vault/olyvia-edificios/index.html:
// PARAM_GRUPOS, PK_TIERS, PK_SERV, blocoPacotesDef) e do modelo de dados (bmg_metodo_param_def, bmg_metodo_versoes,
// bmg_pacote_def). Só grupos, rótulos e unidades: NENHUM valor. Os valores do protótipo eram de exemplo e os reais ainda estão
// por decidir; as versões, os valores e a validação pela Direção chegam na fase 2.

/** A fase em que chegam os parâmetros (plano-implementacao-rh-pessoas.md, F2). */
export const FASE_PARAMETROS = 2;

export interface ParametroDef {
  chave: string;
  rotulo: string;
  /** A unidade mostrada ao lado do valor («%», «€/h», «m²/h»…); vazia quando não tem. */
  unidade: string;
}

export interface GrupoParametros {
  titulo: string;
  parametros: readonly ParametroDef[];
}

/** Os 7 grupos de parâmetros, pela ordem do protótipo. */
export const GRUPOS_PARAMETROS: readonly GrupoParametros[] = [
  {
    titulo: "Margens",
    parametros: [
      { chave: "margemAlvo", rotulo: "Margem-alvo", unidade: "%" },
      { chave: "piso", rotulo: "Piso de margem", unidade: "%" },
      { chave: "margemSub", rotulo: "Margem sobre subcontratos", unidade: "%" },
    ],
  },
  {
    titulo: "Rácios de limpeza (m²/h)",
    parametros: [
      { chave: "racio1", rotulo: "Cenário 1 · pouco mobiliário", unidade: "m²/h" },
      { chave: "racio2", rotulo: "Cenário 2 · muito mobiliário", unidade: "m²/h" },
      { chave: "racio3", rotulo: "Cenário 3 · só pós-obra", unidade: "m²/h" },
    ],
  },
  {
    titulo: "Custo por perfil (€/h)",
    parametros: [
      { chave: "eurHoraLimpeza", rotulo: "Limpeza", unidade: "€/h" },
      { chave: "taxaTecnico", rotulo: "Técnico de manutenção (BM24)", unidade: "€/h" },
      { chave: "taxaGestor", rotulo: "Gestor FM", unidade: "€/h" },
      { chave: "taxaConcierge", rotulo: "Concierge", unidade: "€/h" },
      { chave: "supervisao", rotulo: "Supervisão e consumíveis da limpeza", unidade: "%" },
    ],
  },
  {
    titulo: "Uplift por nível (% nos salários)",
    parametros: [
      { chave: "upPremium", rotulo: "Premium", unidade: "%" },
      { chave: "upLuxury", rotulo: "Luxury", unidade: "%" },
    ],
  },
  {
    titulo: "Cobertura e calendário",
    parametros: [
      { chave: "coberturaFolgas", rotulo: "Cobertura de folgas e férias", unidade: "%" },
      { chave: "semanasMes", rotulo: "Semanas por mês", unidade: "" },
      { chave: "segNoturnaMes", rotulo: "Segurança noturna subcontratada", unidade: "€/mês" },
    ],
  },
  {
    titulo: "Descontos de integração (%)",
    parametros: [
      { chave: "desc2", rotulo: "Com 2 serviços", unidade: "%" },
      { chave: "desc3", rotulo: "Com 3 ou mais serviços", unidade: "%" },
    ],
  },
  {
    titulo: "Piquete e deslocação",
    parametros: [
      { chave: "piqueteUtil", rotulo: "Piquete em dias úteis, 9h–18h", unidade: "€/h" },
      { chave: "piqueteFora", rotulo: "Piquete fora de horas, fins de semana e feriados", unidade: "€/h" },
      { chave: "deslocacao", rotulo: "Deslocação", unidade: "€" },
    ],
  },
];

/** Os três pacotes do orçamento. */
export const PACOTES_METODO = ["Good", "Better", "Best"] as const;

/** Os serviços que um pacote pode levar além do FM (sempre incluído), com a empresa que os faz. */
export const SERVICOS_PACOTE = [
  { codigo: "S3", nome: "Limpeza", empresa: "BMClean" },
  { codigo: "S2", nome: "Manutenção", empresa: "BM24" },
  { codigo: "S4", nome: "Concierge", empresa: "Concierge" },
] as const;

/** Os modos de composição de cada pacote. */
export const MODOS_COMPOSICAO = ["Automática", "Escolhida"] as const;

/** Os estados de uma versão dos parâmetros (bmg_metodo_versoes.estado). */
export const ESTADOS_VERSAO = ["Rascunho", "Validada", "Substituída"] as const;

/** As colunas da lista de versões. */
export const COLUNAS_VERSOES = ["Versão", "Estado", "Validada por", "Validada em"] as const;
