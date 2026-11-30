/**
 * Licenças e subscrições (P4). Lógica pura, sem React: a leitura tolerante do que `rpc_licencas_listar`, `rpc_licenca_ler` e `rpc_licencas_opcoes` respondem,
 * as contas (custo mensal equivalente, lugares livres, totais POR MOEDA, sem converter) e o formulário (validação, os argumentos de `p_dados` só com o que
 * mudou e o campo a que cada erro ATV67 se refere). Quem decide o que cada utilizador vê é a base: sem `ativos.custos.view` não vem custo nem moeda (ficam nulos
 * e as contas dão nulo), sem `hr.pessoas.view` nem `ativos.licencas.edit` não vêm os nomes de quem tem os lugares. Aqui só se apresenta.
 *
 * Os lugares só existem nos modelos «por utilizador» e «por dispositivo»; numa conta da empresa e a pagar por uso o custo é o total. Uma licença anual divide-se por
 * 12 para o custo mensal equivalente; pagar por uso não tem custo mensal (nulo, nunca zero).
 */
import { anexosDaResposta, type AnexoPatrimonio } from "./anexos";
import { codigoAtv } from "./errosAtivo";
import { dataReal, numeroDoCampo } from "./numeroCampo";
import { estadoDoPrazo, type EstadoDoPrazo } from "./prazos";

export const MODELOS_LICENCA = ["por_utilizador", "por_dispositivo", "por_uso", "conta_empresa"] as const;
export type ModeloLicenca = (typeof MODELOS_LICENCA)[number];
export const PERIODICIDADES_LICENCA = ["mensal", "anual", "por_uso"] as const;
export type PeriodicidadeLicenca = (typeof PERIODICIDADES_LICENCA)[number];
export const MOEDAS_LICENCA = ["EUR", "USD"] as const;
export type MoedaLicenca = (typeof MOEDAS_LICENCA)[number];
export const MEIOS_PAGAMENTO = ["debito_direto", "cartao", "transferencia"] as const;
export type MeioPagamento = (typeof MEIOS_PAGAMENTO)[number];
export type EstadoLicenca = "ativa" | "cancelada";
export type MotivoFechoLugar = "libertado" | "reatribuido";

export const LIMITES_LICENCA = { produto: 120, fabricante: 80, cofre: 200, notas: 1000, lugares: 1_000_000, custo: 9_999_999_999.99 } as const;
const DATA_MINIMA = "2000-01-01";
const DATA_MAXIMA = "2100-01-01";

/** Uma licença como a lista a devolve. `custoUnitario` e `moeda` são nulos sem `ativos.custos.view`. */
export interface LicencaLista {
  id: string;
  produto: string;
  fabricante: string | null;
  modelo: ModeloLicenca;
  /** Nulo nos modelos sem lugares (conta da empresa, por uso). */
  lugaresContratados: number | null;
  emUso: number;
  livres: number | null;
  periodicidade: PeriodicidadeLicenca;
  proximaRenovacao: string | null;
  renovacaoAutomatica: boolean;
  meioPagamento: MeioPagamento | null;
  estado: EstadoLicenca;
  canceladaEm: string | null;
  notas: string | null;
  responsavelUserId: string | null;
  responsavelNome: string | null;
  /** O fornecedor e o revendedor (id e nome) só vêm a quem tem `suppliers.view` ou `ativos.edit`. */
  fornecedorId: string | null;
  fornecedorNome: string | null;
  revendedorId: string | null;
  revendedorNome: string | null;
  custoUnitario: number | null;
  moeda: MoedaLicenca | null;
}

export interface LicencasLidas {
  licencas: LicencaLista[];
  total: number;
  /** A base devolve no máximo 500 licenças. */
  truncado: boolean;
  podeVerCustos: boolean;
  podeEditar: boolean;
  podeVerFornecedores: boolean;
}

/** Um lugar de uma licença: de uma pessoa ou de um dispositivo. Os nomes só vêm com `hr.pessoas.view` ou `ativos.licencas.edit` (pessoas) e `ativos.view` (dispositivos). */
export interface LugarLicenca {
  id: string;
  tipo: "pessoa" | "dispositivo";
  pessoaId: string | null;
  pessoaNome: string | null;
  ativoId: string | null;
  ativoCodigo: string | null;
  ativoNome: string | null;
  desde: string;
  /** Nulo = aberto. */
  ate: string | null;
  fimMotivo: MotivoFechoLugar | null;
}

export interface RefaturacaoLicenca {
  orgDestinoId: string;
  nome: string;
  /** Nulo sem `ativos.custos.view`, ou quando não se disse. */
  percentagem: number | null;
}

export interface EventoLicenca {
  id: number;
  tipo: string;
  campos: string[];
  em: string;
  actorNome: string | null;
}

export interface LicencaLida extends LicencaLista {
  cofreReferencia: string | null;
  lugares: LugarLicenca[];
  refaturacao: RefaturacaoLicenca[];
  eventos: EventoLicenca[];
  /** Os documentos e as fotos (P6): `null` = a base não mandou a lista (base antiga); sem a fatura nem o contrato a quem não vê custos. */
  anexos?: AnexoPatrimonio[] | null;
  podeVerCustos: boolean;
  podeEditar: boolean;
  podeVerNomes: boolean;
  podeVerFornecedores: boolean;
}

export interface OpcoesLicencas {
  pessoas: { id: string; nome: string }[];
  dispositivos: { id: string; codigo: string | null; nome: string }[];
  responsaveis: { id: string; nome: string }[];
  empresasGrupo: { id: string; nome: string }[];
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

function licencaDaResposta(bruto: unknown): LicencaLista | null {
  const r = registo(bruto);
  const id = texto(r?.id);
  const produto = texto(r?.produto);
  const modelo = escolha(r?.modelo, MODELOS_LICENCA);
  const periodicidade = escolha(r?.periodicidade, PERIODICIDADES_LICENCA);
  if (!r || !id || !produto || !modelo || !periodicidade) return null;
  return {
    id,
    produto,
    fabricante: texto(r.fabricante),
    modelo,
    lugaresContratados: numeroOuNull(r.lugares_contratados),
    emUso: numeroOuNull(r.em_uso) ?? 0,
    livres: numeroOuNull(r.livres),
    periodicidade,
    proximaRenovacao: texto(r.proxima_renovacao),
    renovacaoAutomatica: r.renovacao_automatica === true,
    meioPagamento: escolha(r.meio_pagamento, MEIOS_PAGAMENTO),
    estado: r.estado === "cancelada" ? "cancelada" : "ativa",
    canceladaEm: texto(r.cancelada_em),
    notas: texto(r.notas),
    responsavelUserId: texto(r.responsavel_user_id),
    responsavelNome: texto(r.responsavel_nome),
    fornecedorId: texto(r.fornecedor_id),
    fornecedorNome: texto(r.fornecedor_nome),
    revendedorId: texto(r.revendedor_id),
    revendedorNome: texto(r.revendedor_nome),
    custoUnitario: numeroOuNull(r.custo_unitario),
    moeda: escolha(r.moeda, MOEDAS_LICENCA),
  };
}

/** O jsonb de `rpc_licencas_listar` num formato seguro. Uma resposta vazia ou estranha dá zero licenças; as permissões ausentes lêem-se como falsas. */
export function licencasDaResposta(bruto: unknown): LicencasLidas {
  const r = registo(bruto);
  const licencas = lista(r?.licencas).map(licencaDaResposta).filter((l): l is LicencaLista => l !== null);
  return {
    licencas,
    total: numeroOuNull(r?.total) ?? licencas.length,
    truncado: r?.truncado === true,
    podeVerCustos: r?.pode_ver_custos === true,
    podeEditar: r?.pode_editar === true,
    podeVerFornecedores: r?.pode_ver_fornecedores === true,
  };
}

function lugarDaResposta(bruto: unknown): LugarLicenca | null {
  const r = registo(bruto);
  const id = texto(r?.id);
  if (!r || !id) return null;
  const ativoId = texto(r.ativo_id);
  return {
    id,
    tipo: r.tipo === "dispositivo" || (r.tipo !== "pessoa" && ativoId !== null) ? "dispositivo" : "pessoa",
    pessoaId: texto(r.pessoa_id),
    pessoaNome: texto(r.pessoa_nome),
    ativoId,
    ativoCodigo: texto(r.ativo_codigo),
    ativoNome: texto(r.ativo_nome),
    desde: texto(r.desde) ?? "",
    ate: texto(r.ate),
    fimMotivo: escolha(r.fim_motivo, ["libertado", "reatribuido"] as const),
  };
}

/** O jsonb de `rpc_licenca_ler`; `null` se não é uma licença. */
export function licencaLidaDaResposta(bruto: unknown): LicencaLida | null {
  const base = licencaDaResposta(bruto);
  const r = registo(bruto);
  if (!base || !r) return null;
  return {
    ...base,
    cofreReferencia: texto(r.cofre_referencia),
    lugares: lista(r.lugares).map(lugarDaResposta).filter((l): l is LugarLicenca => l !== null),
    refaturacao: lista(r.refaturacao).flatMap((x) => {
      const o = registo(x);
      const id = texto(o?.org_destino_id);
      return o && id ? [{ orgDestinoId: id, nome: texto(o.nome) ?? "", percentagem: numeroOuNull(o.percentagem) }] : [];
    }),
    eventos: lista(r.eventos).flatMap((x) => {
      const o = registo(x);
      const id = numeroOuNull(o?.id);
      const tipo = texto(o?.tipo);
      if (!o || id === null || !tipo) return [];
      return [{ id, tipo, campos: lista(o.campos).filter((c): c is string => typeof c === "string"), em: texto(o.em) ?? "", actorNome: texto(o.actor_nome) }];
    }),
    anexos: anexosDaResposta(r),
    podeVerCustos: r.pode_ver_custos === true,
    podeEditar: r.pode_editar === true,
    podeVerNomes: r.pode_ver_nomes === true,
    podeVerFornecedores: r.pode_ver_fornecedores === true,
  };
}

/** O jsonb de `rpc_licencas_opcoes`: o que falta é lista vazia. */
export function opcoesLicencasDaResposta(bruto: unknown): OpcoesLicencas {
  const r = registo(bruto);
  const pares = (v: unknown): { id: string; nome: string }[] =>
    lista(v).flatMap((x) => {
      const o = registo(x);
      const id = texto(o?.id);
      const nome = texto(o?.nome);
      return o && id && nome ? [{ id, nome }] : [];
    });
  return {
    pessoas: pares(r?.pessoas),
    dispositivos: lista(r?.dispositivos).flatMap((x) => {
      const o = registo(x);
      const id = texto(o?.id);
      const nome = texto(o?.nome);
      return o && id && nome ? [{ id, codigo: texto(o.codigo), nome }] : [];
    }),
    responsaveis: pares(r?.responsaveis),
    empresasGrupo: pares(r?.empresas_grupo),
  };
}

// --------------------------------------------------------------------------------------------------------------- contas
const aoCentimo = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const temLugares = (modelo: ModeloLicenca | ""): boolean => modelo === "por_utilizador" || modelo === "por_dispositivo";

type PrecoDaLicenca = Pick<LicencaLista, "custoUnitario" | "periodicidade" | "modelo" | "lugaresContratados">;

/** O custo de UM lugar por mês (ou o custo total por mês, numa conta da empresa); nulo sem custo ou a pagar por uso. */
function custoMensalDeUmLugar(l: Pick<LicencaLista, "custoUnitario" | "periodicidade">): number | null {
  if (l.custoUnitario === null || l.periodicidade === "por_uso") return null;
  return l.periodicidade === "anual" ? l.custoUnitario / 12 : l.custoUnitario;
}

/** O custo mensal equivalente: o custo por lugar x os lugares (ou o custo total), por mês; anual divide por 12. Nulo sem custo ou a pagar por uso (nunca zero). */
export function custoMensalEquivalente(l: PrecoDaLicenca): number | null {
  const unidade = custoMensalDeUmLugar(l);
  if (unidade === null) return null;
  const fator = temLugares(l.modelo) ? (l.lugaresContratados ?? 0) : 1;
  return aoCentimo(unidade * fator);
}

/** O que custam por mês os lugares contratados que ninguém usa; nulo sem lugares, sem custo ou a pagar por uso. */
export function custoDosLivres(l: PrecoDaLicenca & Pick<LicencaLista, "livres">): number | null {
  const unidade = custoMensalDeUmLugar(l);
  if (unidade === null || !temLugares(l.modelo) || l.livres === null) return null;
  return aoCentimo(unidade * l.livres);
}

export interface TotaisMoeda {
  moeda: MoedaLicenca;
  mensal: number;
  livres: number;
}

/** Os custos mensais e o dos lugares livres por moeda, SEM converter, só das licenças ativas com custo visível. */
export function totaisPorMoeda(licencas: readonly LicencaLista[]): TotaisMoeda[] {
  const soma = new Map<MoedaLicenca, TotaisMoeda>();
  for (const l of licencas) {
    if (l.estado !== "ativa" || l.moeda === null) continue;
    const mensal = custoMensalEquivalente(l);
    if (mensal === null) continue;
    const atual = soma.get(l.moeda) ?? { moeda: l.moeda, mensal: 0, livres: 0 };
    soma.set(l.moeda, { moeda: l.moeda, mensal: aoCentimo(atual.mensal + mensal), livres: aoCentimo(atual.livres + (custoDosLivres(l) ?? 0)) });
  }
  return MOEDAS_LICENCA.flatMap((m) => {
    const t = soma.get(m);
    return t ? [t] : [];
  });
}

/** Os lugares contratados, em uso e livres das licenças ativas que os têm. */
export function totaisDeLugares(licencas: readonly LicencaLista[]): { contratados: number; emUso: number; livres: number } {
  let contratados = 0;
  let emUso = 0;
  let livres = 0;
  for (const l of licencas) {
    if (l.estado !== "ativa" || l.lugaresContratados === null) continue;
    contratados += l.lugaresContratados;
    emUso += l.emUso;
    livres += l.livres ?? Math.max(l.lugaresContratados - l.emUso, 0);
  }
  return { contratados, emUso, livres };
}

/** Vencida, a vencer (30 dias), em dia, ou sem data (cancelada, a pagar por uso ou sem data de renovação). */
export function estadoDaRenovacao(l: Pick<LicencaLista, "estado" | "periodicidade" | "proximaRenovacao">, hoje: string): EstadoDoPrazo {
  if (l.estado === "cancelada" || l.periodicidade === "por_uso") return "sem_data";
  return estadoDoPrazo(l.proximaRenovacao, hoje);
}

/** Um valor na moeda da licença (a moeda de cada licença nunca se converte). */
export function dinheiro(valor: number, moeda: MoedaLicenca): string {
  return new Intl.NumberFormat("pt-PT", { style: "currency", currency: moeda }).format(valor);
}

// --------------------------------------------------------------------------------------------------------------- o formulário
/** Cinco grupos de cinco caracteres separados por hífen, em qualquer ponto do texto: é o formato de uma chave de produto, e nunca se guarda aqui. */
export const pareceChaveDeProduto = (t: string): boolean => /[A-Z0-9]{5}(-[A-Z0-9]{5}){4}/i.test(t);

const TEM_CONTROLO = /[\u0000-\u001f\u007f]/;

export interface CamposLicenca {
  produto: string;
  fabricante: string;
  modelo: ModeloLicenca | "";
  lugares: string;
  custoUnitario: string;
  moeda: MoedaLicenca;
  periodicidade: PeriodicidadeLicenca | "";
  proximaRenovacao: string;
  renovacaoAutomatica: boolean;
  meioPagamento: MeioPagamento | "";
  responsavelUserId: string;
  fornecedorId: string;
  revendedorId: string;
  cofreReferencia: string;
  notas: string;
}
export type CampoLicenca = keyof CamposLicenca;
/** Os erros por campo: cada valor é a CHAVE do texto (traduz-se no ecrã). */
export type ErrosLicenca = Partial<Record<CampoLicenca, string>>;

export const LICENCA_VAZIA: CamposLicenca = {
  produto: "", fabricante: "", modelo: "", lugares: "", custoUnitario: "", moeda: "EUR", periodicidade: "", proximaRenovacao: "", renovacaoAutomatica: false,
  meioPagamento: "", responsavelUserId: "", fornecedorId: "", revendedorId: "", cofreReferencia: "", notas: "",
};

const numeroEmTexto = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ","));

/** Os campos do formulário a partir de uma licença da base (os números em texto, com vírgula). */
export function camposDaLicenca(l: LicencaLista & { cofreReferencia?: string | null }): CamposLicenca {
  return {
    produto: l.produto,
    fabricante: l.fabricante ?? "",
    modelo: l.modelo,
    lugares: l.lugaresContratados === null ? "" : String(l.lugaresContratados),
    custoUnitario: l.custoUnitario === null ? "" : numeroEmTexto(l.custoUnitario),
    moeda: l.moeda ?? "EUR",
    periodicidade: l.periodicidade,
    proximaRenovacao: l.proximaRenovacao ?? "",
    renovacaoAutomatica: l.renovacaoAutomatica,
    meioPagamento: l.meioPagamento ?? "",
    responsavelUserId: l.responsavelUserId ?? "",
    fornecedorId: l.fornecedorId ?? "",
    revendedorId: l.revendedorId ?? "",
    cofreReferencia: l.cofreReferencia ?? "",
    notas: l.notas ?? "",
  };
}

/** Valida o formulário como a base: devolve a chave do texto do erro de cada campo (nada se está tudo certo). */
export function validarLicenca(c: CamposLicenca): ErrosLicenca {
  const e: ErrosLicenca = {};
  const produto = c.produto.trim();
  if (produto === "") e.produto = "ativos.lic.val.produto";
  else if (produto.length > LIMITES_LICENCA.produto || TEM_CONTROLO.test(produto)) e.produto = "ativos.lic.val.produtoLimite";
  const fabricante = c.fabricante.trim();
  if (fabricante.length > LIMITES_LICENCA.fabricante || TEM_CONTROLO.test(fabricante)) e.fabricante = "ativos.lic.val.fabricanteLimite";
  if (c.modelo === "") e.modelo = "ativos.lic.val.modelo";
  if (c.periodicidade === "") e.periodicidade = "ativos.lic.val.periodicidade";

  if (c.modelo !== "" && temLugares(c.modelo)) {
    const lugares = numeroDoCampo(c.lugares);
    if (lugares === null) e.lugares = "ativos.lic.val.lugares";
    else if (Number.isNaN(lugares) || !Number.isInteger(lugares) || lugares < 1 || lugares > LIMITES_LICENCA.lugares) e.lugares = "ativos.lic.val.lugaresInteiro";
  } else if (c.modelo !== "" && c.lugares.trim() !== "") {
    e.lugares = "ativos.lic.val.lugaresNao";
  }

  const custo = numeroDoCampo(c.custoUnitario);
  if (custo !== null && (Number.isNaN(custo) || custo < 0 || custo > LIMITES_LICENCA.custo || aoCentimo(custo) !== custo)) e.custoUnitario = "ativos.lic.val.custo";

  const data = c.proximaRenovacao.trim();
  if (c.periodicidade === "por_uso") {
    if (c.renovacaoAutomatica) e.renovacaoAutomatica = "ativos.lic.val.porUsoSemRenovacao";
    if (data !== "") e.proximaRenovacao = "ativos.lic.val.porUsoSemData";
  } else if (data !== "") {
    if (!dataReal(data) || data < DATA_MINIMA || data > DATA_MAXIMA) e.proximaRenovacao = "ativos.lic.val.data";
  } else if (c.renovacaoAutomatica) {
    e.proximaRenovacao = "ativos.lic.val.automaticaPedeData";
  }

  const cofre = c.cofreReferencia.trim();
  if (cofre !== "") {
    if (cofre.length > LIMITES_LICENCA.cofre || TEM_CONTROLO.test(cofre)) e.cofreReferencia = "ativos.lic.val.cofreLimite";
    else if (pareceChaveDeProduto(cofre)) e.cofreReferencia = "ativos.lic.val.cofreChave";
  }
  const notas = c.notas.trim();
  if (notas.length > LIMITES_LICENCA.notas || TEM_CONTROLO.test(notas)) e.notas = "ativos.lic.val.notasLimite";
  return e;
}

export interface PermissoesDoFormulario {
  /** Sem `ativos.custos.view` o custo e a moeda nunca se enviam. */
  podeVerCustos: boolean;
  /** Sem `suppliers.view` nem `ativos.edit` o fornecedor e o revendedor nunca se enviam. */
  podeVerFornecedores: boolean;
}

/**
 * Os campos que o formulário não mostra neste momento: os lugares fora dos modelos com lugares, a renovação a pagar por uso, o custo e a moeda sem
 * `ativos.custos.view`, o fornecedor e o revendedor sem poder ver fornecedores. Um erro de validação num destes não tem campo onde aparecer: o ecrã
 * di-lo no aviso geral, em vez de o «Guardar» não fazer nada.
 */
export function camposEscondidosDaLicenca(c: CamposLicenca, permissoes: PermissoesDoFormulario): CampoLicenca[] {
  const escondidos: CampoLicenca[] = [];
  if (!temLugares(c.modelo)) escondidos.push("lugares");
  if (c.periodicidade === "por_uso") escondidos.push("proximaRenovacao", "renovacaoAutomatica");
  if (!permissoes.podeVerCustos) escondidos.push("custoUnitario", "moeda");
  if (!permissoes.podeVerFornecedores) escondidos.push("fornecedorId", "revendedorId");
  return escondidos;
}

type ChaveDeDados = { chave: string; valor: (c: CamposLicenca) => unknown; grupo?: "custos" | "fornecedores" };

const aparado = (t: string): string | null => (t.trim() === "" ? null : t.trim());
const numeroOuNulo = (t: string): number | null => {
  const n = numeroDoCampo(t);
  return n === null || Number.isNaN(n) ? null : n;
};

const CHAVES_DE_DADOS: readonly ChaveDeDados[] = [
  { chave: "produto", valor: (c) => aparado(c.produto) },
  { chave: "fabricante", valor: (c) => aparado(c.fabricante) },
  { chave: "modelo", valor: (c) => aparado(c.modelo) },
  { chave: "lugares_contratados", valor: (c) => (c.modelo !== "" && temLugares(c.modelo) ? numeroOuNulo(c.lugares) : null) },
  { chave: "custo_unitario", valor: (c) => numeroOuNulo(c.custoUnitario), grupo: "custos" },
  { chave: "moeda", valor: (c) => c.moeda, grupo: "custos" },
  { chave: "periodicidade", valor: (c) => aparado(c.periodicidade) },
  { chave: "proxima_renovacao", valor: (c) => aparado(c.proximaRenovacao) },
  { chave: "renovacao_automatica", valor: (c) => c.renovacaoAutomatica },
  { chave: "meio_pagamento", valor: (c) => aparado(c.meioPagamento) },
  { chave: "responsavel_user_id", valor: (c) => aparado(c.responsavelUserId) },
  { chave: "fornecedor_id", valor: (c) => aparado(c.fornecedorId), grupo: "fornecedores" },
  { chave: "revendedor_id", valor: (c) => aparado(c.revendedorId), grupo: "fornecedores" },
  { chave: "cofre_referencia", valor: (c) => aparado(c.cofreReferencia) },
  { chave: "notas", valor: (c) => aparado(c.notas) },
];

/**
 * O `p_dados` de `rpc_licenca_gravar`. Ao criar (`inicial` nulo) leva o que está preenchido; ao editar só o que mudou (o que se apaga vai a `null`). O custo e a
 * moeda só seguem com `ativos.custos.view`, e o fornecedor e o revendedor só a quem os pode escolher.
 */
export function argumentosDaLicenca(c: CamposLicenca, inicial: CamposLicenca | null, permissoes: PermissoesDoFormulario): Record<string, unknown> {
  const dados: Record<string, unknown> = {};
  for (const k of CHAVES_DE_DADOS) {
    if (k.grupo === "custos" && !permissoes.podeVerCustos) continue;
    if (k.grupo === "fornecedores" && !permissoes.podeVerFornecedores) continue;
    const valor = k.valor(c);
    if (inicial === null) {
      // A moeda só se envia com um custo; a renovação automática só quando é verdadeira.
      if (k.chave === "moeda" && numeroOuNulo(c.custoUnitario) === null) continue;
      if (valor === null || (k.chave === "renovacao_automatica" && valor === false)) continue;
      dados[k.chave] = valor;
    } else if (valor !== k.valor(inicial)) {
      dados[k.chave] = valor;
    }
  }
  return dados;
}

const CAMPO_DA_CHAVE: Record<string, CampoLicenca> = {
  produto: "produto", fabricante: "fabricante", fornecedor_id: "fornecedorId", revendedor_id: "revendedorId", modelo: "modelo", lugares_contratados: "lugares",
  custo_unitario: "custoUnitario", periodicidade: "periodicidade", moeda: "moeda", proxima_renovacao: "proximaRenovacao", renovacao_automatica: "renovacaoAutomatica",
  meio_pagamento: "meioPagamento", responsavel_user_id: "responsavelUserId", cofre_referencia: "cofreReferencia", notas: "notas",
};

const detalheDoErro = (erro: unknown): string | null => {
  const d = registo(erro)?.details;
  return typeof d === "string" && d.trim() !== "" ? d.trim() : null;
};

/** O campo a que um ATV67 se refere, pela chave que abre o motivo da base («lugares_contratados: há 3 lugares em uso.»); nulo noutro código ou sem chave conhecida. */
export function campoDoErroLicenca(erro: unknown): CampoLicenca | null {
  if (codigoAtv(erro) !== "ATV67") return null;
  const chave = /^(\w+):/.exec(detalheDoErro(erro) ?? "")?.[1];
  return chave ? CAMPO_DA_CHAVE[chave] ?? null : null;
}

/** O motivo da base (pt-PT) de um ATV67, sem a chave que o abre; nulo noutro código ou sem motivo. */
export function motivoDaLicenca(erro: unknown): string | null {
  if (codigoAtv(erro) !== "ATV67") return null;
  const d = detalheDoErro(erro);
  if (d === null) return null;
  const sem = d.replace(/^\w+:\s*/, "").trim();
  return sem === "" ? null : sem;
}
