import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";

import { CampanhaCartao, CampanhaDestaque, sinalPrincipal, type CampanhaSinal } from "./CampanhaSinais";

const base = {
  entity_id: "e1", campaign: "Boas Festas", brand: "mudelar", email_code: "E1", gift: null, preferred_time: null, message: null,
  answer: null, outcome: null, notes: null, author: null, contact_name: null, contact_email: null, contact_phone: null,
};
const sinal = (o: Partial<CampanhaSinal>): CampanhaSinal => ({ id: Math.random().toString(), kind: "clique", occurred_at: "2026-12-03T15:41:00Z", ...base, ...o } as CampanhaSinal);

describe("sinais da campanha de emails", () => {
  it("o pedido é o sinal mais forte; chamadas sozinhas não destacam", () => {
    const clique = sinal({ kind: "clique" });
    const pedido = sinal({ kind: "pedido", gift: "Ver antes de decidir" });
    expect(sinalPrincipal([clique, pedido])).toBe(pedido);
    expect(sinalPrincipal([sinal({ kind: "resposta", answer: "mais_tarde" }), sinal({ kind: "resposta", answer: "quero" })])?.answer).toBe("quero");
    expect(sinalPrincipal([sinal({ kind: "chamada", outcome: "adiou" })])).toBeNull();
    expect(sinalPrincipal(undefined)).toBeNull();
  });

  it("destaque na lista", () => {
    render(<TooltipProvider><CampanhaDestaque sinais={[sinal({ kind: "pedido" })]} /></TooltipProvider>);
    expect(screen.getByText(/Pediu presente · Boas Festas/)).toBeTruthy();
  });

  it("cartão no detalhe com o presente, a preferência e o telefone do pedido", () => {
    render(
      <CampanhaCartao
        sinais={[
          sinal({ kind: "chamada", outcome: "adiou", notes: "Ligar em janeiro", author: "Catarina" }),
          sinal({ kind: "pedido", gift: "Ver antes de decidir", preferred_time: "Manhã", contact_phone: "910000001", contact_email: "ana@exemplo.pt" }),
          sinal({ kind: "clique" }),
        ]}
        leadPhone="910000000"
        leadEmail={null}
      />,
    );
    expect(screen.getByText(/Pediu um presente na campanha Boas Festas/)).toBeTruthy();
    expect(screen.getByText("Ver antes de decidir")).toBeTruthy();
    expect(screen.getByText("Manhã")).toBeTruthy();
    expect(screen.getByText(/Carregou no botão dos presentes no email E1/)).toBeTruthy();
    expect(screen.getByText(/Adiou, voltar a ligar\. Ligar em janeiro/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ligar 910000001/ }).getAttribute("href")).toBe("tel:+351910000001");
  });

  it("sem sinais não mostra nada", () => {
    const { container } = render(<CampanhaCartao sinais={[]} leadPhone={null} leadEmail={null} />);
    expect(container.innerHTML).toBe("");
  });
});
