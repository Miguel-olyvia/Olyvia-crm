/**
 * O custo de TODAS as pessoas num mês (módulo «Custos» do RH), em contas puras. Cada linha usa o MESMO `custoDoMes` da aba
 * Custo da ficha, e a retribuição do mês é a do «Cálculo do mês» (o total bruto de cada pessoa), por isso o módulo, as
 * fichas e o cálculo batem por construção: nada aqui refaz uma conta de salário.
 */
import { arredondar, custoPorHora, horasPrevistasDoMes, somarMeses, type MesIso } from "./custo";
import type { DecomposicaoRetribuicao } from "./contasDoMes";
import { custoDoMes, type AvulsoCusto, type CustoDoMes } from "./custoMes";
import type { EquipamentoPessoa } from "./equipamentos";
import type { EstimadoPeloCargo, RazaoSemEstimativa } from "./estimativaCusto";
import { comissaoParaContas, type ComissaoDaPessoa } from "@/components/rh-exemplo/custo/comissaoCusto";

/** Valores de exemplo (não vêm do banco de horas nem da assiduidade): JÁ NÃO se mostram ao utilizador nem entram em conta nenhuma; ficam exportados por compatibilidade. */
export const SALDO_BANCO_HORAS_EXEMPLO = 3;
export const HORAS_FEITAS_A_MAIS_EXEMPLO = 2;

export interface PessoaParaCusto {
  pessoaId: string;
  nome: string;
  cargo: string | null;
  centroId: string | null;
  centro: string | null;
  filialId: string | null;
  filial: string | null;
  tipoContrato: string | null;
  /** Mes fechado sem valores gravados para esta pessoa: a retribuicao e as horas nao se recalculam (ficam sem valor). */
  semValoresGravados?: boolean;
  /** O total bruto da pessoa no «Cálculo do mês» (`null` = sem retribuição registada). */
  retribuicaoMes: number | null;
  /** Sem retribuicao em vigor mas com cargo de salario mensal: `retribuicaoMes` e o salario base do cargo (so nos Custos, nunca num mes fechado). */
  estimadoPeloCargo?: EstimadoPeloCargo;
  /** Porque a pessoa fica sem valor (sem retribuicao e sem estimativa possivel); ausente com retribuicao, estimativa ou mes fechado. */
  razaoSemValor?: RazaoSemEstimativa;
  horasSemanais: number;
  /** O seguro de acidentes do CARGO (%), sobre o salario base; ausente/`null` = o cargo nao tem seguro (ou nao se leu). */
  seguroPct?: number | null;
  /** Nao se sabe o cargo (pessoa que so existe no gravado do fecho): o seguro nao entra e as contas dizem «cargo desconhecido». */
  seguroDesconhecido?: boolean;
  /** A retribuicao separada em partes (do processamento vivo ou do gravado no fecho); ausente = estimativa pelo cargo. */
  decomposicao?: DecomposicaoRetribuicao | null;
}

export interface ContextoCusto {
  mes: MesIso;
  avulsos: readonly AvulsoCusto[];
  equipamentos: readonly EquipamentoPessoa[];
  excecoes: Readonly<Record<string, number | null>>;
  /** Horas realizadas GRAVADAS no fecho, por pessoa (mes fechado); sem a pessoa aqui, a conta de exemplo de sempre. */
  horasRealizadas?: ReadonlyMap<string, number>;
  /** A comissao comercial do mes por pessoa (`comissaoDaPessoa`); ausente = sem comissoes (tudo como antes). */
  comissoes?: ReadonlyMap<string, ComissaoDaPessoa>;
}

export type ChaveParte = "retribuicao" | "avulsos" | "comissao" | "provisao" | "encargos" | "seguro" | "equipamentos";

export interface ParteCusto {
  chave: ChaveParte;
  valor: number;
  /** Percentagem do custo total do mês, com uma casa decimal. */
  pct: number;
}

export interface LinhaCusto extends PessoaParaCusto {
  retribuicao: number | null;
  avulsosMes: number;
  encargos: number;
  seguro: number;
  equipamentosMes: number;
  nEquipamentos: number;
  /** A provisao de ferias e Natal do mes (um custo; 0 sem retribuicao). */
  provisaoMes: number;
  total: number | null;
  porHora: number | null;
  composicao: ParteCusto[];
  /** A comissao que ENTROU no total do mes (so presente quando a pessoa tem comissao). */
  comissaoMes?: number;
  /** A comissao da pessoa, para o detalhe (tambem a «nao confirmada no fecho», que fica fora do total). */
  comissao?: ComissaoDaPessoa;
}

/** O custo de uma pessoa num mês: o que a aba Custo da ficha e o módulo mostram. */
export function custoDaPessoaNoMes(p: PessoaParaCusto, c: ContextoCusto): CustoDoMes {
  const previstas = horasPrevistasDoMes(p.horasSemanais, c.mes);
  return custoDoMes({
    mes: c.mes,
    salarioMes: p.retribuicaoMes,
    avulsos: c.avulsos.filter((a) => a.pessoaId === p.pessoaId),
    equipamentos: c.equipamentos.filter((e) => e.pessoaId === p.pessoaId),
    seguroPct: p.seguroPct ?? null,
    seguroDesconhecido: p.seguroDesconhecido,
    decomposicao: p.decomposicao ?? null,
    estimado: p.estimadoPeloCargo !== undefined,
    excecaoTaxa: c.excecoes[p.pessoaId] ?? null,
    horasSemanais: p.horasSemanais,
    // Mes fechado sem valores gravados: sem horas (nunca as de exemplo); a linha avisa.
    horasFeitas: p.semValoresGravados ? 0 : arredondar(c.horasRealizadas?.get(p.pessoaId) ?? previstas + HORAS_FEITAS_A_MAIS_EXEMPLO),
    comissao: comissaoParaContas(c.comissoes?.get(p.pessoaId)),
  });
}

/** As partes do custo; a comissao so aparece quando existe (sem ela, as mesmas partes de sempre). */
export type PartesDoCusto = Record<Exclude<ChaveParte, "comissao" | "provisao">, number> & { comissao?: number; provisao?: number };

/** As partes do custo de um mes, pela ordem da barra; `comissao` so entra quando tem valor. */
export function partesDoCusto(retribuicao: number, r: Pick<CustoDoMes, "avulsos" | "comissao" | "provisao" | "encargosTaxa" | "seguro" | "outrosCustos">): PartesDoCusto {
  return {
    retribuicao,
    avulsos: r.avulsos,
    ...(r.comissao ? { comissao: r.comissao } : {}),
    ...(r.provisao ? { provisao: r.provisao } : {}),
    encargos: r.encargosTaxa,
    seguro: r.seguro,
    equipamentos: r.outrosCustos,
  };
}

/** As partes do custo total, por ordem, cada uma com a sua percentagem (vazio se o custo não tem valor). */
export function composicaoDoCusto(partes: PartesDoCusto, total: number | null): ParteCusto[] {
  if (total === null || total <= 0) return [];
  return (Object.keys(partes) as ChaveParte[]).map((chave) => {
    const valor = partes[chave] ?? 0;
    return { chave, valor, pct: Math.round((valor / total) * 1000) / 10 };
  });
}

export function montarLinhaCusto(p: PessoaParaCusto, c: ContextoCusto): LinhaCusto {
  const r = custoDaPessoaNoMes(p, c);
  const retribuicao = p.retribuicaoMes;
  const comissao = c.comissoes?.get(p.pessoaId);
  return {
    ...p,
    retribuicao,
    avulsosMes: r.avulsos,
    encargos: r.encargosTaxa,
    seguro: r.seguro,
    equipamentosMes: r.outrosCustos,
    nEquipamentos: r.nEquipamentos,
    provisaoMes: r.provisao,
    total: r.total,
    porHora: custoPorHora(r.total, r.horasPrevistas),
    composicao: composicaoDoCusto(partesDoCusto(retribuicao ?? 0, r), r.total),
    ...(comissao ? { comissaoMes: r.comissao ?? 0, comissao } : {}),
  };
}

export interface TotaisCusto {
  pessoas: number;
  retribuicao: number;
  encargos: number;
  seguro: number;
  avulsos: number;
  /** As comissoes que entraram no total. */
  comissao: number;
  /** As provisoes de ferias e Natal. */
  provisao: number;
  equipamentos: number;
  nEquipamentos: number;
  total: number;
  /** Quantas pessoas ficam sem custo por não terem retribuição registada. */
  semValor: number;
  /** Quantas pessoas contam com a estimativa pelo salário do cargo (sem retribuição definida). */
  estimados: number;
}

export function totaisDaOrganizacao(linhas: readonly LinhaCusto[]): TotaisCusto {
  return {
    pessoas: linhas.length,
    retribuicao: somarMeses(linhas.map((l) => l.retribuicao)),
    encargos: somarMeses(linhas.map((l) => l.encargos)),
    seguro: somarMeses(linhas.map((l) => l.seguro)),
    avulsos: somarMeses(linhas.map((l) => l.avulsosMes)),
    comissao: somarMeses(linhas.map((l) => l.comissaoMes ?? 0)),
    provisao: somarMeses(linhas.map((l) => l.provisaoMes)),
    equipamentos: somarMeses(linhas.map((l) => l.equipamentosMes)),
    nEquipamentos: linhas.reduce((s, l) => s + l.nEquipamentos, 0),
    total: somarMeses(linhas.map((l) => l.total)),
    semValor: linhas.filter((l) => l.total === null).length,
    estimados: linhas.filter((l) => l.estimadoPeloCargo !== undefined).length,
  };
}

export type ColunaCusto = "nome" | "centro" | "retribuicao" | "encargos" | "avulsosMes" | "comissaoMes" | "provisaoMes" | "equipamentosMes" | "seguro" | "total" | "porHora";
export type Sentido = "asc" | "desc";

const valorDaColuna = (l: LinhaCusto, coluna: ColunaCusto): string | number | null =>
  coluna === "nome" ? l.nome : coluna === "centro" ? (l.centro ?? null) : coluna === "comissaoMes" ? (l.comissaoMes ?? null) : l[coluna];

/** Ordena por uma coluna; os vazios ficam sempre no fim, e o empate desfaz-se pelo nome. */
export function ordenarLinhas(linhas: readonly LinhaCusto[], coluna: ColunaCusto, sentido: Sentido): LinhaCusto[] {
  const fator = sentido === "asc" ? 1 : -1;
  return [...linhas].sort((a, b) => {
    const x = valorDaColuna(a, coluna);
    const y = valorDaColuna(b, coluna);
    if (x === null && y === null) return a.nome.localeCompare(b.nome, "pt");
    if (x === null) return 1;
    if (y === null) return -1;
    const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "pt");
    return cmp === 0 ? a.nome.localeCompare(b.nome, "pt") : cmp * fator;
  });
}

export interface FiltrosCusto {
  texto: string;
  /** «todos», «f:<filial>» ou «l:<centro>». */
  local: string;
  /** «todos» ou o tipo de contrato. */
  contrato: string;
}

export const SEM_FILTRO = "todos";

const semAcentos = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filtrarLinhas(linhas: readonly LinhaCusto[], f: FiltrosCusto): LinhaCusto[] {
  const texto = semAcentos(f.texto.trim());
  return linhas.filter((l) => {
    if (texto !== "" && !semAcentos(l.nome).includes(texto)) return false;
    if (f.contrato !== SEM_FILTRO && l.tipoContrato !== f.contrato) return false;
    if (f.local.startsWith("f:")) return l.filialId === f.local.slice(2);
    if (f.local.startsWith("l:")) return l.centroId === f.local.slice(2);
    return true;
  });
}
