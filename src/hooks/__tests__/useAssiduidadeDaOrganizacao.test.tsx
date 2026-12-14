/**
 * `useAssiduidadeDaOrganizacao`: o mes de assiduidade da organizacao (duas vistas + a RPC dos desvios).
 * `hrFrom`/`hrRpc` simulados; nada toca em base nenhuma.
 *
 * O que estes testes guardam:
 *  - uma releitura depois de gravar (`recarregar`) e SILENCIOSA: `loading` nunca volta a true, senao o ecra
 *    desmonta a arvore inteira (separador activo, formularios abertos, foco);
 *  - so a resposta do pedido mais recente escreve no estado (mudar de mes durante uma releitura);
 *  - uma falha ou recusa de UMA leitura fica marcada por satelite, e nao passa por "nao ha nada".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

vi.mock("@/contexts/CompanyContext", () => ({
  useCompany: () => ({ activeCompany: { id: "org-nike", name: "Nike" } }),
}));

vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: vi.fn() }));

type Resposta = { data: unknown; error: unknown };
type Pendente = { resolver: (r: Resposta) => void };

let vistas: Record<string, Resposta | Promise<Resposta>> = {};
let respostaDesvios: Resposta | ((args: Record<string, unknown>) => Promise<Resposta>) = { data: [], error: null };

/** Os intervalos e as ordenacoes pedidos a cada vista: provam as paginas e a ordem estavel. */
let pedidosPorVista: Record<string, Array<{ ordens: string[]; intervalo: [number, number] }>> = {};

function cadeia(vista: string) {
  const ordens: string[] = [];
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    gte: () => chain,
    lte: () => chain,
    order: (coluna: string) => {
      ordens.push(coluna);
      return chain;
    },
    // `range` FATIA mesmo, como o PostgREST corta nas 1000 linhas.
    range: (de: number, ate: number) => {
      (pedidosPorVista[vista] ??= []).push({ ordens, intervalo: [de, ate] });
      return Promise.resolve(vistas[vista] ?? { data: [], error: null }).then((r) => ({
        ...r,
        data: Array.isArray(r.data) ? r.data.slice(de, ate + 1) : r.data,
      }));
    },
  };
  return chain;
}

vi.mock("@/lib/hr/hrDb", () => ({
  hrFrom: (vista: string) => cadeia(vista),
  hrRpc: (_fn: string, args: Record<string, unknown>) =>
    typeof respostaDesvios === "function" ? respostaDesvios(args) : Promise.resolve(respostaDesvios),
  isPermissionError: (erro: unknown) =>
    !!erro && typeof erro === "object" && (erro as { code?: string }).code === "42501",
}));

import { useAssiduidadeDaOrganizacao } from "@/hooks/useAssiduidadeDaOrganizacao";

const JANELA = { de: "2026-10-01", ate: "2026-10-31" };
const RECUSA = { code: "42501", message: "insufficient_privilege" };
const FALHA = { code: "57014", message: "statement timeout" };

function desvio(pessoa: string) {
  return {
    organization_id: "org-nike",
    pessoa_id: pessoa,
    data: "2026-10-06",
    tipo: "planeado_sem_realizado",
    hora_inicio: "09:00:00",
    hora_fim: "13:00:00",
    minutos: 240,
    planeado_id: null,
    local_id: null,
    referencia_id: null,
    detalhe: null,
  };
}

beforeEach(() => {
  pedidosPorVista = {};
  vistas = {};
  respostaDesvios = { data: [], error: null };
});

describe("useAssiduidadeDaOrganizacao", () => {
  it("le todas as paginas do realizado e das faltas (mais de 1000 linhas), pela mesma ordem e forma", async () => {
    const realizado = Array.from({ length: 1700 }, (_, i) => ({
      id: `r-${String(i).padStart(4, "0")}`,
      pessoa_id: `p${i % 60}`,
      organization_id: "org-nike",
      local_id: null,
      planeado_id: null,
      data: `2026-10-${String((i % 28) + 1).padStart(2, "0")}`,
      hora_inicio: "09:00:00",
      hora_fim: "10:00:00",
      minutos: 60,
      origem: "manual",
      estado: "validado",
      validado_por: null,
      validado_em: null,
    }));
    const faltas = Array.from({ length: 1200 }, (_, i) => ({
      id: `f-${String(i).padStart(4, "0")}`,
      pessoa_id: `p${i % 60}`,
      organization_id: "org-nike",
      data: `2026-10-${String((i % 28) + 1).padStart(2, "0")}`,
      minutos: 30,
      justificacao_estado: i % 2 ? "justificada" : "pendente",
    }));
    vistas.v_hr_horario_realizado_em_vigor = { data: realizado, error: null };
    vistas.v_hr_faltas_em_vigor = { data: faltas, error: null };

    const { result } = renderHook(() => useAssiduidadeDaOrganizacao(JANELA));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.realizado).toEqual(realizado);
    expect(result.current.faltas).toEqual(faltas);
    expect(result.current.realizadoErro).toBe(false);
    expect(pedidosPorVista.v_hr_horario_realizado_em_vigor.map((p) => p.intervalo)).toEqual([[0, 999], [1000, 1999]]);
    expect(pedidosPorVista.v_hr_faltas_em_vigor.map((p) => p.intervalo)).toEqual([[0, 999], [1000, 1999]]);
    // Ordem estavel: termina sempre no `id`.
    expect(pedidosPorVista.v_hr_horario_realizado_em_vigor[0].ordens.at(-1)).toBe("id");
    // As celulas contam as linhas todas: 1700 horas e 1200 faltas, nao so as primeiras mil.
    let minutos = 0;
    let numFaltas = 0;
    for (const celula of result.current.celulas.values()) {
      minutos += celula.minutosRealizados;
      numFaltas += celula.faltas;
    }
    expect(minutos).toBe(1700 * 60);
    expect(numFaltas).toBe(1200);
  });

  it("recarregar nao volta a pôr loading a true (a arvore do ecra nao pode desmontar)", async () => {
    respostaDesvios = { data: [desvio("p1")], error: null };
    const vistos: boolean[] = [];
    const { result } = renderHook(() => {
      const hook = useAssiduidadeDaOrganizacao(JANELA);
      vistos.push(hook.loading);
      return hook;
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    vistos.length = 0;

    respostaDesvios = { data: [desvio("p1"), desvio("p2")], error: null };
    await act(async () => {
      await result.current.recarregar();
    });

    expect(result.current.desvios).toHaveLength(2);
    expect(vistos.length).toBeGreaterThan(0);
    expect(vistos).not.toContain(true);
  });

  it("uma resposta antiga nao sobrescreve a do pedido mais recente", async () => {
    const pendentes: Pendente[] = [];
    respostaDesvios = () => new Promise<Resposta>((resolver) => pendentes.push({ resolver }));

    const { result } = renderHook(() => useAssiduidadeDaOrganizacao(JANELA));
    await waitFor(() => expect(pendentes).toHaveLength(1));

    // Segundo pedido (releitura) arranca antes de o primeiro responder.
    let releitura: Promise<void> | undefined;
    act(() => {
      releitura = Promise.resolve(result.current.recarregar());
    });
    await waitFor(() => expect(pendentes).toHaveLength(2));

    // O mais recente responde primeiro; o antigo chega depois e tem de ser ignorado.
    await act(async () => {
      pendentes[1].resolver({ data: [desvio("recente")], error: null });
      await releitura;
    });
    await act(async () => {
      pendentes[0].resolver({ data: [desvio("antigo")], error: null });
      await Promise.resolve();
    });

    expect(result.current.desvios.map((d) => d.pessoa_id)).toEqual(["recente"]);
    expect(result.current.loading).toBe(false);
  });

  it("uma falha que nao e de permissao na RPC dos desvios fica marcada, sem passar por vazio", async () => {
    respostaDesvios = { data: null, error: FALHA };
    const { result } = renderHook(() => useAssiduidadeDaOrganizacao(JANELA));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.desviosErro).toBe(true);
    expect(result.current.desviosRecusado).toBe(false);
    expect(result.current.faltasErro).toBe(false);
    expect(result.current.recusado).toBe(false);
    expect(result.current.desvios).toEqual([]);
  });

  it("so a RPC dos desvios recusada: marca desviosRecusado, mesmo com o recusado global a false", async () => {
    respostaDesvios = { data: null, error: RECUSA };
    const { result } = renderHook(() => useAssiduidadeDaOrganizacao(JANELA));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.desviosRecusado).toBe(true);
    expect(result.current.desviosErro).toBe(false);
    expect(result.current.faltasRecusado).toBe(false);
    expect(result.current.recusado).toBe(false);
  });

  it("as faltas falhadas ficam marcadas por si, sem afectar os desvios", async () => {
    vistas = { v_hr_faltas_em_vigor: { data: null, error: FALHA } };
    respostaDesvios = { data: [desvio("p1")], error: null };
    const { result } = renderHook(() => useAssiduidadeDaOrganizacao(JANELA));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.faltasErro).toBe(true);
    expect(result.current.desviosErro).toBe(false);
    expect(result.current.desvios).toHaveLength(1);
  });

  it("as tres leituras recusadas: recusado global a true", async () => {
    vistas = {
      v_hr_horario_realizado_em_vigor: { data: null, error: RECUSA },
      v_hr_faltas_em_vigor: { data: null, error: RECUSA },
    };
    respostaDesvios = { data: null, error: RECUSA };
    const { result } = renderHook(() => useAssiduidadeDaOrganizacao(JANELA));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.recusado).toBe(true);
  });
});
