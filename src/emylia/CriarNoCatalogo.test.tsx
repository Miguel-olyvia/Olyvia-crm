import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { acoes, seed, type Estado } from "./motor";
import { CatalogoV1 } from "./CatalogoV1";
import { lerCustos, ligarCustos, reporCustos } from "./v2/custosStore";
import { lerCatalogo, reporCatalogo } from "./v2/catalogoStore";
import type { ArmazemEquip } from "./real/armazensEquipamento";
import { CONTEXTO_VAZIO, OrgContextoContext, type OrgContexto } from "@/hooks/useOrgContexto";

// 26/11: os armazéns dos equipamentos (na página real lêem-se de warehouses); por omissão nenhuns, como no protótipo
const armazensTeste = vi.hoisted(() => ({ L: undefined as ArmazemEquip[] | undefined }));
vi.mock("./real/armazensEquipamento", async (orig) => ({ ...(await orig<typeof import("./real/armazensEquipamento")>()), useArmazensEquipamento: () => armazensTeste.L }));

afterEach(() => { cleanup(); reporCustos(); reporCatalogo(); armazensTeste.L = undefined; });

function pagina(S: Estado = seed(), ctx: OrgContexto = CONTEXTO_VAZIO) {
  const run = (fn: () => void) => fn();
  ligarCustos(S);
  render(
    <OrgContextoContext.Provider value={ctx}>
      <CatalogoV1 S={S} A={acoes(S, vi.fn(), run)} run={run} go={(fn) => () => run(fn)} q="" setQ={vi.fn()} repor={vi.fn()} />
    </OrgContextoContext.Provider>,
  );
  return S;
}
const escrever = (rot: string | RegExp, v: string) => fireEvent.change(screen.getByLabelText(rot), { target: { value: v } });

describe("Criar no Catálogo", () => {
  it("o botão Criar abre o criador no tipo do separador aberto, e «Voltar» fecha-o", () => {
    pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Produtos" }));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    expect(screen.getByRole("heading", { level: 1, name: "Criar no Catálogo" })).toBeInTheDocument();
    const tipos = screen.getByRole("radiogroup", { name: "O que criar" });
    expect(within(tipos).getAllByRole("radio")).toHaveLength(5);
    expect(within(tipos).getByRole("radio", { name: /^Produto/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao Catálogo" }));
    expect(screen.getByRole("heading", { level: 1, name: "Catálogo e custos" })).toBeInTheDocument();
  });

  it("serviço: a pré-visualização acompanha o que se escreve, o botão só liga quando está pronto e a ficha abre no fim", () => {
    const S = pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Serviços" }));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    const previa = () => screen.getByRole("complementary", { name: "Pré-visualização" });
    const botao = () => within(previa()).getByRole("button", { name: "Criar o serviço" });
    expect(within(previa()).getByText("Serviço novo")).toBeInTheDocument();
    expect(botao()).toBeDisabled();
    expect(within(previa()).getByText("Escreva o nome do serviço.")).toBeInTheDocument();
    escrever("Nome do serviço", "Montagem de painel acústico");
    expect(within(previa()).getByText("Montagem de painel acústico")).toBeInTheDocument();
    // a unidade m² escolhe a medida «m² de pavimento» (Mudelar: os dois campos das remodelações estão lá)
    expect(screen.getByRole("group", { name: "Onde aparece" })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Unidade" })).getByRole("radio", { name: "m²" }));
    expect(within(screen.getByRole("radiogroup", { name: "A quantidade vem de" })).getByRole("radio", { name: /m² de pavimento/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("exemplo-criar")).toHaveTextContent("4 m² de pavimento");
    // preço de tabela: sem preço não se cria; com preço sim
    fireEvent.click(screen.getByRole("radio", { name: /Preço de tabela/ }));
    expect(botao()).toBeDisabled();
    escrever(/Preço de tabela por m²/, "38,50");
    expect(within(previa()).getByText(/38,50/)).toBeInTheDocument();
    expect(botao()).toBeEnabled();
    fireEvent.click(botao());
    expect(screen.getByRole("heading", { level: 1, name: "Montagem de painel acústico" })).toBeInTheDocument();
    expect(S.custos!.receitas["n-montagem-de-painel-acustico"]).toMatchObject({ modo: "tabela", precoTabela: 38.5, medida: "pav" });
    // de volta à lista, o serviço está lá com o selo
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao Catálogo" }));
    fireEvent.click(screen.getByRole("tab", { name: "Serviços" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Procurar serviço" }), { target: { value: "painel acústico" } });
    expect(screen.getByText("Criado aqui")).toBeInTheDocument();
  });

  it("produto: a referência é opcional e diz que, vazia, gera-se sozinha; sem página real não há pré-visualização da referência", () => {
    pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Produtos" }));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    expect(screen.getByLabelText("Referência (opcional: se ficar vazia gera-se sozinha)")).toBeInTheDocument();
    expect(screen.queryByText(/Referência gerada/)).toBeNull();
    expect(screen.queryByText(/Escolha a categoria para ver a referência/)).toBeNull();
  });

  it("equipamento: o €/h aparece já e, criado, fica no topo do separador com o selo «Novo»", () => {
    pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Equipamentos" }));
    // 27/10: o «Criar» do cabeçalho cria o tipo do separador aberto
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    escrever("Nome do equipamento", "Lixadora de parede");
    escrever("Preço de compra", "1000");
    escrever("Vida útil", "2000");
    expect(within(screen.getByRole("complementary", { name: "Pré-visualização" })).getByText("0,50")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Criar o equipamento" }));
    const painel = screen.getByRole("tabpanel");
    expect(within(painel).getAllByRole("listitem")[0]).toHaveTextContent(/Lixadora de parede\s*Novo/);
    expect(screen.getByRole("status", { name: "Avisos" })).toHaveTextContent("Equipamento «Lixadora de parede» criado.");
    // sem armazéns (protótipo) não há o campo, e o equipamento nasce sem armazém
    expect(screen.queryByLabelText("Armazém")).toBeNull();
    expect(lerCustos().equip.at(-1)).not.toHaveProperty("armazemId");
  });

  it("26/11: equipamento com armazém (opcional): o seletor tem «Sem armazém» e os armazéns, e o escolhido vai com o equipamento", () => {
    armazensTeste.L = [{ id: "w-porto", nome: "Porto", codigo: null }];
    pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Equipamentos" }));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    const sel = screen.getByLabelText("Armazém") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(["Sem armazém", "Porto"]);
    expect(sel.value).toBe("");
    escrever("Nome do equipamento", "Aspirador industrial 30 l");
    escrever("Preço de compra", "800");
    escrever("Vida útil", "2000");
    fireEvent.change(sel, { target: { value: "w-porto" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar o equipamento" }));
    expect(lerCustos().equip.find((e) => e.n === "Aspirador industrial 30 l")).toMatchObject({ armazemId: "w-porto", armazemNome: "Porto" });
    expect(within(screen.getByRole("tabpanel")).getAllByRole("listitem")[0]).toHaveTextContent("Armazém: Porto");
  });

  it("21/12: serviço numa empresa BMG: sem «Onde aparece» nem «A quantidade vem de»; grava linhas [geral] e medida null mesmo com m²", () => {
    const S = pagina(seed(), { ...CONTEXTO_VAZIO, tema: "bmg", tipoNegocio: "limpeza" });
    fireEvent.click(screen.getByRole("tab", { name: "Serviços" }));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    expect(screen.queryByRole("group", { name: "Onde aparece" })).toBeNull();
    expect(screen.queryByText("Onde aparece")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "A quantidade vem de" })).toBeNull();
    expect(screen.queryByText("A quantidade vem de")).toBeNull();
    escrever("Nome do serviço", "Limpeza de vidros de fachada");
    // a unidade m² não escolhe origem nenhuma: o exemplo é na própria unidade
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Unidade" })).getByRole("radio", { name: "m²" }));
    expect(screen.getByTestId("exemplo-criar")).toHaveTextContent("2 m²");
    expect(screen.getByTestId("exemplo-criar")).not.toHaveTextContent("pavimento");
    fireEvent.click(screen.getByRole("radio", { name: /Preço de tabela/ }));
    escrever(/Preço de tabela por m²/, "3");
    const previa = screen.getByRole("complementary", { name: "Pré-visualização" });
    // a lista do que falta não pede os campos escondidos
    expect(within(previa).getByText("Tudo pronto.")).toBeInTheDocument();
    fireEvent.click(within(previa).getByRole("button", { name: "Criar o serviço" }));
    expect(screen.getByRole("heading", { level: 1, name: "Limpeza de vidros de fachada" })).toBeInTheDocument();
    expect(S.custos!.receitas["n-limpeza-de-vidros-de-fachada"]).toMatchObject({ modo: "tabela", precoTabela: 3, medida: null });
    expect(lerCatalogo().servicosCriados?.find((c) => c.n === "Limpeza de vidros de fachada")?.linhas).toEqual(["geral"]);
  });

  it("21/12: empresa com perfil mas sem tipo BMG («obras») fica como a Mudelar: os campos aparecem e m² escolhe o pavimento", () => {
    pagina(seed(), { ...CONTEXTO_VAZIO, tipoNegocio: "obras" });
    fireEvent.click(screen.getByRole("tab", { name: "Serviços" }));
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    expect(screen.getByRole("group", { name: "Onde aparece" })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Unidade" })).getByRole("radio", { name: "m²" }));
    expect(within(screen.getByRole("radiogroup", { name: "A quantidade vem de" })).getByRole("radio", { name: /m² de pavimento/ })).toHaveAttribute("aria-checked", "true");
  });
});
