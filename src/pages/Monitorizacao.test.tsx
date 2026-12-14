import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const agora = new Date().toISOString();
const respostas: Record<string, unknown> = {
  mon_resumo: { entradas: 2, pessoas: 1, tempo_medio: 95, tempo_total: 190, visitas: 3, telemovel: 1, entradas_hoje: 2, agora: 1,
    empresas: [{ id: "org1", nome: "nike", ligado: true }], pessoas_lista: [{ id: "u1", nome: "Rúben" }] },
  mon_entradas: [{ entrada: "e1", user_id: "u1", nome: "Rúben", empresa: "nike", inicio: agora, fim: agora, segundos: 110, paginas: 2, dispositivo: "telemovel", login: true, total: 1 }],
  mon_pessoas: [{ user_id: "u1", nome: "Rúben", entradas: 2, segundos: 190, paginas: 2, ultima: agora, telemovel: 1, total: 1 }],
  mon_paginas: [{ pagina: "/cerebro", visitas: 1, pessoas: 1, segundos: 70, media: 70, total: 1 }],
  mon_sessao: [{ pagina: "/negocios?vista=operacoes", entrou: agora, segundos: 40, dispositivo: "desktop", login: true }],
};
let atraso = 0;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string) => new Promise((r) => setTimeout(() => r({ data: respostas[nome] ?? null, error: null }), atraso)),
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompanyOpcional: () => ({ activeCompany: { id: "org1", name: "nike" } }) }));
vi.mock("@/hooks/useTranslation", () => ({ useTranslation: () => ({ t: (k: string) => (k === "sidebar.cerebro" ? "Cérebro" : k) }) }));

import Monitorizacao from "./Monitorizacao";

describe("/monitorizacao", () => {
  it("desenha os números e as entradas, e abre a sequência", async () => {
    atraso = 20; // as listas chegam depois do primeiro desenho
    render(<MemoryRouter initialEntries={["/monitorizacao"]}><Monitorizacao /></MemoryRouter>);
    expect(await screen.findByText("Com palavra-passe")).toBeTruthy();
    expect(screen.getByText("Entradas hoje")).toBeTruthy();
    expect(screen.getByText("Registo ligado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(await screen.findByText("Operações")).toBeTruthy();
  });

  it("vista das páginas com o nome do menu", async () => {
    render(<MemoryRouter initialEntries={["/monitorizacao?ver=paginas"]}><Monitorizacao /></MemoryRouter>);
    expect(await screen.findByText("Cérebro")).toBeTruthy();
  });

  it("vista das pessoas", async () => {
    render(<MemoryRouter initialEntries={["/monitorizacao?ver=pessoas"]}><Monitorizacao /></MemoryRouter>);
    expect(await screen.findByText(/2 entradas · 2 páginas/)).toBeTruthy();
  });
});
