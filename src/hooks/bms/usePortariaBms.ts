// O modelo de orçamento da portaria (30/12/2026, migração 20270191200000): a conta feita na base, as aprovações, os valores da casa e a lista de
// orçamentos. Sem o SQL, ou sem os valores preenchidos, `conta` vem a `null` e o orçamento faz-se como antes.
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ContaPortaria, Orcamento } from "@/components/bms/percurso/orcamento/contas";
import { entradaDaConta, type ValorParametro } from "@/components/bms/percurso/orcamento/portaria";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import type { LinhaAprovacao, LinhaP, LinhaR } from "@/components/bms/percurso/orcamentos/regrasOrcamentos";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { usePermissions } from "@/hooks/usePermissions";
import type { Servico } from "@/lib/bms/tipos";

/** Os custos e a margem são só da gerência. A base volta a confirmá-lo: isto é o que o ecrã mostra. */
export function useGerencia(): boolean {
  const { isSystemAdmin, hasPermission } = usePermissions();
  return isSystemAdmin || hasPermission("bmg.comercial.autorizar_margem");
}

type Resposta = { semModelo: true; gerencia: boolean; semSql: boolean } | { semModelo: false; conta: ContaPortaria };
const ESPERA = 250;
/** `aCalcular`: o que se vê ainda é a conta de antes da última mudança. */
export function useContaPortaria(negocioId: string, o: Orcamento | null) {
  const { org } = useEscopoBms(), entrada = useMemo(() => { const e = o?.servicos.includes("concierge") ? entradaDaConta(o) : null; return e ? JSON.stringify(e) : null; }, [o]);
  const [parada, setParada] = useState(entrada);
  useEffect(() => { const t = window.setTimeout(() => setParada(entrada), ESPERA); return () => window.clearTimeout(t); }, [entrada]);
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "conta", negocioId, parada], enabled: !!org && parada !== null, placeholderData: keepPreviousData, staleTime: 15_000,
    queryFn: async (): Promise<Resposta> => {
      const e = JSON.parse(parada!) as { itens: unknown[]; proposto: number | null };
      try {
        const r = await lerBms<(ContaPortaria & { faltam?: undefined }) | { gerencia: boolean; faltam: string[] }>(dbBms.rpc("bmg_beta_orcamento_conta", { p_negocio: negocioId, p_itens: e.itens, p_proposto: e.proposto }));
        return r.faltam ? { semModelo: true, gerencia: r.gerencia, semSql: false } : { semModelo: false, conta: r as ContaPortaria };
      } catch (x) { if (faltaSqlDoPercurso(x)) return { semModelo: true, gerencia: false, semSql: true }; throw x; }
    },
  });
  const r = entrada ? q.data : undefined;
  return { conta: r && r.semModelo === false ? r.conta : null, /** A base já faz as contas, mas ainda não tem os valores da casa. */ porPreencher: !!r && r.semModelo === true && !r.semSql, aCalcular: !!entrada && (entrada !== parada || q.isFetching && (q.isPlaceholderData || !q.data)), erro: entrada ? q.error : null, refetch: q.refetch };
}

export const usePedirAprovacao = () => useEscreverBms((v: { negocioId: string; o: Orcamento }) => {
  const e = entradaDaConta(v.o)!;
  return lerBms<string>(dbBms.rpc("bmg_beta_aprovacao_pedir", { p_negocio: v.negocioId, p_itens: e.itens, p_proposto: e.proposto, p_motivo: v.o.portaria?.motivo ?? "" }));
}, null);
export const useDecidirAprovacao = () => useEscreverBms((v: { id: string; sim: boolean; nota?: string }) => lerBms<null>(dbBms.rpc("bmg_beta_aprovacao_decidir", { p_id: v.id, p_sim: v.sim, p_nota: v.nota ?? null })), (_r, v) => (v.sim ? "Preço aprovado" : "Preço não aprovado"));

// ---------------------------------------------------------------------------------------------------------------- os valores da casa
/** `null`: a base ainda não os guarda. Quem não é da gerência lê uma lista vazia. */
export function useParametros(servico: Servico, ativo = true) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "parametros", servico], enabled: pronto && ehMae && ativo,
    queryFn: async (): Promise<ValorParametro[] | null> => {
      try { return (await lerBms<ValorParametro[]>(dbBms.from("bmg_beta_parametros").select("id, codigo, valor, desde").eq("organization_id", org).eq("servico", servico).order("desde"))).map((l) => ({ ...l, valor: Number(l.valor) })); }
      catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
    },
  });
}
export const useGravarParametros = () => useEscreverBms((v: { servico: Servico; desde: string; valores: { codigo: string; valor: number }[] }, org) =>
  lerBms(dbBms.from("bmg_beta_parametros").upsert(v.valores.map((x) => ({ ...x, organization_id: org, servico: v.servico, desde: v.desde })), { onConflict: "organization_id,servico,codigo,desde" }).select("id")), "Valores guardados");
export const useTirarParametros = () => useEscreverBms((v: { servico: Servico; desde: string }, org) => lerBms(dbBms.from("bmg_beta_parametros").delete().eq("organization_id", org).eq("servico", v.servico).eq("desde", v.desde).select("id")), "A tabela marcada foi tirada");

// ---------------------------------------------------------------------------------------------------------------- a lista de orçamentos
export function useOrcamentos(ativo = true) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "orcamentos"], enabled: pronto && ehMae && ativo, staleTime: 15_000,
    queryFn: async (): Promise<{ semSql: boolean; propostas: LinhaP[]; rascunhos: LinhaR[]; pedidos: LinhaAprovacao[] }> => {
      const lerPropostas = (mais: string) => lerBms<LinhaP[]>(dbBms.from("bmg_beta_propostas").select(`id, negocio_id, titulo, estado, linhas, valor_mes, periodicidade, validade, created_at, numero, versao${mais}`).eq("organization_id", org).neq("estado", "substituida").order("created_at", { ascending: false }).limit(1000));
      try {
        const [propostas, rascunhos, pedidos] = await Promise.all([
          lerPropostas(", referencia").catch((e) => { if (faltaSqlDoPercurso(e)) return lerPropostas(""); throw e; }),
          lerBms<LinhaR[]>(dbBms.from("bmg_beta_orcamentos").select("negocio_id, updated_at, servicos:dados->servicos, portaria:dados->portaria->proposto, total:dados->total, unico:dados->unico->>ativo").eq("organization_id", org).limit(1000)),
          lerBms<LinhaAprovacao[]>(dbBms.from("bmg_beta_aprovacoes").select("id, negocio_id, tabela, preco, motivo, pedido_nome, pedido_em, aprovado, decidido_nome, decidido_em, nota").eq("organization_id", org).order("pedido_em", { ascending: false }).limit(500)),
        ]);
        return { semSql: false, propostas, rascunhos, pedidos };
      } catch (e) { if (faltaSqlDoPercurso(e)) return { semSql: true, propostas: [], rascunhos: [], pedidos: [] }; throw e; }
    },
  });
}
