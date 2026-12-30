// O catálogo da BMG Services (29/12/2026): os três serviços que se escolhem na ficha da lead, com o que cada um inclui, quanto custa, por quanto se
// vende e com que gente e material se faz. Nada se escreve duas vezes: os serviços e as listas são os da lead, as contas são as do orçamento.
// Regras puras, com testes.
import { SERVICOS, USOS_ESPACO, type Servico, type TipoAtivo } from "@/lib/bms/tipos";
import { TAXAS_DA_CASA } from "../gestao/mapaOrcamento";
import { areaNova, custoDe, itensDoLevantamento, margemDe, postoNovo, precoDe, textoRotina, type ItemOrc, type Precos } from "../percurso/orcamento/contas";
import { EQUIPAMENTOS_COMUNS, POSTOS_COMUNS } from "../percurso/regrasLevantamento";
import { descreverDuracao } from "../contratos/regrasContratos";
import { CATEGORIAS, situacao, valorEmCasa, type Categoria, type Produto } from "../produtos/regrasProdutos";

/** O que se pergunta em cada serviço quando se preenche a lead. */
export const PERGUNTA_DA_LEAD: Record<Servico, { titulo: string; itens: readonly string[] }> = {
  limpeza: { titulo: "Espaços", itens: USOS_ESPACO },
  manutencao: { titulo: "Equipamentos", itens: EQUIPAMENTOS_COMUNS },
  concierge: { titulo: "Postos", itens: POSTOS_COMUNS },
};
export const TIPO_DO_SERVICO: Record<Servico, TipoAtivo> = { limpeza: "espaco", manutencao: "equipamento", concierge: "posto" };

// ---------------------------------------------------------------------------------------------------------------- os preços
/** Os custos por hora que se usam: os que a casa gravou, a média das fichas dos técnicos e, onde faltam, os do método da casa. `porConfirmar` diz
 *  quais ainda ninguém gravou; `abaixo`, desses, os que ficam abaixo do método da casa e fariam orçamentos baratos de mais. */
export function precosDoCatalogo(p: Precos, guardadas: Partial<Record<Servico, number>> = {}): { precos: Precos; porConfirmar: Servico[]; abaixo: Servico[] } {
  const porConfirmar = SERVICOS.map((s) => s.id).filter((s) => !guardadas[s]), abaixo = porConfirmar.filter((s) => (p.taxas[s] || Infinity) < TAXAS_DA_CASA[s]);
  return { precos: { ...p, taxas: { ...TAXAS_DA_CASA, ...Object.fromEntries(Object.entries(p.taxas).filter(([, v]) => v)) } }, porConfirmar, abaixo };
}

export interface LinhaPreco { nome: string; detalhe: string; /** Por mês. */ custo: number; preco: number; margem: number | null }
/** Os metros de referência da tabela da limpeza. */
export const M2_REFERENCIA = 100;
const linha = (nome: string, detalhe: string, p: Precos, i: ItemOrc): LinhaPreco => { const custo = custoDe(p, i) ?? 0, preco = precoDe(p, i) ?? 0; return { nome, detalhe, custo, preco, margem: margemDe(custo, preco) }; };

/** Uma tabela de referência por mês, com as contas do orçamento: o que lá se escreve dá o mesmo valor. */
export function tabelaDePrecos(s: Servico, p: Precos): LinhaPreco[] {
  if (s === "limpeza") {
    const dias: [string, number[]][] = [["Todos os dias úteis", [1, 2, 3, 4, 5]], ["3 vezes por semana", [1, 3, 5]], ["Uma vez por semana", [1]]];
    return dias.map(([nome, d]) => linha(nome, `${M2_REFERENCIA} m²`, p, { ...areaNova(p.margem, { freq: d.length === 1 ? "semanal" : "diaria", dias: d, hora: "07:00" }), m2: M2_REFERENCIA }));
  }
  if (s === "manutencao") {
    const feito = itensDoLevantamento(s, { edificio: "", areas: [], postos: [], equipamentos: EQUIPAMENTOS_COMUNS.map((nome, i) => ({ id: String(i), nome, subcategoria: null, piso: null })) }, p.margem);
    return EQUIPAMENTOS_COMUNS.flatMap((nome) => { const i = feito.find((x) => x.nome === nome); return i ? [linha(nome, `${textoRotina({ ...i.rotina!, min: null })}, ${descreverDuracao(i.min!)}`, p, i)] : []; });
  }
  const postos: [string, string, number, number[]][] = [["8 horas", "Dias úteis", 480, [1, 2, 3, 4, 5]], ["12 horas", "Dias úteis", 720, [1, 2, 3, 4, 5]], ["24 horas", "Todos os dias", 1440, [1, 2, 3, 4, 5, 6, 7]]];
  return postos.map(([nome, detalhe, min, dias]) => linha(nome, detalhe, p, { ...postoNovo(p.margem), min, feriados: dias.length === 7, rotina: { freq: "diaria", dias, hora: "08:00" } }));
}

// ---------------------------------------------------------------------------------------------------------------- o que temos a cargo
export interface AtivoCatalogo { id: string; edificio_id: string; tipo: TipoAtivo; nome: string; categoria: string | null; estado: string; area_m2: number | null }
export interface GrupoAtivos { nome: string; n: number; edificios: number; comProblema: number; m2: number; /** Os nomes que mais se repetem. */ exemplos: string[] }
/** «Extintor 3» e «Extintor 12» são a mesma coisa. */
const semNumero = (n: string) => n.replace(/[\s-]*\d+$/, "").trim() || n;
/** O que há nos edifícios, por categoria, do que há mais para o que há menos. «Outro» fica no fim. */
export function gruposDeAtivos(l: readonly AtivoCatalogo[], tipo: TipoAtivo): GrupoAtivos[] {
  const m = new Map<string, AtivoCatalogo[]>();
  for (const a of l) if (a.tipo === tipo) { const k = a.categoria?.trim() || "Outro"; m.set(k, [...(m.get(k) ?? []), a]); }
  return [...m].map(([nome, x]) => {
    const nomes = new Map<string, number>(); for (const a of x) { const n = semNumero(a.nome); nomes.set(n, (nomes.get(n) ?? 0) + 1); }
    return { nome, n: x.length, edificios: new Set(x.map((a) => a.edificio_id)).size, comProblema: x.filter((a) => a.estado !== "ok").length, m2: x.reduce((t, a) => t + Number(a.area_m2 ?? 0), 0), exemplos: [...nomes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt")).slice(0, 4).map(([n]) => n) };
  }).sort((a, b) => Number(a.nome === "Outro") - Number(b.nome === "Outro") || b.n - a.n || a.nome.localeCompare(b.nome, "pt"));
}

// ---------------------------------------------------------------------------------------------------------------- com quê e com quem
/** Em que serviços se gasta cada tipo de produto. */
export const SERVICOS_DA_CATEGORIA: Record<Categoria, readonly Servico[]> = {
  limpeza: ["limpeza"], higiene: ["limpeza"], sacos: ["limpeza"], utensilios: ["limpeza"], maquinas: ["limpeza"], ferramentas: ["manutencao"], protecao: ["limpeza", "manutencao", "concierge"], copa: ["concierge"], outro: [],
};
export interface GrupoConsumiveis { id: Categoria; nome: string; n: number; valor: number; aAcabar: number; porContar: number }
export function gruposDeConsumiveis(l: readonly Produto[], s?: Servico): GrupoConsumiveis[] {
  return CATEGORIAS.filter((c) => !s || SERVICOS_DA_CATEGORIA[c.id].includes(s)).map((c) => {
    const x = l.filter((p) => p.categoria === c.id);
    return { id: c.id, nome: c.nome, n: x.length, valor: valorEmCasa(x), aAcabar: x.filter((p) => ["acabou", "pouco"].includes(situacao(p))).length, porContar: x.filter((p) => situacao(p) === "contar").length };
  }).filter((g) => g.n).sort((a, b) => b.n - a.n);
}

/** Que serviço nosso ajuda cada área de um fornecedor. */
const AREAS_DO_SERVICO: Record<Servico, readonly string[]> = {
  limpeza: ["limpeza", "higiene", "maquinas", "pragas", "verdes", "piscinas"],
  manutencao: ["avac", "eletricidade", "canalizacao", "bombas", "incendio", "gas", "portas", "chaves", "obras", "fachadas", "serralharia", "cctv", "inspecoes", "materiais"],
  concierge: ["vigilancia"],
};
export interface FornecedorCatalogo { id: string; nome: string; areas: readonly string[]; primeira_escolha: readonly string[] }
/** Quem ajuda de fora neste serviço: pelo que faz, ou por ter um serviço ou um técnico aceite. Os de 1.ª escolha vêm primeiro. */
export function fornecedoresDoServico<T extends FornecedorCatalogo>(l: readonly T[], s: Servico, com: ReadonlySet<string> = new Set()): T[] {
  const areas = AREAS_DO_SERVICO[s], primeiro = (f: T) => f.primeira_escolha.some((a) => areas.includes(a));
  return l.filter((f) => com.has(f.id) || f.areas.some((a) => areas.includes(a))).sort((a, b) => Number(primeiro(b)) - Number(primeiro(a)) || a.nome.localeCompare(b.nome, "pt"));
}

export interface PessoaCatalogo { id: string; nome: string; cargo: string | null; servico: Servico; /** Da casa, ou o nome do fornecedor. */ de: string; fora: boolean }
export function pessoasDoCatalogo(
  casa: readonly { pessoa_id: string; nome: string; empresa_id: string; empresa_nome: string; cargo: string | null; subcontratado: boolean }[],
  servicoDaEmpresa: ReadonlyMap<string, Servico>,
  fora: readonly { id: string; pessoa_id: string | null; nome: string; servico: Servico; oficios: readonly string[]; estado: string; fornecedor: string }[],
): PessoaCatalogo[] {
  const aprovados = fora.filter((t) => t.estado === "aprovado"), jaVem = new Set(aprovados.flatMap((t) => (t.pessoa_id ? [t.pessoa_id] : [])));
  // um técnico de um fornecedor também tem ficha de pessoa: conta uma vez, do lado do fornecedor
  const nossos = casa.flatMap((t): PessoaCatalogo[] => { const servico = servicoDaEmpresa.get(t.empresa_id); return servico && !jaVem.has(t.pessoa_id) ? [{ id: t.pessoa_id, nome: t.nome, cargo: t.cargo, servico, de: t.empresa_nome.replace(/\s*Beta$/, ""), fora: t.subcontratado }] : []; });
  return [...nossos, ...aprovados.map((t) => ({ id: t.id, nome: t.nome, cargo: t.oficios.join(", ") || null, servico: t.servico, de: t.fornecedor, fora: true }))].sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
}

/** As leads ainda abertas que pedem este serviço. */
export const leadsDoServico = (l: readonly { servicos: readonly Servico[]; fase: string }[], s: Servico): number => l.filter((n) => n.servicos?.includes(s) && !["perdido", "em_servico"].includes(n.fase)).length;

// ---------------------------------------------------------------------------------------------------------------- a janela dos preços
export interface FormPrecos { taxas: Record<Servico, number | null>; ritmo: number | null; margem: number }
export const formPrecos = (p: Precos): FormPrecos => ({ taxas: { limpeza: p.taxas.limpeza ?? null, manutencao: p.taxas.manutencao ?? null, concierge: p.taxas.concierge ?? null }, ritmo: p.ritmo, margem: p.margem });
export function erroPrecos(f: FormPrecos): string | null {
  for (const s of SERVICOS) if (!f.taxas[s.id]) return `Falta quanto custa uma hora de ${s.nome.toLowerCase()}.`;
  return f.ritmo ? null : "Falta quantos metros se limpam numa hora.";
}
