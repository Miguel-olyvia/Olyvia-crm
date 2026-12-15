/**
 * A aba «Carreira» (ficha 360°): cada tipo de acontecimento só aparece com a MESMA permissão da aba atual, e sem a permissão o
 * leitor nem se monta (o hook da fonte nunca é chamado). Os hooks das fontes são simulados aqui, com dados estáveis.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ContextoFicha } from "./useContextoFicha";
import type { AbaProps } from "./AbasPessoa";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/rhExemploProviders")).moduloSupabaseFalso());
vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({ language: "pt", t: (chave: string, p?: Record<string, unknown>) => (p ? `${chave}|${JSON.stringify(p)}` : chave) }),
}));

const f = vi.hoisted(() => {
  const cargo = { linhas: [{ id: "c1", pessoa_id: "p1", cargo_id: "k1", valido_de: "2025-06-01", valido_ate: null, motivo: "promoção" }], loading: false, recusado: false, erroLeitura: false };
  const retribuicao = {
    versoes: [
      { id: "r1", valor_base: 950, valido_de: "2022-09-05", origem: "cargo", duodecimos_pct: null },
      { id: "r2", valor_base: 1230, valido_de: "2026-01-01", origem: "subida_cargo", duodecimos_pct: null },
    ],
    loading: false, recusado: false,
  };
  const alteracoes = { alteracoes: [{ id: "a1", vinculo_id: "v1", campo: "regime", valor_antes: "x", valor_depois: "y", data_efeito: "2025-02-03", autor_nome: "Helena", documento_titulo: null }], loading: false, erro: false };
  const contratoFim = { renovacoes: [{ id: "n1", vinculo_id: "v1", numero: 1, tipo: "automatica", data_fim_anterior: "2023-03-04", data_fim_nova: "2023-09-04", feita_em: "2023-03-05T00:00:00Z" }], loading: false, erroLeitura: false, renovacoesRecusadas: false };
  const equipamentos = { equipamentos: [{ id: "e1", descricao: "Portátil", entrega: "2024-03-10", devolucao: null, estadoDevolucao: null }], aCarregar: false, erro: null as string | null };
  const documentos = { documentos: [{ id: "d1", titulo: "Contrato a termo", emitido_em: null, assinado_em: "2022-09-05T10:00:00Z", assinatura_origem: "interna", anulado_em: null }], loading: false, recusado: false };
  const anexos = { anexos: [{ id: "x1", tipo: "fotografia", promovido_em: "2022-09-12T10:00:00Z" }], loading: false, recusado: false, erroCarregar: false };
  return {
    cargo, retribuicao, alteracoes, contratoFim, equipamentos, documentos, anexos,
    usePessoaCargo: vi.fn(() => cargo),
    usePessoaRetribuicao: vi.fn(() => retribuicao),
    usePessoaVinculoAlteracoes: vi.fn(() => alteracoes),
    usePessoaContratoFim: vi.fn(() => contratoFim),
    useEquipamentosCusto: vi.fn(() => equipamentos),
    usePessoaDocumentos: vi.fn(() => documentos),
    usePessoaAnexos: vi.fn(() => anexos),
    ausencias: { valor: null as unknown },
  };
});

vi.mock("@/components/rh-exemplo/hooks/usePessoaCargo", () => ({ usePessoaCargo: f.usePessoaCargo }));
vi.mock("@/components/rh-exemplo/hooks/usePessoaRetribuicao", () => ({ usePessoaRetribuicao: f.usePessoaRetribuicao }));
vi.mock("@/components/rh-exemplo/hooks/usePessoaVinculoAlteracoes", () => ({ usePessoaVinculoAlteracoes: f.usePessoaVinculoAlteracoes }));
vi.mock("@/components/rh-exemplo/hooks/usePessoaContratoFim", () => ({ usePessoaContratoFim: f.usePessoaContratoFim }));
vi.mock("@/components/rh-exemplo/hooks/useEquipamentosCusto", () => ({ useEquipamentosCusto: f.useEquipamentosCusto }));
vi.mock("@/components/rh-exemplo/hooks/usePessoaDocumentos", () => ({ usePessoaDocumentos: f.usePessoaDocumentos }));
vi.mock("@/components/rh-exemplo/hooks/usePessoaAnexos", () => ({ usePessoaAnexos: f.usePessoaAnexos }));
vi.mock("./ausenciasDaFichaContexto", () => ({ useAusenciasDaFicha: () => f.ausencias.valor }));
vi.mock("./carreira/GraficoRetribuicao", () => ({ GraficoRetribuicao: () => <div data-testid="grafico-retribuicao" /> }));

import { AbaCarreira } from "./AbaCarreira";

const TIPO_FERIAS = { id: "tf", codigo: "FERIAS", nome: "Férias", categoria: "ferias" };
const AUSENCIAS = {
  pedidos: [{ id: "q1", tipo_id: "tf", data_inicio: "2026-08-03", data_fim: "2026-08-14", dias_solicitados: 10, estado: "aprovado" }],
  saldos: [], direitos: [], saldosRecusados: false, loading: false, tiposPorId: new Map([["tf", TIPO_FERIAS]]), tiposLoading: false,
};

const PESSOA = { id: "p1", organization_id: "org-1", nome_completo: "Marta Silveira", data_admissao: "2022-09-05", data_antiguidade: "2022-09-05" };
const VINCULOS = [{ id: "v1", tipo_contrato: "termo_certo", data_inicio: "2022-09-05", data_fim: null, estado: "activo", periodo_experimental_ate: null, horas_semanais_equivalentes: 40 }];

interface Perm {
  vinculos?: boolean; laborais?: boolean; retribuicao?: boolean; ausencias?: boolean; documentos?: boolean; anexos?: boolean;
}

function contexto(p: Perm): ContextoFicha {
  return {
    trabalho: { podeVerVinculos: p.vinculos ?? false, podeVerLaborais: p.laborais ?? false, podeVerRetribuicao: p.retribuicao ?? false },
    minhaPessoaId: "outra",
    vinculoActivoId: "v1",
    podeVerAusenciasResumo: p.ausencias ?? false,
    permissoesDocumentos: { view: p.documentos ?? false, viewOwn: false },
    permissoesAnexos: { pessoasView: p.anexos ?? false, viewOwn: false },
    cargos: [{ id: "k1", nome: "Técnica de Manutenção de 1.ª" }],
  } as unknown as ContextoFicha;
}

function montar(p: Perm, extra: { vinculos?: unknown[]; pessoa?: Partial<typeof PESSOA> | Record<string, unknown> } = {}) {
  const props = { ficha: { vinculos: extra.vinculos ?? VINCULOS }, pessoa: { ...PESSOA, ...extra.pessoa }, ctx: contexto(p) } as unknown as AbaProps;
  return render(<AbaCarreira {...props} />);
}

const TODAS: Perm = { vinculos: true, laborais: true, retribuicao: true, ausencias: true, documentos: true, anexos: true };

beforeEach(() => {
  for (const fn of [f.usePessoaCargo, f.usePessoaRetribuicao, f.usePessoaVinculoAlteracoes, f.usePessoaContratoFim, f.useEquipamentosCusto, f.usePessoaDocumentos, f.usePessoaAnexos]) fn.mockClear();
  f.ausencias.valor = AUSENCIAS;
  f.equipamentos.erro = null;
  f.contratoFim.renovacoesRecusadas = false;
  f.contratoFim.erroLeitura = false;
  f.cargo.recusado = false;
});

describe("AbaCarreira: permissões por tipo", () => {
  it("com todas as permissões junta todas as fontes, mostra o gráfico, a marca de hoje e os filtros", () => {
    montar(TODAS);
    const linha = screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" });
    const texto = linha.textContent ?? "";
    expect(texto).toContain("rhCarreira.ev.contrato|");
    expect(texto).toContain("rhCarreira.ev.renovacao|");
    expect(texto).toContain("rhCarreira.ev.alteracao|");
    expect(texto).toContain("Técnica de Manutenção de 1.ª");
    expect(texto).toContain("rhCarreira.ev.retribuicaoMudou|");
    // Código real da semente: o nome sai da tradução do código fixo («FERIAS»), não do `nome` gravado.
    expect(texto).toContain("hr.ausencias.tipoNome.FERIAS");
    expect(texto).toContain("Portátil");
    expect(texto).toContain("Contrato a termo");
    expect(texto).toContain("rhCarreira.ev.anexosGuardados");
    expect(screen.getByTestId("carreira-hoje")).toBeInTheDocument();
    expect(screen.getByTestId("grafico-retribuicao")).toBeInTheDocument();
    const filtros = screen.getByRole("group", { name: "rhCarreira.filtro.rotulo" });
    expect(within(filtros).getAllByRole("button")).toHaveLength(6);
    expect(screen.queryByTestId("carreira-sem-custos")).not.toBeInTheDocument();
    // Os leitores foram montados: um por fonte; as renovações só do contrato em vigor.
    expect(f.usePessoaContratoFim).toHaveBeenCalledWith("v1", "org-1");
    expect(screen.getByText("rhCarreira.resumo.renovacoes").nextSibling).toHaveTextContent("1");
    expect(f.useEquipamentosCusto).toHaveBeenCalledWith({ pessoaId: "p1", enabled: true });
  });

  it("sem hr.pessoas.retribuicao.view: sem retribuição, sem equipamentos, sem gráfico e sem pedir nada à base", () => {
    montar({ ...TODAS, retribuicao: false });
    const texto = screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" }).textContent ?? "";
    expect(texto).not.toContain("rhCarreira.ev.retribuicao");
    expect(texto).not.toContain("Portátil");
    expect(screen.queryByTestId("grafico-retribuicao")).not.toBeInTheDocument();
    expect(f.usePessoaRetribuicao).not.toHaveBeenCalled();
    expect(f.useEquipamentosCusto).not.toHaveBeenCalled();
    expect(screen.getByTestId("carreira-sem-custos")).toHaveTextContent("rhCarreira.semPermissaoCustos");
    const filtros = screen.getByRole("group", { name: "rhCarreira.filtro.rotulo" });
    expect(within(filtros).queryByRole("button", { name: /rhCarreira\.filtro\.equipamentos/ })).not.toBeInTheDocument();
    expect(within(filtros).getByRole("button", { name: /^rhCarreira\.filtro\.cargo\d/ })).toBeInTheDocument();
    // O resumo também não conta equipamentos.
    expect(screen.queryByText("rhCarreira.resumo.equipamentosEmUso")).not.toBeInTheDocument();
  });

  it("sem hr.pessoas.vinculos.view: sem contratos, renovações nem alterações (e sem as leituras)", () => {
    montar({ ...TODAS, vinculos: false });
    const texto = screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" }).textContent ?? "";
    expect(texto).not.toContain("rhCarreira.ev.contrato|");
    expect(texto).not.toContain("rhCarreira.ev.renovacao");
    expect(texto).not.toContain("rhCarreira.ev.alteracao");
    expect(f.usePessoaContratoFim).not.toHaveBeenCalled();
    expect(f.usePessoaVinculoAlteracoes).not.toHaveBeenCalled();
    expect(screen.queryByText("rhCarreira.resumo.contratos")).not.toBeInTheDocument();
    // A admissão é da própria ficha: continua.
    expect(texto).toContain("rhCarreira.ev.admissao");
  });

  it("sem cargo, ausências, documentos nem anexos: nada desses tipos e nenhuma leitura deles", () => {
    montar({ vinculos: true });
    const texto = screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" }).textContent ?? "";
    expect(texto).not.toContain("Técnica de Manutenção");
    expect(texto).not.toContain("Férias");
    expect(texto).not.toContain("Contrato a termo");
    expect(texto).not.toContain("rhCarreira.ev.anexosGuardados");
    expect(f.usePessoaCargo).not.toHaveBeenCalled();
    expect(f.usePessoaDocumentos).not.toHaveBeenCalled();
    expect(f.usePessoaAnexos).not.toHaveBeenCalled();
    const filtros = screen.getByRole("group", { name: "rhCarreira.filtro.rotulo" });
    expect(within(filtros).getAllByRole("button")).toHaveLength(2);
  });

  it("os filtros mostram só o tipo escolhido", () => {
    montar(TODAS);
    const filtros = screen.getByRole("group", { name: "rhCarreira.filtro.rotulo" });
    const equip = within(filtros).getByRole("button", { name: /rhCarreira\.filtro\.equipamentos/ });
    fireEvent.click(equip);
    expect(equip).toHaveAttribute("aria-pressed", "true");
    const texto = screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" }).textContent ?? "";
    expect(texto).toContain("Portátil");
    expect(texto).not.toContain("rhCarreira.ev.contrato|");
  });

  it("renovações: só se lê o contrato em vigor (um pedido, não um por contrato)", () => {
    const antigo = { ...VINCULOS[0], id: "v0", data_inicio: "2021-01-01", data_fim: "2022-09-04", estado: "terminado" };
    montar(TODAS, { vinculos: [antigo, ...VINCULOS] });
    const chamados = new Set(f.usePessoaContratoFim.mock.calls.map((c) => (c as unknown[])[0]));
    expect([...chamados]).toEqual(["v1"]);
  });

  it("renovações recusadas: sem contagem (nunca «0») e sem acontecimentos de renovação", () => {
    f.contratoFim.renovacoesRecusadas = true;
    montar(TODAS);
    expect(screen.queryByText("rhCarreira.resumo.renovacoes")).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" }).textContent).not.toContain("rhCarreira.ev.renovacao");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renovações com erro de leitura: sem contagem e o erro diz-se", () => {
    f.contratoFim.erroLeitura = true;
    montar(TODAS);
    expect(screen.queryByText("rhCarreira.resumo.renovacoes")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("rhCarreira.fonte.renovacoes");
  });

  it("sem hr.pessoas.vinculos.view a admissão não diz a data de antiguidade (só se vê na aba Contratos)", () => {
    montar({ ...TODAS, vinculos: false }, { pessoa: { data_antiguidade: "2020-01-01" } });
    expect(screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" }).textContent).not.toContain("rhCarreira.ev.admissaoAntiguidade");
  });

  it("com hr.pessoas.vinculos.view a admissão diz a data de antiguidade", () => {
    montar(TODAS, { pessoa: { data_antiguidade: "2020-01-01" } });
    expect(screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" }).textContent).toContain("rhCarreira.ev.admissaoAntiguidade");
  });

  it("um filtro sem fontes permitidas ou com as fontes recusadas não aparece (nem com 0)", () => {
    f.cargo.recusado = true;
    montar({ laborais: true }, { pessoa: { data_admissao: null } });
    const filtros = screen.getByRole("group", { name: "rhCarreira.filtro.rotulo" });
    expect(within(filtros).queryByRole("button", { name: /rhCarreira\.filtro\.contratos/ })).not.toBeInTheDocument();
    expect(within(filtros).queryByRole("button", { name: /rhCarreira\.filtro\.cargo/ })).not.toBeInTheDocument();
    expect(within(filtros).getAllByRole("button")).toHaveLength(1);
  });

  it("sem hr.pessoas.vinculos.view mas com admissão, o filtro «Contratos» fica (conta a admissão)", () => {
    montar({ laborais: true });
    const filtros = screen.getByRole("group", { name: "rhCarreira.filtro.rotulo" });
    expect(within(filtros).getByRole("button", { name: /rhCarreira\.filtro\.contratos/ })).toHaveTextContent("1");
  });

  it("uma fonte que falha diz-se, e o resto da linha do tempo continua", () => {
    f.equipamentos.erro = "falhou";
    montar(TODAS);
    expect(screen.getByRole("alert")).toHaveTextContent("rhCarreira.erroFontes");
    expect(screen.getByRole("alert")).toHaveTextContent("rhCarreira.fonte.equipamentos");
    expect(screen.getByRole("list", { name: "rhCarreira.linhaTempo.titulo" }).textContent).toContain("rhCarreira.ev.contrato|");
  });
});
