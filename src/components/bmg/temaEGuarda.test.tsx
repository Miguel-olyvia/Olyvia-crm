// BMG-Services (fase 0): o tema e a guarda das rotas. Contexto vazio (a Mudelar, ou a RPC em falta) = nada muda: sem classe no
// <html>, sem letras, sem redirecionar e sem aviso. Com tema BMG e módulos: classe, acento, letras e rota recusada vai para /home.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { CONTEXTO_VAZIO, OrgContextoContext, normalizarContexto, type OrgContexto } from "@/hooks/useOrgContexto";
import { CLASSE_TEMA_BMG, CLASSE_TEMA_BMG_SITE, hexParaHsl, useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { GuardaModuloRota } from "./GuardaModuloRota";

const estado = vi.hoisted(() => ({ toasts: [] as unknown[] }));
vi.mock("@/hooks/use-toast", () => ({ toast: (x: unknown) => { estado.toasts.push(x); } }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMClean" } }) }));
vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({
    t: (k: string, p?: Record<string, string>) =>
      k === "bmg.moduloInexistente" ? `«${p?.modulo}» não existe em ${p?.empresa}` : k === "sidebar.frota" ? "Frota" : k,
  }),
}));


afterEach(() => {
  cleanup();
  estado.toasts = [];
  document.documentElement.classList.remove(CLASSE_TEMA_BMG);
  document.documentElement.removeAttribute("style");
  document.getElementById("bmg-letras")?.remove();
});

describe("normalizarContexto", () => {
  it("vazio, nulo ou com outra forma: o contexto vazio", () => {
    expect(normalizarContexto(null)).toBe(CONTEXTO_VAZIO);
    expect(normalizarContexto([])).toBe(CONTEXTO_VAZIO);
    expect(normalizarContexto({ tema: null, cor_acento: null, tipo_negocio: null, modulos: {} })).toBe(CONTEXTO_VAZIO);
  });
  it("lê os campos e ignora valores inválidos", () => {
    expect(normalizarContexto({ tema: "bmg", cor_acento: "#3FA9F5", tipo_negocio: "fm", modulos: { frota: false, x: "sim" } }))
      .toEqual({ tema: "bmg", corAcento: "#3FA9F5", tipoNegocio: "fm", modulos: { frota: false } });
    expect(normalizarContexto({ tema: "outro", cor_acento: "azul", modulos: { bmg_edificios: true } }))
      .toEqual({ tema: null, corAcento: null, tipoNegocio: null, modulos: { bmg_edificios: true } });
  });
});

describe("useTemaEmpresa", () => {
  it("contexto vazio: o <html> fica como está, sem letras", () => {
    const antes = Array.from(document.documentElement.attributes).map((a) => `${a.name}=${a.value}`);
    const linksAntes = document.head.querySelectorAll("link").length;
    renderHook(() => useTemaEmpresa(CONTEXTO_VAZIO));
    expect(document.documentElement.classList.contains(CLASSE_TEMA_BMG)).toBe(false);
    expect(document.documentElement.getAttribute("style")).toBeNull();
    expect(document.getElementById("bmg-letras")).toBeNull();
    expect(Array.from(document.documentElement.attributes).map((a) => `${a.name}=${a.value}`)).toEqual(antes);
    expect(document.head.querySelectorAll("link").length).toBe(linksAntes);
  });

  it("tema BMG: classe, acento e letras; ao mudar para a Mudelar tira a classe e o acento", () => {
    const { rerender } = renderHook((c: OrgContexto) => useTemaEmpresa(c), {
      initialProps: { ...CONTEXTO_VAZIO, tema: "bmg", corAcento: "#2FC6A0" } as OrgContexto,
    });
    const raiz = document.documentElement;
    expect(raiz.classList.contains(CLASSE_TEMA_BMG)).toBe(true);
    expect(raiz.style.getPropertyValue("--bmg-acento")).toBe("#2FC6A0");
    expect(raiz.style.getPropertyValue("--bmg-acento-hsl")).toBe(hexParaHsl("#2FC6A0"));
    expect(document.getElementById("bmg-letras")?.getAttribute("href")).toContain("Jost");
    rerender(CONTEXTO_VAZIO);
    expect(raiz.classList.contains(CLASSE_TEMA_BMG)).toBe(false);
    expect(raiz.style.getPropertyValue("--bmg-acento")).toBe("");
    expect(raiz.style.getPropertyValue("--bmg-acento-hsl")).toBe("");
  });

  it("dois Layouts montados (o do ProtectedRoute a carregar): quando o de dentro sai, o tema fica", () => {
    const bmg = { ...CONTEXTO_VAZIO, tema: "bmg", corAcento: null, modulos: { bmg_estetica: true } } as OrgContexto;
    const fora = renderHook(() => useTemaEmpresa(bmg));
    const dentro = renderHook(() => useTemaEmpresa(bmg));
    const raiz = document.documentElement;
    dentro.unmount();
    expect(raiz.classList.contains(CLASSE_TEMA_BMG)).toBe(true);
    expect(raiz.classList.contains(CLASSE_TEMA_BMG_SITE)).toBe(true);
    fora.unmount();
    expect(raiz.classList.contains(CLASSE_TEMA_BMG)).toBe(false);
    expect(raiz.classList.contains(CLASSE_TEMA_BMG_SITE)).toBe(false);
  });

  it("hexParaHsl: o azul BMG é 230 100% 63%", () => {
    expect(hexParaHsl("#4462FF")).toBe("230 100% 63%");
    expect(hexParaHsl("azul")).toBeNull();
  });
});

function montarGuarda(contexto: OrgContexto, rota: string) {
  render(
    <OrgContextoContext.Provider value={contexto}>
      <MemoryRouter initialEntries={[rota]}>
        <Routes>
          <Route path="*" element={<GuardaModuloRota><p>página</p></GuardaModuloRota>} />
        </Routes>
        <Endereco />
      </MemoryRouter>
    </OrgContextoContext.Provider>,
  );
}
function Endereco() {
  return <output data-testid="endereco">{useLocation().pathname}</output>;
}

describe("GuardaModuloRota", () => {
  it("mapa vazio: abre qualquer rota, sem aviso", () => {
    montarGuarda(CONTEXTO_VAZIO, "/frota/hoje");
    expect(screen.getByText("página")).toBeInTheDocument();
    expect(screen.getByTestId("endereco").textContent).toBe("/frota/hoje");
    expect(estado.toasts).toEqual([]);
  });

  it("módulo desligado: vai para /home com o aviso, uma vez", () => {
    montarGuarda({ ...CONTEXTO_VAZIO, tema: "bmg", modulos: { frota: false } }, "/frota/hoje");
    expect(screen.getByTestId("endereco").textContent).toBe("/home");
    expect(estado.toasts).toEqual([{ title: "«Frota» não existe em BMClean" }]);
    expect(screen.getByText("página")).toBeInTheDocument();
  });

  it("módulo ligado: fica na rota", () => {
    montarGuarda({ ...CONTEXTO_VAZIO, tema: "bmg", modulos: { frota: true, crm: false } }, "/frota/viaturas");
    expect(screen.getByTestId("endereco").textContent).toBe("/frota/viaturas");
    expect(estado.toasts).toEqual([]);
  });
});
