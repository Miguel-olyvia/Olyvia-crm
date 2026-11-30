// «Por devolver» no diálogo de Terminar com licenças (P4): o lugar de licença aberto bloqueia a saída como um ativo, e o RH que o pode resolver (ativos.licencas.edit)
// vê «Libertar lugar» e «Reatribuir». Quem faz a saída sem ver as licenças não fica num beco: em vez de «nada por devolver» diz que há licenças por libertar e a quem pedir.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { PorDevolver } from "@/components/ativos/lib/porDevolver";

const m = vi.hoisted(() => ({ leitura: {} as Record<string, unknown>, permissoes: [] as string[] }));
vi.mock("@/hooks/ativos/useAtivosPorDevolver", () => ({ useAtivosPorDevolver: () => m.leitura }));
vi.mock("@/hooks/ativos/useLicencaMutacoes", () => ({
  useLicencaMutacoes: () => ({ fecharLugar: vi.fn(), gravar: vi.fn(), cancelar: vi.fn(), atribuirLugar: vi.fn(), gravarRefaturacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useLicencas", () => ({ useLicencasOpcoes: () => ({ opcoes: null, aCarregar: false, falhou: false }) }));
vi.mock("@/components/rh-exemplo/hooks/usePermissions", () => ({
  usePermissions: () => ({ hasPermission: (p: string) => m.permissoes.includes(p), hasAnyPermission: () => false, permissions: m.permissoes, loading: false }),
}));

import { PorDevolverNaSaida } from "./PorDevolverNaSaida";

const COM_LICENCA: PorDevolver = {
  hoje: "2026-11-27", dias: 365, detalhe: true, totalPessoas: 1, totalItens: 1,
  pessoas: [{ pessoaId: "p1", nome: "Ana Silva", saidaPrevista: "2026-12-09", origem: "fim_contrato", diasRestantes: 12, vinculoId: "v1", nItens: 1,
    itens: [{ origem: "licenca", itemId: "g1", refId: "l1", codigo: null, nome: "Microsoft 365", desde: "2026-01-02" }], ocultos: { licenca: 0, linha: 0, frota: 0 } }],
};
const SO_OCULTOS: PorDevolver = { ...COM_LICENCA, pessoas: [{ ...COM_LICENCA.pessoas[0], itens: [], ocultos: { licenca: 1, linha: 0, frota: 0 } }] };
const leitura = (dados: PorDevolver) => { m.leitura = { estado: "ok", dados, mensagem: null, aAtualizar: false, refazer: vi.fn() }; };
const ver = () => render(<LanguageProvider><MemoryRouter><PorDevolverNaSaida organizationId="org-1" pessoaId="p1" dias={365} /></MemoryRouter></LanguageProvider>);

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.permissoes = ["hr.pessoas.vinculos.view", "hr.pessoas.retribuicao.view"];
  leitura(COM_LICENCA);
});
afterEach(cleanup);

describe("PorDevolverNaSaida com licenças (uma pessoa)", () => {
  it("mostra o lugar de licença como um item por devolver, sem ações a quem não edita licenças", () => {
    ver();
    expect(screen.getByText("Microsoft 365")).toBeInTheDocument();
    expect(screen.getByText("Licença")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Libertar lugar/ })).not.toBeInTheDocument();
  });

  it("com ativos.licencas.edit oferece «Libertar lugar» e «Reatribuir» no próprio diálogo de Terminar", () => {
    m.permissoes = [...m.permissoes, "ativos.licencas.edit"];
    ver();
    expect(screen.getByRole("button", { name: "Libertar lugar de Microsoft 365" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reatribuir lugar de Microsoft 365" })).toBeInTheDocument();
  });

  it("só com itens escondidos diz que há licenças por libertar e a quem pedir; nunca «nada por devolver»", () => {
    leitura(SO_OCULTOS);
    ver();
    expect(screen.getByText("1 licença por libertar: peça a quem gere as licenças.")).toBeInTheDocument();
    expect(screen.queryByText(/Nada por devolver/)).not.toBeInTheDocument();
  });
});
