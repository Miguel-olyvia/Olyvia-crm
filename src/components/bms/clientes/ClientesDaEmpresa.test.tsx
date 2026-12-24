import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
const q = vi.hoisted(() => ({ v: {} as Record<string, unknown> }));
vi.mock("@/hooks/bms/useClientesEmpresasBms", () => ({ useClientesDaEmpresa: () => q.v }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "e", name: "BM24 Beta" }, companies: [] }) }));
vi.mock("../Tecnicos", () => ({ EdificiosOndeTrabalham: () => <p>a página antiga</p> }));
import { ClientesDaEmpresa } from "./ClientesDaEmpresa";
const ver = (v: Record<string, unknown>) => { q.v = v; render(<MemoryRouter><ClientesDaEmpresa /></MemoryRouter>); };
beforeEach(() => { q.v = {}; });
it("sem o SQL fica a página de sempre", () => { ver({ data: null }); expect(screen.getByText("a página antiga")).toBeInTheDocument(); });
it("um erro diz-se, não parece uma lista vazia", () => { ver({ data: undefined, error: new Error("x") }); expect(screen.queryByText("Ainda não há clientes")).toBeNull(); expect(screen.getByRole("alert")).toBeInTheDocument(); });
it("mostra o número, o contacto e os edifícios, e os clientes aos poucos", () => {
  const c = (i: number) => ({ id: `c${i}`, nome: `Cliente ${i}`, codigo: String(i), contacto_nome: null, contacto_telefone: "210 000 000", contacto_email: null, edificios: [{ id: `b${i}`, nome: `Edifício ${i}`, sigla: "X", morada: null, abre: i !== 8 }] });
  ver({ data: Array.from({ length: 60 }, (_, i) => c(i)) });
  expect(screen.getByText("60 clientes da BM24")).toBeInTheDocument();
  expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(48);
  expect(screen.getByText("N.º 7")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Edifício 7$/ })).toHaveAttribute("href", "/bmg/edificios/b7");
  // onde a empresa não tem trabalho vê-se o edifício, mas não se abre
  expect(screen.getByText("Edifício 8").closest("a")).toBeNull();
  expect(screen.getByText("Mostrar mais")).toBeInTheDocument();
});
