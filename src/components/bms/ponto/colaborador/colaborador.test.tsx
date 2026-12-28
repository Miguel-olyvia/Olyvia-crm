import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ userType: "colaborador_ponto" as string, picar: vi.fn(), posicao: vi.fn() }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompanyOpcional: () => ({ userType: f.userType }), useCompany: () => ({ activeCompany: { id: "o" }, companies: [] }) }));
vi.mock("./EcraColaborador", () => ({ default: () => <p>o botão</p> }));
vi.mock("@/hooks/bms/usePontoBms", () => ({ usePicar: () => ({ mutateAsync: f.picar, isPending: false }), lerPosicao: f.posicao }));
import type { MeuPonto, Picagem } from "../regrasPonto";
import { BotaoPonto } from "../BotaoPonto";
import { DESCANSO_MS } from "../usarMarcacao";
import { SoColaborador } from "./SoColaborador";
import { emailCerto, erroDoLink, linkDoPonto, mensagemDoPonto } from "./regrasAcesso";

const abrir = (em: string) => render(<MemoryRouter initialEntries={[em]}><SoColaborador><p>a app</p></SoColaborador></MemoryRouter>);
describe("a conta que só marca o ponto", () => {
  beforeEach(() => { f.userType = "colaborador_ponto"; });
  it.each(["/home", "/bmg/clientes", "/bmg/ponto", "/negocios", "/bmg/entrarX"])("em %s vê só o botão", async (em) => { abrir(em); expect(await screen.findByText("o botão")).toBeInTheDocument(); expect(screen.queryByText("a app")).toBeNull(); });
  it.each(["/auth", "/reset-password", "/bmg/entrar", "/"])("%s continua a abrir", (em) => { abrir(em); expect(screen.getByText("a app")).toBeInTheDocument(); });
  it("as outras contas não mudam", () => { f.userType = "org_admin"; abrir("/bmg/clientes"); expect(screen.getByText("a app")).toBeInTheDocument(); });
});

const agora = new Date("2026-12-28T10:00:00Z"), pic = (sentido: Picagem["sentido"], momento: string): Picagem => ({ id: momento, sentido, momento, depois: false, com_posicao: true, sitio: { nome: "Sede", distancia_m: 10 } });
const dados = (picagens: Picagem[]): MeuPonto => ({ agora: agora.toISOString(), pessoa: { id: "p", nome: "Ana", empresa_id: "o", empresa_nome: "BMClean" }, turnos: [], picagens });
describe("o botão", () => {
  beforeEach(() => { vi.useFakeTimers(); f.picar.mockReset().mockResolvedValue({}); f.posicao.mockReset().mockResolvedValue({ ok: { lat: 1, lng: 2, precisao: 5 } }); });
  afterEach(() => vi.useRealTimers());
  const tocar = async (nome: RegExp) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name: nome })); await Promise.resolve(); await Promise.resolve(); }); };
  it("marca a entrada com a posição, e um segundo toque logo a seguir não marca nada", async () => {
    render(<BotaoPonto dados={dados([])} agora={agora} />);
    await tocar(/marcar entrada/i);
    expect(f.picar).toHaveBeenCalledWith({ sentido: "entrada", posicao: { lat: 1, lng: 2, precisao: 5 } });
    const b = screen.getByRole("button", { name: /entrada marcada/i });
    expect(b).toBeDisabled(); fireEvent.click(b); expect(f.picar).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(DESCANSO_MS); });
    expect(screen.getByRole("button", { name: /marcar entrada/i })).toBeEnabled();
  });
  it("dentro do serviço, marca a saída", async () => { render(<BotaoPonto dados={dados([pic("entrada", "2026-12-28T08:00:00Z")])} agora={agora} />); await tocar(/marcar saída/i); expect(f.picar.mock.calls[0]![0].sentido).toBe("saida"); });
  it("sem localização não marca sozinho: pergunta", async () => {
    f.posicao.mockResolvedValue({ erro: "negada" });
    render(<BotaoPonto dados={dados([])} agora={agora} />); await tocar(/marcar entrada/i);
    expect(f.picar).not.toHaveBeenCalled(); await tocar(/sem localização/i); expect(f.picar).toHaveBeenCalledWith({ sentido: "entrada", posicao: null });
  });
  it("uma saída de ontem por marcar pede a hora", () => { render(<BotaoPonto dados={dados([pic("entrada", "2026-12-27T08:00:00Z")])} agora={agora} />); expect(screen.getByLabelText(/A que horas saíste/i)).toBeInTheDocument(); });
});

it("o link leva o código depois do #, e a mensagem leva o link", () => {
  const l = linkDoPonto("abc", "https://x.pt"); expect(l).toBe("https://x.pt/bmg/entrar#abc");
  expect(mensagemDoPonto("Ana Maria", "BMClean", l)).toMatch(/^Olá Ana, .*BMClean[\s\S]*https:\/\/x\.pt\/bmg\/entrar#abc/);
  expect([emailCerto("a@b.pt"), emailCerto("a@b"), emailCerto("")]).toEqual([true, false, false]);
  expect(erroDoLink({ message: "link_expirado" })).toMatch(/prazo/); expect(erroDoLink(new TypeError("Failed to fetch"))).toMatch(/rede/);
});
