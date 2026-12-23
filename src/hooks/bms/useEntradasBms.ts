// As leads que entram sozinhas, do lado da equipa (22/12/2026, migração 20270169900000): ligar a página de contacto, ver o que chegou e
// decidir o que não entrou.
import { useQuery } from "@tanstack/react-query";
import type { Entrada, Formulario } from "@/components/bms/percurso/regrasEntradas";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";

const CAMPOS = "id, negocio_id, origem, incompleta, canal, campanha, vinda_de, nome, empresa, email, telefone, tipo_edificio, servicos, quando, mensagem, repetida, por_juntar, created_at";

/** A página de contacto desta empresa. `tem` é falso enquanto a base não tiver a entrada automática: o Pipeline trabalha como antes. */
export function useFormularioBms(): { tem: boolean; formulario: Formulario | null; lidoEm: number; aLer: boolean; error: unknown } {
  const { org, ehMae, pronto } = useEscopoBms();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "formulario"], enabled: pronto && ehMae, staleTime: 5 * 60_000,
    queryFn: async (): Promise<{ tem: boolean; formulario: Formulario | null }> => {
      try {
        const l = await lerBms<Formulario[]>(dbBms.from("bmg_beta_formularios").select("id, codigo, ativo, ligado_em, verificado_em, privacidade_url").eq("organization_id", org).limit(1));
        return { tem: true, formulario: l[0] ?? null };
      } catch (e) { if (faltaSqlDoPercurso(e)) return { tem: false, formulario: null }; throw e; }
    },
  });
  return { tem: q.data?.tem === true, formulario: q.data?.formulario ?? null, lidoEm: q.dataUpdatedAt, aLer: q.isLoading, error: q.error };
}

export const useLigarFormulario = () => useEscreverBms<{ ativo: boolean; privacidade: string | null }, null>(
  (v, org) => lerBms(dbBms.rpc("bmg_beta_formulario_ligar", { p_org: org, p_ativo: v.ativo, p_privacidade: v.privacidade })), null);

export const useDecidirEntrada = () => useEscreverBms<{ id: string; juntar: boolean }, string | null>(
  (v) => lerBms(dbBms.rpc("bmg_beta_entrada_decidir", { p_entrada: v.id, p_juntar: v.juntar })), (_r, v) => (v.juntar ? "Já está no Pipeline" : "Pedido retirado"));

/** As últimas que chegaram, a mais recente primeiro. */
export function useUltimasEntradas(ativo: boolean) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "entradas", "ultimas"], enabled: pronto && ehMae && ativo, refetchOnMount: "always",
    queryFn: () => lerBms<Entrada[]>(dbBms.from("bmg_beta_entradas").select(CAMPOS).eq("organization_id", org).is("deleted_at", null).order("created_at", { ascending: false }).limit(30)),
  });
}

/** As que não viraram lead e esperam que alguém decida. À parte, para as mais antigas não se perderem atrás das 30 últimas. */
export function useEntradasPorJuntar(ativo: boolean) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "entradas", "por-juntar"], enabled: pronto && ehMae && ativo, refetchInterval: 5 * 60_000,
    queryFn: () => lerBms<Entrada[]>(dbBms.from("bmg_beta_entradas").select(CAMPOS).eq("organization_id", org).is("negocio_id", null).is("deleted_at", null).order("created_at", { ascending: false }).limit(100)),
  });
}

/** O que a pessoa escreveu, por negócio. */
export function useEntradasDoNegocio(negocioId: string, ativo: boolean) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "entradas", negocioId], enabled: pronto && ehMae && ativo, refetchOnMount: "always",
    queryFn: () => lerBms<Entrada[]>(dbBms.from("bmg_beta_entradas").select(CAMPOS).eq("negocio_id", negocioId).is("deleted_at", null).order("created_at", { ascending: false }).limit(10)),
  });
}
