// O percurso da venda (22/12/2026, migração 20270169200000): proposta, assinatura e pagamento passam por funções da base.
// Aqui só se lê e se chama; ninguém escreve à mão que um contrato está assinado ou uma fatura paga.
import { useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { DadosProposta } from "@/components/bms/percurso/orcamento/contas";
import { faltaSqlDoPercurso, type ConteudoContrato, type Percurso, type PropostaAnterior } from "@/components/bms/percurso/regrasPercurso";

/** Onde vai a venda de um negócio, para o cartão do Pipeline. */
export interface SituacaoVenda {
  propostaId: string;
  proposta: "enviada" | "ajuste" | "aceite" | "recusada";
  validade: string;
  motivoRecusa: string | null;
  /** O que o cliente pediu para mudar, enquanto a proposta nova não segue. */
  pedidoAjuste: string | null;
  contrato: string | null;
  contratoId: string | null;
  /** O cliente aceitou e ainda falta escrever o contrato (migração 20270170600000). */
  porPreparar: boolean;
  /** O contrato foi preparado pela equipa e ainda se pode emendar enquanto o cliente não o assina. */
  preparado: boolean;
  fatura: { id: string; total: number; vencimento: string; estado: string; avisadoEm: string | null } | null;
  /** Desde quando se espera pelo cliente: o envio da proposta, ou o dia em que a aceitou. */
  desde: string;
  /** O cliente tem por onde a abrir: a ligação deste negócio ou a do portal dele. */
  comLigacao: boolean;
}
interface LinhaP { id: string; negocio_id: string; estado: SituacaoVenda["proposta"]; validade: string; motivo_recusa: string | null; cliente_id: string; created_at: string; respondida_em: string | null; codigo_criado_em: string | null }
interface LinhaC { id: string; proposta_id: string; estado: string; preparado_em?: string | null }
interface LinhaF { id: string; contrato_id: string; total: number; vencimento: string; estado: string; pagamento_avisado_em: string | null }

const REFAZER_MS = 30_000;

/** Os clientes com a ligação do portal a funcionar; `null` numa base que ainda não a tem (não se diz que falta). */
async function clientesComPortal(org: string): Promise<Set<string> | null> {
  try {
    return new Set((await lerBms<{ cliente_id: string }[]>(dbBms.from("bmg_beta_portal_ligacoes").select("cliente_id").eq("organization_id", org).is("revogada_em", null).gt("ate", new Date().toISOString()).limit(2000))).map((l) => l.cliente_id));
  } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
}

/** Numa base sem a preparação do contrato, ele nasce pronto a assinar: a coluna fica por ler e nada se diz. */
async function contratosDaVenda(org: string): Promise<LinhaC[]> {
  const ler = (mais: string) => lerBms<LinhaC[]>(dbBms.from("bmg_beta_contratos").select(`id, proposta_id, estado${mais}`).eq("organization_id", org).not("proposta_id", "is", null).is("deleted_at", null).limit(2000));
  try { return await ler(", preparado_em"); } catch (e) { if (faltaSqlDoPercurso(e)) return ler(""); throw e; }
}

/** A última proposta de um negócio, para corrigir a partir dela. */
export function usePropostaAnterior(id: string | null) {
  const { org } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "percursos", "proposta", id],
    enabled: !!id,
    queryFn: async () => {
      const ler = (mais: string) => lerBms<PropostaAnterior | null>(dbBms.from("bmg_beta_propostas").select(`titulo, linhas, periodicidade, data_inicio, iva_taxa, duracao_meses, mensagem, condicoes${mais}`).eq("id", id).maybeSingle());
      // o que se pede a mais depende dos SQL que a base já tem: pede-se tudo e vai-se tirando
      for (const mais of [", documento, trabalho", ", documento"]) try { return await ler(mais); } catch (e) { if (!faltaSqlDoPercurso(e)) throw e; }
      return ler("");
    },
  });
}

/** As situações de todos os negócios da empresa. `semSql` diz que a base ainda não tem este percurso (o resto do Pipeline funciona na mesma). */
export function useSituacoesVenda() {
  const { org, ehMae, pronto } = useEscopoBms();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "percursos", "situacoes"],
    enabled: pronto && ehMae,
    refetchInterval: (query) => (query.state.data?.semSql ? false : REFAZER_MS),
    queryFn: async (): Promise<{ semSql: boolean; linhas: (SituacaoVenda & { negocioId: string })[] }> => {
      try {
        const [ps, cs, fs, portais] = await Promise.all([
          lerBms<LinhaP[]>(dbBms.from("bmg_beta_propostas").select("id, negocio_id, estado, validade, motivo_recusa, cliente_id, created_at, respondida_em, codigo_criado_em").eq("organization_id", org).neq("estado", "substituida").order("created_at", { ascending: true }).limit(2000)),
          contratosDaVenda(org!),
          lerBms<LinhaF[]>(dbBms.from("bmg_beta_faturas").select("id, contrato_id, total, vencimento, estado, pagamento_avisado_em").eq("organization_id", org).eq("estado", "preparada").not("contrato_id", "is", null).order("periodo_inicio", { ascending: false }).limit(2000)),
          clientesComPortal(org!),
        ]);
        // só há ajustes numa base que já os tem: lê-se o texto deles à parte, para as outras continuarem a abrir
        const comAjuste = ps.some((p) => p.estado === "ajuste");
        const ajustes = new Map((comAjuste ? await lerBms<{ id: string; ajuste_pedido: string | null }[]>(dbBms.from("bmg_beta_propostas").select("id, ajuste_pedido").eq("organization_id", org).eq("estado", "ajuste")) : []).map((x) => [x.id, x.ajuste_pedido]));
        const contrato = new Map(cs.map((c) => [c.proposta_id, c]));
        const fatura = new Map(fs.map((f) => [f.contrato_id, f])); // a mais antiga por pagar: só conta enquanto o contrato espera pelo primeiro pagamento
        return {
          semSql: false,
          linhas: ps.map((p) => {
            const c = contrato.get(p.id);
            const f = c ? fatura.get(c.id) : undefined;
            return {
              porPreparar: c?.estado === "por_assinar" && c.preparado_em === null, preparado: !!c?.preparado_em,
              negocioId: p.negocio_id, propostaId: p.id, proposta: p.estado, validade: p.validade, motivoRecusa: p.motivo_recusa, pedidoAjuste: ajustes.get(p.id) ?? null, desde: (p.estado === "aceite" && p.respondida_em) || p.created_at, comLigacao: !!p.codigo_criado_em || !portais || portais.has(p.cliente_id), contrato: c?.estado ?? null, contratoId: c?.id ?? null,
              fatura: f ? { id: f.id, total: Number(f.total), vencimento: f.vencimento, estado: f.estado, avisadoEm: f.pagamento_avisado_em } : null,
            };
          }),
        };
      } catch (e) {
        if (faltaSqlDoPercurso(e)) return { semSql: true, linhas: [] };
        throw e;
      }
    },
  });

  // O cliente responde fora daqui: quando a situação muda, o negócio também mudou de passo.
  const assinatura = q.data ? JSON.stringify(q.data.linhas) : null;
  const anterior = useRef<string | null>(null);
  useEffect(() => {
    if (assinatura === null) return;
    if (anterior.current !== null && anterior.current !== assinatura) {
      void qc.invalidateQueries({ queryKey: [CHAVE_BMS, org], predicate: (x) => !x.queryKey.includes("percursos") });
    }
    anterior.current = assinatura;
  }, [assinatura, org, qc]);

  // pela ordem em que foram enviadas: a última de cada negócio é a que conta
  const porNegocio = useMemo(() => new Map((q.data?.linhas ?? []).map((l) => [l.negocioId, l as SituacaoVenda])), [q.data]);
  return { porNegocio, semSql: q.data?.semSql ?? false, error: q.error, lidas: !!q.data };
}

/** Os percursos de um cliente, o mais recente primeiro (o portal em pré-visualização e a ficha). */
export function usePercursosCliente(clienteId: string | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "percursos", "cliente", clienteId ?? null],
    enabled: pronto && ehMae && !!clienteId,
    refetchInterval: REFAZER_MS,
    queryFn: async () => {
      try {
        return (await lerBms<Percurso[] | null>(dbBms.rpc("bmg_beta_percursos", { p_cliente: clienteId }))) ?? [];
      } catch (e) {
        if (faltaSqlDoPercurso(e)) return [];
        throw e;
      }
    },
  });
}

export function useEnviarProposta() {
  return useEscreverBms<{ negocioId: string; clienteId: string | null; clienteNome: string | null; dados: DadosProposta }, string>(
    (v) => lerBms<string>(dbBms.rpc("bmg_beta_proposta_enviar", { p_negocio: v.negocioId, p_cliente: v.clienteId, p_cliente_nome: v.clienteNome, p_dados: v.dados })),
    "A proposta está no portal",
  );
}

/** Quem já é cliente disse que sim: o orçamento passa logo a contrato ativo (migração 20270191000000). O erro diz-se na janela. */
export function useServicoCombinado() {
  return useEscreverBms<{ negocioId: string; quem: string; dados: DadosProposta }, string>(
    (v) => lerBms<string>(dbBms.rpc("bmg_beta_servico_combinado", { p_negocio: v.negocioId, p_dados: v.dados, p_quem: v.quem })),
    "Está combinado. O serviço ficou ativo",
  );
}

/** Cria a ligação do cliente. O código só se vê agora; criar outra faz a anterior deixar de abrir. */
export function useCriarLigacao() {
  return useEscreverBms<string, string>((propostaId) => lerBms<string>(dbBms.rpc("bmg_beta_proposta_link", { p_proposta: propostaId })), null);
}

export type AcaoPercurso = { acao: "aceitar" | "ajustar" | "recusar" | "assinar" | "avisar_pagamento"; nome?: string; motivo?: string };
/** A equipa responde a ver o portal como o cliente: fica marcado como pré-visualização. */
export function useAgirPercurso(propostaId: string) {
  return useEscreverBms<AcaoPercurso, Percurso>(
    (v) => lerBms<Percurso>(dbBms.rpc("bmg_beta_percurso_agir", { p_acao: v.acao, p_proposta: propostaId, p_nome: v.nome ?? null, p_motivo: v.motivo ?? null })),
    null,
  );
}

export interface ContratoAPreparar { conteudo: ConteudoContrato; preparado_em: string | null; estado: string; cliente_id: string; proposta: { titulo: string; respondida_em: string | null; respondida_nome: string | null; pre_visualizacao: boolean } | null }
/** O contrato que nasceu da proposta aceite, com quem a aceitou, para se escrever antes de o cliente o assinar. */
export function useContratoAPreparar(id: string) {
  const { org } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "percursos", "a-preparar", id],
    queryFn: async (): Promise<ContratoAPreparar> => {
      const { proposta_id, ...c } = await lerBms<Omit<ContratoAPreparar, "proposta"> & { proposta_id: string }>(dbBms.from("bmg_beta_contratos").select("conteudo, preparado_em, estado, cliente_id, proposta_id").eq("id", id).single());
      return { ...c, proposta: await lerBms<ContratoAPreparar["proposta"]>(dbBms.from("bmg_beta_propostas").select("titulo, respondida_em, respondida_nome, pre_visualizacao").eq("id", proposta_id).maybeSingle()) };
    },
  });
}
export interface DadosContrato { empresa: { nome: string; nif: string; morada: string; representante: string }; cliente: { nome: string; nif: string; morada: string; representante: string }; edificio: string | null; clausulas: { titulo: string; texto: string }[] }
/** Escreve o contrato. As linhas, os valores e as condições são os que o cliente aceitou: a base não os recebe daqui. */
export function usePrepararContrato() {
  return useEscreverBms<{ contratoId: string; dados: DadosContrato }, unknown>((v) => lerBms(dbBms.rpc("bmg_beta_contrato_preparar", { p_contrato: v.contratoId, p_dados: v.dados })), "O contrato está no portal do cliente");
}

/** O contrato tal como o cliente o assinou, para a BMG Services o ler antes de assinar também. */
export function useContratoAssinado(id: string) {
  const { org } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "percursos", "contrato", id],
    queryFn: () => lerBms<{ conteudo: ConteudoContrato; assinado_em: string; assinado_nome: string; assinado_pre_visualizacao: boolean }>(dbBms.from("bmg_beta_contratos").select("conteudo, assinado_em, assinado_nome, assinado_pre_visualizacao").eq("id", id).single()),
  });
}
/** A segunda assinatura. O nome é o de quem tem a sessão aberta: escreve-o a base. Só aqui nasce o valor a pagar. */
export function useAssinarPelaBmg() {
  return useEscreverBms<string, string>((contratoId) => lerBms<string>(dbBms.rpc("bmg_beta_contrato_assinar", { p_contrato: contratoId })), "Assinado. O cliente já pode pagar");
}

export function useConfirmarPagamento() {
  return useEscreverBms<{ faturaId: string; documento: string | null; /** Só no primeiro pagamento é que o serviço começa. */ mensal?: boolean }, string>(
    (v) => lerBms<string>(dbBms.rpc("bmg_beta_fatura_recebida", { p_fatura: v.faturaId, p_documento: v.documento })),
    (_r, v) => (v.mensal ? "Pagamento recebido" : "Pagamento recebido. O serviço começou"),
  );
}

/** As instruções de pagamento que o cliente vê. Escreve-as a BMG Services, uma vez. */
export function useComoPagar(ativo = true) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "percursos", "como-pagar"],
    enabled: ativo && pronto && ehMae,
    queryFn: async () => (await lerBms<{ como_pagar: string | null } | null>(dbBms.from("bmg_beta_definicoes").select("como_pagar").eq("organization_id", org).maybeSingle()))?.como_pagar ?? "",
  });
}
export function useGravarComoPagar() {
  return useEscreverBms<string, unknown>(
    (texto, org) => lerBms(dbBms.from("bmg_beta_definicoes").upsert({ organization_id: org, como_pagar: texto.trim() || null }, { onConflict: "organization_id" }).select("organization_id").single()),
    "Instruções de pagamento guardadas",
  );
}
