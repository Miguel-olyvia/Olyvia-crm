// O wrapper de Pessoas.tsx: com a fonte real monta a Lista real; sem provider, o exemplo.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FontePessoasContext } from "@/hooks/pessoas/useFontePessoas";
import PessoasCrm from "./PessoasCrm";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useTranslation", async () => (await import("@/components/pessoas-lista/traducaoTeste")).moduloTraducao());
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock("@/components/pessoas-lista/PessoasReal", () => ({ PessoasReal: () => <p>LISTA REAL</p> }));

// 21/12: em modo real a página lê o contexto da empresa (BMG ou não) por react-query; na app há sempre um QueryClient.
const pagina = (ui: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/pessoas"]}>{ui}</MemoryRouter>
  </QueryClientProvider>,
);

describe("Pessoas: modo da fonte", () => {
  it("com a fonte real monta a Lista real e não o exemplo", async () => {
    pagina(
      <FontePessoasContext.Provider value={{ modo: "real", organizationId: "org-1", momentoGanho: null }}>
        <PessoasCrm />
      </FontePessoasContext.Provider>,
    );
    expect(await screen.findByText("LISTA REAL")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nova lead" })).toBeNull();
  });

  it("sem provider monta o exemplo", () => {
    pagina(<PessoasCrm />);
    expect(screen.queryByText("LISTA REAL")).toBeNull();
    expect(screen.getByRole("button", { name: "Nova lead" })).toBeInTheDocument();
  });

  it("com a fonte em exemplo monta o exemplo", () => {
    pagina(
      <FontePessoasContext.Provider value={{ modo: "exemplo" }}>
        <PessoasCrm />
      </FontePessoasContext.Provider>,
    );
    expect(screen.queryByText("LISTA REAL")).toBeNull();
    expect(screen.getByRole("button", { name: "Nova lead" })).toBeInTheDocument();
  });
});
