// 28/11: a pré-visualização do produto (a ficha, via Modelo3DProduto, e a vista de família «Familia com 3D», via VerFamilia3D) pede ao Visualizador3D a iluminação «fiel»:
// a cor do produto desenha-se fiel ao hex. O Visualizador3D está simulado (jsdom não tem WebGL); os números da luz estão em planta3d/iluminacaoFiel.test.ts.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./planta3d/Visualizador3D", () => ({
  default: (p: { descricao: string; iluminacao?: string }) => <div data-testid="canvas3d" role="img" aria-label={p.descricao} data-iluminacao={String(p.iluminacao)} />,
}));

import { Previa3DProduto } from "./Previa3DProduto";

afterEach(cleanup);

describe("Previa3DProduto: a cor fiel ao hex", () => {
  it("liga a iluminação «fiel» no Visualizador3D", async () => {
    render(<Previa3DProduto nome="Base de duche 150x80" sub="Bases de duche" no={null} arvore={[]} medida={{ largura: 150, comprimento: 80, espessura: 3 }} cor="#645E5E" />);
    expect((await screen.findByTestId("canvas3d")).getAttribute("data-iluminacao")).toBe("fiel");
  });
});
