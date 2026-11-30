// O painel «Viaturas» dos Ativos (P7): os estados da leitura (a carregar, erro, recusado, indisponível), a lista (matrícula, modelo, código, km contratados contra atuais, meses em
// falta, seguro e inspeção em vigor, a cedência), a pesquisa, o que só vê quem gere (cartão, Via Verde, GPS, e os botões «Editar contrato» e «Ceder»), a renda só com custos
// (fleet.costs) e as viaturas cedidas a esta empresa (só a matrícula, o modelo, o código e as datas, nunca custos). A leitura (useViaturasPatrimonio) é simulada; a folha do
// contrato e o diálogo da cedência são substituídos por marcadores (têm testes próprios).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { ViaturaLista, ViaturasLidas } from "./lib/viaturas";

const m = vi.hoisted(() => ({ leitura: vi.fn(), folha: vi.fn(), dialogo: vi.fn(), refazer: vi.fn() }));
vi.mock("@/hooks/ativos/useViaturasPatrimonio", () => ({ useViaturasPatrimonio: (o: unknown) => m.leitura(o) }));
vi.mock("./ViaturaContratoSheet", () => ({
  ViaturaContratoSheet: (p: { aberto: boolean; viatura: { id: string } | null; aoGuardar?: (a: { matricula: string }) => void }) => {
    m.folha(p);
    return p.aberto ? <div data-testid="folha-stub">{`contrato ${p.viatura?.id}`}<button type="button" onClick={() => p.aoGuardar?.({ matricula: "AA-11-BB" })}>guardar-stub</button></div> : null;
  },
}));
vi.mock("./CedenciaDialogo", () => ({
  CedenciaDialogo: (p: { viatura: { id: string } | null; empresas: readonly { id: string }[] }) => {
    m.dialogo(p);
    return p.viatura ? <div data-testid="dialogo-stub">{`ceder ${p.viatura.id} a ${p.empresas.length} empresas`}</div> : null;
  },
}));

import { ViaturasPainel } from "./ViaturasPainel";

const viatura = (o: Partial<ViaturaLista> = {}): ViaturaLista => ({
  id: "v1", matricula: "AA-11-BB", marca: "Renault", modelo: "Master", tipo: null, estado: "active", combustivel: "diesel", propriedade: "renting", kmAtuais: 42_000, kmLidoEm: "2026-11-20",
  codigo: "BMG-VIA-26-0007", codigoAntigo: null, contratoInicio: "2025-01-01", contratoFim: "2028-12-31", contratoMeses: 48, kmContratados: 120_000, manutencaoIncluida: true, seguroIncluido: false,
  seguroAte: "2027-02-01", seguroIsento: false, inspecaoAte: "2026-12-15", inspecaoIsenta: false, cartaoUltimos4: null, viaVerdeId: null, gpsImei: null, rendaMensal: null, seguroValor: null,
  cedencia: null, temRegisto: true, ...o,
});
const SEGUNDA = viatura({
  id: "v2", matricula: "CC-22-DD", marca: "Peugeot", modelo: "Partner", codigo: null, temRegisto: false, contratoInicio: null, contratoFim: null, contratoMeses: null, kmContratados: null,
  manutencaoIncluida: false, kmAtuais: 5000, seguroAte: null, inspecaoAte: null,
});
const lidas = (o: Partial<ViaturasLidas> = {}): ViaturasLidas => ({
  viaturas: [viatura(), SEGUNDA], cedidas: [], total: 2, truncado: false, podeGerir: false, podeVerCustos: false, empresasGrupo: [], ...o,
});
const ok = (dados: ViaturasLidas, mensagem: string | null = null) => ({ estado: "ok", dados, mensagem, aAtualizar: false, refazer: m.refazer });
const semDados = (estado: string, mensagem: string | null = null) => ({ estado, dados: null, mensagem, aAtualizar: false, refazer: m.refazer });

const norm = (s: string | null | undefined) => (s ?? "").replace(/\p{Zs}/gu, " ");
const tem = (texto: string | RegExp) => screen.getAllByText((_c, el) => (el?.children.length === 0 || el?.tagName === "SPAN") && (typeof texto === "string" ? norm(el?.textContent).includes(texto) : texto.test(norm(el?.textContent)))).length > 0;
const nao = (texto: string | RegExp) => screen.queryAllByText((_c, el) => el?.children.length === 0 && (typeof texto === "string" ? norm(el?.textContent).includes(texto) : texto.test(norm(el?.textContent)))).length === 0;

function ver() {
  return render(
    <LanguageProvider>
      <MemoryRouter><ViaturasPainel organizationId="org-1" hoje="2026-11-30" /></MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.leitura.mockReset().mockReturnValue(ok(lidas()));
  m.folha.mockReset();
  m.dialogo.mockReset();
  m.refazer.mockReset();
});
afterEach(cleanup);

describe("ViaturasPainel: os estados da leitura", () => {
  it("pede a leitura da organização e com a leitura ligada", () => {
    ver();
    expect(m.leitura).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "org-1", enabled: true }));
  });

  it("a carregar: diz que está a carregar e não mostra a lista", () => {
    m.leitura.mockReturnValue(semDados("a_carregar"));
    ver();
    expect(screen.getByText("A carregar as viaturas…")).toBeInTheDocument();
    expect(screen.queryByLabelText("Procurar viatura")).not.toBeInTheDocument();
  });

  it("indisponível (a leitura ainda não existe na base): diz-o, sem alerta de erro", () => {
    m.leitura.mockReturnValue(semDados("indisponivel"));
    ver();
    expect(screen.getByText("As viaturas ainda não estão disponíveis")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("recusado (sem a permissão de ver a Frota): diz «Sem acesso às viaturas» e não é um erro", () => {
    m.leitura.mockReturnValue(semDados("recusado"));
    ver();
    expect(screen.getByText("Sem acesso às viaturas")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("erro: mostra a mensagem num alerta e «Tentar de novo» refaz a leitura", () => {
    m.leitura.mockReturnValue(semDados("erro", "Não foi possível ler as viaturas. Tente novamente."));
    ver();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler as viaturas. Tente novamente.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(m.refazer).toHaveBeenCalledTimes(1);
  });

  it("uma releitura que falha com a lista na mão mantém a lista e avisa", () => {
    m.leitura.mockReturnValue(ok(lidas(), "Não foi possível ler as viaturas. Tente novamente."));
    ver();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler as viaturas");
    expect(screen.getByText("AA-11-BB")).toBeInTheDocument();
  });
});

describe("ViaturasPainel: a lista", () => {
  it("cada viatura mostra a matrícula, a marca e o modelo, o código e o estado; a que não tem registo diz «Sem código»", () => {
    ver();
    const [primeira, segunda] = screen.getAllByRole("listitem").filter((li) => within(li).queryByText(/AA-11-BB|CC-22-DD/));
    expect(within(primeira).getByText("AA-11-BB")).toBeInTheDocument();
    expect(within(primeira).getByText(/Renault Master/)).toBeInTheDocument();
    expect(within(primeira).getByText("BMG-VIA-26-0007")).toBeInTheDocument();
    expect(within(primeira).getByText("Ativa")).toBeInTheDocument();
    expect(within(segunda).getByText("Sem código")).toBeInTheDocument();
  });

  it("km contratados contra atuais, com a percentagem e o que resta; passar do contratado diz quanto", () => {
    ver();
    expect(tem("42 000 km de 120 000 contratados (35 %)")).toBe(true);
    expect(tem("Restam 78 000 km")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [viatura({ kmAtuais: 130_000 })] })));
    ver();
    expect(tem("Excedeu em 10 000 km")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [SEGUNDA] })));
    ver();
    expect(tem("5 000 km")).toBe(true);
    expect(nao("contratados")).toBe(true);
  });

  it("o contrato diz até quando vai e quantos meses faltam; sem contrato di-lo; terminado também", () => {
    ver();
    expect(tem("Contrato até 31/12/2028")).toBe(true);
    expect(tem("25 meses por cumprir")).toBe(true);
    expect(tem("Sem contrato registado")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [viatura({ contratoFim: "2026-11-29" })] })));
    ver();
    expect(tem("Contrato terminado em 29/11/2026")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [viatura({ contratoFim: "2026-12-31" })] })));
    ver();
    expect(tem("1 mês por cumprir")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [viatura({ contratoFim: "2026-12-15" })] })));
    ver();
    expect(tem("0 meses por cumprir")).toBe(true);
  });

  it("o seguro e a inspeção em vigor: a data, a vencer em breve, vencido, isento e sem data", () => {
    ver();
    expect(tem("Seguro: até 01/02/2027")).toBe(true);
    expect(tem("Inspeção: termina a 15/12/2026")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [viatura({ seguroAte: "2026-11-01", inspecaoAte: null, inspecaoIsenta: true })] })));
    ver();
    expect(tem("Seguro: vencido a 01/11/2026")).toBe(true);
    expect(tem("Inspeção: isento")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [SEGUNDA] })));
    ver();
    expect(tem("Seguro: sem data")).toBe(true);
  });

  it("a manutenção e o seguro incluídos no contrato aparecem como etiquetas", () => {
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [viatura({ manutencaoIncluida: true, seguroIncluido: true })] })));
    ver();
    expect(screen.getByText("Manutenção incluída")).toBeInTheDocument();
    expect(screen.getByText("Seguro incluído no contrato")).toBeInTheDocument();
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [viatura({ manutencaoIncluida: false, seguroIncluido: false })] })));
    ver();
    expect(screen.queryByText("Manutenção incluída")).not.toBeInTheDocument();
  });

  it("a pesquisa procura por matrícula, marca, modelo e código, sem acentos nem maiúsculas, e diz quantas há", () => {
    ver();
    expect(screen.getByText("2 de 2 viaturas")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Procurar viatura"), { target: { value: "partner" } });
    expect(screen.queryByText("AA-11-BB")).not.toBeInTheDocument();
    expect(screen.getByText("CC-22-DD")).toBeInTheDocument();
    expect(screen.getByText("1 de 2 viaturas")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Procurar viatura"), { target: { value: "bmg-via" } });
    expect(screen.getByText("AA-11-BB")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Procurar viatura"), { target: { value: "zzz" } });
    expect(screen.getByText("Nenhuma viatura corresponde à pesquisa.")).toBeInTheDocument();
  });

  it("o código antigo só entra na pesquisa de quem pode geri-lo (quem só vê não o descobre a pesquisar)", () => {
    const ANTIGO = viatura({ codigoAntigo: "F-12" });
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [ANTIGO, SEGUNDA], podeGerir: false })));
    ver();
    fireEvent.change(screen.getByLabelText("Procurar viatura"), { target: { value: "F-12" } });
    expect(screen.queryByText("AA-11-BB")).not.toBeInTheDocument();
    expect(screen.getByText("Nenhuma viatura corresponde à pesquisa.")).toBeInTheDocument();
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [ANTIGO, SEGUNDA], podeGerir: true })));
    ver();
    fireEvent.change(screen.getByLabelText("Procurar viatura"), { target: { value: "F-12" } });
    expect(screen.getByText("AA-11-BB")).toBeInTheDocument();
  });

  it("sem viaturas na Frota diz-o e aponta para a Frota; com mais do que a base devolve avisa que são só as primeiras", () => {
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [], total: 0 })));
    ver();
    expect(screen.getByText("Sem viaturas na Frota")).toBeInTheDocument();
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ truncado: true, total: 730 })));
    ver();
    expect(screen.getByRole("note")).toHaveTextContent("Só se mostram as primeiras 500 de 730 viaturas.");
  });

  it("o título liga à Frota (as viaturas editam-se lá) e a lista não tem nenhum botão de apagar nem de editar dados da Frota", () => {
    ver();
    expect(screen.getByRole("link", { name: "Abrir a Frota" })).toHaveAttribute("href", "/frota/viaturas");
    expect(screen.queryByRole("button", { name: /apagar|eliminar|remover/i })).not.toBeInTheDocument();
  });
});

describe("ViaturasPainel: custos e dados de quem gere", () => {
  const COM_TUDO = viatura({ rendaMensal: 480.5, seguroValor: 900, cartaoUltimos4: "4321", viaVerdeId: "VV12345", gpsImei: "123456789012345", codigoAntigo: "F-12" });

  it("sem fleet.costs não mostra a renda nem o valor do seguro, mesmo que a resposta os trouxesse", () => {
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [COM_TUDO], podeVerCustos: false, podeGerir: true })));
    ver();
    expect(screen.queryByText(/480,50/)).not.toBeInTheDocument();
    expect(screen.queryByText(/900/)).not.toBeInTheDocument();
    expect(screen.queryByText(/por mês/)).not.toBeInTheDocument();
  });

  it("com fleet.costs mostra a renda mensal e o valor do seguro", () => {
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [COM_TUDO], podeVerCustos: true, podeGerir: true })));
    ver();
    expect(tem("480,50 € por mês")).toBe(true);
    expect(tem("Seguro: até 01/02/2027")).toBe(true);
    expect(tem("900,00 €")).toBe(true);
  });

  it("quem gere vê o cartão (só os últimos 4 dígitos), a Via Verde, o GPS e o código antigo; quem só vê não vê nada disto", () => {
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [COM_TUDO], podeGerir: true })));
    ver();
    expect(tem("Cartão de combustível terminado em 4321")).toBe(true);
    expect(tem("Via Verde VV12345")).toBe(true);
    expect(tem("GPS (IMEI) 123456789012345")).toBe(true);
    expect(tem("Código antigo F-12")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [{ ...COM_TUDO, cartaoUltimos4: null, viaVerdeId: null, gpsImei: null }], podeGerir: false })));
    ver();
    expect(nao("Cartão de combustível")).toBe(true);
    expect(nao("Via Verde")).toBe(true);
    expect(nao("GPS")).toBe(true);
  });

  it("«Editar contrato» e «Ceder a outra empresa» só para quem gere; sem registo o botão diz «Registar contrato e código»", () => {
    ver();
    expect(screen.queryByRole("button", { name: /Editar contrato|Registar contrato/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ceder/ })).not.toBeInTheDocument();
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ podeGerir: true, empresasGrupo: [{ id: "o2", nome: "Mudelar" }] })));
    ver();
    expect(screen.getByRole("button", { name: "Editar contrato AA-11-BB" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registar contrato e código CC-22-DD" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Ceder a outra empresa/ })).toHaveLength(2);
  });

  it("sem empresas do mesmo grupo não há «Ceder» (não haveria a quem)", () => {
    m.leitura.mockReturnValue(ok(lidas({ podeGerir: true, empresasGrupo: [] })));
    ver();
    expect(screen.getByRole("button", { name: "Editar contrato AA-11-BB" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ceder/ })).not.toBeInTheDocument();
  });

  it("«Editar contrato» abre a folha da viatura certa e, ao guardar, o painel diz que o contrato ficou guardado", () => {
    m.leitura.mockReturnValue(ok(lidas({ podeGerir: true })));
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar contrato AA-11-BB" }));
    expect(screen.getByTestId("folha-stub")).toHaveTextContent("contrato v1");
    fireEvent.click(screen.getByRole("button", { name: "guardar-stub" }));
    expect(screen.getByText("Contrato da viatura AA-11-BB guardado.")).toBeInTheDocument();
  });

  it("«Ceder a outra empresa» abre o diálogo com a viatura e as empresas do grupo", () => {
    m.leitura.mockReturnValue(ok(lidas({ podeGerir: true, empresasGrupo: [{ id: "o2", nome: "Mudelar" }, { id: "o3", nome: "BMLar" }] })));
    ver();
    fireEvent.click(screen.getAllByRole("button", { name: /^Ceder a outra empresa/ })[0]);
    expect(screen.getByTestId("dialogo-stub")).toHaveTextContent("ceder v1 a 2 empresas");
  });
});

describe("ViaturasPainel: as cedências", () => {
  const CEDIDA = viatura({ cedencia: { id: "c1", orgUtilizadoraId: "o2", empresa: "Mudelar", desde: "2026-10-01", ate: null, nota: "Obra do Porto" } });

  it("uma viatura cedida diz a quem e desde quando (e até quando, se tem fim), com a nota", () => {
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [CEDIDA] })));
    ver();
    expect(tem("Cedida a Mudelar desde 01/10/2026")).toBe(true);
    expect(tem("Obra do Porto")).toBe(true);
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [{ ...CEDIDA, cedencia: { ...CEDIDA.cedencia!, ate: "2027-03-31" } }] })));
    ver();
    expect(tem("Cedida a Mudelar de 01/10/2026 a 31/03/2027")).toBe(true);
  });

  it("uma viatura cedida mostra «Terminar cedência» a quem gere, que abre o mesmo diálogo", () => {
    m.leitura.mockReturnValue(ok(lidas({ viaturas: [CEDIDA], podeGerir: true, empresasGrupo: [{ id: "o2", nome: "Mudelar" }] })));
    ver();
    expect(screen.queryByRole("button", { name: /^Ceder a outra empresa/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Terminar cedência AA-11-BB" }));
    expect(screen.getByTestId("dialogo-stub")).toHaveTextContent("ceder v1");
  });

  it("as viaturas cedidas a esta empresa têm a sua secção, só com a matrícula, o modelo, o código, a empresa proprietária e as datas", () => {
    m.leitura.mockReturnValue(ok(lidas({
      viaturas: [],
      total: 0,
      cedidas: [{ cedenciaId: "c9", vehicleId: "v9", matricula: "ZZ-99-ZZ", marca: "Fiat", modelo: "Ducato", codigo: "BMG-VIA-26-0001", empresaProprietaria: "BMGest", desde: "2026-01-01", ate: "2026-12-31" }],
    })));
    ver();
    const secao = screen.getByRole("region", { name: "Viaturas cedidas a esta empresa" });
    expect(within(secao).getByText("ZZ-99-ZZ")).toBeInTheDocument();
    expect(within(secao).getByText(/Fiat Ducato/)).toBeInTheDocument();
    expect(within(secao).getByText("BMG-VIA-26-0001")).toBeInTheDocument();
    expect(norm(secao.textContent)).toContain("Cedida por BMGest de 01/01/2026 a 31/12/2026");
    expect(norm(secao.textContent)).not.toMatch(/km|€|renda|seguro|contrato/i);
    // Sem viaturas próprias, o painel não diz que a Frota está vazia.
    expect(screen.queryByText("Sem viaturas na Frota")).not.toBeInTheDocument();
  });

  it("sem cedidas a secção não aparece", () => {
    ver();
    expect(screen.queryByRole("region", { name: "Viaturas cedidas a esta empresa" })).not.toBeInTheDocument();
  });
});
