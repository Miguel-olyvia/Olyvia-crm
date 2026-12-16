// BMG-Services (fase 1): o cabeçalho da página Ocorrências (protótipo): «Todas as empresas»/empresa, «Nova ocorrência» só com
// bmg.ocorrencias.criar, KPI com tom de alerta e os filtros Por resolver / Todas / Resolvidas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { OcorrenciasPagina } from "./OcorrenciasPagina";

const estado = vi.hoisted(() => ({ perms: [] as string[], filtros: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BM24" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.includes(p) }) }));
vi.mock("@/hooks/bmg/useOcorrencias", () => ({
  POR_PAGINA: 50,
  useOcorrencias: (f: unknown) => {
    estado.filtros.push(f);
    return { itens: [], total: 0, kpis: { abertas: 3, sla_ultrapassado: 1, sla_em_risco: 0, extras_por_faturar: 2 }, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() };
  },
  useMudarEstadoOcorrencia: () => ({ mutate: vi.fn(), isPending: false }),
}));

const desenhar = () => render(<MemoryRouter><OcorrenciasPagina /></MemoryRouter>);
beforeEach(() => { estado.perms = []; estado.filtros = []; });
afterEach(cleanup);

describe("OcorrenciasPagina", () => {
  it("empresa, título, sem «Nova ocorrência» sem permissão; KPI com alerta", () => {
    desenhar();
    expect(screen.getByRole("heading", { level: 1, name: "Ocorrências" })).toBeTruthy();
    expect(screen.getByText("BM24")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Nova ocorrência/ })).toBeNull();
    const abertas = screen.getByRole("button", { name: /Mostrar só as por resolver/ });
    expect(abertas.className).toContain("alerta");
    expect(screen.getByText("Extras por faturar").closest(".bmg-kpi")?.className).not.toContain("alerta");
  });

  it("com ver_grupo_edificio e criar: «Todas as empresas» e «Nova ocorrência»", () => {
    estado.perms = ["bmg.ocorrencias.criar", "bmg.ocorrencias.ver_grupo_edificio"];
    desenhar();
    expect(screen.getByText("Todas as empresas")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Nova ocorrência/ })).toBeTruthy();
  });

  it("filtros Por resolver / Todas / Resolvidas mudam o estado pedido ao servidor", () => {
    desenhar();
    const grupo = screen.getByRole("group", { name: "Filtrar por estado" });
    expect(Array.from(grupo.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Por resolver", "Todas", "Resolvidas"]);
    fireEvent.click(screen.getByRole("button", { name: "Resolvidas" }));
    expect(estado.filtros[estado.filtros.length - 1]).toMatchObject({ estado: "resolvida" });
    fireEvent.click(screen.getByRole("button", { name: "Todas" }));
    expect(estado.filtros[estado.filtros.length - 1]).toMatchObject({ estado: "todas" });
  });
});
