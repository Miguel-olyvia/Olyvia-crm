import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { forwardRef, useEffect, useImperativeHandle } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ agora: new Date("2027-01-04T08:30:00Z"), tarefas: [] as unknown[], camara: [] as unknown[], tocar: null as null | ((id: string) => void), discreto: false, erro: null as null | Error, rebenta: false }));
vi.mock("@/hooks/bms/useBms", () => ({ useClientes: () => ({ data: CLIENTES }), useEdificios: () => ({ data: EDIFICIOS }) }));
vi.mock("@/hooks/bms/useListaClientesBms", () => ({ useListaClientes: () => ({ data: DADOS(), error: f.erro }) }));
vi.mock("@/hooks/bms/usePulseBms", () => ({ useAgora: () => f.agora }));
vi.mock("@/hooks/bms/useLugaresBms", () => ({ useLugares: () => LUGARES }));
vi.mock("./MapaVivo", () => ({ default: forwardRef<unknown, { aoAbrir: () => void; aoTocar: (id: string) => void; discreto: boolean }>(function Mapa(p, ref) { if (f.rebenta) throw new Error("sem rede"); f.discreto = p.discreto; useImperativeHandle(ref, () => ({ voar: (id: string) => f.camara.push(["voar", id]), enquadrar: (ids: string[]) => f.camara.push(["enquadrar", ids]), aproximar: () => {} }), []); f.tocar = p.aoTocar; useEffect(() => { p.aoAbrir(); }, []); return <div data-testid="mapa" />; }) })); // eslint-disable-line react-hooks/exhaustive-deps
import { AoVivo } from "./AoVivo";

const CLIENTES = [{ id: "c1", nome: "Atlas" }, { id: "c2", nome: "Boreal" }], EDIFICIOS = [{ id: "e1", cliente_id: "c1", nome: "Torre Atlas", morada: "Rua Um, 1000-001" }, { id: "e2", cliente_id: "c2", nome: "Casa Boreal", morada: "Rua Dois, 2780-272" }, { id: "e3", cliente_id: "c2", nome: "Sem Morada", morada: null }];
const LUGARES = { lugares: new Map([["e1", { lat: 38.73, lng: -9.13, concelho: "Lisboa", precisao: "rua" }], ["e2", { lat: 38.69, lng: -9.31, concelho: "Oeiras", precisao: "porta" }]]), semLugar: [EDIFICIOS[2]], aProcurar: 0, falhou: 0, repetir: () => {} };
const k = (id: string, cliente_id: string) => ({ id, cliente_id, titulo: "Avença", estado: "ativo", data_inicio: "2027-01-01", data_fim: null, tem_avenca: false, valor_avenca: null, periodicidade_pagamento: null });
const tarefa = (x: object) => ({ id: "t1", cliente_id: "c1", edificio_id: "e1", servico: "limpeza", titulo: "Limpeza da receção", inicio_previsto: "2027-01-04T08:00:00Z", duracao_min: 120, estado: "em_curso", tecnico_nome: "Ana Um", checkin_em: "2027-01-04T08:05:00Z", checkout_em: null, ...x });
const DADOS = () => ({ contratos: [k("k1", "c1"), k("k2", "c2")], rotinas: [{ id: "r", contrato_id: "k2", edificio_id: "e3", servico: "concierge", nome: "Portaria", frequencia: "diaria", dias_semana: null, hora_inicio: null }], tarefas: f.tarefas, pedidos: [], faturas: null });
function Onde() { return <output data-testid="onde">{useLocation().search}</output>; }
const abrir = async (em = "/bmg/clientes") => { render(<MemoryRouter initialEntries={[em]}><AoVivo aoVerLista={() => {}} /><Onde /></MemoryRouter>); await screen.findByTestId("mapa"); };
beforeEach(() => { f.agora = new Date("2027-01-04T08:30:00Z"); f.camara = []; f.erro = null; f.rebenta = false; f.tarefas = [tarefa({}), tarefa({ id: "t2", cliente_id: "c2", edificio_id: "e2", servico: "manutencao", titulo: "Ver a bomba", inicio_previsto: "2027-01-04T14:00:00Z", duracao_min: 60, estado: "atribuida", checkin_em: null })]; });

describe("Ao vivo", () => {
  it("hoje mostra a hora de agora, quem lá está e o que vem a seguir", async () => {
    await abrir();
    expect(screen.getByText("08:30")).toBeInTheDocument(); expect(screen.getByText("Ao vivo")).toBeInTheDocument(); expect(screen.queryByText("Plano do dia")).toBeNull();
    expect(within(screen.getByRole("region", { name: "A decorrer" })).getByText("Torre Atlas")).toBeInTheDocument(); expect(within(screen.getByRole("region", { name: "A seguir" })).getByText("Casa Boreal")).toBeInTheDocument();
    await waitFor(() => expect(f.camara[0]).toEqual(["enquadrar", ["e1"]]));
  });
  it("puxar a hora muda o que se vê, e «Agora» volta ao vivo", async () => {
    await abrir();
    fireEvent.change(screen.getByRole("slider", { name: "Hora do dia" }), { target: { value: "860" } });
    expect(screen.getByText("14:20")).toBeInTheDocument(); expect(screen.getByText("Previsto")).toBeInTheDocument(); expect(within(screen.getByRole("region", { name: "Previsto a esta hora" })).getByText("Casa Boreal")).toBeInTheDocument(); expect(document.body).not.toHaveTextContent("gente em"); expect(screen.queryByText("Ao vivo")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Agora" })); expect(screen.getByText("08:30")).toBeInTheDocument();
  });
  it("num dia que ainda não chegou diz que é o plano", async () => {
    f.agora = new Date("2026-12-28T12:00:00Z"); f.tarefas = [tarefa({ estado: "por_atribuir", checkin_em: null, tecnico_nome: null })];
    await abrir(); expect(screen.getByText("Plano do dia")).toBeInTheDocument(); expect(screen.getByText("Segunda-feira, 4 de janeiro")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider", { name: "Hora do dia" }), { target: { value: "900" } }); act(() => f.tocar!("e1")); expect(screen.getByText("Previsto mais cedo")).toBeInTheDocument(); expect(screen.queryByText("Feito")).toBeNull();
  });
  it("tocar num edifício abre o cartão dele, e «Voltar» devolve a lista", async () => {
    await abrir(); act(() => f.tocar!("e1"));
    expect(screen.getByRole("heading", { name: "Atlas" })).toBeInTheDocument(); expect(screen.getByText(/pela rua, não pela porta/)).toBeInTheDocument(); expect(screen.getByRole("link", { name: "Entrar no edifício" })).toHaveAttribute("href", "/bmg/edificios/e1"); expect(f.camara).toContainEqual(["voar", "e1"]);
    fireEvent.click(screen.getByRole("button", { name: "Voltar" })); expect(screen.getByRole("region", { name: "A decorrer" })).toBeInTheDocument();
  });
  it("a apresentar um cliente só se vê o que é dele", async () => {
    await abrir("/bmg/clientes?de=c1");
    fireEvent.click(screen.getByRole("button", { name: "Apresentar" }));
    expect(screen.getAllByText("Torre Atlas").length).toBeGreaterThan(0); expect(screen.queryByRole("combobox")).toBeNull(); expect(document.body).not.toHaveTextContent("Boreal");
    fireEvent.click(screen.getAllByRole("button", { name: "Voltar" })[0]!); expect(screen.getByRole("combobox")).toHaveValue("c1");
  });
  it("sem cliente escolhido, a apresentar diz o nome do cliente, mas não a morada, a tarefa nem o técnico", async () => {
    await abrir(); fireEvent.click(screen.getByRole("button", { name: "Apresentar" }));
    expect(screen.getByText("Atlas")).toBeInTheDocument(); expect(screen.getByText("Torre Atlas")).toBeInTheDocument(); expect(document.body).not.toHaveTextContent("Edifício em");
    act(() => f.tocar!("e1")); expect(screen.getByRole("heading", { name: "Atlas" })).toBeInTheDocument();
    for (const x of ["Limpeza da receção", "Ana Um", "Rua Um"]) expect(document.body).not.toHaveTextContent(x);
    expect(screen.queryByRole("link", { name: "Entrar no edifício" })).toBeNull();
  });
  it("com o olho fechado nem os nomes se leem", async () => {
    await abrir(); fireEvent.click(screen.getByRole("button", { name: "Apresentar" })); fireEvent.click(screen.getByRole("button", { name: "Esconder os nomes dos clientes" }));
    expect(screen.getByText("Edifício em Lisboa")).toBeInTheDocument(); for (const x of ["Atlas", "Boreal"]) expect(document.body).not.toHaveTextContent(x);
  });
  it("o ritmo do dia muda-se e fica para a próxima vez", async () => {
    localStorage.clear(); await abrir(); expect(screen.getByRole("radio", { name: "Devagar" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Muito devagar" })); expect(screen.getByRole("radio", { name: "Muito devagar" })).toHaveAttribute("aria-checked", "true"); expect(localStorage.getItem("bms-ritmo-do-dia")).toBe("3"); localStorage.clear();
  });
  it("apresenta fora da aplicação, sem nomes de ruas, e só «Voltar» acaba com isso", async () => {
    const raiz = document.createElement("div"); raiz.id = "root"; document.body.appendChild(raiz);
    render(<MemoryRouter initialEntries={["/bmg/clientes"]}><AoVivo aoVerLista={() => {}} /></MemoryRouter>, { container: raiz }); await screen.findByTestId("mapa");
    expect(raiz).toContainElement(screen.getByTestId("mapa")); fireEvent.click(screen.getByRole("button", { name: "Apresentar" }));
    expect(raiz).not.toContainElement(screen.getByTestId("mapa")); expect(raiz.style.visibility).toBe("hidden"); expect(screen.getByRole("button", { name: "Voltar" })).toHaveFocus(); expect(f.discreto).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Esconder os nomes dos clientes" })); expect(f.discreto).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" }); expect(document.body).not.toHaveTextContent("Torre Atlas");
    fireEvent.click(screen.getByRole("button", { name: "Voltar" })); expect(raiz).toContainElement(screen.getByTestId("mapa")); expect(raiz.style.visibility).toBe(""); expect(f.discreto).toBe(false);
  });
  it("sem check-in diz que está à espera, e não que está a decorrer", async () => {
    f.tarefas = [tarefa({ estado: "atribuida", checkin_em: null })]; await abrir();
    expect(within(screen.getByRole("region", { name: "À espera do check-in" })).getByText("Torre Atlas")).toBeInTheDocument(); expect(screen.getByText("A esta hora ninguém está em serviço.")).toBeInTheDocument();
  });
  it("uma leitura que falha a meio não deita o mapa abaixo", async () => { f.erro = new Error("rede"); await abrir(); expect(screen.getByText("Sem ligação")).toBeInTheDocument(); expect(screen.getByText("Torre Atlas")).toBeInTheDocument(); expect(screen.queryByText("Ao vivo")).toBeNull(); });
  it("se o mapa não carregar, a lista continua", async () => {
    const c = vi.spyOn(console, "error").mockImplementation(() => {}); f.rebenta = true; render(<MemoryRouter><AoVivo aoVerLista={() => {}} /></MemoryRouter>);
    expect(await screen.findByText(/O mapa não abriu/)).toBeInTheDocument(); expect(screen.getByText("Torre Atlas")).toBeInTheDocument(); c.mockRestore();
  });
  it("diz que edifícios ficaram sem lugar e leva a cada um", async () => {
    await abrir(); fireEvent.click(screen.getByRole("button", { name: "1 sem lugar no mapa" }));
    expect(screen.getByRole("link", { name: /Sem Morada/ })).toHaveAttribute("href", "/bmg/edificios/e3");
  });
  it("escolher um cliente fica no endereço", async () => { await abrir(); fireEvent.change(screen.getByRole("combobox"), { target: { value: "c2" } }); expect(screen.getByTestId("onde")).toHaveTextContent("de=c2"); });
});
