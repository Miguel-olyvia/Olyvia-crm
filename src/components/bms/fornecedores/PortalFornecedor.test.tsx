import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PortalFornecedor, type ChamarParceiro } from "./PortalFornecedor";
import type { TarefaParceiro, TecnicoFornecedor, VistaFornecedor } from "./regrasFornecedores";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const daqui = (h: number) => new Date(Date.now() + h * 36e5).toISOString();
const tec = (id: string, x: Partial<TecnicoFornecedor> = {}): TecnicoFornecedor => ({ id, pessoa_id: `p-${id}`, nome: `Técnico ${id}`, telefone: "910000000", email: null, servico: "manutencao", oficios: [], zona: null, estado: "aprovado", motivo: null, ligacao: null, ...x });
const tar = (id: string, x: Partial<TarefaParceiro> = {}): TarefaParceiro => ({ id, titulo: `Serviço ${id}`, servico: "manutencao", inicio_previsto: daqui(48), duracao_min: 60, estado: "atribuida", pessoa_id: "p-A", tecnico_nome: "Técnico A", checkin_em: null, checkout_em: null, notas_fecho: null, edificio: "Sede", morada: "Rua Um", ...x });
const vista = (x: Partial<VistaFornecedor> = {}): VistaFornecedor => ({ quem: "fornecedor", org: "o", ate: daqui(9999), fornecedor: { id: "f", nome: "Clima Exemplo", tipo: "fornecedor", contacto_nome: null, email: null, telefone: null, zona: null }, servicos: [], tecnicos: [], tarefas: [], ...x });
let agir: ReturnType<typeof vi.fn>;
const abrir = (v: VistaFornecedor) => {
  const chamar: ChamarParceiro = async (nome, a) => (nome === "bmg_beta_parceiro_ver" ? v : agir(a.p_acao, a.p_dados));
  return render(<QueryClientProvider client={new QueryClient()}><PortalFornecedor inicial={v} chamar={chamar} /></QueryClientProvider>);
};
beforeEach(() => { agir = vi.fn().mockResolvedValue({}); });

describe("o portal do fornecedor", () => {
  it("a primeira vez diz por onde começar", () => {
    abrir(vista());
    fireEvent.click(screen.getByRole("button", { name: /Juntar a equipa/ }));
    expect(screen.getByText("Quem trabalha convosco?")).toBeInTheDocument();
  });
  it("muda quem vai, só para quem faz o mesmo serviço", async () => {
    abrir(vista({ tecnicos: [tec("A"), tec("B"), tec("C", { servico: "limpeza" }), tec("D", { estado: "por_aprovar" })], tarefas: [tar("1")] }));
    fireEvent.click(screen.getByRole("button", { name: "Mudar o técnico de Serviço 1" }));
    const quem = within(screen.getByRole("group", { name: "Quem vai" }));
    expect(quem.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(quem.getByRole("button", { name: /Técnico B/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mudar" }));
    await waitFor(() => expect(agir).toHaveBeenCalledWith("passar", { tarefa_id: "1", id: "B" }));
  });
  it("não poder ir pede a razão, e se a base recusar a janela fica aberta a dizê-lo", async () => {
    agir.mockRejectedValue({ message: "BMS105: um serviço «Em curso» já não se devolve." });
    abrir(vista({ tecnicos: [tec("A")], tarefas: [tar("1")] }));
    fireEvent.click(screen.getByRole("button", { name: "Não podemos ir a Serviço 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Devolver o serviço" }));
    expect(screen.getByText("Falta dizer porquê.")).toBeInTheDocument();
    expect(agir).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Porquê"), { target: { value: "Sem ninguém" } });
    fireEvent.click(screen.getByRole("button", { name: "Devolver o serviço" }));
    expect(await screen.findByText("um serviço «Em curso» já não se devolve.", { exact: false })).toBeInTheDocument();
    expect(agir).toHaveBeenCalledWith("devolver", { tarefa_id: "1", motivo: "Sem ninguém" });
  });
  it("um serviço a decorrer já não se devolve nem muda de mãos", () => {
    abrir(vista({ tecnicos: [tec("A"), tec("B")], tarefas: [tar("1", { estado: "em_curso" })] }));
    expect(screen.getByText("A decorrer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Não podemos ir/ })).toBeNull();
  });
  it("a agenda de um técnico só se envia depois de aceite, e a ligação aparece para copiar", async () => {
    agir.mockResolvedValue({ codigo: "ab".repeat(32) });
    abrir(vista({ tecnicos: [tec("A"), tec("D", { estado: "por_aprovar" })] }));
    fireEvent.click(screen.getByRole("button", { name: /^Equipa/ }));
    expect(screen.queryByRole("button", { name: "Enviar a agenda a Técnico D" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enviar a agenda a Técnico A" }));
    fireEvent.click(screen.getByRole("button", { name: "Criar a ligação" }));
    expect(((await screen.findByLabelText("Ligação do portal")) as HTMLInputElement).value).toMatch(/\/bmg\/parceiro#(ab){32}$/);
  });

  const forn = (x: object) => ({ ...vista().fornecedor, vende_produtos: true, faz_servicos: false, ...x });
  const separadores = () => screen.getAllByRole("button").map((b) => b.textContent ?? "").filter((n) => /^(Agenda|Equipa|Serviços|Produtos|Dados)\d*$/.test(n)).map((n) => n.replace(/\d+$/, ""));
  it("cada um vê o que lhe diz respeito: quem vende, quem faz serviços e quem faz as duas coisas", () => {
    const { unmount } = abrir(vista({ fornecedor: forn({}), produtos: [] })); expect(separadores()).toEqual(["Produtos", "Dados"]); unmount();
    const b = abrir(vista({ fornecedor: forn({ vende_produtos: false, faz_servicos: true }), produtos: [] })); expect(separadores()).toEqual(["Agenda", "Equipa", "Serviços", "Dados"]); b.unmount();
    abrir(vista({ fornecedor: forn({ faz_servicos: true }), produtos: [] })); expect(separadores()).toEqual(["Agenda", "Equipa", "Serviços", "Produtos", "Dados"]);
  });
  it("cola a lista de preços e só segue o que se percebeu", async () => {
    agir.mockResolvedValue({ novos: 2, mudados: 0, iguais: 0 });
    abrir(vista({ fornecedor: forn({}), produtos: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Colar lista" }));
    fireEvent.change(within(screen.getByRole("dialog")).getByRole("textbox"), { target: { value: "Ref\tNome\tPreço\nP1\tPapel jumbo\t8,87\nL1\tLuva M\t2,48" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar 2 produtos" }));
    await waitFor(() => expect(agir).toHaveBeenCalledWith("produtos", { lista: [{ nome: "Papel jumbo", referencia: "P1", preco: 8.87, sugestao: "higiene" }, { nome: "Luva M", referencia: "L1", preco: 2.48, sugestao: "protecao" }] }));
  });
});
