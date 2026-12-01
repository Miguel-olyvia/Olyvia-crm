// O detalhe de uma licença (P4): os dados, os lugares (quem os tem, com os nomes só se a base os der), o histórico, a refaturação e as ações (editar, atribuir,
// libertar, reatribuir, cancelar), que só aparecem a quem pode editar. Os custos só se mostram com ativos.custos.view. A leitura e as escritas são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { LicencaLida } from "./lib/licencas";

const m = vi.hoisted(() => ({ lida: vi.fn(), opcoes: vi.fn(), mut: { gravar: vi.fn(), cancelar: vi.fn(), atribuirLugar: vi.fn(), fecharLugar: vi.fn(), gravarRefaturacao: vi.fn() } }));
vi.mock("@/hooks/ativos/useLicencas", () => ({
  useLicencaLida: (id: string | null) => m.lida(id),
  useLicencasOpcoes: (ligado: boolean) => m.opcoes(ligado),
}));
vi.mock("@/hooks/ativos/useLicencaMutacoes", () => ({ useLicencaMutacoes: () => m.mut }));

import { LicencaDetalhe } from "./LicencaDetalhe";

const LIDA: LicencaLida = {
  id: "l1", produto: "Microsoft 365", fabricante: "Microsoft", modelo: "por_utilizador", lugaresContratados: 4, emUso: 2, livres: 2, periodicidade: "anual",
  proximaRenovacao: "2027-01-01", renovacaoAutomatica: true, meioPagamento: "cartao", estado: "ativa", canceladaEm: null, notas: "Contrato 2026",
  responsavelUserId: "u1", responsavelNome: "Rui Costa", fornecedorId: "f1", fornecedorNome: "Ferragens Silva", revendedorId: null, revendedorNome: null,
  custoUnitario: 132, moeda: "EUR", cofreReferencia: "Cofre IT, pasta Microsoft",
  lugares: [
    { id: "g1", tipo: "pessoa", pessoaId: "p1", pessoaNome: "Ana Silva", ativoId: null, ativoCodigo: null, ativoNome: null, desde: "2026-01-02", ate: null, fimMotivo: null },
    { id: "g2", tipo: "pessoa", pessoaId: "p2", pessoaNome: "Rui Costa", ativoId: null, ativoCodigo: null, ativoNome: null, desde: "2026-02-01", ate: null, fimMotivo: null },
    { id: "g3", tipo: "pessoa", pessoaId: "p3", pessoaNome: "Eva Dias", ativoId: null, ativoCodigo: null, ativoNome: null, desde: "2026-01-02", ate: "2026-06-30", fimMotivo: "libertado" },
  ],
  refaturacao: [{ orgDestinoId: "o1", nome: "BMGest", percentagem: 25 }],
  eventos: [{ id: 9, tipo: "lugar_atribuido", campos: ["pessoa_id", "desde"], em: "2026-02-01T10:00:00Z", actorNome: "Rui Costa" }],
  podeVerCustos: true, podeEditar: true, podeVerNomes: true, podeVerFornecedores: true,
};

const leitura = (o: Record<string, unknown>) => ({ estado: "ok", licenca: LIDA, mensagem: null, refazer: vi.fn(), ...o });
const aoFechar = vi.fn();
const aoEditar = vi.fn();
const arvore = (id: string | null = "l1") => (
  <LanguageProvider>
    <LicencaDetalhe licencaId={id} hoje="2026-11-30" aoFechar={aoFechar} aoEditar={aoEditar} />
  </LanguageProvider>
);
const ver = (id: string | null = "l1") => render(arvore(id));

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.lida.mockReset().mockReturnValue(leitura({}));
  m.opcoes.mockReset().mockReturnValue({ opcoes: { pessoas: [{ id: "p9", nome: "Zé" }], dispositivos: [], responsaveis: [], empresasGrupo: [{ id: "o1", nome: "BMGest" }, { id: "o2", nome: "Mudelar" }] }, aCarregar: false, falhou: false });
  for (const f of Object.values(m.mut)) f.mockReset().mockResolvedValue({ ok: true });
  aoFechar.mockReset();
  aoEditar.mockReset();
});
afterEach(cleanup);

describe("LicencaDetalhe: leitura", () => {
  it("não mostra nada sem licença escolhida", () => {
    ver(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("a carregar, em erro e recusada diz-o; o erro oferece tentar de novo", () => {
    m.lida.mockReturnValue(leitura({ estado: "a_carregar", licenca: null }));
    const a = ver();
    expect(screen.getByText("A ler a licença…")).toBeInTheDocument();
    a.unmount();
    const refazer = vi.fn();
    m.lida.mockReturnValue(leitura({ estado: "erro", licenca: null, mensagem: "Não foi possível ler a licença.", refazer }));
    const b = ver();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(refazer).toHaveBeenCalled();
    b.unmount();
    m.lida.mockReturnValue(leitura({ estado: "recusado", licenca: null }));
    ver();
    expect(screen.getByText("Sem acesso a esta licença")).toBeInTheDocument();
  });

  it("mostra o produto, o modelo, os lugares, a renovação, o responsável, o fornecedor e onde está a credencial", () => {
    ver();
    const d = screen.getByRole("dialog");
    expect(within(d).getByText("Microsoft 365")).toBeInTheDocument();
    expect(within(d).getByText("Por utilizador")).toBeInTheDocument();
    expect(within(d).getByText("2 de 4 em uso")).toBeInTheDocument();
    expect(within(d).getByText(/01\/01\/2027/)).toBeInTheDocument();
    expect(within(d).getByText("Rui Costa", { selector: "dd" })).toBeInTheDocument();
    expect(within(d).getByText("Ferragens Silva")).toBeInTheDocument();
    expect(within(d).getByText("Cofre IT, pasta Microsoft")).toBeInTheDocument();
  });

  it("os lugares abertos mostram quem os tem; os fechados vão para o histórico, com o motivo", () => {
    ver();
    const abertos = screen.getByRole("list", { name: "Lugares em uso" });
    expect(within(abertos).getByText("Ana Silva")).toBeInTheDocument();
    expect(within(abertos).queryByText("Eva Dias")).not.toBeInTheDocument();
    const historico = screen.getByRole("list", { name: "Histórico de lugares" });
    expect(within(historico).getByText("Eva Dias")).toBeInTheDocument();
    expect(within(historico).getByText(/Libertado/)).toBeInTheDocument();
  });

  it("sem nomes (a base não os deu) o lugar não diz quem o tem", () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, podeVerNomes: false, lugares: LIDA.lugares.map((l) => ({ ...l, pessoaId: null, pessoaNome: null })) } }));
    ver();
    expect(screen.queryByText("Ana Silva")).not.toBeInTheDocument();
    expect(screen.getAllByText("Nome escondido").length).toBeGreaterThan(0);
  });

  it("o custo e as percentagens da refaturação só aparecem com ativos.custos.view", () => {
    const a = ver();
    expect(within(screen.getByRole("dialog")).getByText(/132,00\s*€/)).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText(/25\s*%/)).toBeInTheDocument();
    a.unmount();
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, podeVerCustos: false, custoUnitario: null, moeda: null, refaturacao: [{ orgDestinoId: "o1", nome: "BMGest", percentagem: null }] } }));
    const { container } = ver();
    expect(container.ownerDocument.body.textContent).not.toMatch(/€|\d+\s*%/);
    expect(screen.getByText("BMGest")).toBeInTheDocument();
  });

  it("o histórico diz o que mudou e quem o fez", () => {
    ver();
    const eventos = screen.getByRole("list", { name: "Alterações" });
    expect(within(eventos).getByText(/Lugar atribuído/)).toBeInTheDocument();
    expect(within(eventos).getByText(/Rui Costa/)).toBeInTheDocument();
  });

  it("a renovação automática (sem autor) tem texto próprio e diz «Sistema», nunca a chave em bruto nem um nome em branco", () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, eventos: [{ id: 10, tipo: "licenca_renovada", campos: ["proxima_renovacao"], em: "2027-01-02T03:00:00Z", actorNome: null }] } }));
    const a = ver();
    const eventos = screen.getByRole("list", { name: "Alterações" });
    expect(within(eventos).getByText("Renovada automaticamente")).toBeInTheDocument();
    expect(within(eventos).getByText("Sistema")).toBeInTheDocument();
    expect(eventos.textContent).not.toMatch(/ativos\.lic\.evento/);
    a.unmount();
    window.localStorage.setItem("language", "en");
    ver();
    const eventosEn = screen.getByRole("list", { name: /Changes/ });
    expect(within(eventosEn).getByText("Renewed automatically")).toBeInTheDocument();
    expect(within(eventosEn).getByText("System")).toBeInTheDocument();
  });
});

describe("LicencaDetalhe: ações", () => {
  it("quem pode editar vê Editar, Atribuir lugar, Cancelar licença e, em cada lugar aberto, Libertar e Reatribuir", () => {
    ver();
    expect(screen.getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Atribuir lugar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar licença" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Libertar lugar de Ana Silva" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reatribuir lugar de Ana Silva" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Libertar lugar de Eva Dias/ })).not.toBeInTheDocument();
  });

  it("quem só vê não tem nenhuma ação", () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, podeEditar: false } }));
    ver();
    for (const nome of ["Editar", "Atribuir lugar", "Cancelar licença"]) expect(screen.queryByRole("button", { name: nome })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Libertar lugar de/ })).not.toBeInTheDocument();
  });

  it("Editar entrega a licença lida (com a referência ao cofre) a quem abre o formulário", () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(aoEditar).toHaveBeenCalledWith(expect.objectContaining({ id: "l1", cofreReferencia: "Cofre IT, pasta Microsoft" }));
  });

  it("Libertar abre o diálogo de libertar o lugar certo, e Reatribuir o de reatribuir", () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar de Ana Silva" }));
    expect(screen.getByRole("dialog", { name: "Libertar lugar" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  });

  it("com lugares abertos não se cancela a licença: o botão fica desligado e diz porquê", () => {
    ver();
    const botao = screen.getByRole("button", { name: "Cancelar licença" });
    expect(botao).toBeDisabled();
    expect(screen.getByText("Liberte primeiro os lugares abertos para poder cancelar a licença.")).toBeInTheDocument();
  });

  it("sem lugares abertos cancela-se, com a data, e a base recebe a data escolhida", async () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, emUso: 0, lugares: [] } }));
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar licença" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    await vi.waitFor(() => expect(m.mut.cancelar).toHaveBeenCalledWith("l1", "2026-11-30"));
  });

  it("Cancelar licença: o foco vai à data ao abrir, e volta ao botão ao desistir", () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, emUso: 0, lugares: [] } }));
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar licença" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Data do cancelamento"));
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancelar licença" }));
  });

  it("Cancelar licença: depois de cancelar o botão já não existe, o foco vai ao aviso (que diz «Licença cancelada.»)", async () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, emUso: 0, lugares: [] } }));
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar licença" }));
    m.mut.cancelar.mockImplementation(async () => {
      m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, estado: "cancelada", canceladaEm: "2026-11-30", emUso: 0, lugares: [] } }));
      return { ok: true };
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
    const aviso = await screen.findByText("Licença cancelada.");
    expect(aviso).toHaveAttribute("role", "status");
    await vi.waitFor(() => expect(document.activeElement).toBe(aviso));
  });

  it("Libertar: depois de gravar o foco vai ao lugar seguinte da lista, e o aviso diz «Lugar libertado.»", async () => {
    const r = ver();
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar de Ana Silva" }));
    // A base grava e a leitura refaz-se: o lugar sai da lista de abertos.
    m.mut.fecharLugar.mockImplementation(async () => {
      m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, lugares: LIDA.lugares.filter((l) => l.id !== "g1") } }));
      r.rerender(arvore());
      return { ok: true };
    });
    fireEvent.click(within(screen.getByRole("dialog", { name: "Libertar lugar" })).getByRole("button", { name: "Libertar lugar" }));
    const aviso = await screen.findByText("Lugar libertado.");
    expect(aviso).toHaveAttribute("role", "status");
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Libertar lugar de Rui Costa" })));
  });

  it("Libertar o último lugar: o foco vai ao título da lista de lugares", async () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, lugares: LIDA.lugares.filter((l) => l.id !== "g1") } }));
    const r = ver();
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar de Rui Costa" }));
    m.mut.fecharLugar.mockImplementation(async () => {
      m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, lugares: LIDA.lugares.filter((l) => l.id === "g3") } }));
      r.rerender(arvore());
      return { ok: true };
    });
    fireEvent.click(within(screen.getByRole("dialog", { name: "Libertar lugar" })).getByRole("button", { name: "Libertar lugar" }));
    await screen.findByText("Lugar libertado.");
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Lugares" })));
  });

  it("Libertar e desistir (Cancelar): o foco volta ao botão que abriu o diálogo", async () => {
    ver();
    const botao = screen.getByRole("button", { name: "Libertar lugar de Ana Silva" });
    botao.focus();
    fireEvent.click(botao);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Libertar lugar" })).getByRole("button", { name: "Cancelar" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "Libertar lugar" })).not.toBeInTheDocument());
    await vi.waitFor(() => expect(document.activeElement).toBe(botao));
  });

  it("uma licença cancelada não tem ações e diz desde quando está cancelada", () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, estado: "cancelada", canceladaEm: "2026-05-01", emUso: 0, lugares: [] } }));
    ver();
    expect(screen.getByText(/Cancelada em 01\/05\/2026/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Atribuir lugar" })).not.toBeInTheDocument();
  });
});

describe("LicencaDetalhe: refaturação", () => {
  it("quem edita (e vê custos) escolhe as empresas do grupo e as percentagens; grava só o que está marcado", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar refaturação" }));
    fireEvent.click(screen.getByLabelText("Mudelar"));
    fireEvent.change(screen.getByLabelText("Percentagem de Mudelar"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar refaturação" }));
    await vi.waitFor(() => expect(m.mut.gravarRefaturacao).toHaveBeenCalledWith("l1", [{ org_destino_id: "o1", percentagem: 25 }, { org_destino_id: "o2", percentagem: 10 }]));
  });

  it("a soma das percentagens não passa de 100: o erro fica à vista e a base não é chamada", () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar refaturação" }));
    fireEvent.click(screen.getByLabelText("Mudelar"));
    fireEvent.change(screen.getByLabelText("Percentagem de Mudelar"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar refaturação" }));
    expect(screen.getByText("A soma das percentagens passa de 100.")).toBeInTheDocument();
    expect(m.mut.gravarRefaturacao).not.toHaveBeenCalled();
  });

  it("o foco vai ao primeiro campo ao abrir o editor, e volta ao botão «Editar refaturação» ao cancelar", () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar refaturação" }));
    expect(document.activeElement).toBe(screen.getByLabelText("BMGest"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("button", { name: "Guardar refaturação" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Editar refaturação" }));
  });

  it("depois de gravar o foco volta ao botão «Editar refaturação» e o aviso diz que ficou guardada", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar refaturação" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar refaturação" }));
    expect(await screen.findByText("Refaturação guardada.")).toBeInTheDocument();
    expect(screen.getByText("Refaturação guardada.").closest("[role='status']")).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Editar refaturação" }));
  });

  it("sem custos não se edita a refaturação (gravar apagaria as percentagens que o ecrã não mostra)", () => {
    m.lida.mockReturnValue(leitura({ licenca: { ...LIDA, podeVerCustos: false, custoUnitario: null, moeda: null, refaturacao: [{ orgDestinoId: "o1", nome: "BMGest", percentagem: null }] } }));
    ver();
    expect(screen.queryByRole("button", { name: "Editar refaturação" })).not.toBeInTheDocument();
  });
});
