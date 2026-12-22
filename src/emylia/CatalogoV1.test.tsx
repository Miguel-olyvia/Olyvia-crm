import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { acoes, seed, type Estado } from "./motor";
import { CatalogoV1 } from "./CatalogoV1";
import { lerCustos, reporCustos } from "./v2/custosStore";
import { mudarCatalogo } from "./v2/catalogoStore";
import type { Produto } from "./v2/catalogoModelo";
import type { ArmazemEquip } from "./real/armazensEquipamento";
import { CONTEXTO_VAZIO, OrgContextoContext } from "@/hooks/useOrgContexto";

// 26/11: os armazéns dos equipamentos (na página real lêem-se de warehouses); por omissão nenhuns, como no protótipo
const armazensTeste = vi.hoisted(() => ({ L: undefined as ArmazemEquip[] | undefined }));
vi.mock("./real/armazensEquipamento", async (orig) => ({ ...(await orig<typeof import("./real/armazensEquipamento")>()), useArmazensEquipamento: () => armazensTeste.L }));

afterEach(() => { cleanup(); reporCustos(); armazensTeste.L = undefined; });

function pagina(S: Estado = seed()) {
  const run = (fn: () => void) => fn();
  render(<CatalogoV1 S={S} A={acoes(S, vi.fn(), run)} run={run} go={(fn) => () => run(fn)} q="" setQ={vi.fn()} repor={vi.fn()} />);
  return S;
}
const abrirCanalizacao = () => { fireEvent.click(screen.getByRole("tab", { name: "Serviços" })); fireEvent.click(screen.getAllByRole("button", { name: /^Canalização/ })[0]); };

describe("CatalogoV1 · os seis separadores", () => {
  it("tem Serviços, Produtos, Equipamentos, Consumíveis, Técnicos e Ligações, cada um com o seu painel", () => {
    pagina();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Serviços", "Produtos", "Equipamentos", "Consumíveis", "Técnicos", "Ligações"]);
    for (const t of tabs) {
      fireEvent.click(t);
      expect(t).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("tabpanel")).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("tab", { name: "Serviços" }));
  });
  it("os produtos aguentam milhares: mostram-se 40 de cada vez, com «Mostrar mais», e a pesquisa encontra pelo SKU", () => {
    mudarCatalogo((k) => {
      const base = k.produtos[0];
      for (let i = 0; i < 2200; i++) k.produtos.push({ ...base, id: `x${i}`, n: `Artigo ${i}`, sku: `SKU-${i}`, pvp: 10, servico: undefined } as Produto);
    });
    pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Produtos" }));
    // 16/11: a navegação por categorias e o resumo também são listas do separador; só contam as linhas de produtos
    const lista = () => within(screen.getByRole("tabpanel")).getAllByRole("listitem").filter((li) => !li.closest("nav, section[aria-label='Resumo do Catálogo']"));
    expect(lista()).toHaveLength(40);
    fireEvent.click(screen.getByRole("button", { name: /^Mostrar mais \(/ }));
    expect(lista()).toHaveLength(80);
    fireEvent.change(screen.getByRole("searchbox", { name: "Procurar produto" }), { target: { value: "sku-1999" } });
    expect(lista()).toHaveLength(1);
    expect(lista()[0]).toHaveTextContent("Artigo 1999");
  });
  it("03/11: o produto com fotos mostra a 1.ª (lazy, alt = nome) no lugar da ilustração; sem fotos fica a ilustração", () => {
    mudarCatalogo((k) => {
      const base = k.produtos[0];
      k.produtos.unshift({ ...base, id: "f1", n: "Bolas com foto", sku: "FOTO-1", fotos: ["https://x.supabase.co/a.webp", "https://x.supabase.co/b.webp"] } as Produto);
      k.produtos.unshift({ ...base, id: "f2", n: "Bolas sem foto", sku: "FOTO-2", fotos: undefined, img: undefined } as Produto);
    });
    pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Produtos" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Procurar produto" }), { target: { value: "foto-1" } });
    const img = within(screen.getByRole("tabpanel")).getByRole("img", { name: "Bolas com foto" });
    expect(img).toHaveAttribute("src", "https://x.supabase.co/a.webp");
    expect(img).toHaveAttribute("loading", "lazy");
    fireEvent.error(img);
    expect(within(screen.getByRole("tabpanel")).queryByRole("img", { name: "Bolas com foto" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Procurar produto" }), { target: { value: "foto-2" } });
    const linha = within(screen.getByRole("tabpanel")).getAllByRole("listitem")[0];
    expect(linha.querySelector("img")).toBeNull();
    expect(linha.querySelector("svg[data-ilustracao]")).not.toBeNull();
  });
});

describe("CatalogoV1 · o armazém dos equipamentos (26/11)", () => {
  it("sem armazéns (protótipo) não há seletor; com eles, «Editar» mostra «Sem armazém» e os armazéns, e escolher grava no equipamento e aparece na linha", () => {
    pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Equipamentos" }));
    const nome = lerCustos().equip[0].n;
    fireEvent.click(screen.getByRole("button", { name: `Editar ${nome}` }));
    expect(screen.queryByLabelText(`Armazém de ${nome}`)).toBeNull();
    cleanup(); reporCustos();

    armazensTeste.L = [{ id: "w-lisboa", nome: "Lisboa", codigo: null }, { id: "w-porto", nome: "Porto", codigo: "POR" }];
    pagina();
    fireEvent.click(screen.getByRole("tab", { name: "Equipamentos" }));
    fireEvent.click(screen.getByRole("button", { name: `Editar ${nome}` }));
    const sel = screen.getByLabelText(`Armazém de ${nome}`) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(["Sem armazém", "Lisboa", "Porto (POR)"]);
    expect(sel.value).toBe("");
    fireEvent.change(sel, { target: { value: "w-porto" } });
    expect(lerCustos().equip[0]).toMatchObject({ armazemId: "w-porto", armazemNome: "Porto" });
    expect(within(screen.getByRole("tabpanel")).getAllByRole("listitem")[0]).toHaveTextContent("Armazém: Porto");
    fireEvent.change(screen.getByLabelText(`Armazém de ${nome}`), { target: { value: "" } });
    expect(lerCustos().equip[0]).toMatchObject({ armazemId: null, armazemNome: null });
  });
});

describe("CatalogoV1 · a ficha do serviço numa página", () => {
  it("abre no lugar da lista (sem modal), com as seis secções e um só botão primário, e volta", () => {
    pagina();
    abrirCanalizacao();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Canalização" })).toBeInTheDocument();
    for (const t of ["Medida", "Quem faz", "Equipamentos", "Consumíveis", "Produtos ligados", "Custo e preço"]) {
      expect(screen.getByRole("heading", { level: 2, name: t })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Guardar o preço" })).toBeDisabled();
    expect(screen.getByText(/\(1\.700,00 € − 0,00 €\) ÷ 2\.000 h/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao Catálogo" }));
    expect(screen.getByRole("heading", { level: 1, name: "Catálogo e custos" })).toBeInTheDocument();
  });
  it("o interruptor «Opcional» tira o consumível do custo e o motor fica com o custo novo", () => {
    const S = pagina();
    abrirCanalizacao();
    const antes = S.svc.canal.cons;
    const sw = screen.getByRole("switch", { name: "Opcional: Fita e vedante" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(sw);
    expect(screen.getByRole("switch", { name: "Opcional: Fita e vedante" })).toHaveAttribute("aria-checked", "true");
    expect(S.svc.canal.cons).toBeCloseTo(antes - 0.5, 6);
    expect(screen.getByTestId("opcionais")).toHaveTextContent("mais 0,50 €");
  });
  it("a medida escolhe-se (não se escreve) e o exemplo acompanha", () => {
    pagina();
    abrirCanalizacao();
    const med = screen.getByRole("group", { name: "A quantidade vem de" });
    expect(within(med).getByRole("radio", { name: "Pontos de água" })).toBeChecked();
    fireEvent.click(within(med).getByRole("radio", { name: "O comercial escreve" }));
    expect(within(screen.getByRole("group", { name: "A quantidade vem de" })).getByRole("radio", { name: "O comercial escreve" })).toBeChecked();
    expect(screen.getByTestId("exemplo-medida")).toHaveTextContent(/comercial escreve/);
  });
  it("21/12: numa empresa BMG a ficha esconde «A quantidade vem de» e não mexe na medida gravada", () => {
    const S = seed();
    const run = (fn: () => void) => fn();
    render(
      <OrgContextoContext.Provider value={{ ...CONTEXTO_VAZIO, tema: "bmg", tipoNegocio: "gestao_fm" }}>
        <CatalogoV1 S={S} A={acoes(S, vi.fn(), run)} run={run} go={(fn) => () => run(fn)} q="" setQ={vi.fn()} repor={vi.fn()} />
      </OrgContextoContext.Provider>,
    );
    abrirCanalizacao();
    const antes = lerCustos().receitas.canal?.medida;
    expect(screen.queryByRole("group", { name: "A quantidade vem de" })).toBeNull();
    expect(screen.getByRole("group", { name: "Unidade" })).toBeInTheDocument();
    // 22/12: o exemplo já não fala da casa de banho (o comercial escreve a quantidade); a medida gravada fica igual
    expect(screen.getByTestId("exemplo-medida")).toHaveTextContent(/O comercial escreve a quantidade/);
    expect(screen.getByTestId("exemplo-medida")).not.toHaveTextContent(/casa de banho/);
    expect(lerCustos().receitas.canal?.medida).toBe(antes);
  });
  it("«Guardar o preço» guarda o preço de tabela e passa-o para o serviço", () => {
    const S = pagina();
    abrirCanalizacao();
    fireEvent.change(screen.getByRole("textbox", { name: /Preço de tabela/ }), { target: { value: "120" } });
    const b = screen.getByRole("button", { name: "Guardar o preço" });
    expect(b).toBeEnabled();
    fireEvent.click(b);
    expect(S.svc.canal.preco).toBe(120);
  });
});
