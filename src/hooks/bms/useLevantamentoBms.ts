// O levantamento antes do orçamento e os objetos do 3D que passam a ativos (22/12/2026, migração 20270169400000).
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { categoriaRegistavel } from "@/components/bms/tresd/modeloDoAtivo";
import type { AreaRapida, EquipamentoRapido, Medidas } from "@/components/bms/percurso/regrasLevantamento";
import { ativosDaListaRapida } from "@/components/bms/percurso/regrasLevantamento";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";

interface LinhaMedidas { edificio_id: string; areas: number; m2: number | string; equipamentos: number; por_incluir: number; do_desenho: boolean }

/** O que já se sabe de cada edifício. `semSql`: a base ainda não tem o levantamento e o orçamento faz-se como antes. */
export function useMedidas(edificioIds: readonly string[]) {
  const { org, ehMae, pronto } = useEscopoBms();
  const ids = useMemo(() => [...new Set(edificioIds)].sort(), [edificioIds]);
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "medidas", ids.join(",")],
    enabled: pronto && ehMae,
    placeholderData: (antes: { semSql: boolean; linhas: LinhaMedidas[] } | undefined) => antes,
    // mesmo sem edifícios se pergunta: é assim que se sabe se a base já tem o levantamento
    queryFn: async () => {
      try {
        const partes: LinhaMedidas[] = [];
        for (let i = 0; i === 0 || i < ids.length; i += 500) partes.push(...((await lerBms<LinhaMedidas[] | null>(dbBms.rpc("bmg_beta_edificio_medidas", { p_ids: ids.slice(i, i + 500) }))) ?? []));
        return { semSql: false, linhas: partes };
      } catch (e) {
        if (faltaSqlDoPercurso(e)) return { semSql: true, linhas: [] };
        throw e;
      }
    },
  });
  const porEdificio = useMemo(() => new Map<string, Medidas>((q.data?.linhas ?? []).map((l) => [l.edificio_id, { areas: l.areas, m2: Number(l.m2), equipamentos: l.equipamentos, porIncluir: l.por_incluir, doDesenho: l.do_desenho }])), [q.data]);
  return { porEdificio, semSql: q.data?.semSql ?? false, lidas: !!q.data && !q.isPlaceholderData, aLer: q.isFetching, error: q.error };
}

export interface AbrirLevantamento { negocioId: string; clienteId: string | null; clienteNome: string | null; edificioId: string | null; edificioNome: string | null; sigla: string | null; morada: string | null; /** O negócio já tinha um edifício e quer-se outro. */ trocar: boolean }
/** Cria (ou escolhe) o cliente e o edifício do negócio, tudo ou nada. Devolve o edifício. */
export function useAbrirLevantamento() {
  return useEscreverBms<AbrirLevantamento, string>((v) => lerBms<string>(dbBms.rpc("bmg_beta_levantamento_abrir", {
    p_negocio: v.negocioId,
    p_dados: { cliente_id: v.clienteId, cliente_nome: v.clienteNome, edificio_id: v.edificioId, edificio_nome: v.edificioNome, sigla: v.sigla, morada: v.morada, trocar: v.trocar },
  })), null);
}

/** Junta de uma vez as áreas e os equipamentos da lista rápida, ainda fora do contrato e ligados ao negócio. */
export function useGravarListaRapida() {
  return useEscreverBms<{ negocioId: string; edificioId: string; areas: readonly AreaRapida[]; equipamentos: readonly EquipamentoRapido[] }, number>(async (v, org) => {
    const linhas = ativosDaListaRapida(v.areas, v.equipamentos);
    // todas com as mesmas colunas: num insert de várias linhas, uma coluna em falta ficava a null em vez do valor por omissão
    const l = await lerBms<{ id: string }[]>(dbBms.from("bmg_beta_ativos").insert(linhas.map((a) => ({ ...a, organization_id: org, edificio_id: v.edificioId, negocio_id: v.negocioId, incluido_contrato: false }))).select("id"));
    return l.length;
  }, "Levantamento guardado");
}

export interface RegistarObjeto { edificioId: string; objetoId: string; nome: string; modelo: string; portal: boolean }
/** O objeto sai do desenho e entra como ativo no mesmo sítio; o orçamento dele fica no Pipeline. */
export function useRegistarObjeto() {
  return useEscreverBms<RegistarObjeto, { ativo_id: string; negocio_id: string; negocio_novo: boolean }>(
    (v) => lerBms(dbBms.rpc("bmg_beta_objeto_registar", { p_edificio: v.edificioId, p_objeto: v.objetoId, p_nome: v.nome, p_categoria: categoriaRegistavel(v.modelo), p_subcategoria: v.nome, p_portal: v.portal })),
    (r, v) => `Ficou registado: ${v.nome}. ${v.portal ? "Vai receber aqui o orçamento" : r.negocio_novo ? "Há um orçamento novo no Pipeline" : "Juntou-se ao orçamento deste edifício"}`,
  );
}

/** Os equipamentos do edifício registados à espera de orçamento: só contam os de um negócio que alguém está mesmo a orçamentar. */
export function useAEsperaDeOrcamento(edificioId: string) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "espera-orcamento", edificioId],
    enabled: pronto && ehMae,
    queryFn: async (): Promise<string[]> => {
      try {
        const ativos = await lerBms<{ nome: string; negocio_id: string }[]>(dbBms.from("bmg_beta_ativos").select("nome, negocio_id").eq("organization_id", org).eq("edificio_id", edificioId)
          .eq("tipo", "equipamento").eq("incluido_contrato", false).is("deleted_at", null).not("negocio_id", "is", null).order("nome"));
        if (!ativos.length) return [];
        const vivos = await lerBms<{ id: string }[]>(dbBms.from("bmg_beta_negocios").select("id").eq("organization_id", org).in("id", [...new Set(ativos.map((a) => a.negocio_id))])
          .in("fase", ["lead", "qualificacao", "orcamento"]).is("deleted_at", null));
        return ativos.filter((a) => vivos.some((n) => n.id === a.negocio_id)).map((a) => a.nome);
      } catch (e) {
        if (faltaSqlDoPercurso(e)) return [];
        throw e;
      }
    },
  });
}
