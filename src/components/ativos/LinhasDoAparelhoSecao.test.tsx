// A «Linha associada» no detalhe de um telemóvel (P5): só leitura, a mensalidade só se a base a mandou (com ativos.custos.view), a ligação ao separador das linhas só com
// permissão, e o ativo lido (`ativoLidoDaResposta`) só traz as linhas quando a base manda a chave.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { LinhasDoAparelhoSecao } from "./LinhasDoAparelhoSecao";
import { ativoLidoDaResposta } from "./lib/tipos";
import type { LinhaDoAparelho } from "./lib/linhas";

const LINHA: LinhaDoAparelho = {
  id: "n1", numero: "+351912345678", tipo: "voz", plano: "Empresas 15", estado: "ativa", fidelizacaoAte: "2028-10-31", operadorNome: "NOS", utilizadorNome: "Ana Silva", mensalidade: 15, moeda: "EUR",
};

function ver(linhas: LinhaDoAparelho[], podeAbrir = true) {
  return render(
    <LanguageProvider>
      <MemoryRouter><LinhasDoAparelhoSecao linhas={linhas} podeAbrir={podeAbrir} /></MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => window.localStorage.setItem("language", "pt"));
afterEach(cleanup);

describe("LinhasDoAparelhoSecao", () => {
  it("lista as linhas do telemóvel (número formatado, operador, plano, quem as usa, fidelização, mensalidade) e leva ao separador das linhas", () => {
    ver([LINHA]);
    expect(screen.getByRole("heading", { name: "Linha associada" })).toBeInTheDocument();
    expect(screen.getByText("+351 912 345 678")).toBeInTheDocument();
    expect(screen.getByText("Voz · NOS · Empresas 15")).toBeInTheDocument();
    expect(screen.getByText("Usada por Ana Silva")).toBeInTheDocument();
    expect(screen.getByText("Fidelizada até 31/10/2028")).toBeInTheDocument();
    expect(screen.getByText(/15,00/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver as linhas" })).toHaveAttribute("href", "/ativos?aba=linhas");
  });

  it("sem a mensalidade (sem custos) não mostra nenhum valor; sem permissão não leva ligação", () => {
    ver([{ ...LINHA, mensalidade: null, moeda: null, utilizadorNome: null, operadorNome: null }], false);
    expect(screen.queryByText(/€|por mês/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Usada por/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("um telemóvel sem linhas di-lo", () => {
    ver([]);
    expect(screen.getByText("Este telemóvel não tem nenhuma linha associada.")).toBeInTheDocument();
  });
});

describe("ativoLidoDaResposta: a chave «linhas» de rpc_ativo_ler", () => {
  const ATIVO = {
    id: "a1", grupo: "pessoa", tipo: "telemovel", nome: "iPhone 15", codigo: "TLM-001", data_compra: "2027-01-05", valor_compra: 900, valor_residual: 0, vida_meses: 36,
    manutencao_ano: 0, estado: "ativo", forma_aquisicao: "comprado", vida_origem: "pagamento", ligado: false, ocupacoes: [],
  };

  it("sem a chave (quem lê não tem ativos.linhas.view) as linhas ficam nulas; com a chave vêm lidas", () => {
    expect(ativoLidoDaResposta({ ...ATIVO })?.linhas).toBeNull();
    expect(ativoLidoDaResposta({ ...ATIVO, linhas: [] })?.linhas).toEqual([]);
    expect(ativoLidoDaResposta({ ...ATIVO, linhas: [{ id: "n1", numero: "+351912345678", tipo: "voz", estado: "ativa" }] })?.linhas).toEqual([
      expect.objectContaining({ id: "n1", numero: "+351912345678", mensalidade: null }),
    ]);
  });
});
