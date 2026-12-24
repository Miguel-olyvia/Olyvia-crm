import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ modulos: {} as Record<string, boolean>, carregado: true, meu: {} as Record<string, unknown>, lido: vi.fn() }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o" }, isLoading: false }) }));
vi.mock("@/hooks/useOrgContexto", () => ({ useOrgContextoEstado: () => ({ contexto: { modulos: f.modulos }, carregado: f.carregado }) }));
vi.mock("@/hooks/bms/usePontoBms", () => ({ useMeuPonto: () => { f.lido(); return f.meu; } }));
import UmSoPonto from "./UmSoPonto";
const abrir = (em = "/rh-exemplo/assiduidade") => render(<MemoryRouter initialEntries={[em]}><Routes><Route path="/rh-exemplo/assiduidade" element={<UmSoPonto>antigo</UmSoPonto>} /><Route path="/bmg/ponto" element="novo" /></Routes></MemoryRouter>);
beforeEach(() => { f.modulos = { bmg_rh: true }; f.carregado = true; f.meu = { data: { pessoa: { id: "p" } } }; f.lido.mockReset(); });

it("nas empresas da BMG o ponto é um só", () => { abrir(); expect(screen.getByText("novo")).toBeInTheDocument(); });
it("os separadores do RH continuam a abrir", () => { abrir("/rh-exemplo/assiduidade?aba=calendario"); expect(screen.getByText("antigo")).toBeInTheDocument(); });
it("noutra empresa não muda nem lê nada", () => { f.modulos = {}; abrir(); expect(screen.getByText("antigo")).toBeInTheDocument(); expect(f.lido).not.toHaveBeenCalled(); });
it("sem a base pronta, ou sem ficha, fica o de sempre", () => { f.meu = { data: null }; abrir(); expect(screen.getByText("antigo")).toBeInTheDocument(); });
it("um erro mostra-se, em vez de abrir o relógio antigo", () => { f.meu = { isError: true, error: new Error("Sem rede") }; abrir(); expect(screen.queryByText("antigo")).toBeNull(); expect(screen.queryByText("novo")).toBeNull(); });
it("enquanto não se sabe a empresa, espera", () => { f.modulos = {}; f.carregado = false; abrir(); expect(screen.queryByText("antigo")).toBeNull(); });
