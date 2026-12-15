/**
 * Visao geral da ficha (RH): o cartao Ativos mostra o material atribuido a pessoa e leva a aba Custo; os cartoes vazios
 * Tarefas, Formacoes e Despesas ja nao existem. Os valores dos equipamentos nunca chegam a quem nao ve retribuicoes.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({
    language: "pt",
    t: (chave: string, params?: Record<string, unknown>) => (params ? `${chave}:${JSON.stringify(params)}` : chave),
  }),
}));
// O cartao Ausencias le a leitura partilhada da ficha (sem consulta propria): se o hook fosse chamado, o teste falhava.
const ausenciasDaPessoa = vi.hoisted(() => vi.fn(() => { throw new Error("a Visao geral nao le ausencias por si"); }));
vi.mock("@/components/rh-exemplo/hooks/useAusenciasDaPessoa", () => ({ useAusenciasDaPessoa: ausenciasDaPessoa }));

const estado = vi.hoisted(() => ({
  hook: { equipamentos: null as unknown, aCarregar: false, erro: null as string | null },
  chamadas: [] as Array<{ pessoaId?: string | null; enabled?: boolean } | undefined>,
}));
vi.mock("@/components/rh-exemplo/hooks/useEquipamentosCusto", () => ({
  useEquipamentosCusto: (opcoes?: { pessoaId?: string | null; enabled?: boolean }) => {
    estado.chamadas.push(opcoes);
    return estado.hook;
  },
}));

import { PessoaVisaoGeralTab } from "@/components/rh-exemplo/PessoaVisaoGeralTab";
import { ContextoAusenciasDaFicha, type AusenciasDaFicha } from "@/components/rh-exemplo/ficha/ausenciasDaFichaContexto";
import type { Pessoa } from "@/components/rh-exemplo/tipos";

const PESSOA = { id: "p1", email_trabalho: null, data_admissao: null } as unknown as Pessoa;
const equip = (id: string, estadoEq: "atribuido" | "devolvido", devolucao: string | null = null) => ({
  id, pessoaId: "p1", tipo: "portatil", descricao: `Equip ${id}`, valor: 999, entrega: "2026-01-01", estado: estadoEq, devolucao,
});

function montar(podeVerRetribuicao = true, onAbrirSeparador = vi.fn()) {
  render(
    <PessoaVisaoGeralTab
      pessoa={PESSOA} reportaANome={null} entidadeLegalNome={null} vinculos={[]} horarioRealizado={[]} retribuicao={null}
      podeVerRealizado podeVerAusencias={false} podeVerRetribuicao={podeVerRetribuicao} onAbrirSeparador={onAbrirSeparador}
    />,
  );
  return onAbrirSeparador;
}

beforeEach(() => {
  estado.hook = { equipamentos: null, aCarregar: false, erro: null };
  estado.chamadas = [];
});

describe("Visao geral: cartao Ativos", () => {
  it("mostra quantos equipamentos estao atribuidos, sem contar os devolvidos, e nunca o valor", () => {
    estado.hook = {
      equipamentos: [equip("a", "atribuido"), equip("b", "atribuido"), equip("c", "devolvido", "2026-03-01")],
      aCarregar: false, erro: null,
    };
    montar();
    const cartao = screen.getByRole("button", { name: /hr\.visaoGeral\.cards\.activos/ });
    expect(cartao.textContent).toContain('hr.visaoGeral.activosAtribuidos:{"contagem":2}');
    expect(cartao.textContent).not.toContain("999");
  });

  it("com zero atribuidos diz que nao ha nenhum", () => {
    estado.hook = { equipamentos: [equip("c", "devolvido", "2026-03-01")], aCarregar: false, erro: null };
    montar();
    expect(screen.getByRole("button", { name: /hr\.visaoGeral\.cards\.activos/ }).textContent).toContain("hr.visaoGeral.semActivos");
  });

  it("a carregar mostra o estado de carregamento, nao zero", () => {
    estado.hook = { equipamentos: null, aCarregar: true, erro: null };
    montar();
    const texto = screen.getByRole("button", { name: /hr\.visaoGeral\.cards\.activos/ }).textContent;
    expect(texto).toContain("hr.visaoGeral.activosACarregar");
    expect(texto).not.toContain("semActivos");
  });

  it("com erro de leitura mostra o erro, nunca zero equipamentos", () => {
    estado.hook = { equipamentos: null, aCarregar: false, erro: "falhou" };
    montar();
    const texto = screen.getByRole("button", { name: /hr\.visaoGeral\.cards\.activos/ }).textContent;
    expect(texto).toContain("hr.visaoGeral.activosErro");
    expect(texto).not.toContain("semActivos");
  });

  it("sem permissao de ver retribuicoes mostra «Sem acesso» e nao pede equipamentos", () => {
    montar(false);
    expect(screen.getByRole("button", { name: /hr\.visaoGeral\.cards\.activos/ }).textContent).toContain("hr.semAcesso");
    expect(estado.chamadas.every((c) => c?.enabled === false)).toBe(true);
  });

  it("so pede os equipamentos da pessoa aberta, e so com permissao", () => {
    montar(true);
    expect(estado.chamadas.length).toBeGreaterThan(0);
    expect(estado.chamadas.every((c) => c?.pessoaId === "p1" && c?.enabled === true)).toBe(true);
  });

  it("o clique abre a aba Custo", () => {
    estado.hook = { equipamentos: [equip("a", "atribuido")], aCarregar: false, erro: null };
    const onAbrir = montar();
    fireEvent.click(screen.getByRole("button", { name: /hr\.visaoGeral\.cards\.activos/ }));
    expect(onAbrir).toHaveBeenCalledWith("custo");
  });
});

describe("Visao geral: cartoes removidos", () => {
  it("Tarefas, Formacoes e Despesas ja nao existem, nem ha cartoes «Em construcao» desses", () => {
    montar();
    expect(screen.queryByText("hr.pessoa.tabs.tarefas")).toBeNull();
    expect(screen.queryByText("hr.visaoGeral.cards.formacoes")).toBeNull();
    expect(screen.queryByText("hr.visaoGeral.cards.despesas")).toBeNull();
  });
});

describe("Visao geral: textos dos cartoes (14/12)", () => {
  it("Ponto e Folha de horas sem permissao dizem «Sem acesso», como Ausencias, e nunca «Em construcao»", () => {
    render(
      <PessoaVisaoGeralTab
        pessoa={PESSOA} reportaANome={null} entidadeLegalNome={null} vinculos={[]} horarioRealizado={[]} retribuicao={null}
        podeVerRealizado={false} podeVerAusencias={false} podeVerRetribuicao onAbrirSeparador={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /^hr\.visaoGeral\.cards\.ponto/ }).textContent).toContain("hr.semAcesso");
    expect(screen.getByRole("button", { name: /^hr\.visaoGeral\.cards\.folhaHoras/ }).textContent).toContain("hr.semAcesso");
    expect(screen.queryByText("hr.emConstrucao.title")).toBeNull();
  });

  it("o cartao da retribuicao mostra o valor em euros, formatado", () => {
    const retribuicao = { valor_base: 1250.5, moeda: "EUR" } as never;
    render(
      <PessoaVisaoGeralTab
        pessoa={PESSOA} reportaANome={null} entidadeLegalNome={null} vinculos={[]} horarioRealizado={[]} retribuicao={retribuicao}
        podeVerRealizado podeVerAusencias={false} podeVerRetribuicao onAbrirSeparador={vi.fn()}
      />,
    );
    const texto = (screen.getByRole("button", { name: "hr.visaoGeral.cards.compensacoes" }).textContent ?? "").replace(/\s/g, " ");
    expect(texto).toContain("1250,50 €".replace(/\s/g, " "));
    expect(texto).not.toContain("EUR");
  });

  it("o cartao Ativos diz «Ver em Custo»", () => {
    montar();
    expect(screen.getByRole("button", { name: /hr\.visaoGeral\.cards\.activos/ }).textContent).toContain("hr.visaoGeral.verEmCusto");
  });
});

describe("Visao geral: cartao Ausencias (leitura partilhada da ficha)", () => {
  const partilhada = (o: Partial<AusenciasDaFicha>): AusenciasDaFicha => ({
    pedidos: [], saldos: [], direitos: [], saldosRecusados: false, loading: false, tiposPorId: new Map(), tiposLoading: false, ...o,
  });
  function comAusencias(valor: AusenciasDaFicha | null, podeVerAusencias = true) {
    render(
      <ContextoAusenciasDaFicha.Provider value={valor}>
        <PessoaVisaoGeralTab
          pessoa={PESSOA} reportaANome={null} entidadeLegalNome={null} vinculos={[]} horarioRealizado={[]} retribuicao={null}
          podeVerRealizado podeVerAusencias={podeVerAusencias} podeVerRetribuicao onAbrirSeparador={vi.fn()}
        />
      </ContextoAusenciasDaFicha.Provider>,
    );
    return screen.getByRole("button", { name: "hr.pessoa.tabs.ausencias" }).textContent ?? "";
  }

  it("conta os pendentes da leitura partilhada, sem pedir nada", () => {
    const pedidos = [{ estado: "pendente_rh" }, { estado: "pendente_chefia" }, { estado: "aprovado" }] as AusenciasDaFicha["pedidos"];
    expect(comAusencias(partilhada({ pedidos }))).toContain('hr.visaoGeral.ausenciasPendentes:{"contagem":2}');
    expect(ausenciasDaPessoa).not.toHaveBeenCalled();
  });

  it("enquanto a leitura nao chegou nunca diz «sem pedidos»", () => {
    expect(comAusencias(null)).not.toContain("hr.visaoGeral.semPedidosPendentes");
  });

  it("enquanto a leitura carrega nunca diz «sem pedidos»", () => {
    expect(comAusencias(partilhada({ loading: true }))).not.toContain("hr.visaoGeral.semPedidosPendentes");
  });

  it("sem permissao diz «Sem acesso», mesmo com dados no contexto", () => {
    expect(comAusencias(partilhada({ pedidos: [{ estado: "pendente_rh" }] as AusenciasDaFicha["pedidos"] }), false)).toContain("hr.semAcesso");
  });
});
