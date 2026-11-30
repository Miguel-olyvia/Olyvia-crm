// O separador «Licenças» dos Ativos (P4): a lista com a pesquisa e o filtro das canceladas, o botão de registar só para quem pode editar (a base diz), e o
// cliente tolerante (a RPC por aplicar, a recusa e o defeito dizem-no, sem bloquear o resto do ecrã). A leitura é simulada; o formulário e o detalhe também.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { LicencaLista, LicencasLidas } from "./lib/licencas";

const m = vi.hoisted(() => ({ leitura: {} as Record<string, unknown>, chamadas: vi.fn(), detalhe: vi.fn(), folha: vi.fn() }));
vi.mock("@/hooks/ativos/useLicencas", () => ({
  useLicencas: (o: unknown) => { m.chamadas(o); return m.leitura; },
}));
vi.mock("./LicencaDetalhe", () => ({ LicencaDetalhe: (p: { licencaId: string | null }) => { m.detalhe(p); return p.licencaId ? <div data-testid="detalhe">{p.licencaId}</div> : null; } }));
vi.mock("./LicencaSheet", () => ({ LicencaSheet: (p: { aberto: boolean; licenca: { id: string } | null }) => { m.folha(p); return p.aberto ? <div data-testid="folha">{p.licenca?.id ?? "nova"}</div> : null; } }));

import { LicencasPainel } from "./LicencasPainel";

const lic = (o: Partial<LicencaLista> = {}): LicencaLista => ({
  id: "l1", produto: "Microsoft 365", fabricante: "Microsoft", modelo: "por_utilizador", lugaresContratados: 4, emUso: 3, livres: 1, periodicidade: "anual",
  proximaRenovacao: "2027-06-01", renovacaoAutomatica: false, meioPagamento: null, estado: "ativa", canceladaEm: null, notas: null, responsavelUserId: null, responsavelNome: null,
  fornecedorId: null, fornecedorNome: null, revendedorId: null, revendedorNome: null, custoUnitario: 132, moeda: "EUR", ...o,
});
const DADOS: LicencasLidas = {
  licencas: [lic(), lic({ id: "l2", produto: "Runway", fabricante: null, modelo: "conta_empresa", lugaresContratados: null, emUso: 0, livres: null, periodicidade: "mensal", custoUnitario: 35, moeda: "USD" })],
  total: 2, truncado: false, podeVerCustos: true, podeEditar: true, podeVerFornecedores: true,
};
const leitura = (p: Record<string, unknown>) => { m.leitura = { estado: "ok", dados: DADOS, mensagem: null, aAtualizar: false, refazer: vi.fn(), ...p }; };

function ver() {
  return render(
    <LanguageProvider>
      <LicencasPainel organizationId="org-1" hoje="2026-11-30" />
    </LanguageProvider>,
  );
}

beforeEach(() => { window.localStorage.setItem("language", "pt"); m.chamadas.mockClear(); m.detalhe.mockClear(); m.folha.mockClear(); leitura({}); });
afterEach(cleanup);

describe("LicencasPainel", () => {
  it("pede as licenças ativas da organização e mostra a lista", () => {
    ver();
    expect(m.chamadas).toHaveBeenLastCalledWith(expect.objectContaining({ organizationId: "org-1", incluirCanceladas: false, enabled: true }));
    expect(screen.getByRole("button", { name: /Microsoft 365/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Runway/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Licenças e subscrições" })).toBeInTheDocument();
  });

  it("«Mostrar canceladas» muda o pedido à base", () => {
    ver();
    fireEvent.click(screen.getByRole("checkbox", { name: "Mostrar canceladas" }));
    expect(m.chamadas).toHaveBeenLastCalledWith(expect.objectContaining({ incluirCanceladas: true }));
  });

  it("a pesquisa filtra pelo produto e pelo fabricante, e diz quantas há", () => {
    ver();
    fireEvent.change(screen.getByRole("searchbox", { name: "Procurar licença" }), { target: { value: "micro" } });
    expect(screen.getByRole("button", { name: /Microsoft 365/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Runway/ })).not.toBeInTheDocument();
    expect(screen.getByText("1 de 2 licenças")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Procurar licença" }), { target: { value: "zzz" } });
    expect(screen.getByText("Nenhuma licença corresponde à pesquisa.")).toBeInTheDocument();
  });

  it("«Registar licença» só aparece quando a base diz que se pode editar, e abre o formulário vazio", () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Registar licença" }));
    expect(screen.getByTestId("folha")).toHaveTextContent("nova");
    cleanup();
    leitura({ dados: { ...DADOS, podeEditar: false } });
    ver();
    expect(screen.queryByRole("button", { name: "Registar licença" })).not.toBeInTheDocument();
  });

  it("sem licenças diz que ainda não há, e só oferece registar a quem edita", () => {
    leitura({ dados: { ...DADOS, licencas: [], total: 0 } });
    ver();
    expect(screen.getByText("Ainda não há licenças registadas.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Registar licença" }).length).toBeGreaterThan(0);
    cleanup();
    leitura({ dados: { ...DADOS, licencas: [], total: 0, podeEditar: false } });
    ver();
    expect(screen.queryByRole("button", { name: "Registar licença" })).not.toBeInTheDocument();
  });

  it("clicar numa licença abre o detalhe dessa licença", () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: /Runway/ }));
    expect(screen.getByTestId("detalhe")).toHaveTextContent("l2");
  });

  it("uma lista truncada avisa que só se mostram as primeiras", () => {
    leitura({ dados: { ...DADOS, truncado: true, total: 700 } });
    ver();
    expect(screen.getByText(/Só se mostram as primeiras 500 de 700/)).toBeInTheDocument();
  });

  it("o aviso da lista truncada não promete que a pesquisa encontra as outras: ela só procura nas que estão à vista", () => {
    leitura({ dados: { ...DADOS, truncado: true, total: 700 } });
    ver();
    const aviso = screen.getByRole("note");
    expect(aviso).toHaveTextContent(/A pesquisa só procura nestas 500/);
    expect(aviso).toHaveTextContent(/pesquisa no servidor/);
    expect(aviso.textContent).not.toMatch(/Use a pesquisa para encontrar as outras/);
  });

  it("numa lista truncada, uma pesquisa sem resultados diz que só procurou nas licenças à vista", () => {
    leitura({ dados: { ...DADOS, truncado: true, total: 700 } });
    ver();
    fireEvent.change(screen.getByLabelText("Procurar licença"), { target: { value: "zzzz" } });
    expect(screen.getByText(/Nenhuma das 2 licenças à vista corresponde/)).toBeInTheDocument();
    expect(screen.getByText(/não procura nas 698 que não estão à vista/)).toBeInTheDocument();
  });

  it("a carregar, por aplicar, recusada e em erro dizem-no (o erro oferece tentar de novo)", () => {
    leitura({ estado: "a_carregar", dados: null });
    const a = ver();
    expect(screen.getByText("A carregar as licenças…")).toBeInTheDocument();
    a.unmount();
    leitura({ estado: "indisponivel", dados: null });
    const b = ver();
    expect(screen.getByText("As licenças ainda não estão disponíveis")).toBeInTheDocument();
    b.unmount();
    leitura({ estado: "recusado", dados: null });
    const c = ver();
    expect(screen.getByText("Sem acesso às licenças")).toBeInTheDocument();
    c.unmount();
    const refazer = vi.fn();
    leitura({ estado: "erro", dados: null, mensagem: "Não foi possível ler as licenças.", refazer });
    ver();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler as licenças.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(refazer).toHaveBeenCalled();
  });

  it("sem custos o separador não mostra nenhum valor", () => {
    leitura({ dados: { ...DADOS, podeVerCustos: false, licencas: DADOS.licencas.map((l) => ({ ...l, custoUnitario: null, moeda: null })) } });
    const { container } = ver();
    expect(container.textContent).not.toMatch(/€|\$/);
  });
});
