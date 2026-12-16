// BMG-Services (fase 2; redesenho 16/12): a ficha da lead ligada a bmg_ler_lead. Avançar/recuar UM passo (Avançar só com as
// condições cumpridas), ganhar só no Fecho (com confirmação), orçamento bloqueado antes da visita, levantamento só com as secções
// dos serviços pedidos, botões por permissão (editar, autorizar margem, ver custos) e a gravação automática (só o campo alterado,
// o erro repõe o valor, Ctrl+Z desfaz, quem só vê não edita). F2b: as perguntas vêm de bmg_quest_ler_lead (condições ao vivo,
// responder grava SÓ essa pergunta por bmg_quest_responder). 16/12: o que falta é aviso («Avançar mesmo assim»); as condições
// duras continuam a bloquear.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { FichaLead } from "./FichaLead";
import type { Bloqueio, CalculoOrcamento, DetalheLead, EtapaLead } from "@/hooks/bmg/tiposF2";
import type { PerguntaLead, QuestLead, SeccaoLead } from "@/hooks/bmg/tiposQuest";
import { CHAVES_ETAPAS } from "./regrasLeads";

const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
const est = vi.hoisted(() => ({ d: null as unknown, q: null as unknown, h: {} as Record<string, { mutate: ReturnType<typeof vi.fn>; mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }> }));
type Fn = Mock<(...a: unknown[]) => unknown>;
const rpc = vi.hoisted(() => ({ fn: null as unknown as Fn, toast: null as unknown as Fn, edge: null as unknown as Fn }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/rpcBmg", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: (...a: unknown[]) => rpc.fn(...a) }));
vi.mock("@/hooks/bmg/edgeBmgPortal", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/edgeBmgPortal")>()), invocarBmgPortal: (...a: unknown[]) => rpc.edge(...a) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => rpc.toast(...a), useToast: () => ({ toasts: [] }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/bmg/useQuestionario", () => ({
  useQuestLead: () => ({ dados: est.q, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));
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

const P = (x: Partial<PerguntaLead> & Pick<PerguntaLead, "id" | "chave" | "rotulo" | "tipo">): PerguntaLead => ({
  rotulo_item: null, ajuda: null, papel_gate: null, papel_texto: null, exige_positivo: false, unidade: null, minimo: null, maximo: null, decimais: null,
  opcoes: null, so_custos: false, variavel: null, variavel_calculo: false, visivel_se: null, ordem: 1, visivel: true, resposta: null, oculta: false, ok: false, ...x,
});
const S = (x: Partial<SeccaoLead> & Pick<SeccaoLead, "id" | "chave" | "titulo">): SeccaoLead => ({
  ajuda: null, ordem: 1, modo: "simples", separador: null, rotulo_item: null, visivel_se: null, visivel: true, perguntas: [], linhas: [], ...x,
});
/** O questionário da lead como o devolve bmg_quest_ler_lead (versão 2 com uma pergunta ICP condicional). */
function quest(x: { pode?: boolean } = {}): QuestLead {
  const pode = x.pode ?? true;
  return {
    lead_id: "l1", versao: { id: "qv2", versao: 2, estado: "validada", validado_em: "2026-12-16", fixada: true, fixada_em: "2026-12-16" },
    versao_em_vigor: "qv2", desatualizada: false, servicos: ["S1", "S3"],
    estados: { icp: "por", sql: "por", diagnostico: "por", ficha: { itens: [], pct: 40, em_falta: ["Cestos"] } },
    permissoes: { pode_editar: pode, ve_custos: true, fechada: false, proposta_apresentada: false },
    questionarios: [
      { chave: "icp", titulo: "Filtro ICP", papel: "", papel_gate: "icp", separador: "qualificacao", estado: "por", pode_responder: pode, seccoes: [S({ id: "s-icp", chave: "icp", titulo: "Filtro ICP", perguntas: [
        P({ id: "q-nicho", chave: "nicho", rotulo: "O nicho está no ICP?", tipo: "sim_nao", papel_gate: "icp" }),
        P({ id: "q-pisos", chave: "pisos_icp", rotulo: "Tem mais de cinco pisos?", tipo: "sim_nao", papel_gate: "icp", visivel_se: { pergunta: "nicho", op: "igual", valor: true }, visivel: false }),
        P({ id: "q-canal", chave: "canal", rotulo: "Por onde chegou?", tipo: "escolha_multipla", opcoes: [{ valor: "site", rotulo: "Site" }, { valor: "telefone", rotulo: "Telefone" }] }),
      ] })] },
      { chave: "sql", titulo: "Critérios SQL na R1", papel: "", papel_gate: "sql", separador: "qualificacao", estado: "por", pode_responder: pode, seccoes: [S({ id: "s-sql", chave: "sql", titulo: "SQL", perguntas: [
        P({ id: "q-orc", chave: "orcamento_sql", rotulo: "Tem orçamento aprovado?", tipo: "sim_nao", papel_gate: "sql" }),
      ] })] },
      { chave: "levantamento", titulo: "Ficha de levantamento", papel: "", papel_gate: "ficha", separador: "levantamento", estado: "por", pode_responder: pode, seccoes: [
        S({ id: "s-zonas", chave: "limpeza_zonas", titulo: "Limpeza · zonas", modo: "repetivel", visivel_se: { servico: "S3" }, perguntas: [
          P({ id: "q-zona", chave: "zona_nome", rotulo: "Zona", tipo: "texto" }),
          P({ id: "q-area", chave: "zona_area", rotulo: "Área", tipo: "numero", unidade: "m²", papel_gate: "ficha", variavel: "zonas.area_m2", variavel_calculo: true }),
        ], linhas: [{ id: "lz1", chave: null, rotulo: null, grupo: null, meta: null, ordem: 1, respostas: { zona_nome: { valor: "Átrio", oculta: false, visivel: true, ok: true }, zona_area: { valor: 120.5, oculta: false, visivel: true, ok: true } } }] }),
        S({ id: "s-fm", chave: "fm_tarefas", titulo: "Facility Management · tarefas", modo: "repetivel", perguntas: [P({ id: "q-tarefa", chave: "fm_tarefa", rotulo: "Tarefa de gestão", tipo: "texto" })] }),
        S({ id: "s-man", chave: "manutencao", titulo: "Manutenção · 6 áreas", modo: "linhas", visivel_se: { servico: "S2" }, perguntas: [
          P({ id: "q-existe", chave: "sist_existe", rotulo: "Existe", tipo: "sim_nao", papel_gate: "ficha" }),
          P({ id: "q-unid", chave: "sist_unidades", rotulo: "Unidades", tipo: "numero", visivel_se: { pergunta: "sist_existe", op: "igual", valor: true } }),
        ], linhas: [{ id: null, chave: "elevadores", rotulo: "Elevadores", grupo: "Acessos", meta: {}, ordem: 1, respostas: { sist_existe: { valor: null, oculta: false, visivel: true, ok: false }, sist_unidades: { valor: null, oculta: false, visivel: false, ok: false } } }] }),
        S({ id: "s-conc", chave: "concierge", titulo: "Concierge", visivel_se: { servico: "S4" }, perguntas: [P({ id: "q-postos", chave: "conc_postos", rotulo: "Postos simultâneos", tipo: "numero" })] }),
      ] },
      { chave: "diagnostico", titulo: "Diagnóstico", papel: "", papel_gate: "diagnostico", separador: "diagnostico", estado: "por", pode_responder: pode, seccoes: [S({ id: "s-diag", chave: "diagnostico", titulo: "Diagnóstico", perguntas: [
        P({ id: "q-prob", chave: "diag_problemas", rotulo: "Problemas", tipo: "texto_longo", papel_gate: "diagnostico" }),
      ] })] },
    ],
  };
}

function detalhe(etapa: EtapaLead, x: { calc?: CalculoOrcamento; pode?: boolean; autorizar?: boolean; custos?: boolean; servicos?: ("S2" | "S3" | "S4")[]; pronta?: boolean; bloqueios?: Bloqueio[] } = {}): DetalheLead {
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
    bloqueios_avancar: x.bloqueios ?? (idx < 10 && !x.pronta ? [{ codigo: "icp", titulo: "Filtro ICP", texto: "As cinco perguntas têm de ser «sim».", separador: "qualificacao", duro: false }] : []),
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
  est.q = quest();
  rpc.fn = vi.fn<(...a: unknown[]) => unknown>().mockResolvedValue(null);
  rpc.toast = vi.fn<(...a: unknown[]) => unknown>();
  rpc.edge = vi.fn<(...a: unknown[]) => unknown>().mockResolvedValue({ success: true, message: "Proposta publicada e convite enviado para ana@x.pt." });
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
    // F2d: sem aceitação no portal, o pacote do ganho é o congelado (o escolhido no orçamento)
    expect(est.h.fechar!.mutate).toHaveBeenCalledWith({ id: "l1", resultado: "ganha", dados: { pacote: "Better" } });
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
    expect(screen.getByRole("heading", { name: "Facility Management · tarefas" })).toBeTruthy();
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
    est.q = quest({ pode: false });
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

  it("as perguntas vêm da RPC (versão da lead): ICP, SQL e uma escolha múltipla extra", () => {
    desenhar();
    aba("Qualificação");
    expect(screen.getByRole("group", { name: "O nicho está no ICP?" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Tem orçamento aprovado?" })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Por onde chegou?" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Site", "Telefone"]);
    expect(screen.getByTestId("bmg-lead-quest-versao").textContent).toMatch(/Questionário v2/);
    // F2e: o diagnóstico já não vem do questionário (bmg_diag_ler, testado em PainelDiagnostico.test).
    aba("Diagnóstico");
    expect(screen.queryByTestId("bmg-lead-diag-diag_problemas")).toBeNull();
    expect(rpc.fn).toHaveBeenCalledWith("bmg_diag_ler", { p_id: "l1" });
  });

  it("responder chama bmg_quest_responder só com aquela pergunta (e o valor do servidor: true/false, lista)", async () => {
    desenhar();
    aba("Qualificação");
    fireEvent.click(within(screen.getByRole("group", { name: "O nicho está no ICP?" })).getByRole("button", { name: "Sim" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_responder", { p_id: "l1", p_pergunta: "q-nicho", p_valor: true, p_linha: null }));
    expect(rpc.fn).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Telefone" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenLastCalledWith("bmg_quest_responder", { p_id: "l1", p_pergunta: "q-canal", p_valor: ["telefone"], p_linha: null }));
  });

  it("condição de visibilidade ao vivo: «sim» mostra a pergunta dependente, «não» esconde-a", async () => {
    desenhar();
    aba("Qualificação");
    expect(screen.queryByRole("group", { name: "Tem mais de cinco pisos?" })).toBeNull();
    const nicho = screen.getByRole("group", { name: "O nicho está no ICP?" });
    fireEvent.click(within(nicho).getByRole("button", { name: "Sim" }));
    await waitFor(() => expect(screen.getByRole("group", { name: "Tem mais de cinco pisos?" })).toBeTruthy());
    fireEvent.click(within(nicho).getByRole("button", { name: "Não" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Tem mais de cinco pisos?" })).toBeNull());
  });

  it("levantamento: linhas fixas com condição na mesma linha e linhas repetíveis gravam por linha", async () => {
    est.d = detalhe("visita_levantamento", { servicos: ["S2", "S3"] });
    desenhar();
    aba("Ficha de levantamento");
    expect(screen.queryByRole("button", { name: /Mais: Elevadores: unidades/ })).toBeNull();
    fireEvent.click(within(screen.getByRole("group", { name: "Elevadores: existe" })).getByRole("button", { name: "Sim" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_responder", { p_id: "l1", p_pergunta: "q-existe", p_valor: true, p_linha: "elevadores" }));
    expect(await screen.findByRole("button", { name: "Mais: Elevadores: unidades" })).toBeTruthy();
    const area = screen.getByRole("textbox", { name: "Zona 1: área" }) as HTMLInputElement;
    expect(area.value).toBe("120,5");
    fireEvent.change(area, { target: { value: "130" } });
    fireEvent.blur(area);
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_responder", { p_id: "l1", p_pergunta: "q-area", p_valor: 130, p_linha: "lz1" }));
    fireEvent.click(screen.getByRole("button", { name: "Adicionar zona" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_quest_linha_adicionar", { p_id: "l1", p_seccao: "s-zonas" }));
  });

  it("avançar sem nada em falta avança logo (sem diálogo)", async () => {
    est.d = detalhe("entrada", { pronta: true });
    desenhar();
    fireEvent.click(screen.getByRole("button", { name: /Avançar para MQL/ }));
    await waitFor(() => expect(est.h.avancar!.mutate).toHaveBeenCalledWith({ id: "l1" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("avançar com avisos em falta: diálogo com a lista e «Avançar mesmo assim» (p_mesmo_assim)", async () => {
    desenhar();
    const avancar = screen.getByRole("button", { name: /Avançar para MQL/ }) as HTMLButtonElement;
    expect(avancar.disabled).toBe(false);
    expect(screen.getByText(/Falta 1 condição/)).toBeTruthy();
    fireEvent.click(avancar);
    const dlg = await screen.findByRole("alertdialog");
    expect(within(within(dlg).getByTestId("bmg-lead-avancar-falta")).getByText("Filtro ICP")).toBeTruthy();
    expect(est.h.avancar!.mutate).not.toHaveBeenCalled();
    fireEvent.click(within(dlg).getByRole("button", { name: "Avançar mesmo assim" }));
    expect(est.h.avancar!.mutate).toHaveBeenCalledWith({ id: "l1", mesmoAssim: true });
  });

  it("condição dura (p.ex. orçamento por calcular): «Avançar» desativado e diz qual é", () => {
    est.d = detalhe("diagnostico", { bloqueios: [{ codigo: "orcamento", titulo: "Orçamento calculado", texto: "Calcule o orçamento.", separador: "orcamento", duro: true }] });
    desenhar();
    expect((screen.getByRole("button", { name: /Avançar para Orçamento/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Bloqueia: Orçamento calculado/)).toBeTruthy();
    const item = screen.getByTestId("bmg-lead-bloqueios").querySelector<HTMLElement>('[data-codigo="orcamento"]')!;
    expect(within(item).getByText("Bloqueia")).toBeTruthy();
  });

  it("«Para avançar falta»: o item acende quando o servidor o dá por cumprido; com tudo verde Ctrl+Enter avança logo", async () => {
    const r = desenhar();
    const item = () => screen.getByTestId("bmg-lead-bloqueios").querySelector<HTMLElement>('[data-codigo="icp"]')!;
    expect(item().getAttribute("data-ok")).toBe("false");
    expect(within(item()).getByText("Aviso")).toBeTruthy();
    const avancar = () => screen.getByRole("button", { name: /Avançar para MQL/ }) as HTMLButtonElement;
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

  /* ---------------------------------------------------------------- F2d: portal do cliente e fecho ---------------------------------------------------------------- */
  const portal = (x: Record<string, unknown> = {}) => ({
    pode_publicar: false, motivo_nao_publicar: "sem_r2", pode_despublicar: false, congelado: false, valida_ate: null, pacote_para_fecho: "Better",
    publicacao: null, acesso: null, pode_passar_a_cliente: false, anteriores: 0, ...x,
  });
  const responder = (r: Record<string, unknown>) => { rpc.fn.mockImplementation((nome: unknown) => Promise.resolve(r[nome as string] ?? null)); };
  const apresentada = (d: DetalheLead): DetalheLead => ({
    ...d, lead: { ...d.lead, email: "ana@x.pt", telefone: "+351 912 345 678" },
    proposta: { id: "p1", versao: 1, estado: "apresentada", slides: Array(13).fill(true), slides_prontos: 13, r2_em: "2026-12-18", apresentada_em: "2026-12-18",
      valida_ate: "2027-01-17", d_mais: 1, alerta_d30: false, preco_mensal: 1001, pacote: "Better", followups: [], versoes_anteriores: 0 },
  });

  it("Publicar no portal: desativado antes da R2, com o motivo (mesmo sem resposta da base)", async () => {
    est.d = detalhe("proposta", { calc: calcOk });
    responder({ bmg_ler_proposta_portal: portal() });
    desenhar();
    aba("Proposta");
    const b = await screen.findByTestId("bmg-publicar-portal");
    expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(await screen.findByText(/Só se publica depois de registar a apresentação na R2/)).toBeTruthy();
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_ler_proposta_portal", { p_id: "l1" }));
    cleanup();
    // sem resposta da base: a regra local (R2) também desativa
    responder({});
    desenhar();
    aba("Proposta");
    expect(((await screen.findByTestId("bmg-publicar-portal")) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Só se publica depois de registar a apresentação na R2/)).toBeTruthy();
    expect(rpc.edge).not.toHaveBeenCalled();
  });

  it("Publicar no portal: sem telemóvel mostra o motivo; depois da R2 com telemóvel publica pela Edge Function", async () => {
    est.d = apresentada(detalhe("followup_r3", { calc: calcOk }));
    responder({ bmg_ler_proposta_portal: portal({ motivo_nao_publicar: "sem_telemovel" }) });
    desenhar();
    aba("Proposta");
    expect(await screen.findByText(/Falta um telemóvel válido/)).toBeTruthy();
    expect(((await screen.findByTestId("bmg-publicar-portal")) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    responder({ bmg_ler_proposta_portal: portal({ pode_publicar: true, motivo_nao_publicar: null, valida_ate: "2027-01-17" }) });
    desenhar();
    aba("Proposta");
    await waitFor(() => expect((screen.getByTestId("bmg-publicar-portal") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("bmg-publicar-portal"));
    expect(rpc.edge).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Publicar" }));
    await waitFor(() => expect(rpc.edge).toHaveBeenCalledWith(expect.objectContaining({ action: "publicar_proposta", oportunidade_id: "l1" })));
  });

  it("Edge Function por publicar: toast claro e o botão continua lá", async () => {
    est.d = apresentada(detalhe("followup_r3", { calc: calcOk }));
    responder({ bmg_ler_proposta_portal: portal({ pode_publicar: true, motivo_nao_publicar: null }) });
    rpc.edge.mockRejectedValue(new Error("O serviço do portal (bmg-portal) ainda não está publicado neste ambiente. Tente mais tarde ou contacte o suporte."));
    desenhar();
    aba("Proposta");
    await waitFor(() => expect((screen.getByTestId("bmg-publicar-portal") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("bmg-publicar-portal"));
    fireEvent.click(await screen.findByRole("button", { name: "Publicar" }));
    await waitFor(() => expect(rpc.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: expect.stringMatching(/O serviço do portal .*ainda não está publicado/) })));
    expect(screen.getByTestId("bmg-publicar-portal")).toBeTruthy();
  });

  it("estado no portal: aceite (pacote, data), validade e «Revogar acesso» com confirmação", async () => {
    est.d = apresentada(detalhe("followup_r3", { calc: calcOk }));
    responder({
      bmg_ler_proposta_portal: portal({ motivo_nao_publicar: "ja_publicada", pode_despublicar: true, valida_ate: "2027-01-17", pacote_para_fecho: "Best",
        acesso: { utilizador_id: "u1", nome: "Ana", email: "ana@x.pt", estado: "ativo", tem_conta: true, prospect: true, edificios: 0 },
        publicacao: { id: "pub1", proposta_id: "p1", proposta_atual: true, estado: "aceite", estado_gravado: "aceite", publicada_em: "2026-12-19T10:00:00Z", publicada_por_nome: "Miguel",
          vista_em: "2026-12-19T12:00:00Z", vistas: 3, expira_em: "2027-01-17", decidida_em: "2026-12-20T09:30:00Z", pacote_aceite: "Best", preco_aceite: 1002, prova: "OTP_SMS_VERIFIED",
          motivo_recusa: null, revogada_em: null, revogada_motivo: null } }),
      bmg_despublicar_proposta_portal: { publicacao_id: "pub1", estado: "revogada", acesso_revogado: true },
    });
    desenhar();
    aba("Proposta");
    const cartao = await screen.findByTestId("bmg-portal-estado");
    expect(within(cartao).getByText("Aceite pelo cliente")).toBeTruthy();
    expect(cartao.textContent).toMatch(/pacote Best/);
    expect(cartao.textContent).toMatch(/17\/01\/2027/);
    expect(cartao.textContent).toMatch(/3 vezes/);
    fireEvent.click(screen.getByRole("button", { name: /Revogar acesso/ }));
    expect(rpc.fn).not.toHaveBeenCalledWith("bmg_despublicar_proposta_portal", expect.anything());
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revogar acesso" }));
    await waitFor(() => expect(rpc.fn).toHaveBeenCalledWith("bmg_despublicar_proposta_portal", { p_id: "l1", p_motivo: null }));
  });

  it("Fecho: «Ganha» pré-preenche o pacote aceite no portal e mostra o selo", async () => {
    est.d = apresentada(detalhe("fecho", { calc: calcOk }));
    responder({
      bmg_ler_proposta_portal: portal({ motivo_nao_publicar: "ja_publicada", pacote_para_fecho: "Best",
        publicacao: { id: "pub1", proposta_id: "p1", proposta_atual: true, estado: "aceite", publicada_em: "2026-12-19T10:00:00Z", vistas: 1, expira_em: "2027-01-17",
          decidida_em: "2026-12-20T09:30:00Z", pacote_aceite: "Best", preco_aceite: 1002, prova: "OTP_SMS_VERIFIED" } }),
    });
    desenhar();
    aba("Fecho");
    expect((await screen.findByTestId("bmg-selo-aceite-portal")).textContent).toMatch(/Aceite pelo cliente no portal a 20\/12\/2026/);
    const sel = screen.getByLabelText("Pacote do contrato") as HTMLSelectElement;
    await waitFor(() => expect(sel.value).toBe("Best"));
    // o Good não estava verde: não aparece
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(["Better", "Best"]);
    fireEvent.click(screen.getByRole("button", { name: /^Ganha/ }));
    expect(within(await screen.findByRole("alertdialog")).getByText(/aceite pelo cliente no portal/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Marcar como ganha" }));
    expect(est.h.fechar!.mutate).toHaveBeenCalledWith({ id: "l1", resultado: "ganha", dados: { pacote: "Best" } });
  });
});
