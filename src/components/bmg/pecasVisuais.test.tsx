// BMG-Services (fase 1): as peças visuais do tema v2 (pecasVisuais.tsx, FachadaEdificio.tsx).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LayoutGrid, List } from "lucide-react";
import { AnelPrioridade, Avatar, ChipEmpresa, ChipNivel, KpiRico, Segmento, SeloSla, iniciais, tomEmpresa } from "./pecasVisuais";
import { FachadaEdificio } from "./FachadaEdificio";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

afterEach(cleanup);

describe("tomEmpresa e chips", () => {
  it("quatro tons pelo nome curto", () => {
    expect(tomEmpresa("BMGest")).toBe("gest");
    expect(tomEmpresa("BM24")).toBe("m24");
    expect(tomEmpresa("BMClean")).toBe("clean");
    expect(tomEmpresa("Concierge")).toBe("conc");
    expect(tomEmpresa("BMConcierge")).toBe("conc");
    expect(tomEmpresa("Outra Lda")).toBe("outra");
    expect(tomEmpresa(null)).toBe("outra");
  });
  it("chip da empresa e do nível com a classe certa", () => {
    render(<><ChipEmpresa nome="BM24" /><ChipNivel nivel="Luxury" /><ChipNivel nivel={null} /></>);
    expect(screen.getByText("BM24").className).toContain("e-m24");
    expect(screen.getByText("Luxury").className).toContain("n-luxury");
    expect(screen.getByText("Standard").className).toContain("n-standard");
  });
});

describe("AnelPrioridade", () => {
  it("sem ocorrências: ✓ e o anel de fundo a verde", () => {
    const { container } = render(<AnelPrioridade n={{}} />);
    expect(container.querySelector("text")?.textContent).toBe("✓");
    expect(container.querySelector(".anel-f")?.getAttribute("class")).toContain("ok");
    expect(container.querySelectorAll(".anel-v")).toHaveLength(0);
  });
  it("um arco por prioridade e o total ao centro", () => {
    const { container } = render(<AnelPrioridade n={{ alta: 1, outras: 2 }} />);
    expect(container.querySelector("text")?.textContent).toBe("3");
    expect(container.querySelectorAll(".anel-v.p-alta")).toHaveLength(1);
    expect(container.querySelectorAll(".anel-v.p-outras")).toHaveLength(1);
  });
});

describe("SeloSla", () => {
  it("sem SLA e SLA ultrapassado, sempre com texto", () => {
    const base = { estado: "aberta" as const, criada_em: "2026-12-10T10:00:00Z", resolvida_em: null };
    render(<><SeloSla o={{ ...base, sla_horas: null, sla_limite: null }} /><SeloSla o={{ ...base, sla_horas: 4, sla_limite: "2026-12-10T14:00:00Z" }} agora={Date.parse("2026-12-12T14:00:00Z")} /></>);
    expect(screen.getByText("Sem SLA").className).toContain("sla-sem");
    expect(screen.getByText(/SLA ultrapassado/).className).toContain("sla-mau");
  });
});

describe("KpiRico e Segmento", () => {
  it("KPI com clique é um botão com aria-pressed", () => {
    const aoClicar = vi.fn();
    render(<KpiRico rotulo="Ocorrências abertas" valor={3} aoClicar={aoClicar} ativo rotuloAcao="Mostrar todos" />);
    const b = screen.getByRole("button", { pressed: true });
    fireEvent.click(b);
    expect(aoClicar).toHaveBeenCalledOnce();
  });
  it("Segmento Grelha/Lista", () => {
    const aoMudar = vi.fn();
    render(<Segmento rotulo="Mostrar edifícios em" valor="grelha" aoMudar={aoMudar}
      opcoes={[{ valor: "grelha", rotulo: "Grelha", icone: LayoutGrid }, { valor: "lista", rotulo: "Lista", icone: List }]} />);
    expect(screen.getByRole("button", { name: "Grelha" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Lista" }));
    expect(aoMudar).toHaveBeenCalledWith("lista");
  });
  it("iniciais e avatar", () => {
    expect(iniciais("Ana Marta Silva")).toBe("AS");
    expect(iniciais("")).toBe("?");
    render(<Avatar nome="Joaquim Lopes" empresa="BMClean" comNome />);
    expect(screen.getByRole("img", { name: "Joaquim Lopes" }).textContent).toBe("JL");
  });
});

describe("FachadaEdificio", () => {
  const m = { pisos: 5, fracoes_por_piso: 2, estilo: "azulejo", cobertura: "telhado", cor: "#d9b38c" };
  it("rótulo com os pisos, padrão de azulejo e telhado", () => {
    const { container } = render(<FachadaEdificio m={m} semente="e1" nome="Edifício Sol" />);
    expect(screen.getByRole("img", { name: "Fachada de Edifício Sol, 5 pisos" })).toBeTruthy();
    expect(container.querySelector("pattern")).toBeTruthy();
    expect(container.querySelector(".bf-telha")).toBeTruthy();
  });
  it("as mesmas janelas acesas para o mesmo edifício", () => {
    const a = render(<FachadaEdificio m={m} semente="e1" />).container.querySelectorAll(".bf-w").length;
    cleanup();
    const b = render(<FachadaEdificio m={m} semente="e1" />).container.querySelectorAll(".bf-w").length;
    expect(a).toBe(b);
  });
  it("com céu e sem rua", () => {
    const { container } = render(<FachadaEdificio m={null} semente="x" ceu semRua decorativa />);
    expect(container.querySelector(".bmg-ceu svg[aria-hidden='true']")).toBeTruthy();
    expect(container.querySelector(".bf-calcada")).toBeNull();
  });
});
