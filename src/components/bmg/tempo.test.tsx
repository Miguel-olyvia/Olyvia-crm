// BMG-Services (23/12): o tempo real das tarefas: contas, botões do técnico, folha «Terminei», Agenda e a sugestão do tempo habitual.
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LeituraMeuDia, MeuDia, TarefaTecnico, TempoTarefa } from "@/hooks/bmg/tiposAreaTecnico";
import type { BlocoAgendaF4, DetalheBloco } from "@/hooks/bmg/tiposF4";

const h = vi.hoisted(() => ({ limpeza: vi.fn(), manut: vi.fn(), estado: vi.fn(), detalhe: { dados: undefined as unknown, carregando: false } }));
vi.mock("@/hooks/bmg/useAreaTecnico", async (o) => ({
  ...(await o<typeof import("@/hooks/bmg/useAreaTecnico")>()),
  useLimpezaFeitaTecnico: () => ({ mutate: h.limpeza }), useManutencaoFeitaTecnico: () => ({ mutate: h.manut }),
  useEstadoOcorrenciaTecnico: () => ({ mutate: h.estado }), useNotaOcorrenciaTecnico: () => ({ mutate: vi.fn() }), useAnularTarefaTecnico: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/hooks/bmg/useOcorrencias", async (o) => ({ ...(await o<object>()), useOcorrencia: () => ({ detalhe: null }) }));
vi.mock("@/hooks/bmg/useEquipas", async (o) => ({ ...(await o<object>()), useDetalheBloco: () => h.detalhe }));
vi.mock("./tecnico/JuntarFotos", () => ({ JuntarFotos: () => null }));

import { aplicarMudanca } from "@/hooks/bmg/useAreaTecnico";
import { DetalheTarefa } from "./agenda/DetalheTarefa";
import { CartaoTarefa } from "./tecnico/CartaoTarefa";
import { FolhaConcluirOcorrencia, FolhaFeita } from "./tecnico/FolhasTarefa";
import { acoesDaTarefa, agruparTarefas, tarefaAgora } from "./tecnico/regrasAreaTecnico";
import { emPausa, minutosAgora, sugereHabitual, textoContado, textoEstadoTempo, textoPrevistoReal } from "./tempo";

const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const tempo = (o: Partial<TempoTarefa> = {}): TempoTarefa => ({ comecada_em: ha(25), segundos: 0, a_contar_desde: ha(25), por_confirmar: false, ...o });
const tar = (o: Partial<TarefaTecnico> = {}): TarefaTecnico => ({
  chave: "limpeza|1", tipo: "limpeza", ref_id: "1", edificio_id: "e", edificio_nome: "Ed. A", morada: null, espaco: null, titulo: "Escadas", detalhe: null, hora_inicio: null,
  hora_fim: null, atraso: false, estado: "por_fazer", registo_id: null, feita_em: null, pode_anular: false, fotos: [], contactos: [], ocorrencia: null, equipamento: null, duracao_min: 90, tempo: null, ...o,
});
const PERM = { limpeza_registar: true, manutencao_registar: true, ocorrencias_executar: true, concierge_registar: true };
const PORTA = { marcar: true, porque: "" } as const;
const PESSOA = { pessoa_id: "p", nome: "Ana Sá", primeiro_nome: null, cargo: null, empresa: null, organization_id: "o" };
beforeEach(() => { vi.clearAllMocks(); h.detalhe = { dados: undefined, carregando: false }; });

describe("contas", () => {
  it("soma o que já contou ao troço a correr; em pausa não mexe", () => {
    expect(minutosAgora(tempo({ segundos: 600 }))).toBe(35);
    expect(minutosAgora(tempo({ segundos: 600, a_contar_desde: null }))).toBe(10);
    // relógio do telemóvel atrasado: nunca desce
    expect(minutosAgora(tempo({ segundos: 600, a_contar_desde: ha(-5) }))).toBe(10);
    const p = emPausa(tempo());
    expect([p.a_contar_desde, Math.round(p.segundos / 60)]).toEqual([null, 25]);
  });
  it("textos", () => {
    expect(textoContado(tempo(), 90)).toBe("25 min de 1h30");
    expect(textoContado(tempo(), null)).toBe("25 min");
    expect(textoEstadoTempo(tempo({ a_contar_desde: "2026-12-23T10:05:00Z", comecada_em: "2026-12-23T10:05:00Z" }))).toBe("Em curso desde as 10:05");
    expect(textoEstadoTempo(tempo({ a_contar_desde: null }))).toBe("Em pausa");
    expect(textoEstadoTempo(tempo({ a_contar_desde: null, por_confirmar: true }))).toBe("Tempo por confirmar");
    expect(textoPrevistoReal({ previsto_min: 90, real_min: 130 })).toBe("Previsto 1h30 · real 2h10");
    expect(textoPrevistoReal({ previsto_min: 90, real_min: null, tempo_por_confirmar: true })).toBe("Previsto 1h30 · tempo por confirmar");
    expect(textoPrevistoReal({ previsto_min: 90, real_min: null })).toBeNull();
  });
  it("só sugere o habitual quando a diferença interessa", () => {
    expect([sugereHabitual(120, 90), sugereHabitual(95, 90), sugereHabitual(120, null), sugereHabitual(null, 90), sugereHabitual(250, 240)]).toEqual([true, false, true, false, false]);
  });
});

describe("botões do técnico", () => {
  const a = (o: Partial<TarefaTecnico>, hoje = true) => { const x = acoesDaTarefa(tar(o), PERM, PORTA, hoje); return [x.principal, x.segunda ?? null]; };
  it("limpeza: Comecei (ou Feita logo) → Terminei/Pausar → Retomar", () => {
    expect(a({})).toEqual(["comecar", "feita"]);
    expect(a({ estado: "em_curso", tempo: tempo() })).toEqual(["feita", "pausar"]);
    expect(a({ estado: "em_curso", tempo: tempo({ a_contar_desde: null }) })).toEqual(["retomar", "feita"]);
  });
  it("noutro dia, ou com um servidor sem o tempo, fica só «Feita» como antes", () => {
    expect(a({}, false)).toEqual(["feita", null]);
    expect(a({ tempo: undefined })).toEqual(["feita", null]);
  });
  it("ocorrência: Iniciar fica igual; em curso conclui-se ou põe-se em pausa", () => {
    const oc = (estado: "aberta" | "em_curso") => ({ numero: "OC-1", estado, prioridade: null, tipo: null, sla_limite: null, descricao: null });
    expect(a({ tipo: "ocorrencia", ocorrencia: oc("aberta") })).toEqual(["iniciar", null]);
    expect(a({ tipo: "ocorrencia", estado: "em_curso", ocorrencia: oc("em_curso"), tempo: tempo() })).toEqual(["concluir", "pausar"]);
  });
  it("o cartão mostra o tempo a contar e os dois botões", () => {
    const acao = vi.fn(), t = tar({ estado: "em_curso", tempo: tempo() });
    render(<CartaoTarefa t={t} acoes={acoesDaTarefa(t, PERM, PORTA, true)} aoAcao={acao} />);
    expect(screen.getByTestId("tempo-da-tarefa").textContent).toContain("25 min de 1h30");
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    expect(acao).toHaveBeenLastCalledWith("pausar", t);
    fireEvent.click(screen.getByRole("button", { name: "Terminei" }));
    expect(acao).toHaveBeenLastCalledWith("feita", t);
  });
  it("começar uma põe a outra em pausa; a barra «Agora» segue a que está a contar", () => {
    const l = { dia: "d", hoje: "d", pessoa: PESSOA, semana: [], permissoes: PERM, tarefas: [tar({ estado: "em_curso", tempo: tempo() }), tar({ chave: "b", ref_id: "2" })] } as MeuDia as LeituraMeuDia;
    const r = aplicarMudanca(l, "b", { soEsta: true, estado: "em_curso", tempo: tempo() }) as MeuDia;
    expect(r.tarefas.map((t) => !!t.tempo?.a_contar_desde)).toEqual([false, true]);
    expect(r.tarefas[0]!.tempo!.segundos).toBeGreaterThanOrEqual(1500);
    expect(tarefaAgora(agruparTarefas([tar({ chave: "atrasada", atraso: true }), ...r.tarefas]))?.t.chave).toBe("b");
  });
});

describe("folha «Terminei»", () => {
  const abrir = (t: TarefaTecnico) => render(<FolhaFeita t={t} dia="2026-12-23" pessoa={PESSOA} aoFechar={() => undefined} />);
  const minutos = () => screen.getByLabelText("Quanto demorou: minutos");
  const gravar = () => fireEvent.click(screen.getByRole("button", { name: /Marcar como feita/ }));
  it("abre com o tempo contado e só envia se a pessoa o corrigir", () => {
    abrir(tar({ tempo: tempo() }));
    expect(minutos()).toHaveValue("25");
    gravar();
    expect(h.limpeza.mock.calls[0]![0].tempoMin).toBeNull();
    fireEvent.change(minutos(), { target: { value: "40" } });
    gravar();
    expect(h.limpeza.mock.calls[1]![0].tempoMin).toBe(40);
  });
  it("sem ter começado não pergunta o tempo", () => {
    abrir(tar());
    expect(screen.queryByLabelText("Quanto demorou: minutos")).toBeNull();
    gravar();
    expect(h.limpeza).toHaveBeenCalledTimes(1);
  });
  it("esquecida mais de 12 h: vem vazio e pode seguir por confirmar", () => {
    abrir(tar({ tempo: tempo({ a_contar_desde: null, por_confirmar: true }) }));
    expect(minutos()).toHaveValue("");
    expect(screen.getByText(/mais de 12 horas/)).toBeTruthy();
    gravar();
    expect(h.limpeza.mock.calls[0]![0].tempoMin).toBeNull();
  });
  it("0 minutos não grava", () => {
    abrir(tar({ tempo: tempo() }));
    fireEvent.change(minutos(), { target: { value: "0" } });
    gravar();
    expect(h.limpeza).not.toHaveBeenCalled();
  });
  it("ocorrência: concluir leva o tempo corrigido", () => {
    render(<FolhaConcluirOcorrencia t={tar({ tipo: "ocorrencia", tempo: tempo() })} aoFechar={() => undefined} />);
    fireEvent.change(minutos(), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: /Concluir a ocorrência/ }));
    expect(h.estado).toHaveBeenCalledWith(expect.objectContaining({ estado: "resolvida", tempoMin: 50 }));
  });
});

describe("Agenda: painel da tarefa", () => {
  const b = { dia: "2026-12-23", pessoa_id: "p", tipo: "limpeza", ref_id: "1", edificio_id: "e", edificio_nome: "Ed. A", titulo: "Escadas", detalhe: null, atraso: false, ordem: "07" } as BlocoAgendaF4;
  it("mostra quem está a fazer e sugere o tempo habitual, sem gravar", () => {
    h.detalhe = { dados: { edificio: "Ed. A", morada: null, tempo: { ...tempo(), pessoa: "Ana Sá" }, habitual_min: 120, habitual_n: 4 } satisfies DetalheBloco, carregando: false };
    const usar = vi.fn();
    render(<DetalheTarefa b={b} previsto={90} aoUsar={usar} />);
    expect(screen.getByTestId("agenda-tempo").textContent).toContain("Ana Sá");
    fireEvent.click(screen.getByRole("button", { name: "Usar 2h" }));
    expect(usar).toHaveBeenCalledWith(120);
  });
  it("sem tempo nem sugestão não aparece", () => {
    h.detalhe = { dados: { edificio: "Ed. A", morada: null, tempo: null, habitual_min: 90, habitual_n: 3 }, carregando: false };
    render(<DetalheTarefa b={b} previsto={90} />);
    expect(screen.queryByTestId("agenda-tempo")).toBeNull();
  });
});
