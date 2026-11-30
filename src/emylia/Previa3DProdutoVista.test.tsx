// A pré-visualização do produto (a ficha e a vista de família, que renderiza este mesmo componente) pede ao Visualizador3D a cena do perfil do tipo: uma torneira de lavatório com a bancada
// (contexto) e o fov da ficha; um revestimento sem contexto. O Visualizador3D está simulado (jsdom não tem WebGL) e guarda as props que recebe.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface PropsVisualizador { descricao: string; cotas?: boolean; contexto?: readonly { centro: number[]; tamanho: number[]; cor: string }[] | null; camara?: { chave: string; fov?: number; pos: number[]; alvo: number[] } | null }
const visto = vi.hoisted(() => ({ props: [] as unknown[] }));
vi.mock("./planta3d/Visualizador3D", () => ({
  default: (p: PropsVisualizador) => { visto.props.push(p); return <div data-testid="canvas3d" role="img" aria-label={p.descricao} />; },
}));

import { Previa3DProduto } from "./Previa3DProduto";
import type { NoCat } from "./planta3d/catalogo3d";

const ultimas = () => visto.props.at(-1) as PropsVisualizador;
beforeEach(() => { visto.props.length = 0; });
afterEach(cleanup);

describe("Previa3DProduto: a vista do tipo", () => {
  it("«Torneira Lavatorio X» passa uma caixa de contexto (a bancada) e o fov 35 da ficha", async () => {
    render(<Previa3DProduto nome="Torneira Lavatorio X" no={null} arvore={[]} />);
    await screen.findByTestId("canvas3d");
    const p = ultimas();
    expect(p.contexto).toHaveLength(1);
    expect(p.camara?.fov).toBe(35);
  });
  it("a subcategoria da árvore decide: a mesma «Misturadora CASSIO» em Torneira Duche não tem bancada, em Torneira Lavatorio tem", async () => {
    const arvore = (sub: string): NoCat[] => [{ id: "t", n: "Torneiras", pai: null }, { id: "n", n: sub, pai: "t" }];
    const { unmount } = render(<Previa3DProduto nome="Misturadora CASSIO" no="n" arvore={arvore("Torneira Duche")} />);
    await screen.findByTestId("canvas3d");
    expect(ultimas().contexto).toEqual([]);
    const chaveDuche = ultimas().camara?.chave;
    unmount();
    render(<Previa3DProduto nome="Misturadora CASSIO" no="n" arvore={arvore("Torneira Lavatorio")} />);
    await screen.findByTestId("canvas3d");
    expect(ultimas().contexto).toHaveLength(1);
    expect(ultimas().camara?.chave).not.toBe(chaveDuche);
  });
  it("um revestimento passa contexto indefinido (a cena do revestimento não muda)", async () => {
    render(<Previa3DProduto nome="Pavimento Sajonia" no={null} arvore={[]} modelo3d="revestimento_chao" medidaRevestimento={{ ladoCm: [19.5, 120] }} />);
    await screen.findByTestId("canvas3d");
    expect(ultimas().contexto).toBeUndefined();
  });
  it("o interruptor «Mostrar medidas» continua a ligar as cotas", async () => {
    render(<Previa3DProduto nome="Torneira Lavatorio X" no={null} arvore={[]} />);
    await screen.findByTestId("canvas3d");
    expect(ultimas().cotas).toBe(false);
    fireEvent.click(screen.getByRole("switch"));
    expect(ultimas().cotas).toBe(true);
  });
});
