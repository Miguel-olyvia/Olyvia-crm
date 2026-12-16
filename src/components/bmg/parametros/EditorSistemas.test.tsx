// BMG-Services (F2f, 16/12): a lista-padrão dos sistemas no editor das perguntas — «+ Sistema» (nome, área existente ou nova, tipo
// de equipamento), a regra de sugestão de cada sistema gravada com a META INTEIRA, e as colunas/secção do cálculo com cadeado e
// sem apagar (o servidor recusa com BMG120, que vai para o toast).
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { EditorPerguntas } from "./EditorPerguntas";
import type { PerguntaQuest, QuestLido, SeccaoQuest } from "@/hooks/bmg/tiposQuest";
import type { CatalogoSistemas } from "@/hooks/bmg/tiposSistemas";

type Fn = Mock<(...a: unknown[]) => unknown>;
const rpc = vi.hoisted(() => ({ fn: null as unknown as Fn, toast: null as unknown as Fn, dados: null as unknown, cat: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/rpcBmg", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: (...a: unknown[]) => rpc.fn(...a) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => rpc.toast(...a), useToast: () => ({ toasts: [] }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));

const P = (x: Partial<PerguntaQuest> & Pick<PerguntaQuest, "id" | "chave" | "rotulo" | "tipo">): PerguntaQuest => ({
  rotulo_item: null, ajuda: null, papel_gate: null, papel_texto: null, exige_positivo: false, unidade: null, minimo: null, maximo: null, decimais: null,
  opcoes: null, so_custos: false, variavel: null, variavel_calculo: false, visivel_se: null, ordem: 1, ...x,
});

const META_ELEV = { equipamento_tipo: "elevador", espaco_tipo: "maquinas", sugerir: { condicoes: [{ campo: "pisos", op: "maior", valor: 4 }] } };
const seccao = (): SeccaoQuest => ({
  id: "s-man", chave: "manutencao", titulo: "Manutenção · 6 áreas", ajuda: null, ordem: 1, modo: "linhas", separador: null, rotulo_item: null, visivel_se: { servico: "S2" },
  perguntas: [
    P({ id: "q-existe", chave: "sist_existe", rotulo: "Existe", tipo: "sim_nao", variavel: "sistemas.existe", variavel_calculo: true }),
    P({ id: "q-unid", chave: "sist_unidades", rotulo: "Unidades", tipo: "numero", variavel: "sistemas.unidades", variavel_calculo: true, ordem: 2 }),
  ],
  linhas: [
    { id: "l-elev", chave: "elevadores", rotulo: "Elevadores", grupo: "Acessos", ordem: 1, meta: META_ELEV },
    { id: "l-ext", chave: "extintores", rotulo: "Extintores", grupo: "Segurança", ordem: 2, meta: { equipamento_tipo: "extintores", espaco_tipo: null } },
  ],
});

function lido(): QuestLido {
  return {
    em_vigor: "v1", rascunho: "v2", pode_editar: true, pode_validar: true,
    versoes: [{ id: "v2", versao: 2, estado: "rascunho", nota: null, validado_por_nome: null, validado_em: null, substituida_em: null, demo: true, leads: 0 }],
    variaveis: [],
    versao: {
      id: "v2", organization_id: "o1", versao: 2, estado: "rascunho", nota: null, validado_por_nome: null, validado_em: null, substituida_em: null, demo: true, leads: 0, problemas: [],
      questionarios: [
        { chave: "icp", titulo: "Filtro ICP", papel: "ICP", papel_gate: "icp", separador: "qualificacao", seccoes: [] },
        { chave: "levantamento", titulo: "Ficha de levantamento", papel: "Ficha", papel_gate: "ficha", separador: "levantamento", seccoes: [seccao()] },
      ],
    },
  };
}

const catalogo = (): CatalogoSistemas => ({
  versao: { id: "v2", versao: 2, estado: "rascunho" }, seccao_id: "s-man", editavel: true, areas: ["Acessos", "Segurança"],
  equipamento_tipos: [{ valor: "elevador", rotulo: "Elevador" }, { valor: "extintores", rotulo: "Extintores / incêndio" }, { valor: "outro", rotulo: "Outro" }],
  espaco_tipos: [{ valor: "maquinas", rotulo: "Casa das máquinas" }, { valor: "cave", rotulo: "Cave" }],
  regras_campos: [{ campo: "pisos", rotulo: "Pisos", tipo: "numero" }, { campo: "modelo", rotulo: "Modelo", tipo: "texto", valores: ["corporate", "residencial"] }],
  colunas: [
    { id: "q-existe", chave: "sist_existe", rotulo: "Existe", variavel: "sistemas.existe", protegida: true, aceita_verificar: true },
    { id: "q-unid", chave: "sist_unidades", rotulo: "Unidades", variavel: "sistemas.unidades", protegida: true, aceita_verificar: false },
  ],
  linhas: [
    { id: "l-elev", chave: "elevadores", rotulo: "Elevadores", grupo: "Acessos", ordem: 1, equipamento_tipo: "elevador", espaco_tipo: "maquinas", sugerir: META_ELEV.sugerir, sugerir_origem: "versao" },
    { id: "l-ext", chave: "extintores", rotulo: "Extintores", grupo: "Segurança", ordem: 2, equipamento_tipo: "extintores", espaco_tipo: null, sugerir: { condicoes: [] }, sugerir_origem: "fabrica" },
  ],
});

const desenhar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><div className="bmg-mod"><EditorPerguntas /></div></MemoryRouter>
  </QueryClientProvider>,
);
const chamadas = (nome: string) => rpc.fn.mock.calls.filter((c) => c[0] === nome);
const abrirFicha = async () => {
  desenhar();
  fireEvent.click(await screen.findByRole("tab", { name: /Ficha de levantamento/ }));
  return screen.findByTestId("bmg-sis-ed");
};

beforeEach(() => {
  rpc.dados = lido();
  rpc.cat = catalogo();
  rpc.fn = vi.fn<(...a: unknown[]) => unknown>().mockImplementation(async (nome: unknown) =>
    (nome === "bmg_quest_ler" ? rpc.dados : nome === "bmg_quest_sistemas_catalogo" ? rpc.cat : null));
  rpc.toast = vi.fn<(...a: unknown[]) => unknown>();
});
afterEach(cleanup);

describe("Editor dos sistemas (Parâmetros)", () => {
  it("«+ Sistema» com nome, área nova e tipo de equipamento (a chave gera-se no servidor)", async () => {
    const ed = await abrirFicha();
    fireEvent.click(within(ed).getByRole("button", { name: "Sistema" }));
    const form = screen.getByTestId("bmg-sis-ed-novo");
    fireEvent.change(within(form).getByLabelText("Nome do sistema"), { target: { value: "Painéis solares" } });
    fireEvent.change(within(form).getByLabelText("Área"), { target: { value: "__nova__" } });
    fireEvent.change(within(form).getByLabelText("Nome da área nova"), { target: { value: "Energia" } });
    fireEvent.change(within(form).getByLabelText("Tipo de equipamento"), { target: { value: "outro" } });
    fireEvent.click(within(form).getByRole("button", { name: "Acrescentar sistema" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_guardar_linha", {
      p_versao: "v2", p_dados: { seccao_id: "s-man", rotulo: "Painéis solares", grupo: "Energia", meta: { equipamento_tipo: "outro", espaco_tipo: null } },
    }));
  });

  it("editar a regra de sugestão envia a meta inteira (tipo, espaço e sugerir)", async () => {
    const ed = await abrirFicha();
    expect(await within(ed).findByText(/Sempre sugerido \(de fábrica\)/)).toBeTruthy();
    const elev = ed.querySelector<HTMLElement>('[data-linha="elevadores"]')!;
    expect(within(elev).getByText("Pisos maior que 4")).toBeTruthy();
    fireEvent.click(within(elev).getByRole("button", { name: /Editar a regra/ }));
    const valor = within(elev).getByLabelText("Condição 1: valor");
    fireEvent.change(valor, { target: { value: "6" } });
    await waitFor(() => expect(chamadas("bmg_quest_guardar_linha")).toHaveLength(1), { timeout: 2000 });
    expect(chamadas("bmg_quest_guardar_linha")[0]![1]).toEqual({
      p_versao: "v2",
      p_dados: { id: "l-elev", rotulo: "Elevadores", grupo: "Acessos", meta: { equipamento_tipo: "elevador", espaco_tipo: "maquinas", sugerir: { condicoes: [{ campo: "pisos", op: "maior", valor: 6 }] } } },
    });
    // «Nunca» grava sugerir: null; mudar só o espaço também leva a meta inteira (com a regra)
    fireEvent.change(within(elev).getByLabelText("Quando é sugerido"), { target: { value: "nunca" } });
    await waitFor(() => expect(chamadas("bmg_quest_guardar_linha")).toHaveLength(2));
    expect((chamadas("bmg_quest_guardar_linha")[1]![1] as { p_dados: { meta: unknown } }).p_dados.meta).toEqual({ equipamento_tipo: "elevador", espaco_tipo: "maquinas", sugerir: null });
    const ext = ed.querySelector<HTMLElement>('[data-linha="extintores"]')!;
    fireEvent.change(within(ext).getByLabelText("Sistema 2: espaço"), { target: { value: "cave" } });
    await waitFor(() => expect(chamadas("bmg_quest_guardar_linha")).toHaveLength(3));
    expect((chamadas("bmg_quest_guardar_linha")[2]![1] as { p_dados: unknown }).p_dados).toEqual({
      id: "l-ext", rotulo: "Extintores", grupo: "Segurança", meta: { equipamento_tipo: "extintores", espaco_tipo: "cave" },
    });
  });

  it("colunas e secção do cálculo com cadeado e sem apagar; BMG120 do servidor vai para o toast", async () => {
    const ed = await abrirFicha();
    const cols = within(ed).getByLabelText("Colunas de cada sistema");
    expect(within(cols).getAllByText(/protegida: não se apaga/)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Apagar «Existe»" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Apagar a secção «Manutenção · 6 áreas»" })).toBeNull();
    expect(screen.getByText("Secção com perguntas protegidas: não se apaga")).toBeTruthy();
    // um sistema da lista apaga-se (com confirmação); se o servidor recusar (BMG120), o toast mostra a mensagem
    rpc.fn.mockImplementation(async (nome: unknown) => {
      if (nome === "bmg_quest_apagar") throw new Error("BMG120: Esta pergunta entra no cálculo do orçamento: não se apaga (pode mudar o texto, a ajuda e a ordem).");
      return nome === "bmg_quest_ler" ? rpc.dados : nome === "bmg_quest_sistemas_catalogo" ? rpc.cat : null;
    });
    fireEvent.click(within(ed).getByRole("button", { name: "Apagar o sistema «Extintores»" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Apagar sistema" }));
    await waitFor(() => expect(rpc.toast).toHaveBeenCalledWith(expect.objectContaining({
      description: "Esta pergunta entra no cálculo do orçamento: não se apaga (pode mudar o texto, a ajuda e a ordem).", variant: "destructive",
    })));
  });
});
