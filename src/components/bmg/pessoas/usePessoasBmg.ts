// BMG-Services (CRM → Pessoas, fase 2): a leitura do ecrã «Pessoas» das empresas BMG. Uma só chamada, bmg_ler_pessoas(p_org)
// (definição em uso: migração 20270169100000), que devolve as pessoas dos clientes já juntas, com as ligações a leads/edifícios, a
// linha do tempo, as entidades, o último contacto, o portal e as permissões de cada fonte. Só se pede a quem tem pelo menos uma das
// permissões das fontes. Sem toast: BMG002 é «sem acesso»; a função ainda não existir na base é «em preparação»; qualquer outro
// erro (timeout, BMG003…) é «não foi possível ler», com «Tentar de novo».
import { useEffect, useMemo, useRef } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import { LIMITE_RPC, chaveBmg, codigoBmg, emPreparacao, opcoesLeitura, rpcBmg } from "@/hooks/bmg/rpcBmg";
import type { PropostaNoPortal, PublicacaoProposta } from "@/hooks/bmg/tiposF2d";
import { PERM_BMG } from "../pecas";
import { adaptarPessoas, leadsDasPessoas, type LeadMapa, type PessoaBmg, type PessoasLidas, type Rotas } from "./pessoasBmg";

import { PERM_COMERCIAL, chaveDuplicados } from "./escritaPessoas";
import { cruzarPares, type DuplicadosLidos, type Par } from "./duplicados";

export { PERM_COMERCIAL };

export interface FontesLidas { leads: boolean; edificios: boolean; portal: boolean }

export interface PessoasBmgLidas {
  pessoas: PessoaBmg[];
  /** As leads ligadas às pessoas (para o mapa de decisão). */
  leads: LeadMapa[];
  carregando: boolean;
  /** As fontes que o utilizador pode ler e que responderam. */
  fontes: FontesLidas;
  /** O utilizador não pode ler nenhuma das fontes (ou o servidor recusou com BMG002). */
  semAcesso: boolean;
  /** A leitura falhou por outro motivo (timeout, BMG003, …): null se correu bem ou se é «sem acesso»/«em preparação». */
  erro: unknown;
  /** A função ainda não existe na base (migração por aplicar). */
  emPreparacao: boolean;
  /** Volta a pedir a leitura. */
  recarregar: () => void;
  /** Pode criar pessoas na empresa ativa (permissoes.editar da leitura: bmg.comercial.editar ou bmg.edificios.editar). */
  podeEditar: boolean;
}

const SEM_FONTES: FontesLidas = { leads: false, edificios: false, portal: false };

export function usePessoasBmg(rotas: Rotas, agora: Date): PessoasBmgLidas {
  const org = useOrgAtiva();
  const { hasPermission, loading: permCarregando } = usePermissions();
  const pode = (p: string) => !permCarregando && hasPermission(p);
  const podeLeads = !!org && pode(PERM_COMERCIAL);
  const podeEdificios = !!org && pode(PERM_BMG.edificiosVer);
  const podePortal = !!org && pode(PERM_BMG.portalGerir);
  const algumaFonte = podeLeads || podeEdificios || podePortal;

  const q = useQuery({
    queryKey: chaveBmg(org, "pessoas"),
    enabled: algumaFonte,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<PessoasLidas>("bmg_ler_pessoas", { p_org: org }),
  });

  const lidas = q.data?.pessoas;
  const pessoas = useMemo(() => adaptarPessoas(lidas ?? [], rotas, agora),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lidas, rotas.leads, rotas.edificios, agora.toDateString()]);
  const leads = useMemo(() => leadsDasPessoas(lidas ?? []), [lidas]);

  const perms = q.data?.permissoes;
  const recusado = !!q.error && codigoBmg(q.error) === "BMG002";
  const preparacao = !!q.error && emPreparacao(q.error);

  return {
    pessoas,
    leads,
    // sem empresa ativa ainda (o contexto a arrancar): a carregar, não «sem acesso»
    carregando: permCarregando || !org || (algumaFonte && q.isLoading),
    fontes: perms ? { leads: !!perms.leads, edificios: !!perms.edificios, portal: !!perms.portal } : SEM_FONTES,
    semAcesso: !permCarregando && !!org && (!algumaFonte || recusado),
    erro: q.error && !recusado && !preparacao ? q.error : null,
    emPreparacao: preparacao,
    recarregar: () => { void q.refetch(); },
    podeEditar: !!perms?.editar,
  };
}

/**
 * Os possíveis duplicados (bmg_ler_duplicados), já cruzados com as pessoas lidas. Só se pedem a quem pode editar; se a leitura falhar
 * ou a função ainda não existir na base, não há pares (o aviso não aparece) e o resto da página não dá por isso.
 */
export function useDuplicados(pessoas: readonly PessoaBmg[], ativo: boolean): { pares: Par[]; haMais: boolean } {
  const org = useOrgAtiva();
  const qc = useQueryClient();
  const pedir = !!org && ativo;
  const { data } = useQuery({
    queryKey: chaveDuplicados(org), enabled: pedir, ...opcoesLeitura, retry: false,
    queryFn: () => rpcBmg<DuplicadosLidos | null>("bmg_ler_duplicados", { p_org: org }).then((d) => d ?? { total: 0, pares: [] }),
  });
  // as pessoas mudaram (qualquer escrita, aqui ou noutro ecrã): os pares voltam a ler, sem ninguém esperar por eles
  const antes = useRef(pessoas);
  useEffect(() => {
    if (antes.current === pessoas) return;
    antes.current = pessoas;
    if (pedir) void qc.invalidateQueries({ queryKey: chaveDuplicados(org) }, { cancelRefetch: false });
  }, [pessoas, pedir, org, qc]);
  const lidos = pedir ? data?.pares : undefined;
  const pares = useMemo(() => cruzarPares(lidos ?? [], pessoas), [lidos, pessoas]);
  // a base manda no máximo 200 pares de cada vez
  return { pares, haMais: (lidos?.length ?? 0) >= LIMITE_RPC && Number(data?.total) > LIMITE_RPC };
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
  const chave = qs.map((x) => x.dataUpdatedAt).join("|");
  return useMemo(() => {
    const m = new Map<string, PublicacaoProposta>();
    qs.forEach((x, i) => { const pb = x.data?.publicacao; if (pb) m.set(leadIds[i]!, pb); });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, leadIds.join("|")]);
}
