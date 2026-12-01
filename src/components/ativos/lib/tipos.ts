/**
 * Os ativos (módulo «Ativos», fase 1): as formas que `rpc_ativos_listar` devolve e as constantes dos formulários.
 * Três grupos, escolhidos ao criar e que nunca mudam: pessoa (o que se atribui a alguém), serviço (ligado a um equipamento do
 * catálogo) e estrutura (armazéns, mesas, cadeiras...). Só se regista: nada daqui entra em preços, custos ou orçamentos.
 */

import { anexosDaResposta, participacaoDaResposta, type AnexoPatrimonio } from "./anexos";
import { avariasDaResposta, type AvariaReportada } from "./avarias";
import { camposTipoDaResposta, type CamposTipo } from "./camposTipo";
import { linhasDoAparelhoDaResposta, type LinhaDoAparelho } from "./linhas";
import { requisicaoAbertaDaLinha, ESTADOS_REGRESSO, type EstadoRegresso, type RequisicaoAberta } from "./requisicao";

export const GRUPOS_ATIVO = ["servico", "estrutura", "pessoa"] as const;
export type GrupoAtivo = (typeof GRUPOS_ATIVO)[number];

/** Os mesmos seis tipos de `pessoas_equipamentos`. */
export const TIPOS_ATIVO_PESSOA = ["telemovel", "portatil", "viatura", "fardamento", "ferramentas", "outro"] as const;
export const TIPOS_ATIVO_ESTRUTURA = ["instalacoes", "mobiliario", "eletronica", "outro"] as const;

export const MOTIVOS_DESATIVACAO = ["abatido", "vendido", "perdido", "outro"] as const;
export type MotivoDesativacao = (typeof MOTIVOS_DESATIVACAO)[number];

export type EstadoAtivo = "ativo" | "desativado";

/**
 * A situação de uso que a base guarda (P2), ao lado do estado ativo/desativado (que continua a decidir contagens e custos). «Emprestado» não
 * se guarda: deriva-se da requisição aberta da máquina (`estadoUso.ts`).
 */
export const SITUACOES_ATIVO = ["em_uso", "em_armazem", "em_reparacao", "a_devolver"] as const;
export type SituacaoAtivo = (typeof SITUACOES_ATIVO)[number];

/**
 * Limites da base. A data (de compra e de desativação) vai de 2000-01-01 a hoje + 7 dias (ATV07 e ATV16; ver `dataMaximaAtivo()` em
 * `validarAtivo.ts`), e os euros chegam a 9 999 999 999,99.
 */
export const LIMITES_ATIVO = {
  valorMaximo: 9999999999.99,
  nome: 120,
  codigo: 40,
  numSerie: 80,
  localizacao: 120,
  notas: 1000,
  notaDesativacao: 500,
  notaSituacao: 500,
  vidaMinima: 1,
  vidaMaxima: 600,
  dataMinima: "2000-01-01",
} as const;

export interface CatEquipamentoLigado {
  id: string;
  nome: string;
  vidaAnos: number | null;
  vidaHoras: number | null;
  usoAnoHoras: number | null;
}

export interface AtribuicaoDoAtivo {
  pessoaEquipamentoId: string;
  pessoaNome: string | null;
  entrega: string | null;
}

/** Comprado (valor de compra, amortiza-se) ou alugado (renda mensal e datas do contrato, não se amortiza). */
export const FORMAS_AQUISICAO = ["comprado", "alugado"] as const;
export type FormaAquisicao = (typeof FORMAS_AQUISICAO)[number];

/**
 * A modalidade da forma de aquisição. Comprado: compra, permuta ou oferta. Alugado: renting, leasing ou comodato. Zero só numa oferta (valor de
 * compra) e num comodato (renda), que tem sempre renda zero. A base devolve a EFETIVA (sem modalidade guardada, compra ou renting).
 */
export const MODALIDADES_COMPRADO = ["compra", "permuta", "oferta"] as const;
export const MODALIDADES_ALUGADO = ["renting", "leasing", "comodato"] as const;
export type ModalidadeAtivo = (typeof MODALIDADES_COMPRADO)[number] | (typeof MODALIDADES_ALUGADO)[number];
/** As modalidades que a forma oferece. */
export const modalidadesDaForma = (forma: FormaAquisicao): readonly ModalidadeAtivo[] => (forma === "alugado" ? MODALIDADES_ALUGADO : MODALIDADES_COMPRADO);

/** Como se definiu a vida útil de um comprado: meses de pagamento, a do equipamento do catálogo, ou escrita à mão. */
export const ORIGENS_VIDA = ["pagamento", "catalogo", "manual"] as const;
export type OrigemVida = (typeof ORIGENS_VIDA)[number];

/**
 * Uma vez que o ativo esteve entregue a uma pessoa (uma linha de `pessoas_equipamentos`). `contaDesde` é o que a base calcula: a
 * entrega, ou o dia seguinte se outra ocupação do mesmo ativo foi devolvida nesse dia. O nome só vem de `rpc_ativo_ler` e só com
 * `hr.pessoas.retribuicao.view`; a lista traz o `pessoaId` (também só com essa permissão).
 */
export interface OcupacaoDoAtivo {
  pessoaEquipamentoId: string;
  pessoaId: string | null;
  pessoaNome: string | null;
  estado: "atribuido" | "devolvido" | null;
  entrega: string;
  devolucao: string | null;
  contaDesde: string | null;
}

/** O armazém do Stock a que o ativo está ligado; só vem com `inventory.view`. */
export interface ArmazemDoAtivo {
  id: string;
  nome: string | null;
  /** O armazém foi apagado no Stock (o ativo fica). */
  apagado: boolean;
}

/** O armazém de casa de uma máquina de serviço (de onde sai e para onde volta); `apagado` se foi apagado no Stock (a máquina fica). */
export interface ArmazemCasaDoAtivo {
  id: string;
  nome: string | null;
  apagado: boolean;
}

/** Um ativo, como o ecrã o usa (valores já em número, datas AAAA-MM-DD). Um alugado não tem compra, residual nem vida. */
export interface Ativo {
  id: string;
  grupo: GrupoAtivo;
  tipo: string | null;
  nome: string;
  codigo: string | null;
  numSerie: string | null;
  catEquipamentoId: string | null;
  /** `null` no alugado. */
  dataCompra: string | null;
  /** `null` no alugado. */
  valorCompra: number | null;
  /**
   * Os quatro valores (compra, residual, manutenção e renda) só vêm a quem tem `ativos.custos.view`: sem a permissão a base não os devolve e
   * ficam `null`, que quer dizer «sem permissão», nunca 0. Quem tem a permissão lê o residual e a manutenção de um comprado como número.
   */
  valorResidual: number | null;
  vidaMeses: number | null;
  manutencaoAno: number | null;
  centroCustoId: string | null;
  localizacao: string | null;
  notas: string | null;
  estado: EstadoAtivo;
  desativadoEm: string | null;
  desativadoMotivo: string | null;
  desativadoNota: string | null;
  /** Só nos de serviço. */
  catEquipamento: CatEquipamentoLigado | null;
  /** Só nos de pessoa, e só com `hr.pessoas.retribuicao.view`; sem ela, `null`. Também `null` se a pessoa já foi apagada. */
  atribuicao: AtribuicaoDoAtivo | null;
  /**
   * Está atribuído a uma pessoa (chave `ligado` da base). Vem sempre, mesmo sem `hr.pessoas.retribuicao.view`: não diz a quem, só
   * que está atribuído. É o que decide «Sem pessoa ligada» e se se pode desativar; `atribuicao` pode ser `null` com `ligado` verdadeiro.
   */
  ligado: boolean;
  forma: FormaAquisicao;
  /** Só no alugado. */
  rendaMensal: number | null;
  inicioAluguer: string | null;
  /** `null` num alugado = sem fim (um arrendamento que se renova). */
  fimAluguer: string | null;
  /** Só no comprado. */
  vidaOrigem: OrigemVida | null;
  /** `null` sem `inventory.view` mesmo que o ativo esteja ligado a um armazém (ver `armazemLigado`). */
  armazem: ArmazemDoAtivo | null;
  armazemLigado: boolean;
  /** Todas as vezes que esteve entregue (só no grupo Pessoas). */
  ocupacoes: OcupacaoDoAtivo[];
  /** Só nas máquinas de serviço; ausente (ou `null`) nas respostas antigas, que não trazem estas chaves. */
  armazemCasa?: ArmazemCasaDoAtivo | null;
  /**
   * O armazém de casa vem do equipamento do catálogo a que a máquina está ligada (o equipamento tem um armazém que serve): não se escolhe à
   * mão, muda-se no catálogo (a base recusa com ATV54). Independente de `armazemCasa`: pode estar ligada e ainda sem armazém de casa.
   */
  armazemCasaDoCatalogo?: boolean;
  requisicaoAberta?: RequisicaoAberta | null;
  ultimoRegressoEstado?: EstadoRegresso | null;
  /** Quando foi o último regresso desta máquina (ISO); a saída por omissão nunca é antes. */
  ultimoRegressoEm?: string | null;
  /**
   * A situação de uso e a modalidade que a base devolve desde a P2. `null` (ou ausente) na base antiga, e quando a chave traz um valor que este
   * ecrã não conhece: nunca se força um valor por omissão (em uso, compra).
   */
  situacao?: SituacaoAtivo | null;
  modalidade?: ModalidadeAtivo | null;
  /**
   * Os campos da ficha (P3), que a lista e a leitura trazem (`patrimonio_json`): `null` quando não há valor, e também na base antiga, que não
   * traz as chaves (nunca se inventa um valor). IT só em portátil e eletrónica; o horímetro manual só em serviço.
   */
  marca?: string | null;
  modelo?: string | null;
  fornecedorId?: string | null;
  garantiaAte?: string | null;
  codigoAntigo?: string | null;
  itNomePc?: string | null;
  itSistema?: string | null;
  itRamGb?: number | null;
  itDiscoGb?: number | null;
  horimetroHoras?: number | null;
  horimetroEm?: string | null;
  /** O subtipo e os valores dos campos por tipo (P3b, `patrimonio_json`): ausentes na base antiga; `camposTipo` nunca guarda segredos nem custos. */
  subtipoId?: string | null;
  camposTipo?: CamposTipo;
  /** O que só `rpc_ativo_ler` junta (`patrimonio_ler_extra`): o nome do fornecedor, o kit de peças e os prazos. Ausentes na lista. */
  fornecedorNome?: string | null;
  fornecedorApagado?: boolean;
  /** Falso: quem lê não tem `suppliers.view` nem `ativos.edit`, e a base não deu o nome do fornecedor. Só `false` explícito o diz (uma base antiga não traz a chave). */
  podeVerFornecedores?: boolean;
  kitPecas?: PecaDoKit[];
  /** Os documentos e as fotos (P6, só em `rpc_ativo_ler`): `null` = a base não mandou a lista (base antiga); sem a fatura nem o contrato a quem não vê custos. */
  anexos?: AnexoPatrimonio[] | null;
  /** As avarias que os colaboradores reportaram (só em `rpc_ativo_ler`; a descrição só vem a quem tem `ativos.edit`), a mais recente primeiro; `null` = a base não mandou os eventos (base antiga). */
  avarias?: AvariaReportada[] | null;
  /** Há uma participação válida (P6, só em `rpc_ativo_ler`)? Um booleano que a base dá mesmo a quem não vê o termo nem a participação na lista; `null` = a base não o mandou (base antiga). */
  temParticipacao?: boolean | null;
  /** As linhas de comunicações deste telemóvel (P5, só em `rpc_ativo_ler`): `null` = quem lê não tem `ativos.linhas.view` (a base não mandou a chave); ausente na lista. */
  linhas?: LinhaDoAparelho[] | null;
  prazos?: PrazoDoAtivo[];
  /** O último prazo de cada tipo (o mais recente pela data feita, ou pela prevista). */
  ultimosPrazos?: Partial<Record<TipoPrazo, PrazoDoAtivo>>;
}

/** As opções do património (`rpc_patrimonio_opcoes`): fornecedores ativos da organização, marcas e modelos já usados e o valor de corte do kit. */
export interface OpcoesPatrimonio {
  fornecedores: { id: string; nome: string }[];
  marcas: string[];
  modelos: string[];
  /** Uma peça de kit com número de série ou acima deste valor (euros) tem de ser registada como ativo próprio. 100 por omissão. */
  valorCorteKit: number;
  /** Falso: sem `suppliers.view` nem `ativos.edit` a lista de fornecedores vem vazia (a base não a dá). Uma base antiga não traz a chave: verdadeiro. */
  podeVerFornecedores: boolean;
}

/** Os quatro tipos de prazo de um ativo (P3): um histórico em que só se acrescenta. */
export const TIPOS_PRAZO = ["revisao", "inspecao", "seguro", "calibracao"] as const;
export type TipoPrazo = (typeof TIPOS_PRAZO)[number];

/** Uma peça do kit de uma ferramenta. `valor` só vem com `ativos.custos.view`; `pecaAtivoId` se a peça é um ativo próprio. */
export interface PecaDoKit {
  id: string;
  descricao: string;
  quantidade: number;
  valor: number | null;
  pecaAtivoId: string | null;
  pecaNome: string | null;
  pecaCodigo: string | null;
}

/** Um prazo registado (revisão, inspeção, seguro ou calibração). */
export interface PrazoDoAtivo {
  id: string;
  tipo: TipoPrazo;
  feitoEm: string | null;
  proximoEm: string | null;
  periodicidadeMeses: number | null;
  horimetro: number | null;
  fornecedorId: string | null;
  nota: string | null;
  criadoEm: string | null;
}

export interface OpcaoCentroCusto {
  id: string;
  nome: string;
}

export interface OpcaoEquipamento {
  id: string;
  nome: string;
  vidaAnos: number | null;
  vidaHoras: number | null;
  /** O valor de compra do catálogo (`cat_equipamentos.compra`); ao escolher o equipamento, o formulário preenche o valor com ele. */
  compra?: number | null;
  /** O valor residual do catálogo; só se lê, o formulário não o preenche. */
  residual?: number | null;
}

export interface AtivosLidos {
  servico: Ativo[];
  estrutura: Ativo[];
  pessoa: Ativo[];
  /** Sem `hr.pessoas.retribuicao.view` não há nomes de pessoas. */
  rhOculto: boolean;
  /** Tem `inventory.view`: vê os armazéns e pode ligar um. */
  podeVerArmazens: boolean;
  /**
   * Tem `ativos.custos.view` (chave `pode_ver_custos`): vê os valores de compra, residual, manutenção e rendas. Falso: a base não os devolveu,
   * os ecrãs dizem «Sem permissão para ver custos» e registar e editar ficam desligados. A chave ausente (a base antiga, sem a migration)
   * conta como «vê», que é o que essa base fazia.
   */
  podeVerCustos: boolean;
  centrosCusto: OpcaoCentroCusto[];
  /** A lista foi cortada nos 2000 ativos que a base devolve. */
  truncado: boolean;
}

export interface OpcaoArmazem {
  id: string;
  nome: string;
  codigo: string | null;
}

export interface OpcoesAtivo {
  equipamentos: OpcaoEquipamento[];
  centrosCusto: OpcaoCentroCusto[];
  /** Vazio sem `inventory.view`. */
  armazens: OpcaoArmazem[];
  podeVerArmazens: boolean;
}

type Linha = Record<string, unknown>;

const texto = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const numeroOuNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const data = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const objeto = (v: unknown): Linha | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Linha) : null);
const lista = (v: unknown): Linha[] => (Array.isArray(v) ? v.filter((x): x is Linha => objeto(x) !== null) : []);

function catDaLinha(v: unknown): CatEquipamentoLigado | null {
  const c = objeto(v);
  const id = c && texto(c.id);
  if (!c || !id) return null;
  return { id, nome: texto(c.nome) ?? "", vidaAnos: numeroOuNull(c.vida_anos), vidaHoras: numeroOuNull(c.vida_horas), usoAnoHoras: numeroOuNull(c.uso_ano_horas) };
}

function atribuicaoDaLinha(v: unknown): AtribuicaoDoAtivo | null {
  const a = objeto(v);
  const id = a && texto(a.pessoa_equipamento_id);
  if (!a || !id) return null;
  return { pessoaEquipamentoId: id, pessoaNome: texto(a.pessoa_nome), entrega: data(a.entrega) };
}

function ocupacaoDaLinha(o: Linha): OcupacaoDoAtivo | null {
  const id = texto(o.pessoa_equipamento_id);
  const entrega = data(o.entrega);
  if (!id || !entrega) return null;
  return {
    pessoaEquipamentoId: id,
    pessoaId: texto(o.pessoa_id),
    pessoaNome: texto(o.pessoa_nome),
    estado: o.estado === "atribuido" || o.estado === "devolvido" ? o.estado : null,
    entrega,
    devolucao: data(o.devolucao),
    contaDesde: data(o.conta_desde),
  };
}

/** As ocupações de um ativo (de `rpc_ativos_listar` ou `rpc_ativo_ler`), por ordem de entrega; uma sem id ou sem entrega fica de fora. */
export const ocupacoesDaResposta = (v: unknown): OcupacaoDoAtivo[] => lista(v).flatMap((o) => ocupacaoDaLinha(o) ?? []);

function armazemDaLinha(l: Linha): ArmazemDoAtivo | null {
  const id = texto(l.warehouse_id);
  return id ? { id, nome: texto(l.warehouse_nome), apagado: l.warehouse_apagado === true } : null;
}

/** O armazém de casa de uma linha (só nas máquinas de serviço); `null` sem armazém ou nas respostas antigas, que não trazem a chave. */
function armazemCasaDaLinha(l: Linha): ArmazemCasaDoAtivo | null {
  const id = texto(l.armazem_casa_id);
  return id ? { id, nome: texto(l.armazem_casa_nome), apagado: l.armazem_casa_apagado === true } : null;
}

const situacaoDaLinha = (v: unknown): SituacaoAtivo | null => ((SITUACOES_ATIVO as readonly unknown[]).includes(v) ? (v as SituacaoAtivo) : null);
const modalidadeDaLinha = (v: unknown): ModalidadeAtivo | null =>
  (MODALIDADES_COMPRADO as readonly unknown[]).includes(v) || (MODALIDADES_ALUGADO as readonly unknown[]).includes(v) ? (v as ModalidadeAtivo) : null;

/** Uma linha de `rpc_ativos_listar` como `Ativo`; `null` se não tiver id, grupo ou os dados da conta (compra ou renda) legíveis. */
export function ativoDaLinha(l: Linha): Ativo | null {
  const id = texto(l.id);
  const grupo = l.grupo;
  const forma: FormaAquisicao = l.forma_aquisicao === "alugado" ? "alugado" : "comprado";
  const dataCompra = data(l.data_compra);
  const inicioAluguer = data(l.inicio_aluguer);
  if (!id || (grupo !== "servico" && grupo !== "estrutura" && grupo !== "pessoa")) return null;
  // Um comprado sem data de compra, ou um alugado sem início, não tem conta legível.
  if (forma === "comprado" ? !dataCompra : !inicioAluguer) return null;
  const origem = l.vida_origem;
  return {
    id,
    grupo,
    tipo: texto(l.tipo),
    nome: texto(l.nome) ?? "",
    codigo: texto(l.codigo),
    numSerie: texto(l.num_serie),
    catEquipamentoId: texto(l.cat_equipamento_id),
    dataCompra,
    valorCompra: numeroOuNull(l.valor_compra),
    valorResidual: numeroOuNull(l.valor_residual),
    forma,
    rendaMensal: numeroOuNull(l.renda_mensal),
    inicioAluguer,
    fimAluguer: data(l.fim_aluguer),
    vidaOrigem: origem === "pagamento" || origem === "catalogo" || origem === "manual" ? origem : null,
    armazem: armazemDaLinha(l),
    armazemLigado: l.armazem_ligado === true,
    ocupacoes: ocupacoesDaResposta(l.ocupacoes),
    vidaMeses: numeroOuNull(l.vida_meses),
    manutencaoAno: numeroOuNull(l.manutencao_ano),
    centroCustoId: texto(l.centro_custo_id),
    localizacao: texto(l.localizacao),
    notas: texto(l.notas),
    estado: l.estado === "desativado" ? "desativado" : "ativo",
    desativadoEm: data(l.desativado_em),
    desativadoMotivo: texto(l.desativado_motivo),
    desativadoNota: texto(l.desativado_nota),
    catEquipamento: catDaLinha(l.cat_equipamento),
    atribuicao: atribuicaoDaLinha(l.atribuicao),
    ligado: l.ligado === true,
    armazemCasa: armazemCasaDaLinha(l),
    armazemCasaDoCatalogo: l.armazem_casa_do_catalogo === true,
    requisicaoAberta: requisicaoAbertaDaLinha(l.requisicao_aberta),
    ultimoRegressoEstado: (ESTADOS_REGRESSO as readonly unknown[]).includes(l.ultimo_regresso_estado) ? (l.ultimo_regresso_estado as EstadoRegresso) : null,
    ultimoRegressoEm: texto(l.ultimo_regresso_em),
    situacao: situacaoDaLinha(l.situacao),
    modalidade: modalidadeDaLinha(l.modalidade),
    marca: texto(l.marca),
    modelo: texto(l.modelo),
    fornecedorId: texto(l.fornecedor_id),
    garantiaAte: data(l.garantia_ate),
    codigoAntigo: texto(l.codigo_antigo),
    itNomePc: texto(l.it_nome_pc),
    itSistema: texto(l.it_sistema),
    itRamGb: numeroOuNull(l.it_ram_gb),
    itDiscoGb: numeroOuNull(l.it_disco_gb),
    horimetroHoras: numeroOuNull(l.horimetro_horas),
    horimetroEm: data(l.horimetro_em),
    subtipoId: texto(l.subtipo_id),
    camposTipo: camposTipoDaResposta(l.campos_tipo),
  };
}

const tipoDePrazo = (v: unknown): TipoPrazo | null => ((TIPOS_PRAZO as readonly unknown[]).includes(v) ? (v as TipoPrazo) : null);

/** Uma peça do kit de `patrimonio_ler_extra`; sem id ou sem descrição fica de fora. O valor só vem com custos: sem a chave é `null`. */
function pecaDoKitDaLinha(p: Linha): PecaDoKit | null {
  const id = texto(p.id);
  const descricao = texto(p.descricao);
  if (!id || !descricao) return null;
  return {
    id,
    descricao,
    quantidade: numeroOuNull(p.quantidade) ?? 1,
    valor: numeroOuNull(p.valor),
    pecaAtivoId: texto(p.peca_ativo_id),
    pecaNome: texto(p.peca_nome),
    pecaCodigo: texto(p.peca_codigo),
  };
}

/** Um prazo de `patrimonio_ler_extra`; um tipo que este ecrã não conhece (ou sem id) fica de fora. */
function prazoDaLinha(p: Linha): PrazoDoAtivo | null {
  const id = texto(p.id);
  const tipo = tipoDePrazo(p.tipo);
  if (!id || !tipo) return null;
  return {
    id,
    tipo,
    feitoEm: data(p.feito_em),
    proximoEm: data(p.proximo_em),
    periodicidadeMeses: numeroOuNull(p.periodicidade_meses),
    horimetro: numeroOuNull(p.horimetro),
    fornecedorId: texto(p.fornecedor_id),
    nota: texto(p.nota),
    criadoEm: texto(p.created_at),
  };
}

function ultimosPrazosDaResposta(v: unknown): Partial<Record<TipoPrazo, PrazoDoAtivo>> {
  const raiz = objeto(v) ?? {};
  const r: Partial<Record<TipoPrazo, PrazoDoAtivo>> = {};
  for (const tipo of TIPOS_PRAZO) {
    const linha = objeto(raiz[tipo]);
    const prazo = linha && prazoDaLinha(linha);
    if (prazo) r[tipo] = prazo;
  }
  return r;
}

/** A resposta de `rpc_patrimonio_opcoes`. Um fornecedor sem id fica de fora; sem nome, o nome é o id. O corte por omissão é 100. */
export function opcoesPatrimonioDaResposta(dados: unknown): OpcoesPatrimonio {
  const raiz = objeto(dados) ?? {};
  const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);
  const corte = numeroOuNull(raiz.valor_corte_kit);
  return {
    fornecedores: lista(raiz.fornecedores).flatMap((f) => {
      const id = texto(f.id);
      return id ? [{ id, nome: texto(f.nome) ?? id }] : [];
    }),
    marcas: textos(raiz.marcas),
    modelos: textos(raiz.modelos),
    valorCorteKit: corte !== null && corte >= 0 ? corte : 100,
    podeVerFornecedores: raiz.pode_ver_fornecedores !== false,
  };
}

const ativosDe = (v: unknown): Ativo[] => lista(v).flatMap((l) => ativoDaLinha(l) ?? []);

const centrosDe = (v: unknown): OpcaoCentroCusto[] =>
  lista(v).flatMap((c) => {
    const id = texto(c.id);
    return id ? [{ id, nome: texto(c.nome) ?? id }] : [];
  });

/** A resposta de `rpc_ativos_listar` tal como o ecrã a usa. Tolerante: uma chave que falte vira lista vazia. */
export function ativosLidosDaResposta(dados: unknown): AtivosLidos {
  const raiz = objeto(dados) ?? {};
  const pessoa = objeto(raiz.pessoa) ?? {};
  return {
    servico: ativosDe(raiz.servico),
    estrutura: ativosDe(raiz.estrutura),
    pessoa: ativosDe(pessoa.ativos),
    rhOculto: pessoa.rh_oculto === true,
    podeVerArmazens: raiz.pode_ver_armazens === true,
    podeVerCustos: raiz.pode_ver_custos !== false,
    centrosCusto: centrosDe(raiz.centros_custo),
    truncado: raiz.truncado === true,
  };
}

/** A resposta de `rpc_ativos_opcoes`. */
export function opcoesDaResposta(dados: unknown): OpcoesAtivo {
  const raiz = objeto(dados) ?? {};
  return {
    equipamentos: lista(raiz.equipamentos).flatMap((e) => {
      const id = texto(e.id);
      return id
        ? [{ id, nome: texto(e.nome) ?? id, vidaAnos: numeroOuNull(e.vida_anos), vidaHoras: numeroOuNull(e.vida_horas), compra: numeroOuNull(e.compra), residual: numeroOuNull(e.residual) }]
        : [];
    }),
    centrosCusto: centrosDe(raiz.centros_custo),
    armazens: lista(raiz.armazens).flatMap((w) => {
      const id = texto(w.id);
      return id ? [{ id, nome: texto(w.nome) ?? id, codigo: texto(w.codigo) }] : [];
    }),
    podeVerArmazens: raiz.pode_ver_armazens === true,
  };
}

/** Uma linha de `rpc_ativo_ler`: o ativo (as ocupações já com o nome, quando o RH o deixa ver). */
export function ativoLidoDaResposta(dados: unknown): Ativo | null {
  const raiz = objeto(dados);
  if (!raiz) return null;
  const base = ativoDaLinha(raiz);
  if (!base) return null;
  const atribuicao = atribuicaoDaLinha(raiz.atribuicao);
  return {
    ...base,
    atribuicao: atribuicao ?? base.atribuicao,
    ligado: raiz.ligado === true,
    ocupacoes: ocupacoesDaResposta(raiz.ocupacoes),
    fornecedorNome: texto(raiz.fornecedor_nome),
    fornecedorApagado: raiz.fornecedor_apagado === true,
    podeVerFornecedores: raiz.pode_ver_fornecedores !== false,
    kitPecas: lista(raiz.kit_pecas).flatMap((p) => pecaDoKitDaLinha(p) ?? []),
    anexos: anexosDaResposta(raiz),
    avarias: avariasDaResposta(raiz),
    temParticipacao: participacaoDaResposta(raiz),
    linhas: linhasDoAparelhoDaResposta(raiz),
    prazos: lista(raiz.prazos).flatMap((p) => prazoDaLinha(p) ?? []),
    ultimosPrazos: ultimosPrazosDaResposta(raiz.prazos_ultimos),
  };
}
