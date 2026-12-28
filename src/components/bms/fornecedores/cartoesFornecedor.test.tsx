import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Atividade, CartaoFornecedor, ChamaPrimeiro, Contactar } from "./cartoesFornecedor";
import type { Fornecedor } from "./regrasFornecedores";

const F: Fornecedor = { id: "a", organization_id: "o", nome: "Bombas Exemplo", tipo: "subcontratado", nif: null, contacto_nome: "Rui", email: "geral@exemplo.pt", telefone: "910000000", zona: "Lisboa", notas: null, created_at: "", descricao: "Bombas.", areas: ["bombas"], primeira_escolha: ["bombas"], empresas: ["BM24"], ultimo_movimento_em: "2026-12-02", movimentos: { "2025": 11, "2026": 1 }, vende_produtos: false, faz_servicos: true };
const href = (n: RegExp) => screen.getByRole("link", { name: n }).getAttribute("href");

describe("cartões dos fornecedores", () => {
  it("quem se chama primeiro tem o telefone, o WhatsApp e o email à mão", () => {
    render(<ChamaPrimeiro f={F} areas={["bombas"]} abrir={vi.fn()} />);
    expect(href(/Ligar a Rui/)).toBe("tel:+351910000000");
    expect(href(/WhatsApp/)).toBe("https://wa.me/351910000000");
    expect(href(/Email/)).toBe("mailto:geral%40exemplo.pt");
  });
  it("um número fixo não tem WhatsApp", () => { render(<Contactar f={{ ...F, telefone: "210000000" }} />); expect(screen.queryByRole("link", { name: /WhatsApp/ })).toBeNull(); });
  it("sem contacto, diz-se", () => { render(<Contactar f={{ ...F, telefone: null, email: null }} />); expect(screen.getByText("Ainda sem contacto")).toBeTruthy(); });
  it("a 1.ª escolha só se mostra na área que se procura", () => {
    const { rerender } = render(<ul><CartaoFornecedor f={F} i={0} areas={["canalizacao"]} nota={null} abrir={vi.fn()} /></ul>);
    expect(screen.queryByText("1.ª escolha")).toBeNull();
    rerender(<ul><CartaoFornecedor f={F} i={0} areas={["bombas"]} nota={null} abrir={vi.fn()} /></ul>);
    expect(screen.getByText("1.ª escolha")).toBeTruthy();
  });
  it("a atividade diz quantos documentos houve em cada ano", () => {
    render(<Atividade f={F} agora={new Date("2026-12-28T12:00:00Z")} />);
    expect(screen.getAllByRole("listitem").map((x) => x.getAttribute("aria-label"))).toEqual(["2025: 11 documentos", "2026: 1 documento"]);
    expect(screen.getByText(/dezembro de 2026/)).toBeTruthy();
  });
});
