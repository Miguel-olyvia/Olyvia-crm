// P3: os campos da ficha no detalhe do ativo. Só se mostra o que está preenchido (sem nada, não há secção). O nome do fornecedor vem de
// `rpc_ativo_ler`, não da lista: enquanto carrega, se a leitura falhou ou se falta a permissão de ver fornecedores, o campo diz-o em vez de desaparecer
// sem aviso; nunca se mostra um identificador.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { FichaDoAtivo } from "./FichaDoAtivo";
import { ativoDaLinha, type Ativo } from "./lib/tipos";

const BASE = { id: "a1", grupo: "pessoa", tipo: "portatil", nome: "Portátil Ana", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 900 };

function ativo(extra: Record<string, unknown> = {}, depois: Partial<Ativo> = {}): Ativo {
  const a = ativoDaLinha({ ...BASE, ...extra });
  if (!a) throw new Error("ativo inválido no teste");
  return { ...a, ...depois };
}

function ver(a: Ativo, leitura?: "ok" | "carregar" | "falhou") {
  return render(<LanguageProvider><FichaDoAtivo a={a} leitura={leitura} /></LanguageProvider>);
}

beforeEach(() => { window.localStorage.setItem("language", "pt"); });
afterEach(cleanup);

describe("FichaDoAtivo", () => {
  it("sem nenhum campo preenchido não há secção", () => {
    const { container } = ver(ativo());
    expect(container).toBeEmptyDOMElement();
  });

  it("mostra só o que está preenchido, com o rótulo de cada campo", () => {
    ver(ativo({ marca: "Dell", modelo: "Latitude 5440", garantia_ate: "2028-01-10", codigo_antigo: "PC-0007", it_nome_pc: "PC-ANA-01", it_sistema: "Windows 11", it_ram_gb: 16, it_disco_gb: 512 }));
    expect(screen.getByRole("heading", { name: "Ficha do equipamento" })).toBeInTheDocument();
    expect(screen.getByTestId("detalhe-marca")).toHaveTextContent("Dell");
    expect(screen.getByTestId("detalhe-modelo")).toHaveTextContent("Latitude 5440");
    expect(screen.getByTestId("detalhe-garantia")).toHaveTextContent("10/01/2028");
    expect(screen.getByTestId("detalhe-codigo-antigo")).toHaveTextContent("PC-0007");
    expect(screen.getByTestId("detalhe-it-nome")).toHaveTextContent("PC-ANA-01");
    expect(screen.getByTestId("detalhe-it-sistema")).toHaveTextContent("Windows 11");
    expect(screen.getByTestId("detalhe-it-ram")).toHaveTextContent("16");
    expect(screen.getByTestId("detalhe-it-disco")).toHaveTextContent("512");
    expect(screen.queryByTestId("detalhe-fornecedor")).not.toBeInTheDocument();
    expect(screen.queryByTestId("detalhe-horimetro")).not.toBeInTheDocument();
  });

  it("o horímetro mostra as horas com vírgula e a data da leitura", () => {
    ver(ativo({ grupo: "servico", tipo: null, cat_equipamento_id: "c1", horimetro_horas: 1234.5, horimetro_em: "2026-05-01" }));
    expect(screen.getByTestId("detalhe-horimetro")).toHaveTextContent("1234,5 (01/05/2026)");
  });

  it("o fornecedor mostra o nome lido; se foi apagado no Compras diz-o", () => {
    ver(ativo({ fornecedor_id: "f1" }, { fornecedorNome: "Ferragens Silva", fornecedorApagado: false }));
    expect(screen.getByTestId("detalhe-fornecedor")).toHaveTextContent("Ferragens Silva");
    cleanup();
    ver(ativo({ fornecedor_id: "f1" }, { fornecedorNome: "Oficina Velha", fornecedorApagado: true }));
    expect(screen.getByTestId("detalhe-fornecedor")).toHaveTextContent("Oficina Velha (apagado no Compras)");
  });

  it("enquanto a leitura completa carrega, o fornecedor diz «A carregar…» (nunca o identificador)", () => {
    ver(ativo({ fornecedor_id: "f1" }), "carregar");
    const linha = screen.getByTestId("detalhe-fornecedor");
    expect(linha).toHaveTextContent("A carregar…");
    expect(linha).not.toHaveTextContent("f1");
  });

  it("se a leitura falhou, o fornecedor diz que não foi possível ler o nome", () => {
    ver(ativo({ fornecedor_id: "f1" }), "falhou");
    expect(screen.getByTestId("detalhe-fornecedor")).toHaveTextContent("Não foi possível ler o nome");
  });

  it("sem permissão para ver fornecedores (a base diz pode_ver_fornecedores falso), diz-o em vez de esconder o campo", () => {
    ver(ativo({ fornecedor_id: "f1" }, { fornecedorNome: null, podeVerFornecedores: false }));
    expect(screen.getByTestId("detalhe-fornecedor")).toHaveTextContent("Sem permissão para ver fornecedores");
  });

  it("um ativo sem fornecedor não mostra a linha, nem a carregar", () => {
    ver(ativo({ marca: "Dell" }), "carregar");
    expect(screen.queryByTestId("detalhe-fornecedor")).not.toBeInTheDocument();
  });

  it("só o fornecedor, a carregar, já abre a secção (o campo não desaparece sem aviso)", () => {
    ver(ativo({ fornecedor_id: "f1" }), "carregar");
    expect(screen.getByRole("heading", { name: "Ficha do equipamento" })).toBeInTheDocument();
  });
});
