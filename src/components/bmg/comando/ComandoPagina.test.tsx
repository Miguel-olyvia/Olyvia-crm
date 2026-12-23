// O ecrã do Comando e o botão «decisões», com o rpcBmg simulado: aprovar grava, anular repõe, uma leitura que falha é dita.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const estado = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn(), perms: new Set<string>(), aprovado: false, ausencias: true, trabalhoDaBia: false, coberto: false, faltas: [] as string[], recusar: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMClean" }, companies: [], isLoading: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.has(p) }) }));
vi.mock("../ocorrencias/FormOcorrencia", () => ({ FormOcorrencia: (p: { edificioId: string; inicial: { titulo: string; prioridade: string } }) => <div role="dialog">{`${p.edificioId}|${p.inicial.titulo}|${p.inicial.prioridade}`}</div> }));
vi.mock("@/hooks/use-toast", () => ({ toast: estado.toast, useToast: () => ({ toast: estado.toast }) }));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => ({ ...(await orig<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: estado.rpc }));

import { limparFeitos } from "@/hooks/bmg/useComando";
import { diaLisboa } from "../equipas/regrasDistribuicao";
import { BotaoDecisoes } from "./BotaoDecisoes";
import { ComandoPagina } from "./ComandoPagina";
import { segundaDe } from "./regrasComando";

const HOJE = diaLisboa();
const pagina = (itens: unknown[]) => ({ total: itens.length, limite: 200, offset: 0, itens });
const TODOS = [1, 2, 3, 4, 5, 6, 7].map((dia_semana) => ({ dia_semana, hora_inicio: "00:00", hora_fim: "23:59", nao_trabalha: false }));
const pessoa = (id: string) => ({ pessoa_id: id, nome: `${id} Lopes`, primeiro_nome: null, cargo: null, telefone: null, email: null, horario: TODOS, horas_semanais: 40, oficios: ["Limpeza"], edificios: [], blocos_semana: 0, carga_pct: 0, certificacao: null });

beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver; });
beforeEach(() => {
  localStorage.clear(); limparFeitos(); estado.aprovado = false; estado.ausencias = true; estado.trabalhoDaBia = false; estado.coberto = false; estado.faltas = []; estado.recusar = false;
  estado.perms = new Set(["bmg.equipas.editar", "bmg.edificios.ver", "bmg.ocorrencias.ver", "bmg.tarefas.validar"]);
  estado.toast.mockReset(); estado.rpc.mockReset();
  estado.rpc.mockImplementation(async (nome: string, p: Record<string, unknown>) => {
    switch (nome) {
      case "bmg_ler_carteira": return pagina([{ id: "e1", nome: "Edifício Sol", lat: null, lng: null, organization_id: "o1", empresas: [], servicos: [], maquete: null }]);
      case "bmg_ler_equipas": return { organization_id: "o1", empresa: "BMClean", hoje: HOJE, semana_inicio: HOJE, pessoas: [pessoa("Ana"), pessoa("Bia")], permissoes: { editar: true } };
      case "bmg_ler_servicos": return { afetacoes: [], servicos: [{ tipo: "limpeza", ref_id: "l1", edificio_id: "e1", edificio_nome: "Edifício Sol", organization_id: "o1", empresa_nome: "BMClean", titulo: "Lavar o hall", detalhe: null,
        pessoa_id: estado.aprovado ? "Ana" : null, pessoa_nome: null, frequencia_dias: 7, dia_semana: null, hora_inicio: null, hora_fim: null, proxima: HOJE, atraso: false, pode_atribuir: true }] };
      case "bmg_ler_agenda": return { hoje: HOJE, inicio: p.p_inicio, dias: [], pessoas: [], blocos: estado.trabalhoDaBia && p.p_inicio === segundaDe(HOJE) ? [{ dia: HOJE, dia_original: HOJE, pessoa_id: estado.coberto ? "Ana" : "Bia", tipo: "limpeza", ref_id: "l7", edificio_id: "e1", edificio_nome: "Edifício Sol", titulo: "Escadas", detalhe: null, atraso: false, ordem: "07", pode_dia: true, pode_pessoa: true }] : [] };
      case "bmg_mover_bloco": estado.coberto = p.p_nova_pessoa === "Ana"; return { ok: true };
      case "bmg_ler_ausencias": if (!estado.ausencias) throw new Error("falhou"); return estado.faltas.map((x) => ({ pessoa_id: x, dia: HOJE, fraccao: 1 }));
      case "rpc_hr_falta_marcar": if (estado.recusar) throw new Error("falta_cruza_realizado: o periodo cruza"); estado.faltas.push(String(p._pessoa_id)); return "f1";
      case "rpc_hr_falta_anular": estado.faltas = []; return null;
      case "bmg_ler_ocorrencias": return pagina([]);
      case "bmg_ler_operacao_carteira": return { hoje: HOJE, edificios: [] };
      case "bmg_ler_prazos_contratos": return [];
      case "bmg_contar_por_validar": return 2;
      case "bmg_atribuir_servico": estado.aprovado = p.p_pessoa !== null; return null;
      default: throw new Error(`rpc inesperado ${nome}`);
    }
  });
});
afterEach(cleanup);

const desenhar = (no: JSX.Element) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{no}</MemoryRouter></QueryClientProvider>);
const escritas = () => estado.rpc.mock.calls.filter(([n]) => n === "bmg_atribuir_servico").map(([, p]) => p);

describe("Comando", () => {
  it("propõe, só grava ao aprovar, e anular repõe", async () => {
    desenhar(<ComandoPagina />);
    const cartao = await screen.findByTestId("decisao-livres");
    expect(escritas()).toEqual([]);
    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));
    await waitFor(() => expect(screen.queryByTestId("decisao-livres")).toBeNull());
    expect(escritas()).toEqual([{ p_tipo: "limpeza", p_ref: "l1", p_pessoa: "Ana" }]);
    fireEvent.click(await screen.findByRole("button", { name: "Anular a última" }));
    await screen.findByTestId("decisao-livres");
    expect(escritas()[1]).toEqual({ p_tipo: "limpeza", p_ref: "l1", p_pessoa: null });
  });
  it("trocar a pessoa grava a escolhida", async () => {
    desenhar(<ComandoPagina />);
    const cartao = await screen.findByTestId("decisao-livres");
    fireEvent.click(within(cartao).getByRole("button", { name: "Ver e ajustar" }));
    fireEvent.change(within(cartao).getByLabelText("Quem faz: Lavar o hall, Edifício Sol"), { target: { value: "Bia" } });
    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));
    await waitFor(() => expect(escritas()).toEqual([{ p_tipo: "limpeza", p_ref: "l1", p_pessoa: "Bia" }]));
  });
  it("se o servidor recusar diz porquê e não conta como feito", async () => {
    const antes = estado.rpc.getMockImplementation()!;
    estado.rpc.mockImplementation(async (n: string, p: Record<string, unknown>) => { if (n === "bmg_atribuir_servico") throw new Error("recusado"); return antes(n, p); });
    desenhar(<ComandoPagina />);
    fireEvent.click(within(await screen.findByTestId("decisao-livres")).getByRole("button", { name: "Aprovar" }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Não foi possível aplicar", variant: "destructive" })));
    expect(screen.queryByText("O que já foi feito")).toBeNull();
  });
  it("mostra a ligação a Por validar; sem essa permissão nem pergunta", async () => {
    desenhar(<ComandoPagina />);
    expect(within(await screen.findByTestId("decisao-validar")).getByRole("link", { name: /Abrir a lista/ }).getAttribute("href")).toBe("/edificios/por-validar");
    cleanup(); estado.perms.delete("bmg.tarefas.validar"); estado.perms.delete("bmg.ocorrencias.ver"); estado.rpc.mockClear();
    desenhar(<ComandoPagina />);
    await screen.findByTestId("decisao-livres");
    expect(screen.queryByTestId("decisao-validar")).toBeNull();
    expect(estado.rpc.mock.calls.some(([n]) => n === "bmg_contar_por_validar" || n === "bmg_ler_ocorrencias")).toBe(false);
  });
  it("uma leitura que falha é dita e o resto continua", async () => {
    estado.ausencias = false;
    desenhar(<ComandoPagina />);
    await screen.findByTestId("decisao-livres", {}, { timeout: 4000 });
    expect(screen.getByRole("status").textContent).toContain("as ausências do RH");
  });
  it("pôr de lado esconde e pode voltar", async () => {
    desenhar(<ComandoPagina />);
    fireEvent.click(await screen.findByRole("button", { name: "Pôr de lado: 1 serviço por atribuir" }));
    expect(screen.queryByTestId("decisao-livres")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Voltar a mostrar" }));
    expect(screen.getByTestId("decisao-livres")).toBeTruthy();
  });
});

describe("diga o que aconteceu", () => {
  const dizer = async (t: string) => { fireEvent.change(await screen.findByLabelText(/Diga o que aconteceu|O que quer experimentar/), { target: { value: t } }); fireEvent.click(screen.getByRole("button", { name: /^(Resolver|Experimentar)$/ })); };
  const movidos = () => estado.rpc.mock.calls.filter(([n]) => n === "bmg_mover_bloco").map(([, p]) => p);
  it("uma falta abre já a proposta, avisa que falta o RH, e só grava ao aprovar", async () => {
    estado.trabalhoDaBia = true;
    desenhar(<ComandoPagina />);
    await dizer("a Bia faltou hoje");
    const cartao = await screen.findByTestId("decisao-falta");
    expect(within(cartao).getByLabelText("Quem faz: Escadas, Edifício Sol")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Faltas por registar no RH" }).textContent).toContain("Bia falta hoje. Ainda não está no RH.");
    expect(movidos()).toEqual([]);
    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));
    await waitFor(() => expect(screen.queryByTestId("decisao-falta")).toBeNull());
    expect(movidos()).toEqual([expect.objectContaining({ p_ref: "l7", p_nova_pessoa: "Ana", p_ambito: "dia" })]);
  });
  it("quem não tem trabalho não gera nada; uma ocorrência abre o formulário preenchido, com permissão", async () => {
    desenhar(<ComandoPagina />);
    await dizer("a Ana faltou hoje");
    expect(screen.getByRole("alert").textContent).toContain("não é preciso mudar nada");
    await dizer("fuga de água no sol");
    expect(screen.getByRole("alert").textContent).toBe("Não tem permissão para registar ocorrências.");
    cleanup(); estado.perms.add("bmg.ocorrencias.criar");
    desenhar(<ComandoPagina />);
    await dizer("fuga de água no sol");
    expect((await screen.findByRole("dialog")).textContent).toBe("e1|Fuga de água no sol|alta");
  });
  const marcadas = () => estado.rpc.mock.calls.filter(([n]) => n === "rpc_hr_falta_marcar").map(([, p]) => p);
  const abrirRegisto = async () => { await dizer("a Bia faltou hoje"); fireEvent.click(await screen.findByRole("button", { name: "Registar no RH" })); return screen.findByRole("dialog"); };
  it("registar no RH: pede o motivo, grava com o horário e tira o aviso; só anula quem pode corrigir", async () => {
    estado.trabalhoDaBia = true; estado.perms.add("hr.assiduidade.faltas.edit").add("hr.assiduidade.corrigir");
    desenhar(<ComandoPagina />);
    const j = within(await abrirRegisto());
    fireEvent.click(j.getByRole("button", { name: "Registar no RH" }));
    expect(j.getByRole("alert").textContent).toContain("motivo");
    expect(marcadas()).toEqual([]);
    fireEvent.change(j.getByLabelText("Motivo"), { target: { value: "doenca" } });
    fireEvent.click(j.getByRole("button", { name: "Registar no RH" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(marcadas()).toEqual([{ _organization_id: "o1", _pessoa_id: "Bia", _data: HOJE, _hora_inicio: "00:00", _hora_fim: "23:59", _motivo_codigo: "doenca" }]);
    expect(screen.queryByRole("list", { name: "Faltas por registar no RH" })).toBeNull();
    expect(await screen.findByTestId("decisao-falta")).toBeTruthy(); // agora vem do RH
    fireEvent.click(screen.getByRole("button", { name: "Anular a última" }));
    await waitFor(() => expect(screen.queryByTestId("decisao-falta")).toBeNull());
    expect(estado.rpc).toHaveBeenCalledWith("rpc_hr_falta_anular", expect.objectContaining({ _falta_id: "f1" }));
  });
  it("uma recusa do RH fica explicada na janela; sem permissão não há botão; sem trabalho a cobrir a falta regista-se na mesma", async () => {
    estado.trabalhoDaBia = true; estado.recusar = true; estado.perms.add("hr.assiduidade.faltas.edit");
    desenhar(<ComandoPagina />);
    const j = within(await abrirRegisto());
    fireEvent.change(j.getByLabelText("Motivo"), { target: { value: "outro" } });
    fireEvent.click(j.getByRole("button", { name: "Registar no RH" }));
    expect(await j.findByText("Não ficou: há horas trabalhadas registadas nesse período.")).toBeTruthy();
    fireEvent.click(j.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("list", { name: "Faltas por registar no RH" })).toBeTruthy();
    expect(screen.queryByText("O que já foi feito")).toBeNull();
    await dizer("a Ana faltou hoje");
    expect(screen.getByRole("list", { name: "Faltas por registar no RH" }).textContent).toContain("Ana falta hoje");
    cleanup(); estado.perms.delete("hr.assiduidade.faltas.edit");
    desenhar(<ComandoPagina />);
    await screen.findByRole("list", { name: "Faltas por registar no RH" });
    expect(screen.queryByRole("button", { name: "Registar no RH" })).toBeNull();
  });
  it("«E se…?» não grava nada; deitar fora repõe; ficar com isto grava", async () => {
    estado.trabalhoDaBia = true;
    desenhar(<ComandoPagina />);
    const ensaiar = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "E se…?" }));
      await dizer("e se a Bia faltar hoje");
      fireEvent.click(within(await screen.findByTestId("decisao-falta")).getByRole("button", { name: "Aprovar" }));
      await waitFor(() => expect(screen.queryByTestId("decisao-falta")).toBeNull());
      expect(screen.getByTestId("bmg-ensaio").textContent).toContain("1 mudança experimentada. Nada está gravado.");
    };
    await ensaiar();
    expect(movidos()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Deitar fora" }));
    expect(screen.queryByTestId("bmg-ensaio")).toBeNull();
    expect(screen.queryByRole("list", { name: "Faltas por registar no RH" })).toBeNull();
    await ensaiar();
    fireEvent.click(screen.getByRole("button", { name: "Ficar com isto" }));
    await waitFor(() => expect(screen.queryByTestId("bmg-ensaio")).toBeNull());
    expect(movidos()).toHaveLength(1);
    expect(screen.getByRole("list", { name: "Faltas por registar no RH" })).toBeTruthy();
  });
});

describe("botão «decisões»", () => {
  it("num edifício conta só as dele; sem permissão não aparece nem lê nada", async () => {
    desenhar(<BotaoDecisoes edificio={{ id: "e1", nome: "Edifício Sol" }} />);
    fireEvent.click(await screen.findByRole("button", { name: "1 decisão aqui" }, { timeout: 4000 }));
    expect(await screen.findByText("Decisões em Edifício Sol")).toBeTruthy();
    cleanup(); estado.perms.clear(); estado.rpc.mockClear();
    desenhar(<BotaoDecisoes />);
    await new Promise((r) => setTimeout(r, 900));
    expect(screen.queryByTestId("bmg-botao-decisoes")).toBeNull();
    expect(estado.rpc).not.toHaveBeenCalled();
  });
});
