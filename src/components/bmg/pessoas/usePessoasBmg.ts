// BMG-Services (CRM → Pessoas, fase 1): as leituras do ecrã «Pessoas» das empresas BMG. Só RPC que já existem, com as MESMAS chaves
// de cache dos ecrãs que as usam (Leads de edifícios, ficha da lead, Carteira, ficha do edifício, Portal do cliente, proposta no
// portal): o que já foi lido lá não se volta a pedir. Cada fonte só se pede a quem tem a permissão que o servidor exige; o que o
// servidor recusar (ou ainda não existir na base) fica de fora em silêncio, sem toast.
import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import { chaveBmg, lerTodas, opcoesLeitura, rpcBmg, type Pagina } from "@/hooks/bmg/rpcBmg";
import { usePortalAcessos } from "@/hooks/bmg/usePortalGestao";
import type { EdificioCarteira, FichaEdificio } from "@/hooks/bmg/tipos";
import type { CartaoLead, DetalheLead, LeadsLidas } from "@/hooks/bmg/tiposF2";
import type { PropostaNoPortal, PublicacaoProposta } from "@/hooks/bmg/tiposF2d";
import { PERM_BMG } from "../pecas";
import {
  juntarPessoas, nomesInternos, registoDeLead, registoDePortal, registosDeEdificio, type PessoaBmg, type Registo, type Rotas,
} from "./pessoasBmg";

/** A permissão das Leads de edifícios (bmg_ler_leads / bmg_ler_lead exigem-na). */
export const PERM_COMERCIAL = "bmg.comercial.ver";
/** Até quantas fichas (lead ou edifício) se leem para tirar telefone, email e função: as mais recentes primeiro. */
export const MAX_FICHAS = 100;

export interface FontesLidas { leads: boolean; edificios: boolean; portal: boolean }

export interface PessoasBmgLidas {
  pessoas: PessoaBmg[];
  cartoes: CartaoLead[];
  carregando: boolean;
  /** As fontes que o utilizador pode ler e que responderam. */
  fontes: FontesLidas;
  /** O utilizador não pode ler nenhuma das fontes. */
  semAcesso: boolean;
  /** Há mais leads/edifícios do que as fichas lidas (MAX_FICHAS). */
  limitado: boolean;
  /** Pode criar leads (o «Nova lead» de Leads de edifícios aparece-lhe). */
  podeCriarLead: boolean;
}

export function usePessoasBmg(rotas: Rotas, agora: Date): PessoasBmgLidas {
  const org = useOrgAtiva();
  const { hasPermission, loading: permCarregando } = usePermissions();
  const pode = (p: string) => !permCarregando && hasPermission(p);
  const podeLeads = !!org && pode(PERM_COMERCIAL);
  const podeEdificios = !!org && pode(PERM_BMG.edificiosVer);
  const podePortal = !!org && pode(PERM_BMG.portalGerir);

  // Mesma chave e mesma forma que useLeads({}) (LeadsPagina sem pesquisa).
  const leads = useQuery({
    queryKey: chaveBmg(org, "leads", {}),
    enabled: podeLeads,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeadsLidas>("bmg_ler_leads", { p_org: org, p_filtros: {} }),
  });
  // Mesma chave e mesma forma que useCarteira().
  const carteira = useQuery({
    queryKey: chaveBmg(org, "carteira"),
    enabled: podeEdificios,
    ...opcoesLeitura,
    queryFn: async () => {
      const { itens, total } = await lerTodas<EdificioCarteira>((limite, offset) =>
        rpcBmg<Pagina<EdificioCarteira>>("bmg_ler_carteira", { p_org: org, p_limite: limite, p_offset: offset }));
      return { itens, total };
    },
  });
  const portal = usePortalAcessos(podePortal);

  const cartoes = useMemo(() => (leads.data?.leads ?? []), [leads.data]);
  const edificios = useMemo(() => (carteira.data?.itens ?? []), [carteira.data]);
  const idsLeads = cartoes.slice(0, MAX_FICHAS).map((c) => c.id);
  const idsEdificios = edificios.slice(0, MAX_FICHAS).map((e) => e.id);

  // Mesmas chaves que useLead(id) e useEdificio(id).
  const detalhes = useQueries({
    queries: idsLeads.map((id) => ({
      queryKey: chaveBmg(org, "lead", id), enabled: podeLeads, ...opcoesLeitura,
      queryFn: () => rpcBmg<DetalheLead>("bmg_ler_lead", { p_id: id }),
    })),
  });
  const fichas = useQueries({
    queries: idsEdificios.map((id) => ({
      queryKey: chaveBmg(org, "edificio", id), enabled: podeEdificios, ...opcoesLeitura,
      queryFn: () => rpcBmg<FichaEdificio>("bmg_ler_edificio", { p_id: id }),
    })),
  });

  const dets = detalhes.map((q) => q.data ?? null);
  const fes = fichas.map((q) => q.data).filter((f): f is FichaEdificio => !!f);
  const portalDados = portal.dados;
  const chaveDados = [leads.dataUpdatedAt, carteira.dataUpdatedAt, ...detalhes.map((q) => q.dataUpdatedAt), ...fichas.map((q) => q.dataUpdatedAt)].join("|");

  const pessoas = useMemo(() => {
    const porId = new Map(dets.filter((d): d is DetalheLead => !!d).map((d) => [d.lead.id, d]));
    const pedidos = portalDados?.pedidos ?? [];
    const registos: Registo[] = [
      ...cartoes.map((c) => registoDeLead(c, porId.get(c.id) ?? null, rotas, agora)),
      ...fes.flatMap((f) => registosDeEdificio(f, rotas)),
      ...(portalDados?.utilizadores ?? []).map((u) => registoDePortal(u, pedidos, rotas)),
    ].filter((r): r is Registo => !!r);
    return juntarPessoas(registos, nomesInternos({ cartoes, detalhes: dets, edificios: fes, pedidos }));
    // chaveDados resume as respostas (as listas mudam de identidade a cada render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveDados, portalDados, rotas.leads, rotas.edificios, agora.toDateString()]);

  const carregando = permCarregando
    || (podeLeads && (leads.isLoading || detalhes.some((q) => q.isLoading)))
    || (podeEdificios && (carteira.isLoading || fichas.some((q) => q.isLoading)))
    || portal.carregando;

  return {
    pessoas,
    cartoes,
    carregando,
    fontes: { leads: podeLeads && !!leads.data, edificios: podeEdificios && !!carteira.data, portal: podePortal && !!portalDados },
    semAcesso: !permCarregando && !podeLeads && !podeEdificios && !podePortal,
    limitado: cartoes.length > MAX_FICHAS || edificios.length > MAX_FICHAS,
    podeCriarLead: !!leads.data?.pode_editar,
  };
}

/** As publicações da proposta no portal das leads indicadas (só as com proposta apresentada); mesma chave que usePropostaPortal. */
export function usePublicacoes(leadIds: readonly string[], ativo: boolean): Map<string, PublicacaoProposta> {
  const org = useOrgAtiva();
  const qs = useQueries({
    queries: leadIds.map((id) => ({
      queryKey: chaveBmg(org, "proposta-portal", id), enabled: !!org && ativo, ...opcoesLeitura,
      queryFn: () => rpcBmg<PropostaNoPortal>("bmg_ler_proposta_portal", { p_id: id }),
    })),
  });
  const chave = qs.map((q) => q.dataUpdatedAt).join("|");
  return useMemo(() => {
    const m = new Map<string, PublicacaoProposta>();
    qs.forEach((q, i) => { const pb = q.data?.publicacao; if (pb) m.set(leadIds[i]!, pb); });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, leadIds.join("|")]);
}
