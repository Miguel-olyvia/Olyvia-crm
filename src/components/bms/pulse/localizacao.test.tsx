// BMLar Beta: a localização do Pulse (critério de aceitação «depois do check-out, a app deixa de ler a localização até ao próximo
// serviço»). O hook useLocalizacao só vigia enquanto está ativo e faz clearWatch ao desligar e ao desmontar; e o Pulse só o liga depois
// de o técnico tocar em «Fazer check-in» numa tarefa atribuída, nunca ao abrir o ecrã.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { Tarefa } from "@/lib/bms/tiposOperacao";

const estado = vi.hoisted(() => ({ tarefas: [] as unknown[], rpc: vi.fn(), porId: null as unknown, passos: undefined as unknown, filtrosPorId: [] as [string, unknown][] }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => ({ upload: vi.fn(), createSignedUrls: vi.fn() }) } } }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
// o 3D tem os seus testes: aqui só interessa que aparece
vi.mock("../mundo/Edificio3D", () => ({ Sitio3D: ({ ativoId }: { ativoId: string | null }) => <div data-testid="sitio3d">{ativoId}</div> }));
vi.mock("@/hooks/bms/useBms", () => ({
  useOrgAtivaBms: () => "clean",
  useEscopoBms: () => ({ org: "clean", ehMae: false, pronto: true }),
  mensagemErro: (e: { message?: string }) => e?.message ?? "Erro",
}));
vi.mock("@/hooks/bms/useOperacao", async (orig) => {
  const real = await orig<typeof import("@/hooks/bms/useOperacao")>();
  return {
    ...real,
    useTarefas: (f: { estados?: readonly string[]; de?: string; ate?: string }) => ({
      data: (estado.tarefas as Tarefa[])
        .filter((t) => !f.estados || f.estados.includes(t.estado))
        .filter((t) => !f.de || new Date(t.inicio_previsto).getTime() >= new Date(f.de).getTime())
        .filter((t) => !f.ate || new Date(t.inicio_previsto).getTime() < new Date(f.ate).getTime()),
      isLoading: false,
      error: null,
    }),
    useTecnicosBeta: () => ({ data: [{ pessoa_id: "p1", nome: "Ana Silva", empresa_id: "clean", empresa_nome: "BMClean", cargo: null, oficios: [], zona: null, telefone: null, subcontratado: false, custo_hora: null, sou_eu: true }], isLoading: false, error: null }),
    useEnderecosAssinados: () => ({ data: {}, isLoading: false }),
    useEscreverBms: (fazer: (v: unknown, org: string) => Promise<unknown>) => ({
      mutate: (v: unknown, o?: { onSuccess?: (r: unknown) => void }) => { void fazer(v, "clean").then((r) => o?.onSuccess?.(r)); },
      isPending: false,
      error: null,
    }),
    dbBms: {
      from: (tabela: string) => {
        const edificio = { id: "e1", nome: "Sede", morada: "Rua Augusta 1", latitude: 38.7075, longitude: -9.1364 };
        const q = {
          select: () => q,
          is: () => q,
          eq: (c: string, v: unknown) => { if (tabela === "bmg_beta_tarefas") estado.filtrosPorId.push([c, v]); return q; },
          in: () => Promise.resolve({ data: [], error: null }),
          maybeSingle: () => Promise.resolve({ data: tabela === "bmg_beta_tarefas" ? estado.porId : edificio, error: null }),
        };
        return q;
      },
      // O nome do cliente vem por RPC (uma subempresa não lê a ficha dos clientes); as outras RPC são as que o teste observa.
      rpc: (nome: string, args: unknown) =>
        nome === "bmg_beta_clientes_nomes" ? Promise.resolve({ data: [{ id: "c1", nome: "Cliente Exemplo" }], error: null })
        // sem `passos`, é uma base onde o SQL deles ainda não correu
        : nome === "bmg_beta_tarefa_passos" ? Promise.resolve(estado.passos ? { data: estado.passos, error: null } : { data: null, error: { code: "PGRST202", message: "Could not find the function" } })
        : estado.rpc(nome, args),
    },
  };
});

import { useLocalizacao } from "@/hooks/bms/usePulseBms";
import { Pulse } from "./Pulse";

let watch: ReturnType<typeof vi.fn>;
let clear: ReturnType<typeof vi.fn>;
let sucesso: ((p: unknown) => void) | null;

beforeEach(() => {
  sucesso = null;
  watch = vi.fn((ok: (p: unknown) => void) => { sucesso = ok; return 7; });
  clear = vi.fn();
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { watchPosition: watch, clearWatch: clear, getCurrentPosition: vi.fn() } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); estado.passos = undefined; });

const posicao = (lat: number, lng: number) => ({ coords: { latitude: lat, longitude: lng, accuracy: 8 }, timestamp: Date.now() });

describe("useLocalizacao", () => {
  it("não pede nada enquanto não está ativa", () => {
    const { result } = renderHook(() => useLocalizacao(false));
    expect(watch).not.toHaveBeenCalled();
    expect(result.current.estado).toBe("desligada");
  });

  it("vigia com GPS e pára (clearWatch) ao desligar, sem guardar a posição", () => {
    const { result, rerender } = renderHook(({ a }) => useLocalizacao(a), { initialProps: { a: true } });
    expect(watch).toHaveBeenCalledTimes(1);
    expect(watch.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: true });
    act(() => sucesso?.(posicao(38.7, -9.1)));
    expect(result.current).toMatchObject({ estado: "ok", posicao: { lat: 38.7, lng: -9.1 } });
    rerender({ a: false });
    expect(clear).toHaveBeenCalledWith(7);
    expect(result.current).toMatchObject({ estado: "desligada", posicao: null, erro: null });
  });

  it("pára ao desmontar", () => {
    const { unmount } = renderHook(() => useLocalizacao(true));
    unmount();
    expect(clear).toHaveBeenCalledWith(7);
  });

  it("permissão negada: erro próprio e deixa de vigiar", () => {
    let falha: ((e: unknown) => void) | null = null;
    watch.mockImplementation((_ok: unknown, f: (e: unknown) => void) => { falha = f; return 9; });
    const { result } = renderHook(() => useLocalizacao(true));
    act(() => falha?.({ code: 1 }));
    expect(result.current).toMatchObject({ estado: "erro", erro: "negada", posicao: null });
    expect(clear).toHaveBeenCalledWith(9);
  });

  it("guarda o instante da posição; um erro depois mantém a posição com a idade dela (o ecrã trata-a como desatualizada)", () => {
    let falha: ((e: unknown) => void) | null = null;
    watch.mockImplementation((ok: (p: unknown) => void, f: (e: unknown) => void) => { sucesso = ok; falha = f; return 7; });
    const { result } = renderHook(() => useLocalizacao(true));
    act(() => sucesso?.({ coords: { latitude: 38.7, longitude: -9.1, accuracy: 8 }, timestamp: 1_000 }));
    expect(result.current.posicao?.em).toBe(1_000);
    act(() => falha?.({ code: 3 }));
    expect(result.current).toMatchObject({ erro: "tempo", posicao: { em: 1_000 } });
  });

  it("sem geolocalização no browser: erro sem_suporte", () => {
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
    const { result } = renderHook(() => useLocalizacao(true));
    expect(result.current).toMatchObject({ estado: "erro", erro: "sem_suporte" });
  });
});

function tarefaHoje(p: Partial<Tarefa>): Tarefa {
  const inicio = new Date(); inicio.setHours(Math.min(inicio.getHours() + 1, 23), 0, 0, 0);
  return {
    id: "t1", organization_id: "mae", cliente_id: "c1", edificio_id: "e1", ativo_id: null, origem: "rotina", rotina_id: null, pedido_id: null,
    servico: "limpeza" as Tarefa["servico"], titulo: "Limpar a receção", descricao: "Aspirar e lavar o chão.", especialidade: null,
    empresa_responsavel_id: "clean", inicio_previsto: inicio.toISOString(), duracao_min: 60, estado: "atribuida", tecnico_pessoa_id: "p1",
    tecnico_nome: "Ana", atribuida_em: null, checkin_em: null, checkin_distancia_m: null,
    checkout_em: null, notas_fecho: null, fotos_fecho: [], motivo_cancelamento: null, created_at: inicio.toISOString(), ...p,
  };
}

function desenhar(rota = "/bmg/pulse") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[rota]}>
        <Pulse pessoaId="p1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Pulse: a localização só entre o toque e o check-in", () => {
  it("abrir o ecrã e a tarefa não pede a localização; só o botão verde a liga; longe, o toque cai e é preciso outro", async () => {
    estado.tarefas = [tarefaHoje({})];
    desenhar();
    expect(await screen.findByText("Limpar a receção")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Limpar a receção"));
    expect(await screen.findByText("Aspirar e lavar o chão.")).toBeInTheDocument();
    expect(watch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Fazer check-in/ }));
    expect(watch).toHaveBeenCalledTimes(1);
    // longe (~600 m): o check-in fica desativado
    act(() => sucesso?.(posicao(38.7129, -9.1364)));
    expect((await screen.findAllByText(/Está a \d+ m do edifício/)).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Fazer check-in/ })).toBeDisabled();
    // perto (~28 m): o check-in fica ativo, mas não se faz sozinho (o toque de longe já não conta)
    act(() => sucesso?.(posicao(38.70775, -9.1364)));
    expect(screen.getByRole("button", { name: /Fazer check-in/ })).toBeEnabled();
    expect(estado.rpc).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Voltar às tarefas/ }));
    expect(clear).toHaveBeenCalledWith(7);
  });

  it("um só toque: pede a localização e, já perto, faz o check-in e desliga-a", async () => {
    estado.tarefas = [tarefaHoje({})];
    estado.rpc.mockResolvedValue({ data: 28, error: null });
    desenhar("/bmg/pulse?tarefa=t1");
    fireEvent.click(await screen.findByRole("button", { name: /Fazer check-in/ }));
    expect(estado.rpc).not.toHaveBeenCalled();
    act(() => sucesso?.(posicao(38.70775, -9.1364)));
    await screen.findByText(/Check-in feito/);
    expect(estado.rpc).toHaveBeenCalledTimes(1);
    expect(estado.rpc).toHaveBeenCalledWith("bmg_beta_tarefa_checkin", { p_tarefa: "t1", p_lat: 38.70775, p_lng: -9.1364 });
    expect(clear).toHaveBeenCalledWith(7);
  });

  it("posição velha (mais de 60 s): o check-in desativa e explica", async () => {
    estado.tarefas = [tarefaHoje({})];
    desenhar("/bmg/pulse?tarefa=t1");
    fireEvent.click(await screen.findByRole("button", { name: /Fazer check-in/ }));
    act(() => sucesso?.({ coords: { latitude: 38.70775, longitude: -9.1364, accuracy: 8 }, timestamp: Date.now() - 120_000 }));
    expect((await screen.findAllByText(/A localização está desatualizada/)).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Fazer check-in/ })).toBeDisabled();
  });

  it("no Overview (emMoldura) é só de leitura: sem localização nem check-in", async () => {
    estado.tarefas = [tarefaHoje({})];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/bmg/overview?tec=p1&tarefa=t1"]}>
          <Pulse pessoaId="p1" emMoldura />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Aqui só se vê/)).toBeInTheDocument();
    expect(await screen.findByText(/À espera do check-in do técnico/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Fazer check-in/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Fazer check-in/ })).toBeNull();
    expect(watch).not.toHaveBeenCalled();
  });

  it("atribuída de um dia anterior aparece em «Hoje» como atrasada", async () => {
    const ontem = new Date(Date.now() - 2 * 86_400_000).toISOString();
    estado.tarefas = [tarefaHoje({ inicio_previsto: ontem })];
    desenhar();
    expect(await screen.findByText("Limpar a receção")).toBeInTheDocument();
    expect(screen.getByText(/Atrasada desde/)).toBeInTheDocument();
  });

  it("?tarefa= fora das listas (concluída de outro dia): lê-a pelo id, no âmbito da subempresa, e mostra o resumo", async () => {
    estado.tarefas = [];
    estado.filtrosPorId = [];
    estado.porId = tarefaHoje({
      id: "velha", inicio_previsto: "2026-12-01T09:00:00Z", estado: "concluida",
      checkin_em: "2026-12-01T09:05:00Z", checkout_em: "2026-12-01T10:00:00Z", notas_fecho: "Tudo limpo.",
    });
    desenhar("/bmg/pulse?tarefa=velha");
    expect(await screen.findByText("Tudo limpo.")).toBeInTheDocument();
    expect(screen.queryByText(/já não está na sua agenda/)).toBeNull();
    expect(estado.filtrosPorId).toEqual(expect.arrayContaining([["id", "velha"], ["empresa_responsavel_id", "clean"], ["tecnico_pessoa_id", "p1"]]));
  });

  it("em curso: nunca lê a localização e o check-out diz o que falta", async () => {
    estado.tarefas = [tarefaHoje({ estado: "em_curso", checkin_em: new Date().toISOString() })];
    desenhar("/bmg/pulse?tarefa=t1");
    fireEvent.click(await screen.findByRole("button", { name: "Terminei" }));
    expect(screen.queryByText("Junte pelo menos uma foto.")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Fechar o serviço" }));
    expect(await screen.findByText("Junte pelo menos uma foto.")).toBeInTheDocument();
    expect(screen.getAllByText(/Escreva as notas do que fez/).length).toBeGreaterThan(0);
    expect(estado.rpc).not.toHaveBeenCalled();
    expect(watch).not.toHaveBeenCalled();
  });
});

describe("Pulse: os passos da tarefa", () => {
  const passos = [{ id: "a", texto: "Desligar o quadro", aviso: "Risco elétrico" }, { id: "b", texto: "Limpar o filtro" }];
  it("antes do check-in só se leem, com a descrição da tarefa à vista", async () => {
    estado.tarefas = [tarefaHoje()]; estado.passos = { passos, feitos: {} };
    desenhar("/bmg/pulse?tarefa=t1");
    expect(await screen.findByText("Desligar o quadro")).toBeInTheDocument();
    expect(screen.getByText("Risco elétrico")).toBeInTheDocument();
    expect(screen.getByText("Aspirar e lavar o chão.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
  it("em curso marca-se cada um, e o fecho diz quantos faltam sem o impedir", async () => {
    estado.tarefas = [tarefaHoje({ estado: "em_curso", checkin_em: new Date().toISOString() })]; estado.passos = { passos, feitos: {} };
    estado.rpc.mockResolvedValue({ data: { b: { em: new Date().toISOString() } }, error: null });
    desenhar("/bmg/pulse?tarefa=t1");
    fireEvent.click(await screen.findByRole("checkbox", { name: /Limpar o filtro/ }));
    expect(await screen.findByRole("checkbox", { name: /Limpar o filtro/, checked: true })).toBeInTheDocument();
    expect(estado.rpc).toHaveBeenCalledWith("bmg_beta_tarefa_passo", { p_tarefa: "t1", p_passo: "b", p_feito: true });
    expect(await screen.findByText("1 de 2 feitos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Terminei" }));
    expect(await screen.findByText(/Falta marcar 1 passo/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fechar o serviço" })).toBeEnabled();
  });
});

describe("Pulse: receber uma ordem", () => {
  it("uma ordem por ver aparece como nova; ao abrir fica vista e o 3D vai ao equipamento", async () => {
    estado.tarefas = [tarefaHoje({ origem: "ordem", titulo: "Reparar: Chiller", ativo_id: "a1", recebida_em: null })];
    estado.rpc.mockResolvedValue({ data: "2026-12-22T10:00:00Z", error: null });
    desenhar();
    expect(await screen.findByText("Ordem nova")).toBeInTheDocument();
    expect(estado.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Reparar: Chiller"));
    expect(await screen.findByTestId("sitio3d")).toHaveTextContent("a1");
    expect(estado.rpc.mock.calls.filter((c) => c[0] === "bmg_beta_tarefa_recebida")).toEqual([["bmg_beta_tarefa_recebida", { p_tarefa: "t1" }]]);
  });
  it("uma rotina não é ordem nova, e numa base antiga nada se marca", async () => {
    estado.tarefas = [tarefaHoje({ recebida_em: null }), tarefaHoje({ id: "t2", origem: "ordem", titulo: "Sem coluna" })];
    desenhar("/bmg/pulse");
    await screen.findByText("Sem coluna");
    expect(screen.queryByText("Ordem nova")).toBeNull();
    fireEvent.click(screen.getByText("Sem coluna"));
    await screen.findByTestId("sitio3d");
    expect(estado.rpc).not.toHaveBeenCalled();
  });
});
