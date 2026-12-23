import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ForaDasPaginasPublicas } from "./ForaDasPaginasPublicas";

const ver = (onde: string) => render(<MemoryRouter initialEntries={[onde]}><ForaDasPaginasPublicas><p>só da equipa</p></ForaDasPaginasPublicas></MemoryRouter>);

describe("os botões da equipa nas páginas públicas da BMG", () => {
  it.each(["/bmg/contacto?f=ab12cd34ef56ab78", "/bmg/proposta#abc", "/bmg/meu", "/bmg/meu/", "/bmg/parceiro#abc", "/BMG/Meu"])("não aparecem em %s", (onde) => { ver(onde); expect(screen.queryByText("só da equipa")).toBeNull(); });
  it.each(["/bmg/pipeline", "/bmg/portal/c1", "/bmg/clientes", "/", "/hoje"])("continuam em %s", (onde) => { ver(onde); expect(screen.getByText("só da equipa")).toBeTruthy(); });
  it("a app usa isto nos dois", () => {
    const app = readFileSync(resolve(__dirname, "../../App.tsx"), "utf8");
    expect(app).toMatch(/<ForaDasPaginasPublicas>\s*<NaoAoTecnicoFora><OlyviaComandoLazy \/><\/NaoAoTecnicoFora>\s*<NaoAoTecnicoFora><AssistenteRhMontagem \/><\/NaoAoTecnicoFora>\s*<\/ForaDasPaginasPublicas>/);
  });
});
