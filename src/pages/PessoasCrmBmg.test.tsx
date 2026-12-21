// CRM → Pessoas (21/12): na rota /pessoas em modo real, uma empresa BMG vê o ecrã BMG; as outras (a Mudelar) a Lista real de
// sempre. Enquanto o contexto da empresa não chega, só o loader (nem um nem outro, para não piscar o ecrã errado).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { FontePessoasContext } from "@/hooks/pessoas/useFontePessoas";
import { CONTEXTO_VAZIO, type OrgContexto } from "@/hooks/useOrgContexto";
import PessoasCrm, { decidirEcraPessoas } from "./PessoasCrm";

const est = vi.hoisted(() => ({ contexto: null as unknown, carregado: false, orgs: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useTranslation", async () => (await import("@/components/pessoas-lista/traducaoTeste")).moduloTraducao());
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock("@/components/pessoas-lista/PessoasReal", () => ({ PessoasReal: () => <p>LISTA REAL</p> }));
vi.mock("@/components/bmg/pessoas/PessoasBmgPagina", () => ({
  PessoasBmgPagina: ({ modulos }: { modulos: Record<string, boolean> }) => <p>PESSOAS BMG {JSON.stringify(modulos)}</p>,
}));
vi.mock("@/hooks/useOrgContexto", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useOrgContexto")>()),
  useOrgContextoEstado: (org: string) => { est.orgs.push(org); return { contexto: est.contexto, carregado: est.carregado }; },
}));

const ctx = (tipoNegocio: string | null, modulos: Record<string, boolean> = {}): OrgContexto => ({ ...CONTEXTO_VAZIO, tipoNegocio, modulos });
const real = () => render(
  <MemoryRouter initialEntries={["/pessoas"]}>
    <FontePessoasContext.Provider value={{ modo: "real", organizationId: "org-1", momentoGanho: null }}><PessoasCrm /></FontePessoasContext.Provider>
  </MemoryRouter>,
);

beforeEach(() => { est.contexto = CONTEXTO_VAZIO; est.carregado = false; est.orgs = []; });

describe("Pessoas: BMG vs não-BMG", () => {
  it("decisão pura", () => {
    expect(decidirEcraPessoas(false, "gestao_fm")).toBe("esperar");
    expect(decidirEcraPessoas(false, null)).toBe("esperar");
    expect(decidirEcraPessoas(true, "gestao_fm")).toBe("bmg");
    expect(decidirEcraPessoas(true, "limpeza")).toBe("bmg");
    expect(decidirEcraPessoas(true, "holding")).toBe("bmg");
    expect(decidirEcraPessoas(true, "obras")).toBe("real");
    expect(decidirEcraPessoas(true, null)).toBe("real");
  });

  it("à espera do contexto: só o loader, nem a Lista real nem o ecrã BMG", () => {
    real();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText("LISTA REAL")).toBeNull();
    expect(screen.queryByText(/PESSOAS BMG/)).toBeNull();
    expect(est.orgs).toContain("org-1");
  });

  it("empresa BMG: o ecrã BMG com os módulos da empresa", async () => {
    est.contexto = ctx("gestao_fm", { bmg_edificios: true });
    est.carregado = true;
    real();
    expect(await screen.findByText('PESSOAS BMG {"bmg_edificios":true}')).toBeTruthy();
    expect(screen.queryByText("LISTA REAL")).toBeNull();
  });

  it("Mudelar (sem perfil) e empresas não-BMG: a Lista real de sempre", async () => {
    est.contexto = CONTEXTO_VAZIO;
    est.carregado = true;
    const { unmount } = real();
    expect(await screen.findByText("LISTA REAL")).toBeTruthy();
    unmount();
    est.contexto = ctx("obras");
    real();
    expect(await screen.findByText("LISTA REAL")).toBeTruthy();
    expect(screen.queryByText(/PESSOAS BMG/)).toBeNull();
  });

  it("modo exemplo (sem fonte real) fica igual: não pergunta o contexto", () => {
    render(<MemoryRouter><PessoasCrm /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Nova lead" })).toBeTruthy();
    expect(est.orgs).toEqual([]);
  });
});
