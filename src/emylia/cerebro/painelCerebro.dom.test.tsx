// 10/12: o painel do Cérebro desenha-se sem o grafo: a faixa com os números, os agentes, as obras e a base em lista.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ObraCerebro } from "./grafoConhecimento";
import { montarGrafo, resumoDosAgentes } from "./grafoConhecimento";
import { indicadores } from "./painelCerebro";
import { CartoesAgentes, FaixaCerebro, ListaObras } from "./PainelAgentes";
import { BaseConhecimento } from "./BaseConhecimento";

const degraus = { plano: 2, equipa: 2, materiais: 1, cliente: 1, margem: 1, aprendizagem: 0 } as const;
const OBRAS: ObraCerebro[] = [
  { numero: 1048, nome: "Tiago Bandarra", estado: "em curso", fim: "qui, 8 abr", degraus: { ...degraus }, feitos: [],
    propostas: [
      { agente: "plano", modo: "pede", titulo: "Canalização está atrasada 1 dia útil" },
      { agente: "equipa", modo: "ver", titulo: "Pintura não tem técnico" },
      { agente: "equipa", modo: "ver", titulo: "Reboco não tem técnico" },
    ] },
];

describe("o painel do Cérebro", () => {
  it("a faixa mostra as decisões e filtra ao tocar num número", () => {
    const onVista = vi.fn();
    render(<MemoryRouter><FaixaCerebro ind={indicadores(OBRAS)} obras={OBRAS} vista="pede" onVista={onVista} onVerLista={() => {}} /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toContain("1 decisão dos agentes à espera");
    fireEvent.click(screen.getByRole("button", { name: /Todas as propostas/ }));
    expect(onVista).toHaveBeenCalledWith("todas");
    expect(screen.getByRole("link", { name: /Obra 1048/ }).getAttribute("href")).toBe("/negocios?vista=operacoes&obra=1048");
  });
  it("os agentes dizem o que mais propõem", () => {
    render(<MemoryRouter><CartoesAgentes agentes={resumoDosAgentes(OBRAS)} obras={OBRAS} escolhido={null} onEscolher={() => {}} /></MemoryRouter>);
    expect(screen.getByRole("button", { name: /Equipa/ }).textContent).toContain("Tarefas sem técnico");
  });
  it("a lista junta as propostas parecidas e abre o detalhe", () => {
    render(<MemoryRouter><ListaObras obras={OBRAS} filtro={{ vista: "todas", agente: null, texto: "" }} onFiltro={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Tiago Bandarra")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Decidir na obra/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Ver 3 propostas/ }));
    expect(screen.getByText("Pintura não tem técnico")).toBeTruthy();
  });
  it("a base de conhecimento em lista, sem grafo", () => {
    const g = montarGrafo([{ chave: "negocio:1048", tipo: "negocio", numero: 1048, titulo: "Negócio 1048 · Tiago Bandarra", texto: "Fase obra.", dados: {} }], OBRAS);
    const onAbrir = vi.fn();
    render(<MemoryRouter><BaseConhecimento grafo={g} carregado onAbrir={onAbrir} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /Negócio 1048/ }));
    expect(onAbrir).toHaveBeenCalledWith("negocio:1048");
  });
});
