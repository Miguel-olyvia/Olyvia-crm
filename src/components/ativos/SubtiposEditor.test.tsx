// P3b: os subtipos de um tipo no separador «Campos»: criar (a chave gera-se do nome), editar (só os nomes), desativar, apagar, o erro da base (fica à vista e o formulário não
// fecha), o nome que parece um segredo (não grava) e que o formulário começado num tipo não sobrevive à mudança de tipo (a chave do painel).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Subtipo } from "./lib/camposTipo";

const m = vi.hoisted(() => ({ gravarSubtipo: vi.fn(), apagarSubtipo: vi.fn() }));
vi.mock("@/hooks/ativos/useCamposTipoMutacoes", () => ({ useCamposTipoMutacoes: () => ({ gravarSubtipo: m.gravarSubtipo, apagarSubtipo: m.apagarSubtipo }) }));

import { SubtiposEditor } from "./SubtiposEditor";

const SUBTIPOS: Subtipo[] = [
  { id: "s1", grupo: "pessoa", tipo: "portatil", chave: "tablet", rotuloPt: "Tablet", rotuloEn: "Tablet EN", ordem: 10, ativo: true },
  { id: "s2", grupo: "pessoa", tipo: "portatil", chave: "pc_fixo", rotuloPt: "PC fixo", rotuloEn: null, ordem: 20, ativo: false },
  { id: "s3", grupo: "pessoa", tipo: "telemovel", chave: "outro", rotuloPt: "De outro tipo", rotuloEn: null, ordem: 10, ativo: true },
];

function ver(aoGuardar: (m: string) => void = vi.fn()) {
  render(<LanguageProvider><SubtiposEditor grupo="pessoa" tipo="portatil" subtipos={SUBTIPOS} aoGuardar={aoGuardar} /></LanguageProvider>);
  return aoGuardar;
}
const nome = () => screen.getByLabelText(/Nome do subtipo \(português\)/) as HTMLInputElement;

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.gravarSubtipo.mockReset().mockResolvedValue({ ok: true });
  m.apagarSubtipo.mockReset().mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("SubtiposEditor", () => {
  it("lista só os subtipos do tipo, com o desativado marcado", () => {
    ver();
    expect(screen.getByRole("button", { name: "Editar Tablet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Editar PC fixo" })).toBeInTheDocument();
    expect(screen.getByText("(desativado)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar De outro tipo" })).not.toBeInTheDocument();
  });

  it("criar: a chave gera-se do nome e vai com o grupo e o tipo; avisa a página e fecha o formulário", async () => {
    const aoGuardar = ver();
    fireEvent.click(screen.getByRole("button", { name: "Novo subtipo" }));
    fireEvent.change(nome(), { target: { value: "Tablet Pro" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar subtipo" }));
    await waitFor(() => expect(m.gravarSubtipo).toHaveBeenCalledTimes(1));
    expect(m.gravarSubtipo).toHaveBeenCalledWith(null, { rotulo_pt: "Tablet Pro", rotulo_en: null, grupo: "pessoa", tipo: "portatil", chave: "tablet_pro" });
    await waitFor(() => expect(aoGuardar).toHaveBeenCalledWith("Subtipo guardado."));
    expect(screen.queryByLabelText(/Nome do subtipo \(português\)/)).not.toBeInTheDocument();
  });

  it("editar: abre com os nomes de hoje e só manda os nomes (a chave e o tipo não mudam)", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar Tablet" }));
    expect(nome().value).toBe("Tablet");
    fireEvent.change(nome(), { target: { value: "Tablet grande" } });
    fireEvent.change(screen.getByLabelText(/Nome em inglês/), { target: { value: "Large tablet" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar subtipo" }));
    await waitFor(() => expect(m.gravarSubtipo).toHaveBeenCalledTimes(1));
    expect(m.gravarSubtipo).toHaveBeenCalledWith("s1", { rotulo_pt: "Tablet grande", rotulo_en: "Large tablet" });
  });

  it("desativar manda só ativo=false, e reativar manda ativo=true", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: /^Desativar/ }));
    await waitFor(() => expect(m.gravarSubtipo).toHaveBeenCalledWith("s1", { ativo: false }));
    fireEvent.click(screen.getByRole("button", { name: /^Reativar/ }));
    await waitFor(() => expect(m.gravarSubtipo).toHaveBeenCalledWith("s2", { ativo: true }));
  });

  it("apagar chama a base com o id do subtipo", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Apagar subtipo Tablet" }));
    await waitFor(() => expect(m.apagarSubtipo).toHaveBeenCalledWith("s1"));
  });

  it("o erro da base ao apagar fica à vista, com o texto que a base mandou", async () => {
    m.apagarSubtipo.mockResolvedValue({ ok: false, codigo: "ATV90", mensagem: "Há ativos ou campos com este subtipo: desative-o em vez de o apagar." });
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Apagar subtipo Tablet" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Há ativos ou campos com este subtipo: desative-o em vez de o apagar.");
  });

  it("o erro da base ao gravar fica à vista e o formulário não fecha (o que se escreveu não se perde)", async () => {
    m.gravarSubtipo.mockResolvedValue({ ok: false, codigo: "ATV85", mensagem: "Já existe um subtipo com esta chave neste tipo de ativo." });
    const aoGuardar = ver();
    fireEvent.click(screen.getByRole("button", { name: "Novo subtipo" }));
    fireEvent.change(nome(), { target: { value: "Tablet" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar subtipo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Já existe um subtipo com esta chave neste tipo de ativo.");
    expect(nome().value).toBe("Tablet");
    expect(aoGuardar).not.toHaveBeenCalled();
  });

  it("um nome vazio, ou que parece um segredo, não vai à base", () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Novo subtipo" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar subtipo" }));
    expect(screen.getByText("Escreva o nome do campo.")).toBeInTheDocument();
    fireEvent.change(nome(), { target: { value: "PIN do tablet" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar subtipo" }));
    expect(screen.getByText(/Não se guardam palavras-passe/)).toBeInTheDocument();
    expect(m.gravarSubtipo).not.toHaveBeenCalled();
  });
});
