// 2/12 (Rúben: «ao associar produtos poder selecionar uma categoria completa ou subcategoria»). Na ficha do serviço, ligar de uma vez os
// produtos de um ramo (categoria ou subcategoria de product_categories) ao serviço: lê-os (cat_pesquisar_produtos, páginas de 200) e muda
// em cada um só o serviço que traz (cat_definir_servico_produto, 20270126100000), sem regravar o resto do produto.
import type { No } from "../v2/catalogoModelo";
import { erroAmigavel, rpcLivre } from "../fichaProdutoDados";
import { argsPesquisa, paginaDe, SEM_FILTRO_SERVIDOR } from "./produtosPaginados";
import { filtroDoRamo } from "./pesquisaProdutos";

export interface ProdutoDoRamo { id: string; nome: string; servicoId: string | null }
const POR_PAGINA = 200;
/** O tecto de uma ligação de uma vez (um ramo maior escolhe-se pelas subcategorias). */
export const MAX_LIGAR = 3000;

/** Os produtos de um nó da árvore (categoria ou subcategoria). `erro` se a base recusou; `demais` se passa do tecto. */
export async function produtosDoRamo(org: string, arvore: readonly No[], no: string): Promise<{ ok: true; L: ProdutoDoRamo[]; demais: boolean } | { ok: false; erro: string }> {
  const f = filtroDoRamo(arvore, no);
  const filtros: { categoria?: string; subcategoria?: string }[] = [
    ...(f.categoria ? [{ categoria: f.categoria }] : []), ...(f.subcategoria ? [{ subcategoria: f.subcategoria }] : []),
    ...(f.categorias ?? []).map((c) => ({ categoria: c })), ...(f.subcategorias ?? []).map((s) => ({ subcategoria: s })),
  ];
  if (!filtros.length) return { ok: false, erro: "Este ramo não tem categoria de produtos." };
  const vistos = new Map<string, ProdutoDoRamo>();
  for (const x of filtros) {
    for (let pagina = 1; ; pagina++) {
      const { data, error } = await rpcLivre("cat_pesquisar_produtos", argsPesquisa(org, { ...SEM_FILTRO_SERVIDOR, categoria: x.categoria ?? "", subcategoria: x.subcategoria ?? "" }, pagina, POR_PAGINA));
      if (error) return { ok: false, erro: erroAmigavel(error, "Não foi possível ler os produtos da categoria.") };
      const p = paginaDe(data);
      if (!p) return { ok: false, erro: "A base respondeu num formato que não se percebe (produtos)." };
      for (const l of p.produtos) if (!vistos.has(l.id)) vistos.set(l.id, { id: l.id, nome: l.nome, servicoId: l.servico_id ?? null });
      if (vistos.size > MAX_LIGAR) return { ok: true, L: [...vistos.values()], demais: true };
      if (pagina >= p.paginas || !p.produtos.length) break;
    }
  }
  return { ok: true, L: [...vistos.values()], demais: false };
}

/** Liga os produtos ao serviço (id da base), 4 de cada vez. Devolve quantos ficaram e os erros (os primeiros). */
export async function ligarProdutos(org: string, ids: readonly string[], servicoId: string, avancar?: (feitos: number) => void): Promise<{ feitos: number; erros: string[] }> {
  let feitos = 0, k = 0;
  const erros: string[] = [];
  const um = async () => {
    while (k < ids.length && erros.length < 5) {
      const id = ids[k++];
      try {
        const { error } = await rpcLivre("cat_definir_servico_produto", { p_org: org, p_produto: id, p_servico: servicoId, p_fator: 1 });
        if (error) erros.push(error.message || "erro"); else { feitos++; avancar?.(feitos); }
      } catch (e) { erros.push((e as Error).message); }
    }
  };
  await Promise.all([um(), um(), um(), um()]);
  return { feitos, erros };
}
