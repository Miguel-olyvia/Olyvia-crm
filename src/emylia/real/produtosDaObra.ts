// 14/12 (Rúben: «faltam ícones nos materiais»): a fotografia e a categoria dos produtos de uma obra, para o separador Materiais do Estúdio
// da obra. As linhas da encomenda trazem o nome e a referência (SKU) do produto: lê-se tudo de uma vez (products, pela referência, com o
// nome da categoria e da subcategoria), com cache por organização e referência. Uma leitura que falha deixa o ecrã com os ícones pelo nome.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { limparAoMudarDeSessao } from "./sessaoCaches";

/** O que o separador Materiais usa de cada produto: a primeira fotografia e os nomes da categoria e da subcategoria. */
export interface ProdutoDaObra { foto: string | null; cat: string | null; sub: string | null }

const cache = new Map<string, ProdutoDaObra | null>();
const aLer = new Map<string, Promise<void>>();
export const limparProdutosDaObra = (): void => { cache.clear(); aLer.clear(); };
limparAoMudarDeSessao(limparProdutosDaObra);

type Linha = { sku: string | null; image_urls: string[] | null; cat: { name: string | null } | null; sub: { name: string | null } | null };
type Resp = { data: Linha[] | null; error: { message: string } | null };
const POR_PEDIDO = 100;

/** Converte uma linha de products no que o ecrã usa (só URLs http(s) servem de fotografia). */
export function produtoDaLinha(l: Linha): ProdutoDaObra {
  const foto = (l.image_urls ?? []).find((u) => typeof u === "string" && /^https?:\/\//.test(u)) ?? null;
  return { foto, cat: l.cat?.name ?? null, sub: l.sub?.name ?? null };
}

async function lerBloco(org: string, skus: string[]): Promise<void> {
  const q = (supabase as unknown as { from: (t: string) => { select: (s: string) => { eq: (c: string, v: string) => { in: (c: string, v: string[]) => PromiseLike<Resp> } } } })
    .from("products")
    .select("sku, image_urls, cat:product_categories!products_category_id_fkey(name), sub:product_categories!products_subcategory_id_fkey(name)")
    .eq("organization_id", org).in("sku", skus);
  const { data, error } = await q;
  if (error || !Array.isArray(data)) {
    // sem a leitura, os materiais ficam com o ícone pelo nome; tenta-se de novo na próxima abertura
    console.warn("[materiais] não deu para ler as fotografias e as categorias dos produtos:", error?.message ?? "resposta sem linhas");
    return;
  }
  const vistos = new Set<string>();
  for (const l of data) if (l.sku) { cache.set(`${org}|${l.sku}`, produtoDaLinha(l)); vistos.add(l.sku); }
  // a referência que não existe no Catálogo fica conhecida como «sem produto», para não se pedir outra vez
  for (const s of skus) if (!vistos.has(s)) cache.set(`${org}|${s}`, null);
}

function ler(org: string, skus: string[]): Promise<void> {
  const falta = skus.filter((s) => !cache.has(`${org}|${s}`));
  if (!falta.length) return Promise.resolve();
  const k = `${org}|${falta.join("|")}`;
  const ja = aLer.get(k);
  if (ja) return ja;
  const blocos: string[][] = [];
  for (let i = 0; i < falta.length; i += POR_PEDIDO) blocos.push(falta.slice(i, i + POR_PEDIDO));
  const p = Promise.all(blocos.map((b) => lerBloco(org, b))).then(() => undefined, (e: unknown) => {
    console.warn("[materiais] a leitura dos produtos da obra falhou:", e instanceof Error ? e.message : e);
  }).finally(() => aLer.delete(k));
  aLer.set(k, p);
  return p;
}

/** Os produtos (por SKU) das referências `skus`. Sem organização (protótipo) ou sem referências, não chama a base. */
export function useProdutosDaObra(org: string | null, skus: readonly string[]): Record<string, ProdutoDaObra> {
  const chave = [...new Set(skus.filter(Boolean))].sort().join("|");
  const [lidos, setLidos] = useState<Record<string, ProdutoDaObra>>({});
  useEffect(() => {
    if (!org || !chave) return undefined;
    let vivo = true;
    const L = chave.split("|");
    const juntar = () => {
      const out: Record<string, ProdutoDaObra> = {};
      for (const s of L) { const v = cache.get(`${org}|${s}`); if (v) out[s] = v; }
      if (vivo) setLidos(out);
    };
    juntar();
    void ler(org, L).then(juntar);
    return () => { vivo = false; };
  }, [org, chave]);
  return lidos;
}
