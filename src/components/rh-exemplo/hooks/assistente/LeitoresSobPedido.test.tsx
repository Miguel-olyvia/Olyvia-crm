import { describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import type { LinhaCusto } from "@/components/rh-exemplo/lib/custoOrganizacao";

const fila = vi.hoisted(() => ({ valor: { aCarregar: true, itens: [] as unknown[], fontes: { horas_extra: "ok", justificacoes: "ok", desvios: "ok", desvios_a_validar: "ok" }, horasExtra: { lidas: 0, total: 0 }, periodo: null } }));
vi.mock("@/hooks/useFilaDeTrabalho", () => ({ useFilaDeTrabalho: () => fila.valor }));
vi.mock("@/hooks/useTranslation", () => ({ useTranslation: () => ({ t: (k: string) => k, language: "pt" }) }));

import { respostaDoCusto, useLeitoresSobPedido } from "./LeitoresSobPedido";
import type { LeitoresSobPedido } from "./ferramentasRh";

const linha = (nome: string, centroId: string, centro: string, filialId: string, filial: string, total: number | null): LinhaCusto =>
  ({
    pessoaId: nome, nome, cargo: null, centroId, centro, filialId, filial, tipoContrato: "sem_termo", retribuicaoMes: total, horasSemanais: 40,
    retribuicao: total, avulsosMes: 0, encargos: 0, seguro: 0, equipamentosMes: 0, nEquipamentos: 0, provisaoMes: 0, total, porHora: null, composicao: [],
  }) as LinhaCusto;

const LINHAS = [
  linha("Ana", "c1", "Sede · Lisboa", "f1", "Filial Lisboa", 2000),
  linha("Bruno", "c2", "Armazém · Sacavém", "f1", "Filial Lisboa", 1500),
  linha("Carla", "c3", "Porto", "f2", "Filial Norte", null),
];
const extra = { fechado: false, pendentes: 0, semValoresGravados: false };

describe("respostaDoCusto (o motor dos Custos, filtrado)", () => {
  it("total da organização, com quem fica sem valor (nunca zero)", () => {
    const r = respostaDoCusto(LINHAS, { mes: "2026-12" }, extra) as Record<string, unknown>;
    expect(r).toMatchObject({ mes: "2026-12", custo_total: 3500, pessoas: 3, sem_retribuicao: 1 });
  });

  it("por filial, com os centros (o mesmo filtro Local dos Custos)", () => {
    const r = respostaDoCusto(LINHAS, { mes: "2026-12", local: "lisboa" }, extra) as { locais: Record<string, unknown>[] };
    expect(r.locais[0]).toMatchObject({ tipo: "filial", nome: "Filial Lisboa", custo_total: 3500, pessoas: 2 });
    expect(r.locais[0].por_centro).toEqual([
      { centro: "Sede · Lisboa", custo_total: 2000, pessoas: 1 },
      { centro: "Armazém · Sacavém", custo_total: 1500, pessoas: 1 },
    ]);
  });

  it("um centro só com pessoas sem valor dá null, e um local desconhecido diz quais há", () => {
    const porto = respostaDoCusto(LINHAS, { mes: "2026-12", local: "Porto" }, extra) as { locais: Record<string, unknown>[] };
    expect(porto.locais[0]).toMatchObject({ nome: "Porto", custo_total: null, sem_retribuicao: 1 });
    const nada = respostaDoCusto(LINHAS, { mes: "2026-12", local: "Faro" }, extra) as Record<string, unknown>;
    expect(nada).toMatchObject({ encontrado: false });
  });

  it("por pessoa", () => {
    const r = respostaDoCusto(LINHAS, { mes: "2026-12", pessoa: "carla" }, extra) as { pessoas: Record<string, unknown>[] };
    expect(r.pessoas[0]).toMatchObject({ pessoa: "Carla", custo_total: null, sem_valor: "sem retribuição registada" });
  });
});

describe("useLeitoresSobPedido", () => {
  function Sonda({ aoTer, tempo }: { aoTer: (l: LeitoresSobPedido) => void; tempo?: number }) {
    const { leitores, elementos } = useLeitoresSobPedido(tempo);
    aoTer(leitores);
    return <div>{elementos}</div>;
  }

  it("monta o leitor da fila só quando é pedido e responde quando o hook acaba de ler", async () => {
    let leitores!: LeitoresSobPedido;
    const { rerender } = render(<Sonda aoTer={(l) => (leitores = l)} />);
    fila.valor = { ...fila.valor, aCarregar: true };
    let resposta: unknown;
    await act(async () => {
      void leitores.fila().then((r) => (resposta = r));
    });
    expect(resposta).toBeUndefined();
    fila.valor = { ...fila.valor, aCarregar: false, itens: [{ tipo: "hora_extra" }, { tipo: "hora_extra" }, { tipo: "desvio_a_validar" }] };
    await act(async () => rerender(<Sonda aoTer={(l) => (leitores = l)} />));
    await act(async () => undefined);
    expect(resposta).toMatchObject({ horas_extra_por_decidir: 2, desvios_por_validar: 1, justificacoes_por_decidir: 0 });
  });

  it("passado o tempo máximo responde com o que sabe, marcado incompleto", async () => {
    vi.useFakeTimers();
    try {
      let leitores!: LeitoresSobPedido;
      fila.valor = { ...fila.valor, aCarregar: true };
      render(<Sonda aoTer={(l) => (leitores = l)} tempo={1000} />);
      let resposta: unknown;
      await act(async () => {
        void leitores.fila().then((r) => (resposta = r));
      });
      await act(async () => {
        vi.advanceTimersByTime(1100);
      });
      expect(resposta).toMatchObject({ a_ler: true, incompleto: true });
    } finally {
      vi.useRealTimers();
    }
  });
});
