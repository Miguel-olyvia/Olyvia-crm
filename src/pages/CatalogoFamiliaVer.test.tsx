// A página da família passa a organização ao 3D: sem ela o VerFamilia3D não procura o GLB próprio do Modelo e o 3D cai no automático (topo branco).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const ver = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "pt", setLanguage: () => undefined }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" }, isLoading: false }) }));
vi.mock("@/hooks/usePaginaInteira", () => ({ usePaginaInteira: () => undefined }));
vi.mock("@/emylia/familias/usarFamiliaVista", async () => {
  const f = await import("@/emylia/familias/fixturesFamiliaVista");
  return { useFamiliaVista: () => ({ estado: { k: "ok", familia: f.SANITA }, tentar: () => undefined }) };
});
vi.mock("@/emylia/real/produtosLeves", () => ({ lerCatalogoLeve: () => Promise.resolve({ ok: true, v: { K: { arvore: [], categoriasProduto: [] } } }) }));
vi.mock("@/emylia/familias/VerFamilia3D", () => ({ VerFamilia3D: (p: Record<string, unknown>) => { ver.props.push(p); return <div data-testid="ver-familia" />; } }));

import CatalogoFamiliaVer from "./CatalogoFamiliaVer";

beforeEach(() => { ver.props.length = 0; });
afterEach(cleanup);

describe("CatalogoFamiliaVer: o 3D da família", () => {
  it("passa a organização ativa ao VerFamilia3D (para ele ir buscar o GLB próprio do Modelo)", async () => {
    render(
      <MemoryRouter initialEntries={["/catalogo/produtos/familias/f-sanita"]}>
        <Routes><Route path="/catalogo/produtos/familias/:id" element={<CatalogoFamiliaVer />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(ver.props.length).toBeGreaterThan(0));
    expect(ver.props[ver.props.length - 1]!.org).toBe("org-1");
  });
});
