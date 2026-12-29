import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { indexarFeriados } from "@/lib/hr/ausencias";
import { AvisoFeriadosEmFalta } from "./AvisoFeriadosEmFalta";

const m = vi.hoisted(() => ({ leitura: {} as Record<string, unknown> }));
vi.mock("@/components/rh-exemplo/hooks/useFeriadosDaOrganizacao", () => ({ useFeriadosDaOrganizacao: () => m.leitura }));
vi.mock("@/hooks/useTranslation", () => ({ useTranslation: () => ({ t: (k: string, v?: { dias?: string }) => (v?.dias ? `${k}: ${v.dias}` : k) }) }));

const lidos = { feriados: indexarFeriados([]), loading: false, erro: false, recusado: false };

describe("AvisoFeriadosEmFalta", () => {
  beforeEach(() => { m.leitura = lidos; });
  it("diz que dias faltam", () => {
    render(<AvisoFeriadosEmFalta de="2026-12-01" ate="2026-12-31" />);
    expect(screen.getByRole("alert")).toHaveTextContent("01/12 (rhCal.feriado.restauracao), 08/12 (rhCal.feriado.conceicao), 25/12 (rhCal.feriado.natal)");
  });
  it.each([["a carregar", { loading: true }], ["com erro", { erro: true }], ["recusado", { recusado: true }]])("nao inventa feriados em falta: %s", (_n, extra) => {
    m.leitura = { ...lidos, ...extra };
    const { container } = render(<AvisoFeriadosEmFalta de="2026-12-01" ate="2026-12-31" />);
    expect(container).toBeEmptyDOMElement();
  });
  it("com tudo carregado nao aparece", () => {
    m.leitura = { ...lidos, feriados: indexarFeriados(["12-01", "12-08", "12-25"].map((d) => ({ holiday_date: `2026-${d}`, is_recurring: true }))) };
    const { container } = render(<AvisoFeriadosEmFalta de="2026-12-01" ate="2026-12-31" />);
    expect(container).toBeEmptyDOMElement();
  });
});
