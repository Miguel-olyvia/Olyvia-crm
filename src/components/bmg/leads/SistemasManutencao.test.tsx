// BMG-Services (F2f, 16/12): os sistemas da manutenção na ficha de levantamento — 3 estados (Sim / Não / A verificar, gravado
// como "verificar"), a sugestão («Provável · …») que só grava quando o comercial carrega, «Aplicar sugestões como "A verificar"»,
// e «+ Outro sistema» (acrescentar, gravação automática do nome e das colunas por id, apagar com confirmação).
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GravacaoProvider } from "./autoGravar";
import { QuestProvider } from "./contextoQuest";
import { SistemasManutencao, EXPLICACAO_SISTEMAS } from "./SistemasManutencao";
import type { CelulaLead, LinhaLead, PerguntaLead, QuestLead, QuestionarioLead, SeccaoLead } from "@/hooks/bmg/tiposQuest";
import type { SugestoesSistemas } from "@/hooks/bmg/tiposSistemas";

type Fn = Mock<(...a: unknown[]) => unknown>;
const rpc = vi.hoisted(() => ({ fn: null as unknown as Fn, toast: null as unknown as Fn, sug: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/rpcBmg", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: (...a: unknown[]) => rpc.fn(...a) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => rpc.toast(...a), useToast: () => ({ toasts: [] }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("./contextoFicha", () => ({ useFicha: () => ({ servicos: ["S2"] }) }));

const P = (x: Partial<PerguntaLead> & Pick<PerguntaLead, "id" | "chave" | "rotulo" | "tipo">): PerguntaLead => ({
  rotulo_item: null, ajuda: null, papel_gate: null, papel_texto: null, exige_positivo: false, unidade: null, minimo: null, maximo: null, decimais: null,
  opcoes: null, so_custos: false, variavel: null, variavel_calculo: false, visivel_se: null, ordem: 1, ...x,
});
const cel = (valor: CelulaLead["valor"]): CelulaLead => ({ valor, oculta: false, visivel: true, ok: valor != null });
const L = (x: Partial<LinhaLead> & { existe?: CelulaLead["valor"] }): LinhaLead => ({
  id: null, chave: null, rotulo: null, grupo: null, meta: {}, ordem: 1, respostas: { sist_existe: cel(x.existe ?? null), sist_unidades: cel(null) }, ...x,
});

function seccao(linhas: LinhaLead[], x: Partial<SeccaoLead> = {}): SeccaoLead {
  return {
    id: "s-man", chave: "manutencao", titulo: "Manutenção · 6 áreas", ajuda: null, ordem: 1, modo: "linhas", separador: null, rotulo_item: null,
    visivel_se: { servico: "S2" }, visivel: true, aceita_outros: true, por_verificar: [],
    perguntas: [
      P({ id: "q-existe", chave: "sist_existe", rotulo: "Existe", tipo: "sim_nao", papel_gate: "ficha", variavel: "sistemas.existe", variavel_calculo: true }),
      P({ id: "q-unid", chave: "sist_unidades", rotulo: "Unidades", tipo: "numero", variavel: "sistemas.unidades", variavel_calculo: true, visivel_se: { pergunta: "sist_existe", op: "igual", valor: true } }),
    ],
    linhas, ...x,
  };
}

const linhasBase = () => [
  L({ chave: "elevadores", rotulo: "Elevadores", grupo: "Acessos" }),
  L({ chave: "portoes", rotulo: "Portões", grupo: "Acessos", existe: true, ordem: 2 }),
  L({ chave: "esgoto", rotulo: "Bombas de esgoto", grupo: "Águas", existe: false, ordem: 3 }),
  L({ chave: "gas", rotulo: "Rede de gás", grupo: "Águas", existe: "verificar", ordem: 4 }),
  L({ chave: "hidro", rotulo: "Grupos hidropressores", grupo: "Águas", ordem: 5 }),
];

function quest(s: SeccaoLead, pode = true): { q: QuestLead; qn: QuestionarioLead } {
  const qn: QuestionarioLead = { chave: "levantamento", titulo: "Ficha de levantamento", papel: "", papel_gate: "ficha", separador: "levantamento", estado: "por", pode_responder: pode, seccoes: [s] };
  return {
    qn,
    q: {
      lead_id: "l1", versao: null, versao_em_vigor: null, desatualizada: false, servicos: ["S1", "S2"],
      estados: { icp: "por", sql: "por", diagnostico: "por", ficha: { itens: [], pct: 50, em_falta: [] } },
      questionarios: [qn], permissoes: { pode_editar: pode, ve_custos: true, fechada: false, proposta_apresentada: false },
    },
  };
}

const sugestoes = (): SugestoesSistemas => ({
  seccao_id: "s-man", visivel: true, versao_regras: { id: "v1", versao: 1 },
  sugestoes: [
    { linha: "elevadores", rotulo: "Elevadores", grupo: "Acessos", motivos: ["Pisos > 4"], origem: "fabrica", resposta: null, pendente: true },
    { linha: "hidro", rotulo: "Grupos hidropressores", grupo: "Águas", motivos: ["Pisos > 4"], origem: "fabrica", resposta: null, pendente: true },
    { linha: "gas", rotulo: "Rede de gás", grupo: "Águas", motivos: ["Modelo: residencial"], origem: "fabrica", resposta: "verificar", pendente: true },
  ],
});

function desenhar(s: SeccaoLead, pode = true) {
  const { q, qn } = quest(s, pode);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GravacaoProvider>
        <QuestProvider id="l1" q={q} carregando={false} erro={null}>
          <div className="bmg-mod"><SistemasManutencao qn={qn} s={qn.seccoes[0]!} /></div>
        </QuestProvider>
      </GravacaoProvider>
    </QueryClientProvider>,
  );
}
const chamadas = (nome: string) => rpc.fn.mock.calls.filter((c) => c[0] === nome);

beforeEach(() => {
  rpc.sug = sugestoes();
  rpc.fn = vi.fn<(...a: unknown[]) => unknown>().mockImplementation(async (nome: unknown) => {
    if (nome === "bmg_quest_sistemas_sugestoes") return rpc.sug;
    if (nome === "bmg_quest_sistema_adicionar") return { id: "o-novo", ordem: 1, rotulo: "Painéis solares", grupo: "Outros sistemas", meta: {} };
    return null;
  });
  rpc.toast = vi.fn<(...a: unknown[]) => unknown>();
});
afterEach(cleanup);

describe("Sistemas da manutenção na ficha", () => {
  it("mostra a explicação e o contador vindo das respostas (sim · não · a verificar)", () => {
    desenhar(seccao(linhasBase()));
    expect(screen.getByText(EXPLICACAO_SISTEMAS)).toBeTruthy();
    const c = screen.getByTestId("bmg-sis-contador").textContent ?? "";
    expect(c).toMatch(/1\s*sim/);
    expect(c).toMatch(/1\s*não/);
    expect(c).toMatch(/1\s*a verificar/);
    expect(c).toMatch(/2\s*por responder/);
  });

  it("3 estados: «A verificar» grava \"verificar\", em âmbar e sem abrir os detalhes; Sim abre as colunas", async () => {
    desenhar(seccao(linhasBase()));
    const grupo = screen.getByRole("group", { name: "Elevadores: existe" });
    expect(within(grupo).getAllByRole("button").map((b) => b.textContent)).toEqual(["Sim", "Não", "A verificar"]);
    fireEvent.click(within(grupo).getByRole("button", { name: "A verificar" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_responder", { p_id: "l1", p_pergunta: "q-existe", p_valor: "verificar", p_linha: "elevadores" }));
    const item = document.querySelector<HTMLElement>('[data-sistema="elevadores"]')!;
    expect(item.className).toMatch(/verificar/);
    expect(within(item).getByText("A verificar na visita")).toBeTruthy();
    expect(within(item).queryByRole("button", { name: /Mais: Elevadores: unidades/ })).toBeNull();
    // «Sim» abre a coluna das unidades (condição da mesma linha)
    fireEvent.click(within(screen.getByRole("group", { name: "Elevadores: existe" })).getByRole("button", { name: "Sim" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_responder", { p_id: "l1", p_pergunta: "q-existe", p_valor: true, p_linha: "elevadores" }));
    expect(await within(item).findByRole("button", { name: "Mais: Elevadores: unidades" })).toBeTruthy();
    // a resposta «a verificar» vinda do servidor aparece premida
    const gas = screen.getByRole("group", { name: "Rede de gás: existe" });
    expect(within(gas).getByRole("button", { name: "A verificar" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("sugestão: selo «Provável · motivo» nos por responder; só grava ao carregar numa ação rápida", async () => {
    desenhar(seccao(linhasBase()));
    const elev = document.querySelector<HTMLElement>('[data-sistema="elevadores"]')!;
    expect(await within(elev).findByText(/Provável · Pisos > 4/)).toBeTruthy();
    expect(chamadas("bmg_quest_responder")).toHaveLength(0);
    // um sistema já respondido não tem selo
    expect(within(document.querySelector<HTMLElement>('[data-sistema="portoes"]')!).queryByText(/Provável/)).toBeNull();
    fireEvent.click(within(within(elev).getByRole("group", { name: "Sugestão para Elevadores" })).getByRole("button", { name: "Confirmar Sim" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_responder", { p_id: "l1", p_pergunta: "q-existe", p_valor: true, p_linha: "elevadores" }));
    expect(chamadas("bmg_quest_responder")).toHaveLength(1);
  });

  it("«Aplicar sugestões como \"A verificar\"» marca só os sugeridos ainda por responder", async () => {
    desenhar(seccao(linhasBase()));
    fireEvent.click(await screen.findByRole("button", { name: /Aplicar sugestões como "A verificar"/ }));
    await waitFor(() => expect(chamadas("bmg_quest_responder")).toHaveLength(2));
    expect(chamadas("bmg_quest_responder").map((c) => c[1])).toEqual([
      { p_id: "l1", p_pergunta: "q-existe", p_valor: "verificar", p_linha: "elevadores" },
      { p_id: "l1", p_pergunta: "q-existe", p_valor: "verificar", p_linha: "hidro" },
    ]);
  });

  it("«+ Outro sistema»: acrescenta com nome, tipo e espaço; o outro sistema grava sozinho por id e apaga com confirmação", async () => {
    const outro = L({ id: "o1", rotulo: "Painéis solares", grupo: "Outros sistemas", outro: true, meta: { equipamento_tipo: "quadro_eletrico", espaco_tipo: "cobertura" }, ordem: 1001, existe: true });
    desenhar(seccao([...linhasBase(), outro]));
    const outros = screen.getByRole("region", { name: "Manutenção · 6 áreas · Outros" });
    expect(within(outros).getByText("Painéis solares")).toBeTruthy();
    // gravação automática das colunas (p_linha = id) e do nome (bmg_quest_sistema_editar)
    fireEvent.click(within(outros).getByRole("button", { name: "Mais: Painéis solares: unidades" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_responder", { p_id: "l1", p_pergunta: "q-unid", p_valor: 0, p_linha: "o1" }));
    const nome = within(outros).getByRole("textbox", { name: "Painéis solares: nome" });
    fireEvent.change(nome, { target: { value: "Painéis fotovoltaicos" } });
    fireEvent.blur(nome);
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_sistema_editar", { p_id: "l1", p_linha: "o1", p_dados: { rotulo: "Painéis fotovoltaicos" } }));
    // apagar pede confirmação
    fireEvent.click(within(outros).getByRole("button", { name: "Apagar o sistema «Painéis solares»" }));
    expect(chamadas("bmg_quest_linha_remover")).toHaveLength(0);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Apagar sistema" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_linha_remover", { p_id: "l1", p_linha: "o1" }));
    // acrescentar um novo
    fireEvent.click(within(outros).getByRole("button", { name: "Outro sistema" }));
    const form = screen.getByTestId("bmg-sis-novo");
    fireEvent.change(within(form).getByLabelText("Nome do sistema"), { target: { value: "ETAR" } });
    fireEvent.change(within(form).getByLabelText("Tipo de equipamento"), { target: { value: "bomba_agua" } });
    fireEvent.change(within(form).getByLabelText("Espaço (opcional)"), { target: { value: "cave" } });
    fireEvent.click(within(within(form).getByRole("group", { name: "Outro sistema: existe" })).getByRole("button", { name: "A verificar" }));
    fireEvent.click(within(form).getByRole("button", { name: "Acrescentar" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_sistema_adicionar", {
      p_id: "l1", p_dados: { rotulo: "ETAR", equipamento_tipo: "bomba_agua", espaco_tipo: "cave", existe: "verificar" },
    }));
    await waitFor(() => expect(screen.queryByTestId("bmg-sis-novo")).toBeNull());
  });

  it("quem só vê: sem 3 botões, sem sugestões nem «Outro sistema»; «a verificar» lê-se como texto", async () => {
    desenhar(seccao(linhasBase()), false);
    expect(screen.queryByRole("group", { name: "Elevadores: existe" })).toBeNull();
    expect(screen.getByLabelText("Rede de gás: existe: A verificar")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Outro sistema|Aplicar sugestões|Confirmar Sim/ })).toBeNull();
  });
});
