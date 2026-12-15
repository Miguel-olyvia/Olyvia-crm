// BMG-Services (fase 1): a carteira de edifícios e a ficha de um edifício (bmg_ler_carteira, bmg_ler_edificio) e as escritas do
// edifício e das empresas ligadas. Chaves por organização (chaveBmg). Sem as funções na base: `emPreparacao` = true, sem toast.
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, lerTodas, opcoesLeitura, rpcBmg, type Pagina } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type { EdificioCarteira, FichaEdificio, PapelEmpresa } from "./tipos";

export function useCarteira() {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "carteira"),
    enabled: !!org,
    ...opcoesLeitura,
    queryFn: async () => {
      const { itens, total } = await lerTodas<EdificioCarteira>((limite, offset) =>
        rpcBmg<Pagina<EdificioCarteira>>("bmg_ler_carteira", { p_org: org, p_limite: limite, p_offset: offset }));
      return { itens, total };
    },
  });
  return {
    edificios: q.data?.itens ?? [],
    total: q.data?.total ?? 0,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

export function useEdificio(id: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "edificio", id),
    enabled: !!org && !!id,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<FichaEdificio>("bmg_ler_edificio", { p_id: id }),
  });
  return {
    ficha: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

/** Os campos que bmg_guardar_edificio aceita (contrato 2.1). Sem `id` cria. */
export type DadosGuardarEdificio = Partial<{
  id: string; organization_id: string; nome: string; morada: string; zona: string | null; lat: number | null; lng: number | null;
  tipo: string | null; nivel: string | null; modelo: string | null; estado: string | null; concierge: boolean; admin_nome: string | null;
  contacto_nome: string | null; telefone: string | null; gestor_pessoa_id: string | null; notas: string | null; foto_url: string | null;
  pisos: number; caves: number; fracoes_por_piso: number; ano: number | null; estilo: string | null; cobertura: string | null; cor: string | null;
  largura: number | null; profundidade: number | null; altura_piso: number | null; fachadas: Record<string, unknown>;
}>;

export const useGuardarEdificio = () =>
  useEscritaBmg((d: DadosGuardarEdificio) => rpcBmg<string>("bmg_guardar_edificio", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Edifício guardado." : "Edifício criado, com os espaços base."),
  });

export const useLigarEmpresa = () =>
  useEscritaBmg((v: { edificio: string; org: string; papel: Exclude<PapelEmpresa, "gestor"> }) =>
    rpcBmg<void>("bmg_ligar_empresa", { p_edificio: v.edificio, p_org: v.org, p_papel: v.papel }), { ok: "Empresa ligada ao edifício." });

export const useDesligarEmpresa = () =>
  useEscritaBmg((v: { edificio: string; org: string }) =>
    rpcBmg<void>("bmg_desligar_empresa", { p_edificio: v.edificio, p_org: v.org }), { ok: "Empresa desligada do edifício." });
