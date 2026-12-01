// P9: «Os meus equipamentos» na área de quem trabalha (a secção «Eu»): o que a empresa entregou a quem está a usar a aplicação (equipamentos com o estado do termo, licenças, linhas e
// viaturas), sem NENHUM custo, e o botão «Reportar avaria» só nos equipamentos. A leitura e a escrita são simuladas; os estados (a carregar, sem ficha, sem acesso, indisponível, erro,
// vazio) têm texto próprio.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { MeusEquipamentos as Dados } from "./lib/meusEquipamentos";

const m = vi.hoisted(() => ({ leitura: vi.fn(), reportar: vi.fn(), refazer: vi.fn() }));
vi.mock("@/hooks/ativos/useMeusEquipamentos", () => ({
  useMeusEquipamentos: () => m.leitura(),
  useReportarAvaria: () => ({ reportar: m.reportar }),
}));

import { MeusEquipamentos } from "./MeusEquipamentos";

const DADOS: Dados = {
  temFicha: true,
  ativos: [
    { id: "a1", codigo: "PES-0001", nome: "Portátil Dell", tipo: "portatil", numSerie: "SN-123", desde: "2026-03-01", termo: "assinado" },
    { id: "a2", codigo: null, nome: "Telemóvel Samsung", tipo: "telemovel", numSerie: null, desde: "2026-04-15", termo: "por_assinar" },
    { id: "a3", codigo: "PES-0003", nome: "Capacete", tipo: "outro", numSerie: null, desde: "2026-05-01", termo: null },
  ],
  licencas: [{ id: "l1", produto: "Microsoft 365", desde: "2026-01-02" }],
  linhas: [{ id: "n1", numero: "+351912345678", operador: "MEO", desde: "2026-02-01" }],
  viaturas: [{ id: "v1", matricula: "AA-00-BB", descricao: "Renault Clio", codigo: "VIA-0001", desde: "2026-05-01" }],
};
const VAZIO: Dados = { temFicha: true, ativos: [], licencas: [], linhas: [], viaturas: [] };

const lida = (dados: Dados | null, estado: string = "ok", mensagem: string | null = null) => ({ estado, dados, mensagem, aAtualizar: false, refazer: m.refazer });
const abrir = () => render(<LanguageProvider><MeusEquipamentos /></LanguageProvider>);

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.leitura.mockReset().mockReturnValue(lida(DADOS));
  m.reportar.mockReset().mockResolvedValue({ ok: true, avisados: 2 });
  m.refazer.mockReset();
});
afterEach(cleanup);

describe("os estados de leitura", () => {
  it("a carregar: diz que está a carregar e não mostra listas", () => {
    m.leitura.mockReturnValue(lida(null, "a_carregar"));
    abrir();
    expect(screen.getByRole("heading", { level: 1, name: "Os meus equipamentos" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/A carregar/);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("sem ficha de RH ligada à conta: explica e manda falar com o RH", () => {
    m.leitura.mockReturnValue(lida({ ...VAZIO, temFicha: false }));
    abrir();
    expect(screen.getByText(/ainda não está ligada a uma ficha de RH/)).toBeInTheDocument();
    expect(screen.queryByText("Não tem equipamentos atribuídos")).not.toBeInTheDocument();
  });

  it("recusado, indisponível e erro têm texto próprio; o erro deixa tentar outra vez", () => {
    m.leitura.mockReturnValue(lida(null, "recusado"));
    const { unmount } = abrir();
    expect(screen.getByText("Não tem acesso a esta secção.")).toBeInTheDocument();
    unmount();
    m.leitura.mockReturnValue(lida(null, "indisponivel"));
    const b = abrir();
    expect(screen.getByText("Esta secção ainda não está disponível.")).toBeInTheDocument();
    b.unmount();
    m.leitura.mockReturnValue(lida(null, "erro", "Não foi possível ler os seus equipamentos. Tente outra vez."));
    abrir();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler os seus equipamentos");
    fireEvent.click(screen.getByRole("button", { name: "Tentar outra vez" }));
    expect(m.refazer).toHaveBeenCalledTimes(1);
  });

  it("com ficha mas sem nada atribuído: estado vazio com texto, sem secções", () => {
    m.leitura.mockReturnValue(lida(VAZIO));
    abrir();
    expect(screen.getByText("Não tem equipamentos atribuídos")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
  });
});

describe("a lista", () => {
  it("mostra as quatro secções, cada uma só se tiver itens, com o que interessa a quem os tem", () => {
    abrir();
    for (const s of ["Equipamentos", "Licenças de software", "Linhas de telemóvel", "Viaturas"]) expect(screen.getByRole("heading", { level: 2, name: s })).toBeInTheDocument();
    expect(screen.getByText("Portátil Dell")).toBeInTheDocument();
    expect(screen.getByText("PES-0001 · Portátil")).toBeInTheDocument();
    expect(screen.getByText(/SN-123/)).toBeInTheDocument();
    expect(screen.getByText("Microsoft 365")).toBeInTheDocument();
    expect(screen.getByText("+351912345678")).toBeInTheDocument();
    expect(screen.getByText(/MEO/)).toBeInTheDocument();
    expect(screen.getByText("AA-00-BB")).toBeInTheDocument();
    expect(screen.getByText(/Renault Clio/)).toBeInTheDocument();
    expect(screen.getAllByText(/Desde 01\/03\/2026/).length).toBeGreaterThan(0);
  });

  it("não mostra uma secção vazia", () => {
    m.leitura.mockReturnValue(lida({ ...DADOS, licencas: [], linhas: [], viaturas: [] }));
    abrir();
    expect(screen.getByRole("heading", { level: 2, name: "Equipamentos" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Licenças de software" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Linhas de telemóvel" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Viaturas" })).not.toBeInTheDocument();
  });

  it("o estado do termo diz-se por texto (assinado, por assinar) e sem termo não diz nada", () => {
    abrir();
    const portatil = screen.getByText("Portátil Dell").closest("li") as HTMLElement;
    const telemovel = screen.getByText("Telemóvel Samsung").closest("li") as HTMLElement;
    const capacete = screen.getByText("Capacete").closest("li") as HTMLElement;
    expect(within(portatil).getByText("Termo assinado")).toBeInTheDocument();
    expect(within(telemovel).getByText("Termo por assinar")).toBeInTheDocument();
    expect(within(capacete).queryByText(/Termo/)).not.toBeInTheDocument();
  });

  it("NUNCA mostra custos: nenhum símbolo de moeda nem palavra de preço, renda ou mensalidade", () => {
    const { container } = abrir();
    const texto = container.textContent ?? "";
    expect(texto).not.toMatch(/€|EUR|\$|USD|preço|renda|mensalidade|custo|valor/i);
  });
});

describe("reportar avaria", () => {
  it("só os equipamentos têm o botão (um por equipamento, com o nome no nome acessível); licenças, linhas e viaturas não", () => {
    abrir();
    const botoes = screen.getAllByRole("button", { name: /^Reportar avaria: / });
    expect(botoes.map((b) => b.getAttribute("aria-label"))).toEqual(["Reportar avaria: Portátil Dell", "Reportar avaria: Telemóvel Samsung", "Reportar avaria: Capacete"]);
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("abre o diálogo com o nome do equipamento; sem descrição não chama a base e põe o erro no campo", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Portátil Dell" }));
    const dialogo = await screen.findByRole("dialog", { name: "Reportar uma avaria" });
    expect(within(dialogo).getByText(/Portátil Dell/)).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Enviar aviso" }));
    expect(await within(dialogo).findByText("Descreva o problema (entre 5 e 500 caracteres).")).toBeInTheDocument();
    expect(within(dialogo).getByLabelText("O que se passa?")).toHaveAttribute("aria-invalid", "true");
    expect(m.reportar).not.toHaveBeenCalled();
  });

  it("uma descrição curta demais também não segue", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Capacete" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText("O que se passa?"), { target: { value: "  ab  " } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Enviar aviso" }));
    expect(await within(dialogo).findByText("Descreva o problema (entre 5 e 500 caracteres).")).toBeInTheDocument();
    expect(m.reportar).not.toHaveBeenCalled();
  });

  it("envia o ativo certo com a descrição, fecha o diálogo e diz quantas pessoas foram avisadas", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Telemóvel Samsung" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText("O que se passa?"), { target: { value: "O ecrã não acende" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Enviar aviso" }));
    await waitFor(() => expect(m.reportar).toHaveBeenCalledWith("a2", "O ecrã não acende"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("Avaria reportada. 2 pessoas foram avisadas.");
  });

  it("se ninguém foi avisado diz-o, para a pessoa falar com o responsável", async () => {
    m.reportar.mockResolvedValue({ ok: true, avisados: 0 });
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Capacete" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText("O que se passa?"), { target: { value: "Partido ao meio" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Enviar aviso" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/ninguém tem a função de a receber/));
  });

  it("uma recusa da base mostra a mensagem no diálogo, que fica aberto com o texto escrito", async () => {
    m.reportar.mockResolvedValue({ ok: false, codigo: "ATV84", mensagem: "Não foi possível reportar: o equipamento já não está consigo." });
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Portátil Dell" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText("O que se passa?"), { target: { value: "Bateria inchada" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Enviar aviso" }));
    expect(await within(dialogo).findByRole("alert")).toHaveTextContent("o equipamento já não está consigo");
    expect(within(dialogo).getByLabelText("O que se passa?")).toHaveValue("Bateria inchada");
  });

  it("o botão de fechar do diálogo tem nome traduzido (nunca «Close»), em pt e em en", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Portátil Dell" }));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByRole("button", { name: "Fechar" })).toBeInTheDocument();
    expect(within(dialogo).queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    cleanup();
    window.localStorage.setItem("language", "en");
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Report a fault: Portátil Dell" }));
    const dialogoEn = await screen.findByRole("dialog");
    expect(within(dialogoEn).getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("com a descrição inválida o foco vai para o campo, que fica descrito pelo erro (o leitor de ecrã lê-o)", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Portátil Dell" }));
    const dialogo = await screen.findByRole("dialog");
    const enviar = within(dialogo).getByRole("button", { name: "Enviar aviso" });
    enviar.focus();
    fireEvent.click(enviar);
    const campo = within(dialogo).getByLabelText("O que se passa?");
    await waitFor(() => expect(campo).toHaveFocus());
    expect(campo).toHaveAccessibleDescription("Descreva o problema (entre 5 e 500 caracteres).");
  });

  it("a confirmação vive num role=status sempre montado (vazio até haver o que dizer), recebe o foco quando a avaria é enviada e limpa-se na ação seguinte", async () => {
    abrir();
    const estado = screen.getByRole("status");
    expect(estado).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Telemóvel Samsung" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText("O que se passa?"), { target: { value: "O ecrã não acende" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Enviar aviso" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // O mesmo elemento (já montado antes), agora com a confirmação, e é para ele que vai o foco.
    expect(screen.getByRole("status")).toBe(estado);
    expect(estado).toHaveTextContent("Avaria reportada. 2 pessoas foram avisadas.");
    await waitFor(() => expect(estado).toHaveFocus());
    // Na ação seguinte (abrir outra avaria) a confirmação desaparece.
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Capacete" }));
    expect(estado).toBeEmptyDOMElement();
  });

  it("Cancelar fecha sem chamar a base; reabrir mostra o campo vazio", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Portátil Dell" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText("O que se passa?"), { target: { value: "Qualquer coisa" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(m.reportar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Portátil Dell" }));
    expect(await screen.findByLabelText("O que se passa?")).toHaveValue("");
  });

  it("um segundo clique antes da resposta não envia duas vezes", async () => {
    let resolver: (v: unknown) => void = () => undefined;
    m.reportar.mockReturnValue(new Promise((r) => { resolver = r; }));
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reportar avaria: Portátil Dell" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText("O que se passa?"), { target: { value: "Não carrega" } });
    const enviar = within(dialogo).getByRole("button", { name: "Enviar aviso" });
    fireEvent.click(enviar);
    fireEvent.click(enviar);
    expect(m.reportar).toHaveBeenCalledTimes(1);
    resolver({ ok: true, avisados: 1 });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Avaria reportada. 1 pessoa foi avisada."));
  });
});
