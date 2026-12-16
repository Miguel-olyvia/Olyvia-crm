// BMG-Services (F2b, 16/12): o editor das perguntas da lead (Parâmetros › Perguntas da lead), ligado às RPC bmg_quest_*:
// acrescentar e reordenar (setas de teclado), editar com gravação automática (só o que mudou), pergunta protegida (variável do
// orçamento) não se apaga nem muda de tipo, só a Direção valida (com a lista do que falta), quem não edita só vê, e a
// pré-visualização reage às condições ao vivo.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { EditorPerguntas } from "./EditorPerguntas";
import type { PerguntaQuest, QuestLido, SeccaoQuest } from "@/hooks/bmg/tiposQuest";

type Fn = Mock<(...a: unknown[]) => unknown>;
const rpc = vi.hoisted(() => ({ fn: null as unknown as Fn, toast: null as unknown as Fn, dados: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/rpcBmg", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: (...a: unknown[]) => rpc.fn(...a) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => rpc.toast(...a), useToast: () => ({ toasts: [] }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));

const P = (x: Partial<PerguntaQuest> & Pick<PerguntaQuest, "id" | "chave" | "rotulo" | "tipo">): PerguntaQuest => ({
  rotulo_item: null, ajuda: null, papel_gate: null, papel_texto: null, exige_positivo: false, unidade: null, minimo: null, maximo: null, decimais: null,
  opcoes: null, so_custos: false, variavel: null, variavel_calculo: false, visivel_se: null, ordem: 1, ...x,
});
const S = (x: Partial<SeccaoQuest> & Pick<SeccaoQuest, "id" | "chave" | "titulo">): SeccaoQuest => ({
  ajuda: null, ordem: 1, modo: "simples", separador: null, rotulo_item: null, visivel_se: null, linhas: [], perguntas: [], ...x,
});

function lido(x: { editar?: boolean; validar?: boolean; problemas?: { codigo: string; texto: string }[] } = {}): QuestLido {
  return {
    em_vigor: "v1", rascunho: "v2", pode_editar: x.editar ?? true, pode_validar: x.validar ?? true,
    versoes: [
      { id: "v2", versao: 2, estado: "rascunho", nota: null, validado_por_nome: null, validado_em: null, substituida_em: null, demo: true, leads: 0 },
      { id: "v1", versao: 1, estado: "validada", nota: null, validado_por_nome: "Migração", validado_em: "2026-12-16", substituida_em: null, demo: false, leads: 14 },
    ],
    variaveis: [
      { chave: "zonas.area_m2", questionario: "levantamento", modo: "repetivel", grupo: "zonas", tipos: ["numero"], servico: "S3", calculo: true, opcoes_permitidas: null, descricao: "Limpeza: área" },
      { chave: "zonas.cenario", questionario: "levantamento", modo: "repetivel", grupo: "zonas", tipos: ["escolha_unica"], servico: "S3", calculo: true, opcoes_permitidas: [1, 2, 3], descricao: "Limpeza: cenário" },
    ],
    versao: {
      id: "v2", organization_id: "o1", versao: 2, estado: "rascunho", nota: null, validado_por_nome: null, validado_em: null, substituida_em: null, demo: true, leads: 0,
      problemas: x.problemas ?? [{ codigo: "variavel_em_falta", texto: "Falta a pergunta do cálculo «Limpeza: cenário» (zonas.cenario)." }],
      questionarios: [
        { chave: "icp", titulo: "Filtro ICP", papel: "Conta para o ICP", papel_gate: "icp", separador: "qualificacao", seccoes: [S({ id: "s-icp", chave: "icp", titulo: "Filtro ICP", perguntas: [
          P({ id: "q1", chave: "nicho", rotulo: "O nicho está no ICP?", tipo: "sim_nao", papel_gate: "icp" }),
          P({ id: "q2", chave: "pisos", rotulo: "Tem mais de cinco pisos?", tipo: "sim_nao", papel_gate: "icp", ordem: 2, visivel_se: { pergunta: "nicho", op: "igual", valor: true } }),
        ] })] },
        { chave: "sql", titulo: "Critérios SQL na R1", papel: "SQL", papel_gate: "sql", separador: "qualificacao", seccoes: [] },
        { chave: "levantamento", titulo: "Ficha de levantamento", papel: "Ficha", papel_gate: "ficha", separador: "levantamento", seccoes: [S({ id: "s-z", chave: "limpeza_zonas", titulo: "Limpeza · zonas", modo: "repetivel", visivel_se: { servico: "S3" }, perguntas: [
          P({ id: "q-zona", chave: "zona_nome", rotulo: "Zona", tipo: "texto" }),
          P({ id: "q-area", chave: "zona_area", rotulo: "Área", tipo: "numero", unidade: "m²", papel_gate: "ficha", variavel: "zonas.area_m2", variavel_calculo: true, ordem: 2 }),
        ] })] },
        { chave: "diagnostico", titulo: "Diagnóstico", papel: "Diagnóstico", papel_gate: "diagnostico", separador: "diagnostico", seccoes: [] },
      ],
    },
  };
}

const desenhar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><div className="bmg-mod"><EditorPerguntas /></div></MemoryRouter>
  </QueryClientProvider>,
);
const chamadas = (nome: string) => rpc.fn.mock.calls.filter((c) => c[0] === nome);

beforeEach(() => {
  rpc.dados = lido();
  rpc.fn = vi.fn<(...a: unknown[]) => unknown>().mockImplementation(async (nome: unknown) => (nome === "bmg_quest_ler" ? rpc.dados : null));
  rpc.toast = vi.fn<(...a: unknown[]) => unknown>();
});
afterEach(cleanup);

describe("Editor das perguntas da lead", () => {
  it("lê a configuração e mostra as perguntas do questionário, com versões e o que falta para validar", async () => {
    desenhar();
    expect(await screen.findByRole("button", { name: /^O nicho está no ICP\?/ })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Versões do questionário" })).toBeTruthy();
    expect(screen.getByTestId("bmg-qe-problemas").textContent).toMatch(/Limpeza: cenário/);
    expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_ler", { p_org: "o1", p_versao: null });
  });

  it("acrescenta uma pergunta à secção (sim/não no ICP)", async () => {
    desenhar();
    const mais = await screen.findAllByRole("button", { name: /^Acrescentar pergunta/ });
    expect(mais[0]!.textContent).toMatch(/Filtro ICP/);
    fireEvent.click(mais[0]!);
    await waitFor(() => expect(chamadas("bmg_quest_guardar_pergunta")).toHaveLength(1));
    expect(chamadas("bmg_quest_guardar_pergunta")[0]![1]).toEqual({
      p_versao: "v2", p_dados: expect.objectContaining({ seccao_id: "s-icp", rotulo: "Nova pergunta", tipo: "sim_nao", papel_gate: null }),
    });
  });

  it("reordena com as setas (teclado) e grava a ordem nova dos irmãos", async () => {
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Descer «O nicho está no ICP?»" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_ordenar", { p_versao: "v2", p_tipo: "pergunta", p_ids: ["q2", "q1"] }));
    const lista = screen.getByRole("list", { name: "Perguntas de «Filtro ICP»" });
    expect(within(lista).getAllByRole("listitem").map((li) => li.getAttribute("data-pergunta"))).toEqual(["pisos", "nicho"]);
  });

  it("editar grava sozinho só o campo que mudou", async () => {
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: /^O nicho está no ICP\?/ }));
    const campo = within(screen.getByTestId("bmg-qe-editor-nicho")).getByLabelText("Pergunta");
    fireEvent.change(campo, { target: { value: "O nicho é dos nossos?" } });
    fireEvent.blur(campo);
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_guardar_pergunta", { p_versao: "v2", p_dados: { id: "q1", rotulo: "O nicho é dos nossos?" } }));
  });

  it("pergunta protegida (variável do orçamento): sem apagar e com o tipo fixo; as outras apagam-se com confirmação", async () => {
    desenhar();
    fireEvent.click(await screen.findByRole("tab", { name: /Ficha de levantamento/ }));
    expect(screen.queryByRole("button", { name: "Apagar «Área»" })).toBeNull();
    expect(screen.getByText("Protegida: não se apaga")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Área/ }));
    expect((within(screen.getByTestId("bmg-qe-editor-zona_area")).getByLabelText("Tipo") as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Apagar «Zona»" }));
    expect(chamadas("bmg_quest_apagar")).toHaveLength(0);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Apagar pergunta" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_apagar", { p_versao: "v2", p_tipo: "pergunta", p_id: "q-zona" }));
  });

  it("quem não é da Direção não valida; a Direção vê o que falta antes de validar e só valida sem problemas", async () => {
    rpc.dados = lido({ validar: false });
    desenhar();
    expect(await screen.findByText("Só a Direção valida uma versão.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Validar versão/ })).toBeNull();
    cleanup();
    rpc.dados = lido();
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: /Validar versão/ }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByTestId("bmg-qe-validar-falta").textContent).toMatch(/zonas\.cenario/);
    expect(within(dlg).queryByRole("button", { name: /Validar versão/ })).toBeNull();
    cleanup();
    rpc.dados = lido({ problemas: [] });
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: /Validar versão/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Validar versão/ }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_validar", { p_versao: "v2", p_nota: null }));
  });

  it("sem bmg.metodo.editar só vê: sem acrescentar, apagar, setas nem novo rascunho", async () => {
    rpc.dados = lido({ editar: false, validar: false });
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: /^O nicho está no ICP\?/ }));
    expect(screen.queryByRole("button", { name: /Acrescentar|Apagar|Subir|Descer|Novo rascunho/ })).toBeNull();
    expect(screen.queryByLabelText("Pergunta")).toBeNull();
    expect(screen.getByText("Visibilidade")).toBeTruthy();
  });

  it("pré-visualização ao vivo: a condição mostra a pergunta dependente", async () => {
    desenhar();
    const previa = await screen.findByTestId("bmg-qe-previa");
    expect(within(previa).queryByRole("group", { name: "Tem mais de cinco pisos?" })).toBeNull();
    fireEvent.click(within(within(previa).getByRole("group", { name: "O nicho está no ICP?" })).getByRole("button", { name: "Sim" }));
    expect(await within(previa).findByRole("group", { name: "Tem mais de cinco pisos?" })).toBeTruthy();
    expect(chamadas("bmg_quest_guardar_pergunta")).toHaveLength(0);
  });

  it("os erros do servidor (BMG10x) vão para o toast com a mensagem do servidor", async () => {
    desenhar();
    await screen.findByRole("button", { name: /^O nicho está no ICP\?/ });
    rpc.fn.mockImplementationOnce(async () => { throw new Error("BMG102: Uma versão validada do questionário não se altera: crie uma versão nova."); });
    fireEvent.click(screen.getByRole("button", { name: "Descer «O nicho está no ICP?»" }));
    await waitFor(() => expect(rpc.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Uma versão validada do questionário não se altera: crie uma versão nova.", variant: "destructive" })));
  });
});
