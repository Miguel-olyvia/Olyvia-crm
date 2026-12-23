// As cobranças da BMG Services (23/12/2026, migração 20270170300000). Lê-se tudo o que está por pagar e o que se fechou no último ano;
// quem escreve é sempre a base (funções bmg_beta_fatura_* e bmg_beta_cobranca*). Sem o SQL, `semSql` diz que ainda não há cobranças.
import { useQuery } from "@tanstack/react-query";
import type { Cobranca, ContratoCobrado, FalhaCobranca } from "@/components/bms/cobrancas/regrasCobrancas";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { paginas } from "@/hooks/bms/useHojeBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { portalAberto } from "@/lib/bms/ligacaoPortal";

const CAMPOS = "id, cliente_id, contrato_id, pedido_id, descricao, periodo_inicio, periodo_fim, valor, iva_taxa, total, vencimento, estado, pagamento_avisado_em, paga_em, documento, lembrada_em, lembretes, anulada_em, motivo_anulacao";
const CAMPOS_CONTRATO = "id, cliente_id, titulo, estado, data_inicio, data_fim, tem_avenca, valor_avenca, periodicidade_pagamento, proposta_id, cobranca_desde, iva_taxa";
const DIAS_FECHADAS = 366;
const REFAZER_MS = 60_000;

export interface LeituraCobrancas { semSql: boolean; cobrancas: Cobranca[]; contratos: ContratoCobrado[]; /** O que a base não conseguiu cobrar na última volta. */ falhas: FalhaCobranca[] }
/** `soAbertas`: sem o que já se pagou nem o que se anulou (o «Hoje» só precisa do que está por tratar). */
export function useCobrancas({ clienteId, soAbertas = false }: { clienteId?: string; soAbertas?: boolean } = {}) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "cobrancas", clienteId ?? null, soAbertas], enabled: pronto && ehMae,
    refetchInterval: (q) => (q.state.data?.semSql ? false : REFAZER_MS),
    queryFn: async (): Promise<LeituraCobrancas> => {
      const desde = new Date(Date.now() - DIAS_FECHADAS * 864e5).toISOString();
      const ler = (abertas: boolean) => paginas<Cobranca>((a, b) => {
        let q = dbBms.from("bmg_beta_faturas").select(CAMPOS).eq("organization_id", org);
        if (clienteId) q = q.eq("cliente_id", clienteId);
        q = abertas ? q.eq("estado", "preparada") : q.neq("estado", "preparada").or(`paga_em.gte.${desde},anulada_em.gte.${desde}`);
        return q.order("vencimento", { ascending: false }).order("id").range(a, b);
      });
      try {
        const [abertas, fechadas, contratos, falhas] = await Promise.all([
          ler(true), soAbertas ? [] : ler(false),
          paginas<ContratoCobrado>((a, b) => { let q = dbBms.from("bmg_beta_contratos").select(CAMPOS_CONTRATO).eq("organization_id", org).in("estado", ["assinado", "ativo", "suspenso"]).is("deleted_at", null); if (clienteId) q = q.eq("cliente_id", clienteId); return q.order("id").range(a, b); }),
          clienteId ? [] : paginas<FalhaCobranca>((a, b) => dbBms.from("bmg_beta_cobranca_falhas").select("tipo, alvo, nome, erro").eq("organization_id", org).order("alvo").range(a, b)),
        ]);
        return { semSql: false, cobrancas: [...abertas, ...fechadas], contratos, falhas };
      } catch (e) { if (faltaSqlDoPercurso(e)) return { semSql: true, cobrancas: [], contratos: [], falhas: [] }; throw e; }
    },
  });
}

/** A base já tem as cobranças de todos os meses, o motivo dos perdidos, o histórico e a renovação (vieram juntos). `undefined` enquanto não se sabe, ou se a
 *  leitura falhou: nessa altura não se perde um negócio sem perguntar porquê. */
export function useTemCobrancas(): boolean | undefined {
  const { org, ehMae, pronto } = useEscopoBms();
  const tem = useQuery({
    queryKey: [CHAVE_BMS, org, "tem-cobrancas"], enabled: pronto && ehMae, staleTime: 5 * 60_000,
    queryFn: async () => {
      const portal = portalAberto();
      if (portal) { const r = await portal.ler(); if (r.error) throw r.error; return "como_pagar" in (r.data as object); }
      try { await lerBms(dbBms.from("bmg_beta_faturas").select("id, lembretes").limit(1)); return true; } catch (e) { if (faltaSqlDoPercurso(e)) return false; throw e; }
    },
  }).data;
  // nas outras empresas não há cobranças, e isso sabe-se logo
  return pronto && !ehMae ? false : tem;
}

export type AcaoCobranca = "documento" | "lembrei" | "nao_entrou" | "anular" | "repor";
const FEITO: Record<AcaoCobranca, string> = { documento: "Número da fatura guardado", lembrei: "Fica anotado. Volta a aparecer daqui a 3 dias se não pagar", nao_entrou: "Volta a estar por pagar", anular: "Cobrança anulada", repor: "Volta a estar por pagar" };
export const useMudarCobranca = () => useEscreverBms<{ id: string; acao: AcaoCobranca; texto?: string | null }, unknown>(
  (v) => lerBms(dbBms.rpc("bmg_beta_fatura_mudar", { p_fatura: v.id, p_acao: v.acao, p_texto: v.texto ?? null })), (_r, v) => FEITO[v.acao]);

export const useCriarCobranca = () => useEscreverBms<{ cliente_id: string; descricao: string; valor: number; iva_taxa: number; vencimento: string }, string>(
  (v) => lerBms<string>(dbBms.rpc("bmg_beta_cobranca_criar", { p_dados: v })), "Cobrança criada. O cliente já a vê no portal");

/** Um contrato em papel passa a cobrar-se sozinho a partir do dia escolhido. */
export const useLigarCobranca = () => useEscreverBms<{ contratoId: string; desde: string; iva_taxa: number; periodicidade: string }, "criada" | "depois" | "falhou">(
  async (v, org) => {
    await lerBms(dbBms.from("bmg_beta_contratos").update({ cobranca_desde: v.desde, iva_taxa: v.iva_taxa, periodicidade_pagamento: v.periodicidade }).eq("id", v.contratoId).select("id").single());
    // o contrato já ficou ligado: se criar o primeiro pagamento falhar agora, a base volta a tentar de noite, e é isso que se diz
    try {
      await lerBms(dbBms.rpc("bmg_beta_cobrancas_atualizar", { p_org: org }));
      const [falhas, faturas] = await Promise.all([
        lerBms<unknown[]>(dbBms.from("bmg_beta_cobranca_falhas").select("alvo").eq("tipo", "contrato").eq("alvo", v.contratoId)),
        lerBms<unknown[]>(dbBms.from("bmg_beta_faturas").select("id").eq("contrato_id", v.contratoId).eq("estado", "preparada").limit(1)),
      ]);
      return falhas.length ? "falhou" : faturas.length ? "criada" : "depois";
    } catch { return "falhou"; }
  },
  (r) => ({ criada: "Ligado. O primeiro pagamento já está na lista", depois: "Ligado. O primeiro pagamento aparece dez dias antes", falhou: "O contrato ficou ligado, mas o primeiro pagamento ainda não foi criado. Volta a tentar-se esta noite" })[r]);

/** «Já paguei»: o cliente no portal dele, ou a equipa a ver o portal como ele. */
export const useAvisarPagamento = () => useEscreverBms<string, unknown>((id) => lerBms(dbBms.rpc("bmg_beta_fatura_avisar", { p_fatura: id })), "Obrigado. Vamos confirmar o pagamento");
