// BMG-Services (18/12): o ecrã «Por validar» com o rpcBmg simulado (como AreaTecnico.test.tsx): em preparação, os cartões agrupados
// (técnico, espera âmbar > 48 h, supervisor, anomalia com a ocorrência, nota, fotografias com o visualizador), Validar otimista (e a
// volta atrás quando o servidor recusa), Pedir correção com motivo obrigatório, Validar tudo do técnico (lote), o teclado (V) e os
// filtros / agrupar por edifício.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const estado = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn(), perms: ["bmg.tarefas.validar"] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ createSignedUrls: async (l: string[]) => ({ data: l.map((p) => ({ path: p, signedUrl: `https://assinado/${p}` })), error: null }) }) } },
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o0", name: "BMGest" }, isLoading: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.includes(p) }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: estado.toast, useToast: () => ({ toast: estado.toast }) }));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => ({ ...(await orig<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: estado.rpc }));

import { ErroBmg } from "@/hooks/bmg/rpcBmg";
import type { ItemPorValidar } from "@/hooks/bmg/tiposValidacao";
import { PorValidarPagina } from "./PorValidarPagina";

const item = (o: Partial<ItemPorValidar>): ItemPorValidar => ({
  tipo: "limpeza", registo_id: "g1", ref_id: "t1", edificio_id: "e1", edificio_nome: "República 50", organization_id: "o1", empresa_nome: "BMClean",
  titulo: "Limpeza do hall", espaco: "Hall", pessoa_id: "p1", pessoa_nome: "Ana Sá", feita_em: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  dia: "2026-12-18", nota: null, fotos: [], resultado: null, ocorrencia_criada_id: null, validacao: "por_validar", motivo_correcao: null,
  validado_por_nome: null, validado_em: null, horas_espera: 3, supervisor_nome: null, sou_supervisor: false, ...o,
});

let servidor: ItemPorValidar[];
let respostas: Record<string, (p: Record<string, unknown>) => unknown>;

const lista = () => ({
  itens: servidor,
  contagens: { por_validar: servidor.length, correcao: 1, validadas_hoje: 5 },
});

const desenhar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><div className="bmg-mod"><PorValidarPagina /></div></MemoryRouter></QueryClientProvider>);
};

beforeEach(() => {
  estado.perms = ["bmg.tarefas.validar"];
  servidor = [
    item({ registo_id: "g1", titulo: "Limpeza do hall", nota: "Chão lavado e encerado.", fotos: ["area-tecnico/o1/p1/a.jpg", "area-tecnico/o1/p1/b.jpg"], sou_supervisor: true }),
    item({ registo_id: "g2", titulo: "Escadas", horas_espera: 72 }),
    item({ tipo: "revisao", registo_id: "r1", ref_id: "eq1", titulo: "Revisão do elevador", pessoa_id: "p2", pessoa_nome: "Bruno Lopes", organization_id: "o2",
      empresa_nome: "BM24", edificio_id: "e2", edificio_nome: "Alvalade 12", resultado: "anomalia", ocorrencia_criada_id: "oc9", horas_espera: 5 }),
  ];
  respostas = {
    bmg_ler_por_validar: (p) => (p.p_estado === "por_validar" ? lista() : { itens: [], contagens: lista().contagens }),
    bmg_validar_tarefa: (p) => { servidor = servidor.filter((i) => i.registo_id !== p.p_id); return null; },
    bmg_validar_tarefas: (p) => {
      const ids = (p.p_itens as { id: string }[]).map((x) => x.id);
      servidor = servidor.filter((i) => !ids.includes(i.registo_id));
      return { validadas: ids.length, erros: [], itens: [] };
    },
    bmg_pedir_correcao: (p) => { servidor = servidor.filter((i) => i.registo_id !== p.p_id); return null; },
  };
  estado.rpc.mockReset();
  estado.rpc.mockImplementation(async (nome: string, p: Record<string, unknown>) => {
    const r = respostas[nome];
    if (!r) throw new ErroBmg({ code: "PGRST202", message: `Could not find the function ${nome}` });
    return r(p);
  });
  estado.toast.mockReset();
});
afterEach(cleanup);

const cartoes = () => screen.queryAllByTestId("bmg-por-validar-item");
const cartao = (titulo: string) => cartoes().find((c) => within(c).queryByRole("heading", { name: titulo }))!;

describe("Por validar", () => {
  it("sem a função na base: em preparação, sem toast", async () => {
    respostas = {};
    desenhar();
    expect(await screen.findByText("Módulo em preparação")).toBeTruthy();
    expect(estado.toast).not.toHaveBeenCalled();
  });

  it("agrupa por técnico (a espera mais longa primeiro) e mostra espera, supervisor, anomalia, nota e fotografias", async () => {
    desenhar();
    await waitFor(() => expect(cartoes()).toHaveLength(3));
    const grupos = screen.getAllByTestId("bmg-grupo-validacao");
    expect(within(grupos[0]!).getByRole("heading", { level: 2 }).textContent).toContain("Ana Sá");
    expect(within(grupos[0]!).getByRole("button", { name: /Validar tudo \(2\)/ })).toBeTruthy();
    // contagens nos separadores
    expect(screen.getByRole("button", { name: /Por validar.*Ver as tarefas por validar/s }).textContent).toContain("3");
    // a mais antiga primeiro, com o âmbar das 72 h
    expect(within(cartoes()[0]!).getByRole("heading").textContent).toBe("Escadas");
    expect(within(cartoes()[0]!).getByText("há 3 dias").closest("span")?.className).toContain("amber");
    const hall = cartao("Limpeza do hall");
    expect(within(hall).getByText("Supervisor deste edifício")).toBeTruthy();
    expect(within(hall).getByText("Chão lavado e encerado.")).toBeTruthy();
    const rev = cartao("Revisão do elevador");
    expect(within(rev).getByText("Anomalia registada")).toBeTruthy();
    expect(within(rev).getByRole("link", { name: "Ver a ocorrência criada" }).getAttribute("href")).toBe("/edificios/ocorrencias?ocorrencia=oc9");
    // fotografias: miniaturas por URL assinado e o visualizador
    fireEvent.click(within(hall).getByRole("button", { name: "Ver a fotografia 2 de 2 em grande" }));
    const vista = await screen.findByRole("dialog");
    expect(within(vista).getByText(/Fotografia 2 de 2/)).toBeTruthy();
    expect(within(vista).getByTestId("foto-em-grande").getAttribute("src")).toBe("https://assinado/area-tecnico/o1/p1/b.jpg");
    fireEvent.click(within(vista).getByRole("button", { name: /Anterior/ }));
    expect(within(vista).getByTestId("foto-em-grande").getAttribute("src")).toBe("https://assinado/area-tecnico/o1/p1/a.jpg");
  });

  it("Validar: o cartão sai já e o servidor recebe o tipo e o registo", async () => {
    let soltar: () => void = () => {};
    respostas.bmg_validar_tarefa = (p) => new Promise((ok) => { soltar = () => { servidor = servidor.filter((i) => i.registo_id !== p.p_id); ok(null); }; });
    desenhar();
    await waitFor(() => expect(cartoes()).toHaveLength(3));
    fireEvent.click(within(cartao("Escadas")).getByRole("button", { name: "Validar: Escadas" }));
    // otimista: sai antes de o servidor responder
    await waitFor(() => expect(cartoes()).toHaveLength(2));
    expect(estado.rpc).toHaveBeenCalledWith("bmg_validar_tarefa", { p_tipo: "limpeza", p_id: "g2" });
    soltar();
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Validada: Escadas." })));
    expect(cartoes()).toHaveLength(2);
  });

  it("Validar recusado pelo servidor: o cartão volta e o toast diz porquê", async () => {
    respostas.bmg_validar_tarefa = () => { throw new ErroBmg({ message: "BMG201: Só o supervisor deste edifício pode validar." }); };
    desenhar();
    await waitFor(() => expect(cartoes()).toHaveLength(3));
    fireEvent.click(within(cartao("Escadas")).getByRole("button", { name: "Validar: Escadas" }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "Só o supervisor deste edifício pode validar." })));
    await waitFor(() => expect(cartoes()).toHaveLength(3));
  });

  it("Pedir correção: o motivo é obrigatório e vai para o servidor", async () => {
    desenhar();
    await waitFor(() => expect(cartoes()).toHaveLength(3));
    fireEvent.click(within(cartao("Limpeza do hall")).getByRole("button", { name: "Pedir correção: Limpeza do hall" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Pedir correção" }));
    expect((await within(dlg).findByRole("alert")).textContent).toContain("Diga ao técnico");
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_pedir_correcao", expect.anything());
    fireEvent.click(within(dlg).getByRole("button", { name: "Falta fotografia do trabalho feito" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Pedir correção" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_pedir_correcao", { p_tipo: "limpeza", p_id: "g1", p_motivo: "Falta fotografia do trabalho feito" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(cartoes()).toHaveLength(2);
  });

  it("Validar tudo do técnico: um só pedido com o lote", async () => {
    desenhar();
    await waitFor(() => expect(cartoes()).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: /Validar tudo \(2\).*Ana Sá/ }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_validar_tarefas", { p_itens: [{ tipo: "limpeza", id: "g2" }, { tipo: "limpeza", id: "g1" }] }));
    await waitFor(() => expect(cartoes()).toHaveLength(1));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "2 tarefas validadas." })));
  });

  it("lote com partes recusadas: avisa quantas ficaram e porquê (voltam à lista ao reler)", async () => {
    respostas.bmg_validar_tarefas = (p) => {
      const ids = (p.p_itens as { id: string }[]).map((x) => x.id);
      servidor = servidor.filter((i) => i.registo_id !== ids[0]);
      return { validadas: 1, erros: [{ tipo: "limpeza", id: ids[1], erro: "BMG202: Esta limpeza foi anulada." }], itens: [] };
    };
    desenhar();
    await waitFor(() => expect(cartoes()).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: /Validar tudo \(2\).*Ana Sá/ }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "1 tarefa validada." })));
    expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "1 tarefa ficou por validar: Esta limpeza foi anulada." }));
    await waitFor(() => expect(cartoes()).toHaveLength(2));
  });

  it("a seleção valida em lote; o teclado: ↓ navega e V valida o cartão ativo", async () => {
    desenhar();
    await waitFor(() => expect(cartoes()).toHaveLength(3));
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar Revisão do elevador" }));
    const barra = screen.getByRole("region", { name: "Seleção" });
    fireEvent.click(within(barra).getByRole("button", { name: /Validar seleção/ }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_validar_tarefas", { p_itens: [{ tipo: "revisao", id: "r1" }] }));
    await waitFor(() => expect(cartoes()).toHaveLength(2));
    const pagina = screen.getByTestId("bmg-por-validar");
    fireEvent.keyDown(pagina, { key: "ArrowDown" });
    expect(document.activeElement).toBe(cartoes()[0]);
    fireEvent.keyDown(cartoes()[0]!, { key: "v" });
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_validar_tarefa", { p_tipo: "limpeza", p_id: "g2" }));
  });

  it("filtros e agrupar por edifício", async () => {
    desenhar();
    await waitFor(() => expect(cartoes()).toHaveLength(3));
    fireEvent.change(screen.getByRole("combobox", { name: /Técnico/ }), { target: { value: "p2" } });
    expect(cartoes()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Limpar filtros/ }));
    expect(cartoes()).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Por edifício" }));
    const titulos = screen.getAllByTestId("bmg-grupo-validacao").map((g) => within(g).getByRole("heading", { level: 2 }).textContent);
    expect(titulos).toEqual(["República 50", "Alvalade 12"]);
  });
});
