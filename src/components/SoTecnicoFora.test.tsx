// 4/12: a conta «Técnico de fora» só abre o /home; a moldura não tem menu, só o nome, a empresa e «Sair».
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const h = vi.hoisted(() => ({ userType: "tecnico_fora" }));
vi.mock("@/contexts/CompanyContext", () => ({
  useCompany: () => ({ userType: h.userType, activeCompany: { id: "org-1", name: "Mudelar" } }),
  useCompanyOpcional: () => ({ userType: h.userType, activeCompany: { id: "org-1", name: "Mudelar" } }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signOut: vi.fn() } } }));

import { LayoutTecnicoFora, NaoAoTecnicoFora, SoTecnicoFora } from "./SoTecnicoFora";

afterEach(cleanup);

const app = (inicio: string) => render(
  <MemoryRouter initialEntries={[inicio]}>
    <SoTecnicoFora>
      <Routes>
        <Route path="/home" element={<p>O meu dia</p>} />
        <Route path="/negocios" element={<p>Negócios</p>} />
        <Route path="/tecnicos" element={<p>Todos os técnicos</p>} />
      </Routes>
    </SoTecnicoFora>
    <NaoAoTecnicoFora><p>Olyvia por voz</p></NaoAoTecnicoFora>
  </MemoryRouter>,
);

describe("só o dia do técnico de fora", () => {
  it("qualquer outro endereço volta ao /home; a Olyvia por voz não aparece", () => {
    h.userType = "tecnico_fora";
    app("/negocios");
    expect(screen.getByText("O meu dia")).toBeTruthy();
    expect(screen.queryByText("Negócios")).toBeNull();
    expect(screen.queryByText("Olyvia por voz")).toBeNull();
    cleanup();
    app("/tecnicos");
    expect(screen.getByText("O meu dia")).toBeTruthy();
  });

  it("as outras contas andam à vontade", () => {
    h.userType = "gestor_de_obra";
    app("/negocios");
    expect(screen.getByText("Negócios")).toBeTruthy();
    expect(screen.getByText("Olyvia por voz")).toBeTruthy();
  });

  it("a moldura: o nome, a empresa e «Sair», sem menu", () => {
    render(<LayoutTecnicoFora userName="Eva Lopes"><p>O meu dia</p></LayoutTecnicoFora>);
    expect(screen.getByText(/Eva Lopes/)).toBeTruthy();
    // a empresa só a partir do tablet (no telemóvel não cabe)
    expect(screen.getByText("· Mudelar").className).toMatch(/hidden sm:inline/);
    expect(screen.getByRole("button", { name: "Sair" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
