/**
 * Assistente do RH · as LEITURAS que as ferramentas fazem, sem React, com a sessão de quem pergunta.
 *
 * SÓ LEITURAS, SOBRE O QUE JÁ EXISTE
 * ----------------------------------
 * Cada função lê as MESMAS tabelas, vistas e RPCs que os ecrãs do RH já leem (o hook de origem está escrito ao lado de
 * cada uma), pelo mesmo cliente (`hrDb`): a RLS e as permissões são as de quem pergunta. Não há tabelas, colunas nem RPCs
 * novas. A única leitura nova é a de `pessoas_vinculos.periodo_experimental_ate` numa lista da organização (a coluna existe
 * e já é lida na ficha).
 *
 * MENOS COLUNAS DO QUE OS ECRÃS
 * -----------------------------
 * O assistente manda o que lê a um modelo de IA: pede-se só o que a resposta precisa (nomes, datas, estados, contagens).
 * Nunca NIF, IBAN, NISS, motivos de ausência, justificações nem dados de saúde.
 *
 * NUNCA «NÃO HÁ NADA» POR ENGANO
 * ------------------------------
 * Cada leitura devolve `{ ok: true, dados }` ou `{ ok: false, motivo }`: uma recusa por permissão (`recusado`) e uma falha
 * (`erro`) nunca passam por uma lista vazia. As falhas reais vão para o registo de erros, como nos ecrãs.
 */
import { hrFrom, hrRpc, isPermissionError } from "@/lib/hr/hrDb";
import { lerTodasAsPaginas } from "@/lib/hr/lerTodasAsPaginas";
import { lerDesvios } from "@/hooks/useAssiduidadeDaOrganizacao";
import { pendenciaDaLinha, type Pendencia } from "@/hooks/useAdmissaoPendencias";
import { codigoDeErroRpc, paginaDaRpc, type ItemPipeline } from "@/lib/hr/admissaoPipeline";
import type { ContratoATerminar } from "@/lib/hr/fimContrato";
import { captureFlowError, type BusinessFlow } from "@/lib/observability/captureFlowError";
import type { CategoriaAusencia, EstadoDia, EstadoPedido } from "@/types/hrAusencias";
import type { TipoDesvio } from "@/types/hrAssiduidade";

/** `tecto`: havia mais linhas do que o assistente lê de uma vez. Nunca se devolve uma lista cortada como se estivesse completa. */
export type Lido<T> = { ok: true; dados: T } | { ok: false; motivo: "recusado" | "erro" | "tecto" };

const falhou = <T,>(erro: unknown, fluxo: BusinessFlow): Lido<T> => {
  if (isPermissionError(erro)) return { ok: false, motivo: "recusado" };
  captureFlowError(erro, fluxo);
  return { ok: false, motivo: "erro" };
};

/** Tecto das leituras paginadas do assistente (nunca se devolve uma lista cortada como se estivesse completa). */
export const TECTO = 20000;

/**
 * `lerTodasAsPaginas` com tecto: chegar ao tecto quer dizer que podia haver mais linhas. Isso NÃO se devolve como lista
 * completa: vira `{ ok: false, motivo: "tecto" }` e a ferramenta diz que não leu tudo.
 */
export async function lerComTecto<T>(
  pedirPagina: Parameters<typeof lerTodasAsPaginas>[0],
  tecto: number,
): Promise<{ data: T[] | null; error: unknown; noTecto: boolean }> {
  const { data, error } = await lerTodasAsPaginas<T>(pedirPagina, tecto);
  return { data, error, noTecto: !error && (data?.length ?? 0) >= tecto };
}

export interface PessoaResumo {
  id: string;
  nome: string;
  cargo_id: string | null;
  local_id: string | null;
  data_saida: string | null;
  estado_registo: string | null;
}

export interface LocalResumo {
  id: string;
  nome: string;
}

export interface TipoAusenciaResumo {
  id: string;
  nome: string;
  categoria: CategoriaAusencia;
}

export interface DiaAusenciaResumo {
  pessoa_id: string;
  tipo_id: string;
  data: string;
  fraccao_dia: number;
  estado: EstadoDia;
  e_fim_semana: boolean;
  e_feriado: boolean;
}

export interface PedidoPendenteResumo {
  id: string;
  pessoa_id: string;
  tipo_id: string;
  data_inicio: string;
  data_fim: string;
  dias_solicitados: number | null;
  estado: EstadoPedido;
  created_at: string;
  substitui_pedido_id: string | null;
}

export interface VinculoExperimental {
  pessoa_id: string;
  tipo_contrato: string;
  estado: string;
  data_inicio: string;
  data_fim: string | null;
  periodo_experimental_ate: string | null;
}

export interface AdmissoesLidas {
  itens: ItemPipeline[];
  contadores: Record<string, number>;
  /** Há mais processos do que os da primeira página. */
  temMais: boolean;
}

export interface HorasEFaltas {
  /** Minutos realizados em vigor na janela. */
  minutos: number;
  /** Pessoas com pelo menos uma linha de horas na janela. */
  pessoasComHoras: string[];
  /** Registos de falta em vigor na janela. */
  faltas: number;
  /** Pessoas com pelo menos uma falta na janela. */
  pessoasComFaltas: string[];
}

export interface DesvioResumo {
  pessoa_id: string;
  data: string;
  tipo: TipoDesvio;
}

export interface SaldoResumo {
  pessoa_id: string;
  tipo_id: string;
  periodo_inicio: string;
  adquiridos: number;
  utilizados: number;
  pendentes: number;
  disponiveis: number;
}

/** As leituras que as ferramentas usam. Interface para os testes darem as suas. */
export interface LeiturasRh {
  pessoas(org: string): Promise<Lido<PessoaResumo[]>>;
  locais(org: string): Promise<Lido<LocalResumo[]>>;
  tiposAusencia(org: string): Promise<Lido<TipoAusenciaResumo[]>>;
  diasDeAusencia(org: string, de: string, ate: string): Promise<Lido<DiaAusenciaResumo[]>>;
  pedidosPendentes(org: string): Promise<Lido<PedidoPendenteResumo[]>>;
  contratosATerminar(org: string, dias: number): Promise<Lido<ContratoATerminar[]>>;
  vinculosComPeriodoExperimental(org: string): Promise<Lido<VinculoExperimental[]>>;
  admissoes(org: string): Promise<Lido<AdmissoesLidas>>;
  pendenciasAdmissao(pessoaId: string): Promise<Lido<Pendencia[]>>;
  horasEFaltas(org: string, de: string, ate: string): Promise<Lido<HorasEFaltas>>;
  desvios(org: string, de: string, ate: string): Promise<Lido<DesvioResumo[]>>;
  /** Só os tipos pedidos (os de férias) e os períodos desde `desde` (a vista é pesada: sem filtro passa os 8 s). */
  saldos(org: string, filtro: { desde: string; tipos: readonly string[] }): Promise<Lido<SaldoResumo[]>>;
}

/** `usePessoas` (COLUNAS_LISTA), só as colunas de que o assistente precisa. */
async function pessoas(org: string): Promise<Lido<PessoaResumo[]>> {
  try {
    const { data, error, noTecto } = await lerComTecto<{ id: string; nome_completo: string; cargo_id: string | null; local_id: string | null; data_saida: string | null; estado_registo: string | null }>(
      (de, ate) =>
        hrFrom("pessoas")
          .select("id, nome_completo, cargo_id, local_id, data_saida, estado_registo")
          .eq("organization_id", org)
          .is("deleted_at", null)
          .order("nome_completo", { ascending: true })
          .order("id", { ascending: true })
          .range(de, ate),
      TECTO,
    );
    if (error) return falhou(error, "hr-pessoas-load");
    if (noTecto) return { ok: false, motivo: "tecto" };
    return {
      ok: true,
      dados: (data ?? []).map((p) => ({ id: p.id, nome: p.nome_completo, cargo_id: p.cargo_id, local_id: p.local_id, data_saida: p.data_saida, estado_registo: p.estado_registo })),
    };
  } catch (e) {
    return falhou(e, "hr-pessoas-load");
  }
}

/** `useLocaisTrabalho`: os centros de trabalho (id e nome). */
async function locais(org: string): Promise<Lido<LocalResumo[]>> {
  try {
    const { data, error } = await hrFrom("hr_locais_trabalho").select("id, nome").eq("organization_id", org).is("deleted_at", null).order("nome", { ascending: true });
    if (error) return falhou(error, "hr-locais-load");
    return { ok: true, dados: (data ?? []) as LocalResumo[] };
  } catch (e) {
    return falhou(e, "hr-locais-load");
  }
}

/** `useAusenciasTipos`: o catálogo de tipos (nome e categoria). */
async function tiposAusencia(org: string): Promise<Lido<TipoAusenciaResumo[]>> {
  try {
    const { data, error } = await hrFrom("hr_ausencias_tipos").select("id, nome, categoria").eq("organization_id", org).is("deleted_at", null).order("nome", { ascending: true });
    if (error) return falhou(error, "hr-ausencias-load");
    return { ok: true, dados: (data ?? []) as TipoAusenciaResumo[] };
  } catch (e) {
    return falhou(e, "hr-ausencias-load");
  }
}

/** `useAusenciasDaOrganizacao` (dias do mapa), numa janela de datas. Só aprovados e por decidir. */
async function diasDeAusencia(org: string, de: string, ate: string): Promise<Lido<DiaAusenciaResumo[]>> {
  try {
    const { data, error, noTecto } = await lerComTecto<DiaAusenciaResumo>(
      (inicio, fim) =>
        hrFrom("pessoas_ausencias_dias")
          .select("pessoa_id, tipo_id, data, fraccao_dia, estado, e_fim_semana, e_feriado")
          .eq("organization_id", org)
          .gte("data", de)
          .lte("data", ate)
          .in("estado", ["aprovado", "pendente"])
          .order("data", { ascending: true })
          .order("id", { ascending: true })
          .range(inicio, fim),
      TECTO,
    );
    if (error) return falhou(error, "hr-ausencias-load");
    if (noTecto) return { ok: false, motivo: "tecto" };
    return { ok: true, dados: data ?? [] };
  } catch (e) {
    return falhou(e, "hr-ausencias-load");
  }
}

/** `useAusenciasDaOrganizacao.lerPendentes`: os pedidos à espera da chefia ou do RH (sem `motivo`). */
async function pedidosPendentes(org: string): Promise<Lido<PedidoPendenteResumo[]>> {
  try {
    const { data, error, noTecto } = await lerComTecto<PedidoPendenteResumo>(
      (inicio, fim) =>
        hrFrom("pessoas_ausencias_pedidos")
          .select("id, pessoa_id, tipo_id, data_inicio, data_fim, dias_solicitados, estado, created_at, substitui_pedido_id")
          .eq("organization_id", org)
          .in("estado", ["pendente_chefia", "pendente_rh"])
          .order("data_inicio", { ascending: false })
          .order("id", { ascending: true })
          .range(inicio, fim),
      TECTO,
    );
    if (error) return falhou(error, "hr-ausencias-load");
    if (noTecto) return { ok: false, motivo: "tecto" };
    return { ok: true, dados: data ?? [] };
  } catch (e) {
    return falhou(e, "hr-ausencias-load");
  }
}

/** `useContratosATerminar`: `rpc_hr_contratos_a_terminar(p_organization_id, p_dias)`. */
async function contratosATerminar(org: string, dias: number): Promise<Lido<ContratoATerminar[]>> {
  try {
    const { data, error } = await hrRpc("rpc_hr_contratos_a_terminar", { p_organization_id: org, p_dias: dias });
    if (error) {
      if (error.code === "HRV05") return { ok: false, motivo: "recusado" };
      return falhou(error, "hr-contrato-fim-load");
    }
    return { ok: true, dados: (data ?? []) as ContratoATerminar[] };
  } catch (e) {
    return falhou(e, "hr-contrato-fim-load");
  }
}

/** `usePessoasVinculosVigentes` + a coluna `periodo_experimental_ate` (leitura nova sobre coluna existente). */
async function vinculosComPeriodoExperimental(org: string): Promise<Lido<VinculoExperimental[]>> {
  try {
    const { data, error, noTecto } = await lerComTecto<VinculoExperimental>(
      (inicio, fim) =>
        hrFrom("pessoas_vinculos")
          .select("pessoa_id, tipo_contrato, estado, data_inicio, data_fim, periodo_experimental_ate")
          .eq("organization_id", org)
          .is("deleted_at", null)
          .not("periodo_experimental_ate", "is", null)
          .order("pessoa_id", { ascending: true })
          .order("data_inicio", { ascending: true })
          .order("id", { ascending: true })
          .range(inicio, fim),
      TECTO,
    );
    if (error) return falhou(error, "hr-pessoas-load");
    if (noTecto) return { ok: false, motivo: "tecto" };
    return { ok: true, dados: data ?? [] };
  } catch (e) {
    return falhou(e, "hr-pessoas-load");
  }
}

/** `useAdmissoesPipeline`: a primeira página de `rpc_hr_admissao_listar` (todos os estados) e os contadores. */
async function admissoes(org: string): Promise<Lido<AdmissoesLidas>> {
  try {
    const { data, error } = await hrRpc("rpc_hr_admissao_listar", {
      p_organization_id: org,
      p_estados: null,
      p_limite: 50,
      p_apos_criado_em: null,
      p_apos_id: null,
    });
    if (error) {
      const codigo = codigoDeErroRpc(error);
      if (isPermissionError(error) || codigo === "insufficient_privilege") return { ok: false, motivo: "recusado" };
      // Como o hook: um defeito vai para o registo sem o corpo da base.
      if (codigo === null) captureFlowError(new Error("hr-admissao-pipeline: assistente"), "hr-admissao-pipeline");
      return { ok: false, motivo: "erro" };
    }
    const pagina = paginaDaRpc(data);
    return { ok: true, dados: { itens: pagina.itens, contadores: pagina.contadores, temMais: pagina.seguinte !== null } };
  } catch (e) {
    return falhou(e, "hr-admissao-pipeline");
  }
}

/** `useAdmissaoPendencias`: `hr_admissao_pendencias(p_pessoa_id)` (só códigos, nunca valores). */
async function pendenciasAdmissao(pessoaId: string): Promise<Lido<Pendencia[]>> {
  try {
    const { data, error } = await hrRpc("hr_admissao_pendencias", { p_pessoa_id: pessoaId });
    if (error) return falhou(error, "hr-admissao-pipeline");
    const linhas = Array.isArray(data) ? data : [];
    return { ok: true, dados: linhas.filter((l) => l && typeof l.codigo === "string").map((l) => pendenciaDaLinha(l)) };
  } catch (e) {
    return falhou(e, "hr-admissao-pipeline");
  }
}

/** `useAssiduidadeDaOrganizacao`: `v_hr_horario_realizado_em_vigor` e `v_hr_faltas_em_vigor` numa janela, somados aqui. */
async function horasEFaltas(org: string, de: string, ate: string): Promise<Lido<HorasEFaltas>> {
  try {
    // Só se pedem as colunas somadas; a ordem (estável, para as páginas não repetirem linhas) não precisa de as trazer.
    const ordenar = (q: any, inicio: number, fim: number) =>
      q.order("data", { ascending: true }).order("pessoa_id", { ascending: true }).order("id", { ascending: true }).range(inicio, fim);
    const [realizado, faltas] = await Promise.all([
      lerComTecto<{ pessoa_id: string; minutos: number | null }>(
        (inicio, fim) => ordenar(hrFrom("v_hr_horario_realizado_em_vigor").select("pessoa_id, minutos").eq("organization_id", org).gte("data", de).lte("data", ate), inicio, fim),
        TECTO * 5,
      ),
      lerComTecto<{ pessoa_id: string }>(
        (inicio, fim) => ordenar(hrFrom("v_hr_faltas_em_vigor").select("pessoa_id").eq("organization_id", org).gte("data", de).lte("data", ate), inicio, fim),
        TECTO,
      ),
    ]);
    if (realizado.error) return falhou(realizado.error, "hr-assiduidade-load");
    if (faltas.error) return falhou(faltas.error, "hr-assiduidade-load");
    if (realizado.noTecto || faltas.noTecto) return { ok: false, motivo: "tecto" };
    const linhas = realizado.data ?? [];
    const comFaltas = faltas.data ?? [];
    return {
      ok: true,
      dados: {
        minutos: linhas.reduce((s, l) => s + (Number(l.minutos) || 0), 0),
        pessoasComHoras: [...new Set(linhas.map((l) => l.pessoa_id))],
        faltas: comFaltas.length,
        pessoasComFaltas: [...new Set(comFaltas.map((l) => l.pessoa_id))],
      },
    };
  } catch (e) {
    return falhou(e, "hr-assiduidade-load");
  }
}

/** `lerDesvios` (o mesmo do mapa e da fila): `hr_assiduidade_desvios(org, de, ate)`, só pessoa, dia e tipo. */
async function desvios(org: string, de: string, ate: string): Promise<Lido<DesvioResumo[]>> {
  const r = await lerDesvios(org, de, ate);
  if (r.recusado) return { ok: false, motivo: "recusado" };
  if (r.erro) return { ok: false, motivo: "erro" };
  return { ok: true, dados: r.linhas.map((d) => ({ pessoa_id: d.pessoa_id, data: d.data, tipo: d.tipo })) };
}

/** `useAusenciasDaPessoa` (contador): `v_hr_ausencias_saldos`, para a organização. Sem permissão a vista devolve zeros. */
async function saldos(org: string, filtro: { desde: string; tipos: readonly string[] }): Promise<Lido<SaldoResumo[]>> {
  if (filtro.tipos.length === 0) return { ok: true, dados: [] };
  try {
    const { data, error, noTecto } = await lerComTecto<SaldoResumo>(
      (inicio, fim) =>
        hrFrom("v_hr_ausencias_saldos")
          .select("pessoa_id, tipo_id, periodo_inicio, adquiridos, utilizados, pendentes, disponiveis")
          .eq("organization_id", org)
          .in("tipo_id", [...filtro.tipos])
          .gte("periodo_inicio", filtro.desde)
          .order("pessoa_id", { ascending: true })
          .order("tipo_id", { ascending: true })
          .order("periodo_inicio", { ascending: true })
          .range(inicio, fim),
      TECTO,
    );
    if (error) return falhou(error, "hr-ausencias-load");
    if (noTecto) return { ok: false, motivo: "tecto" };
    return {
      ok: true,
      dados: (data ?? []).map((s) => ({
        ...s,
        adquiridos: Number(s.adquiridos) || 0,
        utilizados: Number(s.utilizados) || 0,
        pendentes: Number(s.pendentes) || 0,
        disponiveis: Number(s.disponiveis) || 0,
      })),
    };
  } catch (e) {
    return falhou(e, "hr-ausencias-load");
  }
}

export const leiturasRh: LeiturasRh = {
  pessoas,
  locais,
  tiposAusencia,
  diasDeAusencia,
  pedidosPendentes,
  contratosATerminar,
  vinculosComPeriodoExperimental,
  admissoes,
  pendenciasAdmissao,
  horasEFaltas,
  desvios,
  saldos,
};
