// A vista «Organograma» da página «Organização»: o seletor «Ver como» (com a escolha no endereço), a pesquisa que destaca,
// abre o caminho e centra, Enter numa pessoa a abrir a ficha, um nó da estrutura a abrir o mesmo painel da lista, e o
// «Custo por equipa» (só com permissão, motor montado só quando se liga, custo só nos centros, nunca zero), as releituras
// que não desmontam o organograma, o foco por clique que não mexe na vista, o caminho da pesquisa que não fecha, e a roda
// que só aproxima com Ctrl (sem Ctrl e com um dedo a página desloca-se).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { Route, Routes, useLocation, useParams } from "react-router-dom";
import { renderRh, reporRhTeste } from "@/test/rhExemploProviders";
import { repor } from "@/components/rh-exemplo/dados/loja";
import * as K from "@/components/rh-exemplo/dados/constantes";
import type { LinhaCusto } from "@/components/rh-exemplo/lib/custoOrganizacao";
import RhOrganizacao from "@/pages/rh-exemplo/RhOrganizacao";

vi.mock("@/contexts/CompanyContext", async () => (await import("@/test/rhExemploProviders")).moduloCompanyFalso());
vi.mock("@/contexts/PermissionsContext", async () => (await import("@/test/rhExemploProviders")).moduloPermissoesFalso());
vi.mock("@/integrations/supabase/client", async () => (await import("@/test/rhExemploProviders")).moduloSupabaseFalso());
// Os dados em memória, com o «a carregar» comandado pelo teste (para simular a releitura depois de uma gravação).
const carga = vi.hoisted(() => ({ loading: false, ouvintes: new Set<() => void>() }));
vi.mock("@/components/rh-exemplo/organizacao/useOrganizacaoReal", async () => {
  const m = await import("@/components/rh-exemplo/organizacao/organizacaoEmMemoria");
  const { useSyncExternalStore } = await import("react");
  const subscrever = (ouvir: () => void) => {
    carga.ouvintes.add(ouvir);
    return () => { carga.ouvintes.delete(ouvir); };
  };
  return {
    useOrganizacaoReal: () => {
      const loading = useSyncExternalStore(subscrever, () => carga.loading);
      return { ...m.useOrganizacaoEmMemoria(), loading };
    },
  };
});
const aCarregar = (loading: boolean) => act(() => {
  carga.loading = loading;
  carga.ouvintes.forEach((ouvir) => ouvir());
});

const permissoes = vi.hoisted(() => ({ concedidas: new Set<string>() }));
vi.mock("@/components/rh-exemplo/hooks/usePermissions", () => ({
  usePermissions: () => ({
    hasPermission: (p: string) => permissoes.concedidas.has(p),
    hasAnyPermission: (ps: string[]) => ps.some((p) => permissoes.concedidas.has(p)),
    permissions: [...permissoes.concedidas],
    loading: false,
  }),
}));

// O motor dos Custos e a recolha de assiduidade: espiões, para provar que só se montam com o botão ligado.
const motor = vi.hoisted(() => ({ resultado: {} as Record<string, unknown> }));
const espiaMotor = vi.hoisted(() => vi.fn());
const espiaRecolha = vi.hoisted(() => vi.fn());
// Módulos inteiros (sem o original): evita o ciclo de importações entre o motor e o cálculo do mês.
vi.mock("@/components/rh-exemplo/custo/useCustoDaPessoa", () => ({
  useCustoDaOrganizacao: (mes: string) => {
    espiaMotor(mes);
    return motor.resultado;
  },
}));
vi.mock("@/components/rh-exemplo/processamento/useCalculoReal", () => ({
  RecolhaDeAssiduidade: () => {
    espiaRecolha();
    return null;
  },
}));

const linha = (pessoaId: string, centroId: string | null, total: number | null): LinhaCusto => ({
  pessoaId, nome: pessoaId, cargo: null, centroId, centro: null, filialId: null, filial: null, tipoContrato: null, retribuicaoMes: total,
  horasSemanais: 40, retribuicao: total, avulsosMes: 0, encargos: 0, seguro: 0, equipamentosMes: 0, nEquipamentos: 0, provisaoMes: 0,
  total, porHora: null, composicao: [],
});

const calculoBase = { pessoasErro: null, pessoasACarregar: false, aCarregar: false, pendentes: 0, pessoasActivas: [] };
const resultadoPronto = (extra: Record<string, unknown> = {}) => ({
  linhas: [linha("a", K.LOCAL_FARO, 1000), linha("b", K.LOCAL_FARO, 500.25), linha("c", K.LOCAL_SEDE, 2000), linha("d", K.LOCAL_PORTO, null)],
  calculo: calculoBase, ano: 2026, mesNum: 12, fechado: false, semPermissaoCusto: false, baseACarregar: false, baseTemDados: true,
  erroBase: null, gravadosACarregar: false, semValoresGravados: false, ...extra,
});

function Onde() {
  const l = useLocation();
  return <output data-testid="onde">{l.pathname + l.search}</output>;
}
function Ficha() {
  const { id } = useParams();
  return <p>ficha {id}</p>;
}
const renderPagina = (rota = "/rh-exemplo/organizacao") =>
  renderRh(
    <>
      <Routes>
        <Route path="/rh-exemplo/organizacao" element={<RhOrganizacao />} />
        <Route path="/rh-exemplo/pessoas/:id" element={<Ficha />} />
      </Routes>
      <Onde />
    </>,
    { rota },
  );

const grafico = () => screen.getByRole("tree", { name: /Organograma desenhado/, hidden: true });
const noG = (nome: RegExp | string) => within(grafico()).getByRole("treeitem", { name: nome, hidden: true });
const euros = (s: string) => s.replace(/\s/g, " ");

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (window.HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView ??= () => undefined;
});

beforeEach(() => {
  cleanup();
  reporRhTeste();
  window.localStorage.setItem("language", "pt");
  permissoes.concedidas = new Set();
  motor.resultado = resultadoPronto();
  espiaMotor.mockClear();
  espiaRecolha.mockClear();
  carga.loading = false;
  repor();
});

describe("Ver como: Lista | Organograma", () => {
  it("abre na Lista; o Organograma fica no endereço e volta-se à Lista sem parâmetro", () => {
    renderPagina();
    expect(screen.getByRole("button", { name: "Lista" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("tree", { name: "Organograma da organização, com as pessoas" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Organograma" }));
    expect(screen.getByTestId("onde").textContent).toBe("/rh-exemplo/organizacao?ver=organograma");
    expect(grafico()).toBeTruthy();
    expect(screen.queryByRole("tree", { name: "Organograma da organização, com as pessoas" })).toBeNull();
    expect(screen.getByRole("button", { name: "Aproximar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Afastar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ajustar ao ecrã" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lista" }));
    expect(screen.getByTestId("onde").textContent).toBe("/rh-exemplo/organizacao");
  });

  it("?ver=organograma abre direto no Organograma; os endereços antigos ?vista= continuam a voltar à página sem parâmetro", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    expect(noG(/^Grupo Aurora/)).toBeTruthy();
    cleanup();
    renderPagina("/rh-exemplo/organizacao?vista=chefias&ver=organograma");
    expect(screen.getByTestId("onde").textContent).toBe("/rh-exemplo/organizacao");
  });

  it("os botões de zoom mudam a percentagem entre 25 % e 200 %", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    const pct = screen.getByTestId("rhorg-zoom");
    expect(pct.textContent).toBe("100%");
    fireEvent.click(screen.getByRole("button", { name: "Aproximar" }));
    expect(pct.textContent).toBe("120%");
    for (let i = 0; i < 20; i += 1) fireEvent.click(screen.getByRole("button", { name: "Afastar" }));
    expect(pct.textContent).toBe("25%");
  });
});

describe("pesquisa, ficha e painel no Organograma", () => {
  it("a pesquisa destaca, abre o caminho até ao resultado, conta e centra o primeiro", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    fireEvent.click(screen.getByRole("button", { name: "Recolher tudo" }));
    expect(within(grafico()).getAllByRole("treeitem", { hidden: true })).toHaveLength(1);
    const antes = screen.getByTestId("rhorg-desenho").style.transform;
    fireEvent.change(screen.getByRole("searchbox", { name: "Pesquisar por nome" }), { target: { value: "tiago" } });
    const tiago = noG(/^Tiago Pinheiro/);
    expect(tiago.getAttribute("data-achado")).toBe("true");
    expect(noG(/^Loja Faro/).getAttribute("data-achado")).toBeNull();
    expect(screen.getByTestId("rhorg-achados").textContent).toBe("1 resultado, ao centro e destacado.");
    expect(screen.getByTestId("rhorg-desenho").style.transform).not.toBe(antes);
    // Não filtra: o resto da organização continua desenhado.
    expect(noG(/^Grupo Aurora/)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Pesquisar por nome" }), { target: { value: "zzzz" } });
    expect(screen.getByTestId("rhorg-achados").textContent).toBe("Nenhuma pessoa ou nó corresponde à pesquisa.");
  });

  it("Enter numa pessoa abre a ficha de RH", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    const tiago = noG(/^Tiago Pinheiro/);
    const id = tiago.getAttribute("data-no")?.replace(/^.*:/, "");
    tiago.focus();
    fireEvent.keyDown(tiago, { key: "Enter" });
    expect(screen.getByTestId("onde").textContent).toMatch(/^\/rh-exemplo\/pessoas\//);
    expect(screen.getByText(/^ficha /)).toBeTruthy();
    expect(id).toBeTruthy();
  });

  it("as setas percorrem os nós como na lista", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    const grupo = noG(/^Grupo Aurora/);
    expect(grupo.getAttribute("tabindex")).toBe("0");
    grupo.focus();
    fireEvent.keyDown(grupo, { key: "ArrowDown" });
    expect(document.activeElement).toBe(noG(/^Aurora Remodelações, Lda\./));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(noG(/^Aurora Remodelações, Lda\./));
    expect(noG(/^Aurora Remodelações, Lda\./).getAttribute("aria-expanded")).toBe("false");
  });

  it("clicar num nó da estrutura abre o mesmo painel do nó da lista", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    fireEvent.click(noG(/^Loja Faro/));
    const painel = screen.getByRole("dialog");
    expect(within(painel).getByText("Tiago Pinheiro")).toBeTruthy();
  });
});

describe("Custo por equipa", () => {
  it("sem hr.pessoas.retribuicao.view não há botão e o motor nunca se monta", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    expect(screen.queryByRole("button", { name: "Custo por equipa" })).toBeNull();
    expect(espiaMotor).not.toHaveBeenCalled();
    expect(espiaRecolha).not.toHaveBeenCalled();
    expect(screen.queryByText(/€/)).toBeNull();
  });

  it("com permissão, o motor só se monta ao ligar; o custo aparece só nos centros com valor e o total da organização", () => {
    permissoes.concedidas = new Set(["hr.pessoas.retribuicao.view"]);
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    const botao = screen.getByRole("button", { name: "Custo por equipa" });
    expect(botao.getAttribute("aria-pressed")).toBe("false");
    expect(espiaMotor).not.toHaveBeenCalled();
    expect(espiaRecolha).not.toHaveBeenCalled();
    fireEvent.click(botao);
    expect(botao.getAttribute("aria-pressed")).toBe("true");
    expect(espiaMotor).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}$/));
    expect(espiaRecolha).toHaveBeenCalled();
    expect(euros(screen.getByTestId(`rhorg-custo-${K.LOCAL_FARO}`).textContent ?? "")).toMatch(/^1\s?500,25 € \/ mês$/);
    expect(euros(screen.getByTestId(`rhorg-custo-${K.LOCAL_SEDE}`).textContent ?? "")).toMatch(/^2\s?000,00 € \/ mês$/);
    // Loja Porto só tem uma pessoa sem valor: nada (nunca 0 €). Filiais, empresas e grupo nunca têm custo.
    expect(screen.queryByTestId(`rhorg-custo-${K.LOCAL_PORTO}`)).toBeNull();
    expect(screen.queryByTestId(`rhorg-custo-${K.FILIAL_FARO}`)).toBeNull();
    expect(within(noG(/^Grupo Aurora/)).queryByText(/€/)).toBeNull();
    expect(screen.queryByText(/^0,00 € \/ mês$/)).toBeNull();
    expect(euros(screen.getByTestId("rhorg-custo-nota").textContent ?? "")).toMatch(/Custo da organização em .+: 3\s?500,25 €/);
    // Desligar desmonta o motor e tira os valores.
    fireEvent.click(botao);
    expect(screen.queryByTestId(`rhorg-custo-${K.LOCAL_FARO}`)).toBeNull();
  });

  it("enquanto calcula diz «a calcular»; sem permissão na base não mostra nada, nunca zero", () => {
    permissoes.concedidas = new Set(["hr.pessoas.retribuicao.view"]);
    motor.resultado = resultadoPronto({ baseACarregar: true });
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    fireEvent.click(screen.getByRole("button", { name: "Custo por equipa" }));
    expect(screen.getByTestId("rhorg-custo-nota").textContent).toMatch(/A calcular o custo de/);
    expect(screen.getByTestId(`rhorg-custo-${K.LOCAL_FARO}`).textContent).toBe("a calcular...");
    cleanup();
    motor.resultado = resultadoPronto({ semPermissaoCusto: true, linhas: [] });
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    fireEvent.click(screen.getByRole("button", { name: "Custo por equipa" }));
    expect(screen.queryByText(/€/)).toBeNull();
    expect(screen.queryByTestId(`rhorg-custo-${K.LOCAL_FARO}`)).toBeNull();
  });

  it("mês fechado: não se monta a recolha e, sem valores gravados, avisa", () => {
    permissoes.concedidas = new Set(["hr.pessoas.retribuicao.view"]);
    motor.resultado = resultadoPronto({ fechado: true, semValoresGravados: true, linhas: [linha("d", K.LOCAL_PORTO, null)] });
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    fireEvent.click(screen.getByRole("button", { name: "Custo por equipa" }));
    expect(espiaRecolha).not.toHaveBeenCalled();
    expect(screen.getByTestId("rhorg-custo-nota").textContent).toMatch(/está fechado sem valores gravados/);
    expect(screen.queryByText(/€/)).toBeNull();
  });

  it("pessoas ainda a calcular: mostra o que há e avisa", () => {
    permissoes.concedidas = new Set(["hr.pessoas.retribuicao.view"]);
    motor.resultado = resultadoPronto({ calculo: { ...calculoBase, pendentes: 3 } });
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    fireEvent.click(screen.getByRole("button", { name: "Custo por equipa" }));
    expect(screen.getByTestId("rhorg-custo-nota").textContent).toMatch(/Ainda a calcular 3 pessoas/);
    expect(screen.getByTestId(`rhorg-custo-${K.LOCAL_FARO}`)).toBeTruthy();
  });
});

describe("releitura depois de gravar", () => {
  it("antes da primeira leitura diz «a carregar»; depois, a releitura não desmonta o organograma (zoom e custo ficam)", () => {
    permissoes.concedidas = new Set(["hr.pessoas.retribuicao.view"]);
    carga.loading = true;
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    expect(screen.getByText("A carregar a organização...")).toBeTruthy();
    expect(screen.queryByTestId("rhorg-desenho")).toBeNull();
    aCarregar(false);
    const desenho = screen.getByTestId("rhorg-desenho");
    fireEvent.click(screen.getByRole("button", { name: "Aproximar" }));
    fireEvent.click(screen.getByRole("button", { name: "Custo por equipa" }));
    const transform = desenho.style.transform;
    espiaMotor.mockClear();
    aCarregar(true);
    expect(screen.queryByText("A carregar a organização...")).toBeNull();
    expect(screen.getByTestId("rhorg-desenho")).toBe(desenho);
    expect(desenho.style.transform).toBe(transform);
    expect(screen.getByTestId("rhorg-zoom").textContent).toBe("120%");
    expect(screen.getByRole("button", { name: "Custo por equipa" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("rhorg-a-atualizar-texto").textContent).toBe("A atualizar...");
    aCarregar(false);
    expect(screen.queryByTestId("rhorg-a-atualizar")).toBeNull();
    expect(screen.getByTestId("rhorg-desenho")).toBe(desenho);
    expect(screen.getByTestId(`rhorg-custo-${K.LOCAL_FARO}`)).toBeTruthy();
  });

  it("na Lista, a releitura continua a mostrar «a carregar» como sempre", () => {
    renderPagina();
    expect(screen.getByRole("tree", { name: "Organograma da organização, com as pessoas" })).toBeTruthy();
    aCarregar(true);
    expect(screen.getByText("A carregar a organização...")).toBeTruthy();
    expect(screen.queryByRole("tree", { name: "Organograma da organização, com as pessoas" })).toBeNull();
  });
});

describe("foco, pesquisa e gestos", () => {
  // Um ecrã pequeno (o jsdom não tem medidas), para haver nós fora da vista.
  const medidas = (largura: number, altura: number) => {
    const w = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(largura);
    const h = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(altura);
    return () => { w.mockRestore(); h.mockRestore(); };
  };
  let restaurar: (() => void) | null = null;
  afterEach(() => { restaurar?.(); restaurar = null; });

  it("o foco por clique não mexe na vista; o foco pelo teclado traz o nó à vista", () => {
    restaurar = medidas(300, 200);
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    for (let i = 0; i < 12; i += 1) fireEvent.click(screen.getByRole("button", { name: "Aproximar" }));
    const desenho = screen.getByTestId("rhorg-desenho");
    const nos = within(grafico()).getAllByRole("treeitem", { hidden: true });
    const longe = nos[nos.length - 1] as HTMLElement;
    const antes = desenho.style.transform;
    fireEvent.pointerDown(longe, { pointerId: 1, pointerType: "mouse", button: 0, clientX: 10, clientY: 10 });
    act(() => longe.focus());
    expect(document.activeElement).toBe(longe);
    expect(desenho.style.transform).toBe(antes);
    fireEvent.pointerUp(longe, { pointerId: 1, pointerType: "mouse" });
    // Pelo teclado: Home leva o foco ao grupo, que está fora da vista, e a vista vai buscá-lo.
    fireEvent.keyDown(longe, { key: "Home" });
    expect(document.activeElement).toBe(noG(/^Grupo Aurora/));
    expect(desenho.style.transform).not.toBe(antes);
  });

  it("na pesquisa, o caminho até ao resultado não tem chevron e ← sobe ao pai", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    expect(noG(/^Loja Faro/).querySelector("[data-chevron]")).not.toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Pesquisar por nome" }), { target: { value: "tiago" } });
    const faro = noG(/^Loja Faro/);
    expect(faro.getAttribute("aria-expanded")).toBe("true");
    expect(faro.querySelector("[data-chevron]")).toBeNull();
    expect(noG(/^Grupo Aurora/).querySelector("[data-chevron]")).toBeNull();
    act(() => faro.focus());
    fireEvent.keyDown(faro, { key: "ArrowLeft" });
    expect(noG(/^Loja Faro/).getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).not.toBe(noG(/^Loja Faro/));
    expect(document.activeElement?.getAttribute("aria-level")).toBe(String(Number(faro.getAttribute("aria-level")) - 1));
    // Fora do caminho, ← continua a fechar.
    fireEvent.change(screen.getByRole("searchbox", { name: "Pesquisar por nome" }), { target: { value: "" } });
    act(() => noG(/^Loja Faro/).focus());
    fireEvent.keyDown(noG(/^Loja Faro/), { key: "ArrowLeft" });
    expect(noG(/^Loja Faro/).getAttribute("aria-expanded")).toBe("false");
  });

  it("a roda sozinha deixa a página deslocar-se; Ctrl + roda aproxima e há a dica", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    const ecra = screen.getByTestId("rhorg-desenho").parentElement as HTMLElement;
    expect(screen.getByTestId("rhorg-dica-zoom").textContent).toMatch(/Ctrl \+ roda para aproximar/);
    const simples = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    act(() => { ecra.dispatchEvent(simples); });
    expect(simples.defaultPrevented).toBe(false);
    expect(screen.getByTestId("rhorg-zoom").textContent).toBe("100%");
    const comCtrl = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { ecra.dispatchEvent(comCtrl); });
    expect(comCtrl.defaultPrevented).toBe(true);
    expect(screen.getByTestId("rhorg-zoom").textContent).toBe("112%");
  });

  it("o rato arrasta o desenho (sem abrir o nó); um dedo sozinho não o arrasta", () => {
    renderPagina("/rh-exemplo/organizacao?ver=organograma");
    const desenho = screen.getByTestId("rhorg-desenho");
    const ecra = desenho.parentElement as HTMLElement;
    const antes = desenho.style.transform;
    fireEvent.pointerDown(ecra, { pointerId: 2, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.pointerMove(ecra, { pointerId: 2, pointerType: "touch", clientX: 50, clientY: 150 });
    fireEvent.pointerUp(ecra, { pointerId: 2, pointerType: "touch", clientX: 50, clientY: 150 });
    expect(desenho.style.transform).toBe(antes);
    const faro = noG(/^Loja Faro/);
    fireEvent.pointerDown(faro, { pointerId: 3, pointerType: "mouse", button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(faro, { pointerId: 3, pointerType: "mouse", clientX: 90, clientY: 70 });
    fireEvent.pointerUp(faro, { pointerId: 3, pointerType: "mouse", clientX: 90, clientY: 70 });
    fireEvent.click(faro);
    expect(desenho.style.transform).not.toBe(antes);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
