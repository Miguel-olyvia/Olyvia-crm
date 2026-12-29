import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ meus: null as unknown, todos: null as unknown, ligado: vi.fn(), indicar: vi.fn(), tratar: vi.fn(), pagar: vi.fn() }));
vi.mock("@/hooks/bms/usePremiosBms", () => { const e = (f: unknown) => () => ({ mutateAsync: f, mutate: f, isPending: false }); return { useMeusPremios: () => ({ data: m.meus, error: null }), useTodosPremios: (l: boolean) => { m.ligado(l); return { data: m.todos, error: null }; }, useIndicar: e(m.indicar), useTratarIndicacao: e(m.tratar), usePagarPremios: e(m.pagar), useGravarRegras: e(vi.fn()), useAnularPremio: e(vi.fn()) }; });
vi.mock("@/hooks/bms/useBms", () => ({ useNegocios: () => ({ data: [] }) }));
vi.mock("@/hooks/bms/usePontoBms", () => ({ useEquipaPonto: () => ({ data: { pessoas: [] } }) }));
import { PaginaPremios } from "./PaginaPremios";
const regras = { ativo: true, pessoa_entrada: 25, pessoa_6m: 50, pessoa_12m: 25, cliente_pct: 20, cliente_meses: 1 };
const i = { id: "i", tipo: "cliente", nome: "Rui", empresa: "Hotel", servicos: [], criada_em: "2026-12-01T10:00:00Z", por_confirmar: true, recusada: false, motivo: null, pct: 20, meses: 1, entrou: false, saiu: false, assinou: false, fase: null, linhas: [{ marco: "cliente", numero: 1, quando: null, valor: 200, estado: "ganho", pago_em: null }],
  quem_id: "q", quem: "Ana Silva", quem_empresa: "BMClean", telefone: "912345678", email: null, nota: null, pista: "Já é cliente.", pessoa_id: null, pessoa_nome: null, negocio_id: null, negocio: null, fichas: null, negocios: [] };
const eu = { gere: false, regras, pessoa: { id: "q", nome: "Ana Silva", empresa: "BMClean" }, indicacoes: [] };
const abrir = (v = "") => render(<MemoryRouter initialEntries={[`/bmg/premios${v}`]}><PaginaPremios /></MemoryRouter>);
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
beforeEach(() => { m.meus = eu; m.todos = { regras, indicacoes: [i] }; for (const f of [m.ligado, m.indicar, m.tratar, m.pagar]) f.mockReset().mockResolvedValue(null); });
describe("prémios", () => {
  it("um colaborador só vê a sua carteira, mesmo com o endereço do painel", () => { abrir("?v=gerir"); expect(screen.getByRole("region", { name: "O meu dinheiro" })).toBeInTheDocument(); expect(m.ligado).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: "Painel" })).toBeNull(); });
  it("indica um cliente; sem a autorização não segue", async () => {
    abrir(); fireEvent.click(screen.getByRole("button", { name: /Indicar um cliente/ })); const j = within(screen.getByRole("dialog"));
    fireEvent.change(j.getByLabelText("Empresa ou edifício"), { target: { value: "Hotel" } }); fireEvent.change(j.getByLabelText("Com quem se fala"), { target: { value: "Rui" } }); fireEvent.change(j.getByLabelText("Telefone"), { target: { value: "912345678" } });
    fireEvent.click(j.getByRole("button", { name: "Indicar" })); expect(m.indicar).not.toHaveBeenCalled(); expect(j.getByRole("alert")).toHaveTextContent(/contacto/);
    fireEvent.click(j.getByRole("checkbox")); await act(async () => { fireEvent.click(j.getByRole("button", { name: "Indicar" })); }); expect(m.indicar.mock.calls[0]![0]).toMatchObject({ tipo: "cliente", nome: "Rui", empresa: "Hotel", autorizou: true });
  });
  it("quem gere e não tem ficha cai no painel, decide e paga o total que viu", async () => {
    m.meus = { ...eu, gere: true, pessoa: null }; abrir();
    fireEvent.click(screen.getByRole("button", { name: "Decidir" })); await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Criar uma lead nova" })); }); expect(m.tratar).toHaveBeenCalledWith({ id: "i", acao: "lead", alvo: undefined, motivo: undefined });
    fireEvent.click(screen.getByRole("button", { name: "Recusar" })); fireEvent.click(screen.getByRole("button", { name: "Recusar" })); expect(m.tratar).toHaveBeenCalledTimes(1); expect(screen.getByRole("alert")).toHaveTextContent("Diz porquê");
    fireEvent.click(screen.getByRole("button", { name: "Voltar" })); fireEvent.click(screen.getAllByRole("button", { name: "Fechar" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Pagar" })); await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Já paguei/ })); }); expect(m.pagar.mock.calls[0]![0]).toMatchObject({ quem: "q", total: 200 });
  });
  it("quem gere vê o exemplo de um técnico, e o que experimenta não se grava", () => {
    m.meus = { ...eu, gere: true, regras: { ...regras, cliente_pct: null } }; abrir(); fireEvent.click(screen.getByRole("button", { name: "Exemplo" }));
    expect(screen.getByRole("note")).toHaveTextContent(/nada fica gravado.*20 %/); expect(screen.getByRole("heading", { name: "Clínica do Jardim" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Indicar uma pessoa/ })); const j = within(screen.getByRole("dialog"));
    fireEvent.change(j.getByLabelText("Nome"), { target: { value: "Rita Nova" } }); fireEvent.change(j.getByLabelText("Telefone"), { target: { value: "912345678" } }); fireEvent.click(j.getByRole("checkbox")); fireEvent.click(j.getByRole("button", { name: "Indicar" }));
    expect(m.indicar).not.toHaveBeenCalled(); expect(screen.getByRole("heading", { name: "Rita Nova" })).toBeInTheDocument();
  });
  it("um colaborador não chega ao exemplo pelo endereço", () => { abrir("?v=exemplo"); expect(screen.queryByRole("note")).toBeNull(); expect(screen.queryByRole("button", { name: "Exemplo" })).toBeNull(); });
  it("sem o SQL diz qual falta", () => { m.meus = null; abrir(); expect(screen.getByText(/BMG 55/)).toBeInTheDocument(); });
});
