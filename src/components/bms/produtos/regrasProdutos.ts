// Os produtos (28/12/2026, migração 20270176000000): os que cada fornecedor vende e os que temos em casa. Regras puras, com testes. Servem à
// equipa (/bmg/produtos e /bmg/fornecedores) e ao portal que o fornecedor abre com a sua ligação.
import { euros } from "@/lib/bms/tipos";
import type { Tom } from "../pecas";
import { normalizar } from "../tarefas/regrasTarefas";
import { lerPreco, type EstadoServico } from "../fornecedores/regrasFornecedores";

export type Categoria = "limpeza" | "higiene" | "sacos" | "utensilios" | "maquinas" | "protecao" | "ferramentas" | "copa" | "outro";
/** `palavras`: com o que se adivinha a categoria pelo nome. A primeira que acertar ganha, por isso a ordem conta. */
export const CATEGORIAS: readonly { id: Categoria; nome: string; tom: Tom; palavras: string }[] = [
  { id: "protecao", nome: "Luvas e fardas", tom: "lilas", palavras: "luva mascara farda polo colete bota oculos avental touca" },
  { id: "sacos", nome: "Sacos", tom: "neutro", palavras: "saco rolo_saco" },
  { id: "higiene", nome: "Papel e higiene", tom: "pessego", palavras: "papel toalha toalhete sabonete gel_desinfetante alcool_gel guardanapo higienico lenco rolo_espiral tela_urinol tapete_urinol dispensador" },
  { id: "maquinas", nome: "Máquinas e peças", tom: "azul", palavras: "aspirador autolavadora rotativa mangueira escova_circular filtro motor bateria buddy" },
  { id: "utensilios", nome: "Panos e utensílios", tom: "aviso", palavras: "pano esfregao esfregona vassoura balde mopa cabo pa_do_lixo pa_lixo espanador piacaba salva_unhas esponja borrifador frasco garrafa pistola raspador franja pinca prensa carro bandeja peluche punho suporte lamina cruzeta borracha guia armacao sinal divisorias escova" },
  { id: "limpeza", nome: "Produtos de limpeza", tom: "menta", palavras: "detergente deter lava limpa desinfetante desincrustante decapante lixivia cloro abrilhantador ambientador pastilhas creme desengordurante removedor multiusos insecticida inseticida cera" },
  { id: "copa", nome: "Café e copa", tom: "pessego", palavras: "cafe capsula acucar agua copo cha_ colher" },
  { id: "ferramentas", nome: "Peças e ferramentas", tom: "azul", palavras: "parafuso bucha broca chave fechadura lampada led tubo torneira cola silicone fita tinta pincel disjuntor tomada" },
  { id: "outro", nome: "Outros", tom: "neutro", palavras: "" },
];
export const categoria = (id: string) => CATEGORIAS.find((c) => c.id === id) ?? CATEGORIAS[CATEGORIAS.length - 1]!;
/** «ROLO SACO LIXO 30LT» → sacos. Só adivinha: muda-se à mão. */
export function adivinharCategoria(nome: string): Categoria {
  const t = ` ${normalizar(nome).replace(/[^a-z0-9]+/g, " ")} `;
  return CATEGORIAS.find((c) => c.palavras && c.palavras.split(" ").some((p) => t.includes(` ${p.replace(/_/g, " ")}`)))?.id ?? "outro";
}

export type UnidadeProduto = "un" | "caixa" | "pack" | "rolo" | "litro" | "kg" | "metro" | "m2" | "par";
export const UNIDADES_PRODUTO: readonly { id: UnidadeProduto; nome: string; por: string; um: string; varios: string }[] = [
  { id: "un", nome: "Unidade", por: "cada", um: "unidade", varios: "unidades" }, { id: "caixa", nome: "Caixa", por: "por caixa", um: "caixa", varios: "caixas" }, { id: "pack", nome: "Pack", por: "por pack", um: "pack", varios: "packs" },
  { id: "rolo", nome: "Rolo", por: "por rolo", um: "rolo", varios: "rolos" }, { id: "litro", nome: "Litro", por: "por litro", um: "litro", varios: "litros" }, { id: "kg", nome: "Quilo", por: "por quilo", um: "quilo", varios: "quilos" },
  { id: "metro", nome: "Metro", por: "por metro", um: "metro", varios: "metros" }, { id: "m2", nome: "m²", por: "por m²", um: "m²", varios: "m²" }, { id: "par", nome: "Par", por: "por par", um: "par", varios: "pares" },
];
const unidade = (id: string) => UNIDADES_PRODUTO.find((u) => u.id === id) ?? UNIDADES_PRODUTO[0]!;
export const numero = (n: number): string => n.toLocaleString("pt-PT", { maximumFractionDigits: 2 });
export const quantos = (n: number, u: string): string => `${numero(n)} ${n === 1 ? unidade(u).um : unidade(u).varios}`;
export const precoProduto = (p: { preco: number | null; unidade: string }): string => (p.preco === null ? "Preço a combinar" : `${euros(Number(p.preco))} ${unidade(p.unidade).por}`);

// ---------------------------------------------------------------------------------------------------------------- os do fornecedor
export interface ProdutoFornecedor {
  id: string; fornecedor_id?: string; nome: string; referencia: string | null; categoria: Categoria; unidade: UnidadeProduto; preco: number | null;
  /** O último preço a que a BMG Services disse que sim. */ preco_aceite: number | null; /** O nome e a unidade desse sim. */ nome_aceite?: string | null; unidade_aceite?: string | null; disponivel: boolean; estado: EstadoServico; motivo: string | null; updated_at?: string;
}
type Combinado = Pick<ProdutoFornecedor, "preco" | "preco_aceite"> & { nome?: string; unidade?: string; nome_aceite?: string | null; unidade_aceite?: string | null };
/** O que mudou no preço desde o último sim: +0,30 € (mais 10 %). Nada, se é novo, se o preço é o mesmo ou se a unidade mudou: uma caixa e uma unidade não se comparam. */
export function mudancaDePreco(p: Combinado): { antes: number; dif: number; pct: number | null } | null {
  if (p.preco === null || p.preco_aceite === null || (p.unidade_aceite && p.unidade_aceite !== p.unidade)) return null;
  const antes = Number(p.preco_aceite), dif = Math.round((Number(p.preco) - antes) * 100) / 100;
  return dif ? { antes, dif, pct: antes > 0 ? Math.round((dif / antes) * 100) : null } : null;
}
/** O resto do que mudou desde o último sim, para quem decide não ter de adivinhar: a unidade, o nome, ou ter ficado sem preço. */
export function outrasMudancas(p: Combinado): string[] {
  const r: string[] = [], outraUnidade = !!p.unidade_aceite && p.unidade_aceite !== p.unidade;
  if (outraUnidade || (p.preco === null && p.preco_aceite !== null)) r.push(`Era ${precoProduto({ preco: p.preco_aceite, unidade: p.unidade_aceite ?? p.unidade ?? "un" }).replace(/^Preço/, "preço")}`);
  if (p.nome_aceite && p.nome_aceite !== p.nome) r.push(`Chamava-se «${p.nome_aceite}»`);
  return r;
}
export const procurarProdutos = <T extends { nome: string; categoria: string }>(l: readonly T[], texto: string, mais: (p: T) => (string | null | undefined)[] = () => []): T[] => {
  const ps = normalizar(texto).split(/\s+/).filter(Boolean);
  return ps.length ? l.filter((p) => { const h = normalizar([p.nome, categoria(p.categoria).nome, ...mais(p)].filter(Boolean).join(" ")); return ps.every((x) => h.includes(x)); }) : [...l];
};
/** Por categoria, pela ordem do catálogo; dentro de cada uma, por nome. */
export function porCategoria<T extends { nome: string; categoria: string }>(l: readonly T[]): { c: (typeof CATEGORIAS)[number]; itens: T[] }[] {
  return [...CATEGORIAS].sort((a, b) => (a.id === "outro" ? 1 : b.id === "outro" ? -1 : a.nome.localeCompare(b.nome, "pt")))
    .map((c) => ({ c, itens: l.filter((p) => categoria(p.categoria).id === c.id).sort((a, b) => a.nome.localeCompare(b.nome, "pt", { numeric: true })) })).filter((g) => g.itens.length);
}

export interface FormProduto { nome: string; referencia: string; categoria: Categoria; unidade: UnidadeProduto; preco: string }
const comVirgula = (n: number | null | undefined) => (n == null ? "" : String(Number(n)).replace(".", ","));
export const formProduto = (p?: ProdutoFornecedor | null): FormProduto => ({ nome: p?.nome ?? "", referencia: p?.referencia ?? "", categoria: p?.categoria ?? "limpeza", unidade: p?.unidade ?? "un", preco: comVirgula(p?.preco) });
export function erroProduto(f: FormProduto): string | null {
  if (!f.nome.trim()) return "Falta o nome do produto.";
  if (lerPreco(f.preco) === undefined) return "O preço não está bem escrito. Por exemplo: 4,70.";
  return null;
}

// ---------------------------------------------------------------------------------------------------------------- colar a lista do Excel
export interface LinhaLida { nome: string; referencia: string | null; preco: number | null }
const separar = (l: string): string[] => (l.includes("\t") ? l.split("\t") : l.includes(";") ? l.split(";") : l.split(/\s{2,}|\s\|\s/)).map((c) => c.trim().replace(/^"|"$/g, "").trim());
const temLetras = (c: string) => /[a-zà-ú]{3}/i.test(c);
/** Preço: tem de parecer dinheiro (25,50 · 25.5 · € 3), para uma referência só com algarismos não passar por preço. */
const ePreco = (c: string) => /€/.test(c) || /^\d{1,3}(\.\d{3})*,\d{1,4}$|^\d{1,7}\.\d{1,4}$/.test(c);
const lerCelula = (c: string): number | undefined => { const t = c.replace(/[€\s]/g, ""), v = t.includes(",") ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t); return t && Number.isFinite(v) && v >= 0 && v <= 9_999_999 ? Math.round(v * 100) / 100 : undefined; };

/** Lê o que se copiou do Excel: cada linha é um produto. O nome é o texto mais comprido; o preço é o último número que pareça dinheiro; a
 *  referência é o que sobra e parece um código. As linhas que não se percebem contam-se, para ninguém pensar que entraram. */
export function lerLista(texto: string): { linhas: LinhaLida[]; ignoradas: string[] } {
  const linhas = new Map<string, LinhaLida>(), ignoradas: string[] = [];
  let colPreco = -1;
  for (const bruta of texto.split(/\r?\n/)) {
    if (!bruta.trim()) continue;
    const cels = separar(bruta), cheias = cels.filter(Boolean);
    // o cabeçalho diz em que coluna está o preço
    const cab = cels.map((c) => normalizar(c));
    if (cab.some((c) => /^(nome|produto|descricao|designacao|artigo|referencia|ref\.?|codigo)\b/.test(c)) && !cheias.some((c) => ePreco(c))) { colPreco = cab.findIndex((c) => /preco|valor|pvp|custo/.test(c)); continue; }
    const iNome = cels.reduce((m, c, i) => (temLetras(c) && !ePreco(c) && (m < 0 || c.length > cels[m]!.length) ? i : m), -1);
    if (iNome < 0) { ignoradas.push(bruta.trim().slice(0, 80)); continue; }
    let iPreco = colPreco >= 0 && colPreco !== iNome && lerCelula(cels[colPreco] ?? "") !== undefined ? colPreco : -1;
    if (iPreco < 0) for (let i = cels.length - 1; i >= 0; i--) if (i !== iNome && ePreco(cels[i]!)) { iPreco = i; break; }
    // um número inteiro na última coluna, com mais colunas antes, também é preço
    if (iPreco < 0 && cels.length > 1) { const u = cels.length - 1; if (u !== iNome && (u > iNome) && /^\d{1,4}$/.test(cels[u]!)) iPreco = u; }
    const ref = cels.find((c, i) => i !== iNome && i !== iPreco && c.length >= 2 && c.length <= 60 && /\d/.test(c) && !/\s\S+\s/.test(c) && !ePreco(c)) ?? null;
    const l: LinhaLida = { nome: cels[iNome]!.replace(/\s+/g, " ").slice(0, 200), referencia: ref, preco: iPreco >= 0 ? lerCelula(cels[iPreco]!) ?? null : null };
    // a mesma referência duas vezes na lista: fica a última
    linhas.set((ref ?? l.nome).toLocaleLowerCase("pt"), l);
  }
  return { linhas: [...linhas.values()], ignoradas };
}

/** O que segue para a base: o preço só vai se a lista o disser, para não apagar o que lá estava. */
export const dadosDaLista = (l: readonly LinhaLida[]) => l.map((x) => ({ nome: x.nome, referencia: x.referencia, sugestao: adivinharCategoria(x.nome), ...(x.preco === null ? {} : { preco: x.preco }) }));
/** «12 novos, 3 com outro preço, 40 iguais». */
export function textoDaLista(r: unknown): string {
  const x = (r ?? {}) as { novos?: number; mudados?: number; iguais?: number };
  return [x.novos ? `${x.novos} ${x.novos === 1 ? "novo" : "novos"}` : null, x.mudados ? `${x.mudados} ${x.mudados === 1 ? "alterado" : "alterados"}` : null, x.iguais ? `${x.iguais} ${x.iguais === 1 ? "igual" : "iguais"} ao que já cá estava` : null].filter(Boolean).join(", ") || "Nada mudou";
}

// ---------------------------------------------------------------------------------------------------------------- os nossos
export interface Produto {
  id: string; nome: string; codigo: string | null; categoria: Categoria; unidade: UnidadeProduto; /** Sem valor: ainda ninguém contou. */ quantidade: number | null; minimo: number | null; custo: number | null; onde: string | null;
  fornecedor_id: string | null; fornecedor_produto_id: string | null; contado_em: string | null; notas: string | null; created_at: string;
}
export type TipoMovimento = "entrada" | "saida" | "contagem";
export interface Movimento { id: string; produto_id: string; tipo: TipoMovimento; quantidade: number; custo: number | null; saldo: number; cliente_id: string | null; notas: string | null; feito_por_nome: string | null; created_at: string }

export type Situacao = "contar" | "acabou" | "pouco" | "bem";
export const ASPETO_SITUACAO: Record<Situacao, { nome: string; tom: Tom }> = { contar: { nome: "Por contar", tom: "lilas" }, acabou: { nome: "Acabou", tom: "alerta" }, pouco: { nome: "A acabar", tom: "aviso" }, bem: { nome: "Bem", tom: "ok" } };
export const situacao = (p: Pick<Produto, "quantidade" | "minimo">): Situacao =>
  p.quantidade === null ? "contar" : p.quantidade <= 0 ? "acabou" : p.minimo !== null && p.quantidade <= p.minimo ? "pouco" : "bem";
export const valorEmCasa = (l: readonly Pick<Produto, "quantidade" | "custo">[]): number => l.reduce((s, p) => s + (p.quantidade ?? 0) * (p.custo ?? 0), 0);

/** O que se gastou desde esse dia, por cliente (o de cliente vazio é o que saiu sem dizer para onde), do maior para o menor. */
export function gastoPorCliente(m: readonly Movimento[], desde: string): { cliente: string | null; valor: number; saidas: number; semCusto: number }[] {
  const t = new Map<string | null, { cliente: string | null; valor: number; saidas: number; semCusto: number }>();
  for (const x of m) {
    if (x.tipo !== "saida" || x.created_at < desde) continue;
    const l = t.get(x.cliente_id) ?? { cliente: x.cliente_id, valor: 0, saidas: 0, semCusto: 0 };
    l.saidas++; if (x.custo === null) l.semCusto++; else l.valor += x.quantidade * x.custo;
    t.set(x.cliente_id, l);
  }
  return [...t.values()].sort((a, b) => b.valor - a.valor || b.saidas - a.saidas);
}
/** Quanto encomendar para voltar a ter folga: o dobro do mínimo. */
export const aEncomendar = (p: Pick<Produto, "quantidade" | "minimo">): number => (p.minimo ? Math.max(0, Math.ceil(p.minimo * 2 - (p.quantidade ?? 0))) : 0);

export interface FormNosso { nome: string; codigo: string; categoria: Categoria; unidade: UnidadeProduto; custo: string; minimo: string; onde: string; fornecedor_id: string; notas: string }
export const formNosso = (p?: Partial<Produto> | null): FormNosso => ({
  nome: p?.nome ?? "", codigo: p?.codigo ?? "", categoria: p?.categoria ?? "limpeza", unidade: p?.unidade ?? "un", custo: comVirgula(p?.custo == null ? null : Math.round(p.custo * 100) / 100), minimo: comVirgula(p?.minimo), onde: p?.onde ?? "", fornecedor_id: p?.fornecedor_id ?? "", notas: p?.notas ?? "",
});
export function erroNosso(f: FormNosso): string | null {
  if (!f.nome.trim()) return "Falta o nome do produto.";
  if (lerPreco(f.custo) === undefined) return "O custo não está bem escrito. Por exemplo: 4,70.";
  if (lerPreco(f.minimo) === undefined) return "O mínimo tem de ser um número.";
  return null;
}
export function erroMovimento(tipo: TipoMovimento, texto: string, p: Pick<Produto, "quantidade" | "unidade">): string | null {
  const n = lerPreco(texto);
  if (n == null) return "Falta dizer quantos.";
  if (tipo !== "contagem" && n <= 0) return "Tem de ser mais do que zero.";
  if (tipo === "saida" && p.quantidade === null) return "Conta primeiro quantos há.";
  if (tipo === "saida" && n > p.quantidade!) return `Só há ${quantos(p.quantidade!, p.unidade)}. Se houver mais, faz primeiro a contagem.`;
  return null;
}

/** A mensagem para o fornecedor com o que está a acabar. Só os que têm mínimo, porque só desses se sabe quantos pedir. */
export function textoEncomenda(contacto: string | null, l: readonly Pick<Produto, "nome" | "codigo" | "unidade" | "quantidade" | "minimo">[], refs: (p: { nome: string }) => string | null = () => null): string {
  const quem = contacto?.trim().split(/\s+/)[0], itens = l.map((p) => ({ p, n: aEncomendar(p) })).filter((x) => x.n > 0);
  return [`Olá${quem ? ` ${quem}` : ""}, precisamos de encomendar:`, "", ...itens.map(({ p, n }) => { const r = refs(p); return `- ${quantos(n, p.unidade)}: ${p.nome}${r ? ` (ref. ${r})` : ""}`; }), "", "Podem confirmar o preço e quando entregam? Obrigado."].join("\n");
}
