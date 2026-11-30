/**
 * Linhas de comunicações (P5). Lógica pura, sem React: o número (guardado SEMPRE em E.164, com a mesma regra da base: «912 345 678» e «+351912345678» são o mesmo
 * número), a leitura tolerante do que `rpc_linhas_listar`, `rpc_linha_ler`, `rpc_linhas_opcoes` e `rpc_ativo_ler` (a chave «linhas» de um telemóvel) respondem, o custo
 * mensal por moeda (sem converter) e o formulário (validação, os argumentos de `p_dados` só com o que mudou e o campo a que cada erro ATV75 a ATV77 se refere).
 * Quem decide o que cada utilizador vê é a base: sem `ativos.custos.view` não vêm a mensalidade nem a moeda, sem `suppliers.view` nem `ativos.edit` não vem o operador,
 * sem `hr.pessoas.view` nem `ativos.linhas.edit` não vêm os nomes de quem usa a linha, sem `ativos.view` não vem o aparelho. Aqui só se apresenta. Nenhuma coluna
 * guarda PIN, PUK nem código, e este ficheiro também não os conhece.
 */
import { anexosDaResposta, type AnexoPatrimonio } from "./anexos";
import { codigoAtv } from "./errosAtivo";
import { dataReal, numeroDoCampo } from "./numeroCampo";

export const TIPOS_LINHA = ["voz", "dados", "fixa", "central"] as const;
export type TipoLinha = (typeof TIPOS_LINHA)[number];
export const ESTADOS_LINHA_EDITAVEIS = ["ativa", "suspensa"] as const;
export type EstadoLinha = "ativa" | "suspensa" | "cancelada";
export const MOEDAS_LINHA = ["EUR", "USD"] as const;
export type MoedaLinha = (typeof MOEDAS_LINHA)[number];
export type MotivoFechoLinha = "devolvida" | "reatribuida";

export const LIMITES_LINHA = { plano: 120, notas: 1000, dadosGb: 99_999.99, mensalidade: 99_999_999.99 } as const;
const DATA_MINIMA = "2000-01-01";
const DATA_MAXIMA = "2100-01-01";

// --------------------------------------------------------------------------------------------------------------- o número
/**
 * O número em E.164, como a base o guarda (`patrimonio_linha_normalizar`): tira espaços, pontos, parênteses e hífenes; «+» e 9 a 15 dígitos ficam como estão, 9 dígitos
 * são portugueses (+351) e «00» vira «+». Qualquer outra coisa não é um número (`null`).
 */
export function normalizarNumero(texto: string): string | null {
  const s = texto.replace(/[\s.()-]/g, "");
  if (/^\+\d{9,15}$/.test(s)) return s;
  if (/^\d{9}$/.test(s)) return `+351${s}`;
  if (/^00\d{9,15}$/.test(s)) return `+${s.slice(2)}`;
  return null;
}

/** O número para ler: os portugueses em grupos de três («+351 912 345 678»), os outros como estão. */
export function formatarNumero(numero: string | null): string {
  if (!numero) return "";
  const m = /^\+351(\d{3})(\d{3})(\d{3})$/.exec(numero);
  return m ? `+351 ${m[1]} ${m[2]} ${m[3]}` : numero;
}

// --------------------------------------------------------------------------------------------------------------- tipos
/** Uma linha como a lista a devolve. Os campos escondidos pela base ficam nulos (`atribuida` e `temAparelho` dizem-se sempre, sem nomes). */
export interface LinhaLista {
  id: string;
  /** Sempre em E.164. */
  numero: string;
  tipo: TipoLinha;
  plano: string | null;
  dadosGb: number | null;
  dadosIlimitados: boolean;
  fidelizacaoAte: string | null;
  estado: EstadoLinha;
  canceladaEm: string | null;
  notas: string | null;
  /** O operador (id e nome) só vem a quem tem `suppliers.view` ou `ativos.edit`. */
  operadorId: string | null;
  operadorNome: string | null;
  atribuida: boolean;
  atribuicaoId: string | null;
  atribuidaDesde: string | null;
  /** Quem usa a linha: só com `hr.pessoas.view` ou `ativos.linhas.edit`. */
  pessoaId: string | null;
  pessoaNome: string | null;
  temAparelho: boolean;
  /** O aparelho (um telemóvel): só com `ativos.view`. */
  aparelhoId: string | null;
  aparelhoCodigo: string | null;
  aparelhoNome: string | null;
  aparelhoEstado: string | null;
  /** O utilizador da linha não é quem tem o aparelho. Nulo sem ver os nomes, ou quando não se pode comparar. */
  utilizadorDiferente: boolean | null;
  /** Nulos sem `ativos.custos.view`. */
  mensalidade: number | null;
  moeda: MoedaLinha | null;
}

export interface LinhasLidas {
  linhas: LinhaLista[];
  total: number;
  /** A base devolve no máximo 500 linhas. */
  truncado: boolean;
  podeVerCustos: boolean;
  podeEditar: boolean;
  podeVerFornecedores: boolean;
  podeVerNomes: boolean;
  podeVerAparelhos: boolean;
}

export interface AtribuicaoLinha {
  id: string;
  pessoaId: string | null;
  pessoaNome: string | null;
  desde: string;
  /** Nulo = aberta. */
  ate: string | null;
  fimMotivo: MotivoFechoLinha | null;
}

export interface EventoLinha {
  id: number;
  tipo: string;
  campos: string[];
  em: string;
  actorNome: string | null;
}

export interface LinhaLida extends LinhaLista {
  atribuicoes: AtribuicaoLinha[];
  eventos: EventoLinha[];
  /** Os documentos e as fotos (P6): `null` = a base não mandou a lista (base antiga); sem a fatura nem o contrato a quem não vê custos. */
  anexos?: AnexoPatrimonio[] | null;
  podeVerCustos: boolean;
  podeEditar: boolean;
  podeVerFornecedores: boolean;
  podeVerNomes: boolean;
  podeVerAparelhos: boolean;
}

export interface OpcoesLinhas {
  pessoas: { id: string; nome: string }[];
  aparelhos: { id: string; codigo: string | null; nome: string }[];
}

/** Uma linha no detalhe de um telemóvel (`patrimonio_ler_extra`): sem custos a mensalidade vem nula; o operador e o utilizador só com as permissões. */
export interface LinhaDoAparelho {
  id: string;
  numero: string;
  tipo: TipoLinha;
  plano: string | null;
  estado: EstadoLinha;
  fidelizacaoAte: string | null;
  operadorNome: string | null;
  utilizadorNome: string | null;
  mensalidade: number | null;
  moeda: MoedaLinha | null;
}

// --------------------------------------------------------------------------------------------------------------- leitura tolerante
const registo = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texto = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const numeroOuNull = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const escolha = <T extends string>(v: unknown, valores: readonly T[]): T | null => (typeof v === "string" && (valores as readonly string[]).includes(v) ? (v as T) : null);
const estadoDe = (v: unknown): EstadoLinha => (v === "cancelada" ? "cancelada" : v === "suspensa" ? "suspensa" : "ativa");

function linhaDaResposta(bruto: unknown): LinhaLista | null {
  const r = registo(bruto);
  const id = texto(r?.id);
  const numero = texto(r?.numero);
  const tipo = escolha(r?.tipo, TIPOS_LINHA);
  if (!r || !id || !numero || !tipo) return null;
  return {
    id,
    numero,
    tipo,
    plano: texto(r.plano),
    dadosGb: numeroOuNull(r.dados_gb),
    dadosIlimitados: r.dados_ilimitados === true,
    fidelizacaoAte: texto(r.fidelizacao_ate),
    estado: estadoDe(r.estado),
    canceladaEm: texto(r.cancelada_em),
    notas: texto(r.notas),
    operadorId: texto(r.operador_id),
    operadorNome: texto(r.operador_nome),
    atribuida: r.atribuida === true,
    atribuicaoId: texto(r.atribuicao_id),
    atribuidaDesde: texto(r.atribuida_desde),
    pessoaId: texto(r.pessoa_id),
    pessoaNome: texto(r.pessoa_nome),
    temAparelho: r.tem_aparelho === true,
    aparelhoId: texto(r.aparelho_id),
    aparelhoCodigo: texto(r.aparelho_codigo),
    aparelhoNome: texto(r.aparelho_nome),
    aparelhoEstado: texto(r.aparelho_estado),
    utilizadorDiferente: typeof r.utilizador_diferente === "boolean" ? r.utilizador_diferente : null,
    mensalidade: numeroOuNull(r.mensalidade),
    moeda: escolha(r.moeda, MOEDAS_LINHA),
  };
}

const permissoesDa = (r: Record<string, unknown> | null) => ({
  podeVerCustos: r?.pode_ver_custos === true,
  podeEditar: r?.pode_editar === true,
  podeVerFornecedores: r?.pode_ver_fornecedores === true,
  podeVerNomes: r?.pode_ver_nomes === true,
  podeVerAparelhos: r?.pode_ver_aparelhos === true,
});

/** O jsonb de `rpc_linhas_listar` num formato seguro. Uma resposta vazia ou estranha dá zero linhas; as permissões ausentes lêem-se como falsas. */
export function linhasDaResposta(bruto: unknown): LinhasLidas {
  const r = registo(bruto);
  const linhas = lista(r?.linhas).map(linhaDaResposta).filter((l): l is LinhaLista => l !== null);
  return { linhas, total: numeroOuNull(r?.total) ?? linhas.length, truncado: r?.truncado === true, ...permissoesDa(r) };
}

function atribuicaoDaResposta(bruto: unknown): AtribuicaoLinha | null {
  const r = registo(bruto);
  const id = texto(r?.id);
  if (!r || !id) return null;
  return {
    id,
    pessoaId: texto(r.pessoa_id),
    pessoaNome: texto(r.pessoa_nome),
    desde: texto(r.desde) ?? "",
    ate: texto(r.ate),
    fimMotivo: escolha(r.fim_motivo, ["devolvida", "reatribuida"] as const),
  };
}

/** O jsonb de `rpc_linha_ler`; `null` se não é uma linha. */
export function linhaLidaDaResposta(bruto: unknown): LinhaLida | null {
  const base = linhaDaResposta(bruto);
  const r = registo(bruto);
  if (!base || !r) return null;
  return {
    ...base,
    atribuicoes: lista(r.atribuicoes).map(atribuicaoDaResposta).filter((a): a is AtribuicaoLinha => a !== null),
    eventos: lista(r.eventos).flatMap((x) => {
      const o = registo(x);
      const id = numeroOuNull(o?.id);
      const tipo = texto(o?.tipo);
      if (!o || id === null || !tipo) return [];
      return [{ id, tipo, campos: lista(o.campos).filter((c): c is string => typeof c === "string"), em: texto(o.em) ?? "", actorNome: texto(o.actor_nome) }];
    }),
    anexos: anexosDaResposta(r),
    ...permissoesDa(r),
  };
}

/** O jsonb de `rpc_linhas_opcoes`: o que falta é lista vazia. */
export function opcoesLinhasDaResposta(bruto: unknown): OpcoesLinhas {
  const r = registo(bruto);
  return {
    pessoas: lista(r?.pessoas).flatMap((x) => {
      const o = registo(x);
      const id = texto(o?.id);
      const nome = texto(o?.nome);
      return o && id && nome ? [{ id, nome }] : [];
    }),
    aparelhos: lista(r?.aparelhos).flatMap((x) => {
      const o = registo(x);
      const id = texto(o?.id);
      const nome = texto(o?.nome);
      return o && id && nome ? [{ id, codigo: texto(o.codigo), nome }] : [];
    }),
  };
}

/**
 * As linhas de um telemóvel, da chave «linhas» de `rpc_ativo_ler`. Ausente (`null`): quem lê não tem `ativos.linhas.view` e a base não a mandou (uma base antiga também não);
 * presente e vazia: o telemóvel não tem linhas.
 */
export function linhasDoAparelhoDaResposta(bruto: unknown): LinhaDoAparelho[] | null {
  const r = registo(bruto);
  if (!r || !Array.isArray(r.linhas)) return null;
  return r.linhas.flatMap((x) => {
    const o = registo(x);
    const id = texto(o?.id);
    const numero = texto(o?.numero);
    const tipo = escolha(o?.tipo, TIPOS_LINHA);
    if (!o || !id || !numero || !tipo) return [];
    return [{
      id, numero, tipo, plano: texto(o.plano), estado: estadoDe(o.estado), fidelizacaoAte: texto(o.fidelizacao_ate), operadorNome: texto(o.operador_nome),
      utilizadorNome: texto(o.utilizador_nome), mensalidade: numeroOuNull(o.mensalidade), moeda: escolha(o.moeda, MOEDAS_LINHA),
    }];
  });
}

// --------------------------------------------------------------------------------------------------------------- contas
const aoCentimo = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export interface TotalMensal {
  moeda: MoedaLinha;
  mensal: number;
}

/** O custo mensal das linhas por moeda, SEM converter, só das que não estão canceladas e têm a mensalidade visível. */
export function totaisMensais(linhas: readonly Pick<LinhaLista, "estado" | "mensalidade" | "moeda">[]): TotalMensal[] {
  const soma = new Map<MoedaLinha, number>();
  for (const l of linhas) {
    if (l.estado === "cancelada" || l.mensalidade === null || l.moeda === null) continue;
    soma.set(l.moeda, aoCentimo((soma.get(l.moeda) ?? 0) + l.mensalidade));
  }
  return MOEDAS_LINHA.flatMap((m) => (soma.has(m) ? [{ moeda: m, mensal: soma.get(m) ?? 0 }] : []));
}

/** A linha ainda está em fidelização (até à data, inclusive). Sem tom de alerta: as linhas não têm alerta de fim de fidelização. */
export function emFidelizacao(l: Pick<LinhaLista, "estado" | "fidelizacaoAte">, hoje: string): boolean {
  return l.estado !== "cancelada" && l.fidelizacaoAte !== null && l.fidelizacaoAte >= hoje;
}

// --------------------------------------------------------------------------------------------------------------- o formulário
const TEM_CONTROLO = /[\u0000-\u001f\u007f]/;

export interface CamposLinha {
  numero: string;
  tipo: TipoLinha | "";
  operadorId: string;
  plano: string;
  dadosGb: string;
  dadosIlimitados: boolean;
  mensalidade: string;
  moeda: MoedaLinha;
  fidelizacaoAte: string;
  estado: "ativa" | "suspensa";
  aparelhoId: string;
  notas: string;
}
export type CampoLinha = keyof CamposLinha;
/** Os erros por campo: cada valor é a CHAVE do texto (traduz-se no ecrã). */
export type ErrosLinha = Partial<Record<CampoLinha, string>>;

export const LINHA_VAZIA: CamposLinha = {
  numero: "", tipo: "", operadorId: "", plano: "", dadosGb: "", dadosIlimitados: false, mensalidade: "", moeda: "EUR", fidelizacaoAte: "", estado: "ativa", aparelhoId: "", notas: "",
};

const numeroEmTexto = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ","));

/** Os campos do formulário a partir de uma linha da base (o número formatado, os números em texto com vírgula). */
export function camposDaLinha(l: LinhaLista): CamposLinha {
  return {
    numero: formatarNumero(l.numero),
    tipo: l.tipo,
    operadorId: l.operadorId ?? "",
    plano: l.plano ?? "",
    dadosGb: l.dadosGb === null ? "" : numeroEmTexto(l.dadosGb),
    dadosIlimitados: l.dadosIlimitados,
    mensalidade: l.mensalidade === null ? "" : numeroEmTexto(l.mensalidade),
    moeda: l.moeda ?? "EUR",
    fidelizacaoAte: l.fidelizacaoAte ?? "",
    estado: l.estado === "suspensa" ? "suspensa" : "ativa",
    aparelhoId: l.aparelhoId ?? "",
    notas: l.notas ?? "",
  };
}

const numeroValido = (t: string, maximo: number): boolean => {
  const n = numeroDoCampo(t);
  return n === null || (!Number.isNaN(n) && n >= 0 && n <= maximo && aoCentimo(n) === n);
};

/** Valida o formulário como a base: devolve a chave do texto do erro de cada campo (nada se está tudo certo). */
export function validarLinha(c: CamposLinha): ErrosLinha {
  const e: ErrosLinha = {};
  if (c.numero.trim() === "") e.numero = "ativos.lin.val.numero";
  else if (normalizarNumero(c.numero) === null) e.numero = "ativos.lin.val.numeroInvalido";
  if (c.tipo === "") e.tipo = "ativos.lin.val.tipo";
  const plano = c.plano.trim();
  if (plano.length > LIMITES_LINHA.plano || TEM_CONTROLO.test(plano)) e.plano = "ativos.lin.val.planoLimite";
  if (c.dadosIlimitados) {
    if (c.dadosGb.trim() !== "") e.dadosGb = "ativos.lin.val.dadosIlimitados";
  } else if (!numeroValido(c.dadosGb, LIMITES_LINHA.dadosGb)) {
    e.dadosGb = "ativos.lin.val.dados";
  }
  if (!numeroValido(c.mensalidade, LIMITES_LINHA.mensalidade)) e.mensalidade = "ativos.lin.val.mensalidade";
  const data = c.fidelizacaoAte.trim();
  if (data !== "" && (!dataReal(data) || data < DATA_MINIMA || data > DATA_MAXIMA)) e.fidelizacaoAte = "ativos.lin.val.data";
  const notas = c.notas.trim();
  if (notas.length > LIMITES_LINHA.notas || TEM_CONTROLO.test(notas)) e.notas = "ativos.lin.val.notasLimite";
  return e;
}

export interface PermissoesDoFormularioLinha {
  /** Sem `ativos.custos.view` a mensalidade e a moeda nunca se enviam. */
  podeVerCustos: boolean;
  /** Sem `suppliers.view` nem `ativos.edit` o operador nunca se envia. */
  podeVerFornecedores: boolean;
  /** Sem `ativos.view` o aparelho nunca se envia (a base exige-o para escolher um). */
  podeVerAparelhos: boolean;
}

/**
 * Os campos que o formulário não mostra neste momento: os dados em GB com dados ilimitados, a mensalidade e a moeda sem `ativos.custos.view`, o operador sem poder ver
 * fornecedores e o aparelho sem `ativos.view`. Um erro de validação num destes não tem campo onde aparecer: o ecrã di-lo no aviso geral.
 */
export function camposEscondidosDaLinha(c: CamposLinha, p: PermissoesDoFormularioLinha): CampoLinha[] {
  const escondidos: CampoLinha[] = [];
  if (c.dadosIlimitados) escondidos.push("dadosGb");
  if (!p.podeVerCustos) escondidos.push("mensalidade", "moeda");
  if (!p.podeVerFornecedores) escondidos.push("operadorId");
  if (!p.podeVerAparelhos) escondidos.push("aparelhoId");
  return escondidos;
}

type ChaveDeDados = { chave: string; valor: (c: CamposLinha) => unknown; grupo?: "custos" | "fornecedores" | "aparelhos" };

const aparado = (t: string): string | null => (t.trim() === "" ? null : t.trim());
const numeroOuNulo = (t: string): number | null => {
  const n = numeroDoCampo(t);
  return n === null || Number.isNaN(n) ? null : n;
};

const CHAVES_DE_DADOS: readonly ChaveDeDados[] = [
  // O número vai JÁ normalizado: a base normaliza de qualquer modo, e assim escrever o mesmo número de outra forma não é uma alteração.
  { chave: "numero", valor: (c) => normalizarNumero(c.numero) ?? aparado(c.numero) },
  { chave: "tipo", valor: (c) => aparado(c.tipo) },
  { chave: "operador_id", valor: (c) => aparado(c.operadorId), grupo: "fornecedores" },
  { chave: "plano", valor: (c) => aparado(c.plano) },
  { chave: "dados_gb", valor: (c) => (c.dadosIlimitados ? null : numeroOuNulo(c.dadosGb)) },
  { chave: "dados_ilimitados", valor: (c) => c.dadosIlimitados },
  { chave: "mensalidade", valor: (c) => numeroOuNulo(c.mensalidade), grupo: "custos" },
  { chave: "moeda", valor: (c) => c.moeda, grupo: "custos" },
  { chave: "fidelizacao_ate", valor: (c) => aparado(c.fidelizacaoAte) },
  { chave: "estado", valor: (c) => c.estado },
  { chave: "aparelho_ativo_id", valor: (c) => aparado(c.aparelhoId), grupo: "aparelhos" },
  { chave: "notas", valor: (c) => aparado(c.notas) },
];

const PERMISSAO_DO_GRUPO: Record<NonNullable<ChaveDeDados["grupo"]>, keyof PermissoesDoFormularioLinha> = {
  custos: "podeVerCustos", fornecedores: "podeVerFornecedores", aparelhos: "podeVerAparelhos",
};

/**
 * O `p_dados` de `rpc_linha_gravar`. Ao criar (`inicial` nulo) leva o que está preenchido; ao editar só o que mudou (o que se apaga vai a `null`). A mensalidade e a moeda
 * só seguem com `ativos.custos.view`, o operador só a quem pode escolher fornecedores e o aparelho só com `ativos.view`.
 */
export function argumentosDaLinha(c: CamposLinha, inicial: CamposLinha | null, permissoes: PermissoesDoFormularioLinha): Record<string, unknown> {
  const dados: Record<string, unknown> = {};
  for (const k of CHAVES_DE_DADOS) {
    if (k.grupo && !permissoes[PERMISSAO_DO_GRUPO[k.grupo]]) continue;
    const valor = k.valor(c);
    if (inicial === null) {
      // A moeda só se envia com uma mensalidade; os dados ilimitados e o estado só quando saem do que a base põe por omissão.
      if (k.chave === "moeda" && numeroOuNulo(c.mensalidade) === null) continue;
      if (valor === null || (k.chave === "dados_ilimitados" && valor === false) || (k.chave === "estado" && valor === "ativa")) continue;
      dados[k.chave] = valor;
    } else if (valor !== k.valor(inicial)) {
      dados[k.chave] = valor;
    }
  }
  return dados;
}

const CAMPO_DA_CHAVE: Record<string, CampoLinha> = {
  numero: "numero", tipo: "tipo", operador_id: "operadorId", plano: "plano", dados_gb: "dadosGb", dados_ilimitados: "dadosIlimitados", mensalidade: "mensalidade",
  moeda: "moeda", fidelizacao_ate: "fidelizacaoAte", estado: "estado", aparelho_ativo_id: "aparelhoId", notas: "notas",
};

const detalheDoErro = (erro: unknown): string | null => {
  const d = registo(erro)?.details;
  return typeof d === "string" && d.trim() !== "" ? d.trim() : null;
};

/** O campo a que um ATV75, ATV76 ou ATV77 se refere, pela chave que abre o motivo da base («numero: já existe…»); nulo noutro código ou sem chave conhecida. */
export function campoDoErroLinha(erro: unknown): CampoLinha | null {
  const codigo = codigoAtv(erro);
  if (codigo !== "ATV75" && codigo !== "ATV76" && codigo !== "ATV77") return null;
  const chave = /^(\w+):/.exec(detalheDoErro(erro) ?? "")?.[1];
  return chave ? CAMPO_DA_CHAVE[chave] ?? null : null;
}

/** O motivo da base (pt-PT) de um ATV75 a ATV78, sem a chave que o abre; nulo noutro código ou sem motivo. */
export function motivoDaLinha(erro: unknown): string | null {
  const codigo = codigoAtv(erro);
  if (codigo !== "ATV75" && codigo !== "ATV76" && codigo !== "ATV77" && codigo !== "ATV78") return null;
  const d = detalheDoErro(erro);
  if (d === null) return null;
  const sem = d.replace(/^\w+:\s*/, "").trim();
  return sem === "" ? null : sem;
}
