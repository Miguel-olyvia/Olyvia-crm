// BMG-Services (fase 2): Leads de edifícios. Leituras (funil com KPI, ficha completa) e as escritas da jornada: guardar a lead,
// qualificar (ICP/SQL, não qualificada), avançar e recuar UM passo, ficha de levantamento, orçamento (margens, pacote escolhido,
// ajuste dos pacotes), autorização da Direção, proposta (diapositivos, R2, apresentação), follow-up, fecho, reabrir, reativações e
// apagar. O servidor decide tudo (vault/olyvia-edificios/f2-desenho-bd.md); os erros BMGnnn vão para o toast com o texto do servidor.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type {
  Bloqueio, CalculoOrcamento, DetalheLead, EtapaLead, FichaParaGuardar, FiltrosLeads, LeadsLidas, NivelPacote, ResultadoAvancar,
  ResultadoFecho, ServicoPedido,
} from "./tiposF2";

const limpar = (f: FiltrosLeads): FiltrosLeads =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== "")) as FiltrosLeads;

export function useLeads(filtros: FiltrosLeads = {}) {
  const org = useOrgAtiva();
  const f = limpar(filtros);
  const q = useQuery({
    queryKey: chaveBmg(org, "leads", f),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeadsLidas>("bmg_ler_leads", { p_org: org, p_filtros: f }),
  });
  return {
    dados: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

export function useLead(id: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "lead", id),
    enabled: !!org && !!id,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<DetalheLead>("bmg_ler_lead", { p_id: id }),
  });
  return {
    detalhe: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

/** Os títulos do que falta, para o toast quando a lead não avança. */
export const textoBloqueios = (b: readonly Bloqueio[]): string => b.map((x) => x.titulo).join(" · ");

/** Os dados que bmg_guardar_lead aceita (sem etapa, classificação nem resultado: só a jornada os muda). */
export type DadosGuardarLead = Partial<{
  id: string; organization_id: string; nome: string; contacto_nome: string; contacto_funcao: string | null; telefone: string | null;
  email: string | null; origem: string | null; direcao: "inbound" | "outbound"; decisor_cargo: string | null; nicho: string | null;
  modelo: "corporate" | "residencial"; localizacao: string | null; zona: string | null; pisos: number | null; caves: number | null;
  estilo: string; nivel: string; servicos: ServicoPedido[]; responsavel_pessoa_id: string | null; proxima_acao: string | null;
  r1_em: string | null; visita_em: string | null; motivo_classificacao: string | null; diag_problemas: string | null;
  diag_solucao: string | null; diag_resultado: string | null; notas: string | null;
}>;

export const useGuardarLead = () =>
  useEscritaBmg((d: DadosGuardarLead) => rpcBmg<string>("bmg_guardar_lead", { p_dados: d }), {
    ok: (_r, d) => (d.id ? "Lead guardada." : "Lead criada em Entrada. Responda-lhe sempre, mesmo que não avance."),
  });

export const useResponderChecklist = () =>
  useEscritaBmg((v: { id: string; tipo: "icp" | "sql"; respostas: Record<string, "sim" | "nao" | null> }) =>
    rpcBmg<{ icp: string; sql: string }>("bmg_responder_checklist", { p_id: v.id, p_tipo: v.tipo, p_respostas: v.respostas }));

export const useNaoQualificar = () =>
  useEscritaBmg((v: { id: string; motivo: string }) => rpcBmg<void>("bmg_nao_qualificar", { p_id: v.id, p_motivo: v.motivo }), {
    ok: "Lead classificada como Não qualificada. Dê-lhe sempre resposta.",
  });

/**
 * Avançar UM passo. Desde 16/12 o que falta é um aviso: com `mesmoAssim` a lead avança na mesma e o servidor regista-o no
 * histórico (bmg_avancar_lead(p_id, p_mesmo_assim), 20270163200000). Condições duras (duro = true) recusam sempre.
 */
export const useAvancarLead = (rotulo: (e: EtapaLead) => string) =>
  useEscritaBmg((v: { id: string; mesmoAssim?: boolean }) =>
    rpcBmg<ResultadoAvancar>("bmg_avancar_lead", { p_id: v.id, p_mesmo_assim: !!v.mesmoAssim }), {
    ok: (r, v) => (r?.ok ? `Lead em «${rotulo(r.etapa)}»${v.mesmoAssim ? " (avançou com condições em falta: fica no histórico)" : ""}.`
      : `A lead não avançou para «${rotulo(r.alvo)}». Falta: ${textoBloqueios(r.bloqueios)}.`),
  });

export const useRecuarLead = (rotulo: (e: EtapaLead) => string) =>
  useEscritaBmg((v: { id: string }) => rpcBmg<{ ok: boolean; etapa: EtapaLead }>("bmg_recuar_lead", { p_id: v.id }), {
    ok: (r) => `Lead de volta a «${rotulo(r.etapa)}».`,
  });

export const useGuardarLevantamento = () =>
  useEscritaBmg((v: { id: string; ficha: FichaParaGuardar }) =>
    rpcBmg<{ pct: number; em_falta: string[] }>("bmg_guardar_levantamento", { p_id: v.id, p_ficha: v.ficha }), {
    ok: (r) => `Ficha de levantamento guardada (${r?.pct ?? 0} % completa).`,
  });

export const useGuardarOrcamentoLead = () =>
  useEscritaBmg((v: { id: string; dados: { margens?: Partial<Record<NivelPacote, number>>; pacote_escolhido?: NivelPacote; pacotes_ajuste?: Partial<Record<NivelPacote, ServicoPedido[]>> | null } }) =>
    rpcBmg<CalculoOrcamento>("bmg_guardar_orcamento_lead", { p_id: v.id, p_dados: v.dados }), {
    ok: (_r, v) => (v.dados.pacote_escolhido ? `Pacote ${v.dados.pacote_escolhido} escolhido.`
      : "pacotes_ajuste" in v.dados ? (v.dados.pacotes_ajuste ? "Pacotes desta proposta ajustados." : "Composição dos Parâmetros reposta.")
        : "Margem guardada."),
  });

export const useAutorizarMargem = () =>
  useEscritaBmg((v: { id: string; nivel: NivelPacote; autorizar: boolean }) =>
    rpcBmg<CalculoOrcamento>("bmg_autorizar_margem", { p_id: v.id, p_nivel: v.nivel, p_autorizar: v.autorizar }), {
    ok: (_r, v) => (v.autorizar ? `Margem do pacote ${v.nivel} autorizada pela Direção.` : `Autorização do pacote ${v.nivel} retirada.`),
  });

export const useGuardarProposta = () =>
  useEscritaBmg((v: { id: string; dados: { slides?: boolean[]; r2_em?: string | null } }) =>
    rpcBmg<string>("bmg_guardar_proposta", { p_id: v.id, p_dados: v.dados }), {
    ok: (_r, v) => ("r2_em" in v.dados ? (v.dados.r2_em ? "R2 agendada." : "R2 desmarcada.") : "Proposta guardada."),
  });

export const useApresentarProposta = () =>
  useEscritaBmg((v: { id: string; data?: string | null }) =>
    rpcBmg<{ proposta_id: string; orcamento_id: string; valida_ate: string; etapa: EtapaLead }>("bmg_apresentar_proposta", { p_id: v.id, p_data: v.data ?? null }), {
    ok: "Proposta apresentada na R2: orçamento congelado, validade de 30 dias e follow-up D+3, D+6 e D+9 criados.",
  });

export const useMarcarFollowup = () =>
  useEscritaBmg((v: { id: string; feito: boolean; notas?: string | null }) =>
    rpcBmg<void>("bmg_marcar_followup", { p_followup: v.id, p_feito: v.feito, p_notas: v.notas ?? null }), {
    ok: (_r, v) => (v.feito ? "Follow-up registado." : "Follow-up desmarcado."),
  });

export const useFecharLead = () =>
  useEscritaBmg((v: { id: string; resultado: "ganha" | "perdida" | "reativavel"; dados?: { data?: string | null; motivo?: string | null; fase?: string | null; concorrente?: string | null; pacote?: NivelPacote | null } }) =>
    rpcBmg<ResultadoFecho>("bmg_fechar_lead", { p_id: v.id, p_resultado: v.resultado, p_dados: v.dados ?? {} }), {
    ok: (r) => (!r?.ok ? `A lead não foi ganha. Falta: ${textoBloqueios(r?.bloqueios ?? [])}.`
      : r.resultado === "ganha" ? `Lead ganha: edifício criado com ${r.contratos?.length ?? 0} contratos.`
        : r.resultado === "perdida" ? "Lead marcada como perdida." : "Lead reativável: reativações aos 3, 6 e 12 meses criadas."),
  });

export const useReabrirLead = () =>
  useEscritaBmg((v: { id: string; nota?: string | null }) => rpcBmg<{ ok: boolean; etapa: EtapaLead }>("bmg_reabrir_lead", { p_id: v.id, p_nota: v.nota ?? null }), {
    ok: "Lead reaberta.",
  });

export const useMarcarReativacao = () =>
  useEscritaBmg((v: { id: string; feita: boolean; resultado?: string | null }) =>
    rpcBmg<void>("bmg_marcar_reativacao", { p_reativacao: v.id, p_feita: v.feita, p_resultado: v.resultado ?? null }), {
    ok: (_r, v) => (v.feita ? "Reativação registada." : "Reativação por fazer."),
  });

export const useApagarLead = () =>
  useEscritaBmg((v: { id: string }) => rpcBmg<void>("bmg_apagar_lead", { p_id: v.id }), { ok: "Lead apagada." });
