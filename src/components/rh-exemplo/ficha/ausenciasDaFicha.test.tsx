/**
 * A leitura partilhada das ausências da ficha 360°: lê uma vez, só com a regra do resumo, e relê só depois de uma escrita nas
 * ausências da pessoa (o aviso do wrapper), nunca por mudar de aba.
 */
import { act, render, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Como no hook real, as listas são estado estável (um array novo por render faria o fornecedor reler sem fim).
const f = vi.hoisted(() => ({
  recarregar: vi.fn(async () => {}),
  real: { saving: false },
  chamadas: [] as string[],
  vazio: [] as never[],
  tipos: { porId: new Map(), loading: false },
}));

vi.mock("@/hooks/useAusenciasDaPessoa", () => ({
  useAusenciasDaPessoa: (id: string) => {
    f.chamadas.push(id);
    return { pedidos: f.vazio, saldos: f.vazio, direitos: f.vazio, saldosRecusados: false, loading: false, saving: f.real.saving, recarregar: f.recarregar };
  },
}));
vi.mock("@/components/rh-exemplo/hooks/useAusenciasTipos", () => ({ useAusenciasTipos: () => f.tipos }));

import { avisarEscritaAusencias } from "@/components/rh-exemplo/hooks/escritasAusencias";
import { useAusenciasDaPessoa } from "@/components/rh-exemplo/hooks/useAusenciasDaPessoa";
import { AusenciasDaFichaProvider } from "./ausenciasDaFicha";

beforeEach(() => {
  f.recarregar.mockClear();
  f.chamadas = [];
  f.real.saving = false;
});

describe("AusenciasDaFichaProvider", () => {
  it("sem a regra do resumo não lê nada", () => {
    render(<AusenciasDaFichaProvider pessoaId="p1" ativo={false}><span /></AusenciasDaFichaProvider>);
    expect(f.chamadas).toEqual([]);
  });

  it("relê só quando há uma escrita nas ausências da MESMA pessoa", () => {
    render(<AusenciasDaFichaProvider pessoaId="p1" ativo><span /></AusenciasDaFichaProvider>);
    expect(f.recarregar).not.toHaveBeenCalled();
    act(() => avisarEscritaAusencias("p2"));
    expect(f.recarregar).not.toHaveBeenCalled();
    act(() => avisarEscritaAusencias("p1"));
    expect(f.recarregar).toHaveBeenCalledTimes(1);
  });

  it("depois de desmontado deixa de ouvir", () => {
    const { unmount } = render(<AusenciasDaFichaProvider pessoaId="p1" ativo><span /></AusenciasDaFichaProvider>);
    unmount();
    act(() => avisarEscritaAusencias("p1"));
    expect(f.recarregar).not.toHaveBeenCalled();
  });
});

describe("useAusenciasDaPessoa (wrapper): avisa quando uma escrita acaba", () => {
  it("saving true → false avisa os ouvintes da pessoa; a leitura em si não avisa", () => {
    render(<AusenciasDaFichaProvider pessoaId="p1" ativo><span /></AusenciasDaFichaProvider>);
    const { rerender } = renderHook(() => useAusenciasDaPessoa("p1"));
    expect(f.recarregar).not.toHaveBeenCalled();
    f.real.saving = true;
    rerender();
    expect(f.recarregar).not.toHaveBeenCalled();
    f.real.saving = false;
    rerender();
    expect(f.recarregar).toHaveBeenCalledTimes(1);
  });
});
