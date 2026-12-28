// O nosso inventário (28/12/2026, migração 20270176000000). Só a BMG Services. A quantidade não se escreve: sai dos movimentos, que a base conta.
import { useQuery } from "@tanstack/react-query";
import { lerPreco } from "@/components/bms/fornecedores/regrasFornecedores";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import type { FormNosso, Movimento, Produto, TipoMovimento } from "@/components/bms/produtos/regrasProdutos";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, paginas, useEscreverBms } from "@/hooks/bms/useOperacao";

const COLUNAS = "id, nome, codigo, categoria, unidade, quantidade, minimo, custo, onde, fornecedor_id, fornecedor_produto_id, contado_em, notas, created_at";
const num = (x: unknown) => (x == null ? null : Number(x));
const MOVIMENTO = "id, produto_id, tipo, quantidade, custo, saldo, cliente_id, notas, feito_por_nome, created_at", limpo = (m: Movimento): Movimento => ({ ...m, quantidade: Number(m.quantidade), saldo: Number(m.saldo), custo: num(m.custo) });

export interface Inventario { /** Falta o «BMG 42». */ semSql: boolean; /** Quem não pode editar a BMG Services não vê custos nem quantidades. */ pode: boolean; produtos: Produto[] }
export function useInventario(opcoes: { ativo?: boolean } = {}) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "inventario"], enabled: pronto && ehMae && opcoes.ativo !== false, staleTime: 15_000,
    queryFn: async (): Promise<Inventario> => {
      try {
        const [pode, l] = await Promise.all([
          lerBms<boolean>(dbBms.rpc("bmg_beta_pode_editar", { p_org: org })),
          paginas<Produto>((a, b) => dbBms.from("bmg_beta_produtos").select(COLUNAS).eq("organization_id", org).is("deleted_at", null).order("id").range(a, b)),
        ]);
        return { semSql: false, pode: pode === true, produtos: l.map((p) => ({ ...p, quantidade: num(p.quantidade), minimo: num(p.minimo), custo: num(p.custo) })) };
      } catch (e) { if (faltaSqlDoPercurso(e)) return { semSql: true, pode: true, produtos: [] }; throw e; }
    },
  });
}

/** Os últimos 100 movimentos de um produto. */
export function useMovimentosDoProduto(id: string) {
  const { org } = useEscopoBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "inventario", "movimentos", id], enabled: !!org, queryFn: async () => (await lerBms<Movimento[]>(dbBms.from("bmg_beta_produto_movimentos").select(MOVIMENTO).eq("organization_id", org).eq("produto_id", id).order("created_at", { ascending: false }).limit(100))).map(limpo) });
}
/** Tudo o que saiu desde esse dia, para as contas dos gastos. */
export function useSaidas(desde: string, ativo: boolean) {
  const { org } = useEscopoBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "inventario", "saidas", desde], enabled: !!org && ativo, queryFn: async () => (await paginas<Movimento>((a, b) => dbBms.from("bmg_beta_produto_movimentos").select(MOVIMENTO).eq("organization_id", org).eq("tipo", "saida").gte("created_at", desde).order("id").range(a, b))).map(limpo) });
}

const ou = (x: string) => x.trim() || null;
export const useGravarProduto = () => useEscreverBms<{ id: string | null; form: FormNosso; /** O custo só se escreve se tiver mudado: o que lá está é uma média com mais casas. */ mudouCusto: boolean; doFornecedor?: string | null }, string>(async ({ id, form: f, mudouCusto, doFornecedor }, org) => {
  const dados = { nome: f.nome.trim().replace(/\s+/g, " "), codigo: ou(f.codigo), categoria: f.categoria, unidade: f.unidade, minimo: lerPreco(f.minimo) ?? null, onde: ou(f.onde), notas: ou(f.notas), fornecedor_id: f.fornecedor_id || null, ...(mudouCusto ? { custo: lerPreco(f.custo) ?? null } : {}), ...(doFornecedor === undefined ? {} : { fornecedor_produto_id: doFornecedor }) };
  try {
    return (await lerBms<{ id: string }>((id ? dbBms.from("bmg_beta_produtos").update(dados).eq("id", id) : dbBms.from("bmg_beta_produtos").insert({ ...dados, organization_id: org })).select("id").single())).id;
  } catch (e) { if ((e as { code?: string } | null)?.code === "23505") throw new Error(`BMS801: já há um produto com o código ${dados.codigo}.`); throw e; }
}, (_r, v) => (v.id ? "Produto gravado" : "Já está no inventário"));
export const useApagarProduto = () => useEscreverBms<string, unknown>((id) => lerBms(dbBms.from("bmg_beta_produtos").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").single()), "Produto retirado do inventário");

const FEITO: Record<TipoMovimento, string> = { entrada: "Entrada gravada", saida: "Saída gravada", contagem: "Contagem gravada" };
export const useMovimento = (calado = false) => useEscreverBms<{ produto: string; tipo: TipoMovimento; quantidade: number; custo?: number | null; cliente?: string | null; notas?: string }, Movimento>(({ produto, tipo, quantidade, custo, cliente, notas }, org) =>
  lerBms<Movimento>(dbBms.from("bmg_beta_produto_movimentos").insert({ organization_id: org, produto_id: produto, tipo, quantidade, ...(custo == null ? {} : { custo }), ...(cliente ? { cliente_id: cliente } : {}), ...(notas?.trim() ? { notas: notas.trim() } : {}) }).select(MOVIMENTO).single()),
calado ? null : (_r, v) => FEITO[v.tipo]);
