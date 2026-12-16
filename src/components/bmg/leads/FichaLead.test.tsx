// BMG-Services (fase 2; redesenho 16/12): a ficha da lead ligada a bmg_ler_lead. Avançar/recuar UM passo (Avançar só com as
// condições cumpridas), ganhar só no Fecho (com confirmação), orçamento bloqueado antes da visita, levantamento só com as secções
// dos serviços pedidos, botões por permissão (editar, autorizar margem, ver custos) e a gravação automática (só o campo alterado,
// o erro repõe o valor, Ctrl+Z desfaz, quem só vê não edita).
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { FichaLead } from "./FichaLead";
import type { CalculoOrcamento, DetalheLead, EtapaLead } from "@/hooks/bmg/tiposF2";
import { CHAVES_ETAPAS } from "./regrasLeads";

const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
const est = vi.hoisted(() => ({ d: null as unknown, h: {} as Record<string, { mutate: ReturnType<typeof vi.fn>; mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }> }));
type Fn = Mock<(...a: unknown[]) => unknown>;
const rpc = vi.hoisted(() => ({ fn: null as unknown as Fn, toast: null as unknown as Fn }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/rpcBmg", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: (...a: unknown[]) => rpc.fn(...a) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => rpc.toast(...a), useToast: () => ({ toasts: [] }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/bmg/useOcorrencias", () => ({ usePessoasResumo: () => ({ pessoas: [], carregando: false }) }));
vi.mock("@/hooks/bmg/useLeads", () => {
  const h = (n: string) => () => est.h[n];
  return {
    useLead: () => ({ detalhe: est.d, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
    useAvancarLead: h("avancar"), useRecuarLead: h("recuar"), useGuardarLead: h("guardar"), useApagarLead: h("apagar"),
    useResponderChecklist: h("responder"), useNaoQualificar: h("naoQual"), useGuardarLevantamento: h("lev"),
    useGuardarOrcamentoLead: h("orc"), useAutorizarMargem: h("aut"), useGuardarProposta: h("prop"), useApresentarProposta: h("apres"),
    useMarcarFollowup: h("fu"), useFecharLead: h("fechar"), useReabrirLead: h("reabrir"), useMarcarReativacao: h("reat"),
  };
});

const calcOk: CalculoOrcamento = {
  disponivel: true, motivo: null, metodo: { versao_id: "v1", versao: 1, estado: "validada", validada: true }, aviso_valores_exemplo: false,
  nivel: "Standard", uplift_pct: 0, parametros: { margemAlvo: 35, piso: 30, margemSub: 15 },
  servicos: [{ codigo: "S1", nome: "Facility Management", base: "40 h/ano de gestão", custo_proprio: 100, subcontratos: 0 }],
  pacotes: (["Good", "Better", "Best"] as const).map((n, k) => ({
    nivel: n, nome: n, descricao: null, modo: "automatica" as const, ajustado: false, servicos: ["S1", "S3"], custo_proprio: 600, subcontratos: 0,
    margem_pct: 38, desconto_pct: 0, preco_mensal: 1000 + k, preco_anual: 12000, margem_efetiva: k === 0 ? 0.25 : 0.4,
    cor: k === 0 ? "vermelho" as const : "verde" as const, autorizado: false, autorizacao: null, precisa_autorizacao: k === 0, abaixo_piso: k === 0, verde: k !== 0,
  })),
  escolhido: "Better", preco_escolhido: 1001, controlo_verde: true,
  contratos_previstos: [{ servico_codigo: "S1", servico_nome: "Facility Management", organization_id: "o1", empresa: "BMGest", valor_mensal: 1001, sla_urgente_h: 8, sla_normal_h: 48 }],
};

function detalhe(etapa: EtapaLead, x: { calc?: CalculoOrcamento; pode?: boolean; autorizar?: boolean; custos?: boolean; servicos?: ("S2" | "S3" | "S4")[]; pronta?: boolean } = {}): DetalheLead {
  const idx = CHAVES_ETAPAS.indexOf(etapa);
  return {
    lead: {
      id: "l1", numero: "LD-2026-0001", organization_id: "o1", nome: "Torre Alfa", contacto_nome: "Ana", contacto_funcao: null, telefone: null, email: null,
      origem: "Site", direcao: "inbound", decisor_cargo: null, nicho: "Banca", modelo: "corporate", localizacao: "Av. da Liberdade 1", zona: null,
      lat: null, lng: null, pisos: 5, caves: 1, fracoes_por_piso: 2, estilo: "moderno", nivel: "Standard", servicos: x.servicos ?? ["S3"],
      etapa, etapa_idx: idx, etapa_desde: "2026-12-01", coluna: etapa, classificacao: idx >= 3 ? "sql" : null, motivo_classificacao: null,
      resultado: null, responsavel_pessoa_id: null, responsavel_nome: null, proxima_acao: null, r1_em: null, visita_em: idx >= 4 ? "2026-12-10" : null,
      notas: null, demo: true, created_at: "2026-12-01", updated_at: "2026-12-02",
    },
    qualificacao: { icp: [{ chave: "nicho", texto: "O nicho está no ICP?", resposta: null }], sql: [], icp_estado: "por", sql_estado: "por", pode_agendar_visita: false },
    levantamento: {
      oper: { utilizadores: null, dias: null, wc: null, cestos: null, contentores: null, garagem_m2: null, alcatifa_m2: null, distancia_km: null },
      fm_reporting: null, conc: { postos: null, horas_dia: null, dias_semana: null, seguranca_noturna: null }, trans: { nivel: null, janelas: null, fronteira: null },
      zonas: [], fm_tarefas: [], sistemas: [{ sistema: "elevadores", area: "Acessos", rotulo: "Elevadores", existe: null, unidades: null, executa: null, visitas_ano: null, horas_visita: null, euro_visita: null }],
      fotos: [], completude: { itens: [], pct: 40, em_falta: ["Cestos"] },
    },
    diagnostico: { problemas: null, solucao: null, resultado: null, ok: false },
    orcamento: { margens: { Good: 38, Better: 38, Best: 38 }, pacote_escolhido: "Better", pacotes_ajuste: null, congelado: false, congelado_em: null, calculo: x.calc ?? { disponivel: false, motivo: "sem_visita" } },
    proposta: null,
    fecho: { resultado: null, fechada_em: null, motivo: null, fase: null, concorrente: null, edificio_id: null, edificio_nome: null, arranque_em: null, avaliacao_em: null, contratos: [] },
    reativacoes: [],
    bloqueios_avancar: idx < 10 && !x.pronta ? [{ codigo: "icp", titulo: "Filtro ICP", texto: "As cinco perguntas têm de ser «sim».", separador: "qualificacao" }] : [],
    proxima_etapa: idx < 10 ? CHAVES_ETAPAS[idx + 1]! : null,
    historico: [],
    permissoes: { pode_editar: x.pode ?? true, pode_autorizar: !!x.autorizar, ve_custos: x.custos ?? true, orcamento_bloqueado: false },
  };
}

const arvore = () => <QueryClientProvider client={new QueryClient()}><MemoryRouter><div className="bmg-mod"><FichaLead id="l1" /></div></MemoryRouter></QueryClientProvider>;
const desenhar = () => render(arvore());
const aba = (n: string) => fireEvent.click(screen.getByRole("tab", { name: new RegExp(`^${n}`) }));
beforeEach(() => {
  for (const k of ["avancar", "recuar", "guardar", "apagar", "responder", "naoQual", "lev", "orc", "aut", "prop", "apres", "fu", "fechar", "reabrir", "reat"]) est.h[k] = m();
  est.d = detalhe("entrada");
  rpc.fn = vi.fn<(...a: unknown[]) => unknown>().mockResolvedValue(null);
  rpc.toast = vi.fn<(...a: unknown[]) => unknown>();
});
afterEach(cleanup);

describe("Ficha da lead", () => {
  it("jornada em 11 passos, 7 separadores e o que falta para avançar", () => {
    desenhar();
    expect(screen.getByRole("heading", { level: 1, name: "Torre Alfa" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Jornada comercial" })).getAllByRole("listitem")).toHaveLength(11);
    expect(screen.getAllByRole("tab")).toHaveLength(7);
    expect(within(screen.getByTestId("bmg-lead-bloqueios")).getByText("Filtro ICP")).toBeTruthy();
  });

  it("avançar e recuar UM passo de cada vez (o servidor decide)", async () => {
    est.d = detalhe("sql", { pronta: true });
    desenhar();
    expect(screen.queryByRole("button", { name: /Avançar para Diagnóstico/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Avançar para Visita de levantamento/ }));
    await waitFor(() => expect(est.h.avancar!.mutate).toHaveBeenCalledWith({ id: "l1" }));
    fireEvent.click(screen.getByRole("button", { name: /Recuar para R1/ }));
    expect(est.h.recuar!.mutate).toHaveBeenCalledWith({ id: "l1" });
  });

  it("Ganha só na etapa Fecho: antes desativado com a dica; no Fecho pede confirmação e só então fecha", () => {
    est.d = detalhe("r2", { calc: calcOk });
    desenhar();
    aba("Fecho");
    expect((screen.getByRole("button", { name: /^Ganha/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Só se ganha na etapa Fecho/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Perdida" }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    est.d = detalhe("fecho", { calc: calcOk });
    desenhar();
    aba("Fecho");
    expect(screen.queryByRole("button", { name: /Avançar para/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Ganha/ }));
    expect(est.h.fechar!.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Marcar como ganha" }));
    expect(est.h.fechar!.mutate).toHaveBeenCalledWith({ id: "l1", resultado: "ganha" });
  });

  it("orçamento bloqueado antes da visita: mensagem, atalho para a visita e nenhum preço", () => {
    est.d = detalhe("sql");
    desenhar();
    aba("Orçamento");
    const antes = screen.getByTestId("bmg-lead-orcamento-antes-visita");
    expect(within(antes).getByText(/só se calcula depois da visita de levantamento/)).toBeTruthy();
    expect(screen.queryByText(/€\/mês|\/mês/)).toBeNull();
    fireEvent.click(within(antes).getByRole("button", { name: /Agendar a visita/ }));
    expect(screen.getByRole("tab", { name: /^Qualificação/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("orçamento por permissão: autorizar só com a permissão da Direção; margem efetiva só com custos", () => {
    est.d = detalhe("orcamento", { calc: calcOk, autorizar: false });
    desenhar();
    aba("Orçamento");
    expect(screen.queryByRole("button", { name: /Autorizar esta margem/ })).toBeNull();
    expect(screen.getByText(/Só a Direção autoriza/)).toBeTruthy();
    expect(screen.getAllByText(/Margem efetiva/).length).toBe(3);
    cleanup();
    est.d = detalhe("orcamento", { calc: calcOk, autorizar: true, custos: false });
    desenhar();
    aba("Orçamento");
    fireEvent.click(screen.getByRole("button", { name: /Autorizar esta margem/ }));
    expect(est.h.aut!.mutate).toHaveBeenCalledWith({ id: "l1", nivel: "Good", autorizar: true });
    expect(screen.queryByText(/Margem efetiva/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Escolher este pacote" })[0]!);
    expect(est.h.orc!.mutate).toHaveBeenCalledWith({ id: "l1", dados: { pacote_escolhido: "Good" } });
  });

  it("levantamento só com as secções dos serviços pedidos", () => {
    est.d = detalhe("visita_levantamento", { servicos: ["S3"] });
    desenhar();
    aba("Ficha de levantamento");
    expect(screen.getByRole("heading", { name: "Limpeza · zonas" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Manutenção · 6 áreas" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Concierge" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Facility Management" })).toBeTruthy();
    cleanup();
    est.d = detalhe("visita_levantamento", { servicos: ["S2", "S4"] });
    desenhar();
    aba("Ficha de levantamento");
    expect(screen.queryByRole("heading", { name: "Limpeza · zonas" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Manutenção · 6 áreas" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Concierge" })).toBeTruthy();
  });

  it("sem permissão de editar: texto sem affordance de edição, sem avançar, apagar nem fecho", () => {
    est.d = detalhe("fecho", { calc: calcOk, pode: false });
    desenhar();
    expect(screen.queryByRole("button", { name: /Avançar|Recuar/ })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /Empresa ou edifício/ })).toBeNull();
    expect(screen.getByLabelText(/Empresa ou edifício/).tagName).toBe("P");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Inbound" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Mais: Pisos/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Apagar lead/ })).toBeNull();
    aba("Qualificação");
    expect(screen.queryByRole("button", { name: "Sim" })).toBeNull();
    aba("Fecho");
    expect(screen.queryByRole("button", { name: /^Ganha/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Perdida" })).toBeNull();
  });

  it("gravação automática: ao sair do campo chama a RPC só com o campo alterado, sem botão Guardar", async () => {
    desenhar();
    expect(screen.queryByRole("button", { name: /^Guardar/ })).toBeNull();
    const zona = screen.getByRole("textbox", { name: "Zona" });
    fireEvent.focus(zona);
    fireEvent.change(zona, { target: { value: "Avenidas Novas" } });
    fireEvent.blur(zona);
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_guardar_lead", { p_dados: { id: "l1", zona: "Avenidas Novas" } }));
    expect(rpc.fn).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId("bmg-lead-gravacao").textContent).toMatch(/Guardado/));
  });

  it("gravação automática com debounce (sem sair do campo) e chips gravam com um clique", async () => {
    desenhar();
    fireEvent.change(screen.getByRole("textbox", { name: "Função" }), { target: { value: "COO" } });
    expect(rpc.fn).not.toHaveBeenCalled();
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_guardar_lead", { p_dados: { id: "l1", contacto_funcao: "COO" } }), { timeout: 2000 });
    fireEvent.click(screen.getByRole("button", { name: "LinkedIn" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_guardar_lead", { p_dados: { id: "l1", origem: "LinkedIn" } }));
    fireEvent.click(screen.getByRole("button", { name: "Mais: Pisos" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_guardar_lead", { p_dados: { id: "l1", pisos: 6 } }), { timeout: 2000 });
  });

  it("se o servidor recusar, o campo volta ao valor anterior e o toast mostra a mensagem do servidor", async () => {
    rpc.fn.mockRejectedValueOnce(new Error("BMG054: A lead está fechada."));
    desenhar();
    const zona = screen.getByRole("textbox", { name: "Zona" }) as HTMLInputElement;
    fireEvent.change(zona, { target: { value: "Avenidas Novas" } });
    fireEvent.blur(zona);
    await waitFor(() => expect(zona.value).toBe(""));
    expect(rpc.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "A lead está fechada.", variant: "destructive" }));
    expect(screen.getByTestId("bmg-lead-gravacao").textContent).toMatch(/Erro/);
    expect(screen.getByRole("button", { name: /Tentar de novo/ })).toBeTruthy();
  });

  it("Ctrl+Z desfaz a última alteração pela mesma RPC", async () => {
    desenhar();
    const zona = screen.getByRole("textbox", { name: "Zona" });
    fireEvent.change(zona, { target: { value: "Avenidas Novas" } });
    fireEvent.blur(zona);
    await waitFor(() => expect(screen.getByRole("button", { name: /Desfazer: Zona/ })).toBeTruthy());
    await act(async () => { fireEvent.keyDown(document.body, { key: "z", ctrlKey: true }); });
    await waitFor(() => expect(rpc.fn).toHaveBeenLastCalledWith("bmg_guardar_lead", { p_dados: { id: "l1", zona: null } }));
  });

  it("ICP em cartões: responde-se com um clique (bmg_responder_checklist, só essa pergunta)", async () => {
    desenhar();
    aba("Qualificação");
    fireEvent.click(within(screen.getByRole("group", { name: "O nicho está no ICP?" })).getByRole("button", { name: "Sim" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_responder_checklist", { p_id: "l1", p_tipo: "icp", p_respostas: { nicho: "sim" } }));
  });

  it("«Para avançar falta»: o item acende quando o servidor o dá por cumprido; Avançar só fica ativo com tudo verde", async () => {
    const r = desenhar();
    const item = () => screen.getByTestId("bmg-lead-bloqueios").querySelector<HTMLElement>('[data-codigo="icp"]')!;
    expect(item().getAttribute("data-ok")).toBe("false");
    const avancar = () => screen.getByRole("button", { name: /Avançar para MQL/ }) as HTMLButtonElement;
    expect(avancar().disabled).toBe(true);
    fireEvent.keyDown(document.body, { key: "Enter", ctrlKey: true });
    expect(est.h.avancar!.mutate).not.toHaveBeenCalled();
    // clicar no item leva ao separador certo
    fireEvent.click(within(item()).getByRole("button"));
    expect(screen.getByRole("tab", { name: /^Qualificação/ }).getAttribute("aria-selected")).toBe("true");
    est.d = detalhe("entrada", { pronta: true });
    r.rerender(arvore());
    expect(item().getAttribute("data-ok")).toBe("true");
    expect(avancar().disabled).toBe(false);
    await act(async () => { fireEvent.keyDown(document.body, { key: "Enter", ctrlKey: true }); });
    await waitFor(() => expect(est.h.avancar!.mutate).toHaveBeenCalledWith({ id: "l1" }));
  });

  it("setas ←/→ mudam de separador fora dos campos", () => {
    desenhar();
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: /^Qualificação/ }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: /^Resumo/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("levantamento: ligar um serviço abre a secção ao vivo e grava os serviços", async () => {
    est.d = detalhe("visita_levantamento", { servicos: ["S3"] });
    desenhar();
    aba("Ficha de levantamento");
    expect(screen.queryByRole("heading", { name: "Concierge" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /S4 Concierge/ }));
    expect(screen.getByRole("heading", { name: "Concierge" })).toBeTruthy();
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_guardar_lead", { p_dados: { id: "l1", servicos: ["S3", "S4"] } }));
  });
});
