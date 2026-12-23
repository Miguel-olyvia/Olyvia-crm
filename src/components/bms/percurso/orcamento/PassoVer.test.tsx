import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ORCAMENTO_DE_TESTE } from "./contas.test-util";
import { PassoVer } from "./PassoVer";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const folha = { semente: "n", cliente: "Colégio", edificio: "Sede", hoje: "2026-12-23", valor: { valor_mes: 100, meses: 1, iva_taxa: 23, periodicidade: "mensal" as const, data_inicio: "2027-01-01", duracao_meses: 12, validade: "2027-01-22" } };
const abrir = (semSql = false) => render(<PassoVer o={ORCAMENTO_DE_TESTE} folha={folha} contacto="Ana Exemplo" tituloNegocio="Colégio" semSql={semSql} resposta={false} />);

describe("ver a proposta antes de a enviar", () => {
  it("mostra a página do cliente, com os botões dele desligados", () => {
    abrir();
    expect(screen.getByText("Olá, Ana!")).toBeInTheDocument();
    for (const nome of [/Aceitar/, /Pedir um ajuste/, /Não quero avançar/]) expect(screen.getByRole("button", { name: nome })).toBeDisabled();
  });
  it("tocar num serviço abre as linhas, sem custos nem margens", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /Ver tudo o que inclui/ }));
    const janela = within(screen.getByRole("dialog"));
    expect(janela.getByText("Cozinha")).toBeInTheDocument();
    expect(janela.queryByText(/cust|margem/i)).toBeNull();
  });
  it("numa base que ainda não guarda as linhas, diz que elas não seguem e não as mostra", () => {
    abrir(true);
    expect(screen.getByRole("status")).toHaveTextContent("BMG 12");
    expect(screen.queryByRole("button", { name: /Ver tudo o que inclui/ })).toBeNull();
  });
});
