// BMG-Services (F2g, 16/12): os indicadores de controlo no separador «Orçamento · Método BMG» (só aviso) e o nível de serviço único.
// · cada indicador mostra o número, o selo do estado (dentro/abaixo/acima) e o intervalo normal («Normal: 14–21 €/h»);
// · a nota «Intervalos de referência» quando a versão do Método ainda não tem os intervalos;
// · o resumo «N indicadores fora do normal»;
// · sem bmg.custos.ver o servidor não manda o custo/m² nem os custos: o ecrã esconde só o que não vem e não rebenta;
// · orçamento congelado antes da F2g (sem `controlo`): nada de indicadores;
// · gravar o nível da lead chama bmg_guardar_lead e volta a ler o orçamento e a ficha (invalidarBmg);
// · a pergunta «Nível do edifício» da ficha leva a ajuda «Igual ao nível da lead».
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PainelOrcamento } from "./PainelOrcamento";
import { GravacaoProvider } from "./autoGravar";
import { AJUDA_NIVEL_LEAD, defDe } from "./perguntas";
import type { CalculoOrcamento, ControloOrcamento, DetalheLead } from "@/hooks/bmg/tiposF2";
import type { PerguntaQuest } from "@/hooks/bmg/tiposQuest";

type Fn = Mock<(...a: unknown[]) => unknown>;
const est = vi.hoisted(() => ({ rpc: null as unknown as Fn, perms: new Set<string>() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/rpcBmg", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: (...a: unknown[]) => est.rpc(...a) }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn(), useToast: () => ({ toasts: [] }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => est.perms.has(p) }) }));
vi.mock("@/hooks/bmg/useLeads", () => {
  const h = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return { useGuardarOrcamentoLead: h, useAutorizarMargem: h, useGuardarLead: h, useAvancarLead: h, useRecuarLead: h, useFecharLead: h };
});

const ind = (chave: string, rotulo: string, valor: number | null, unidade: string, min: number, max: number, estado: "dentro" | "abaixo" | "acima" | "sem_dados", custo = false) =>
  ({ chave, rotulo, valor, unidade, min, max, estado, custo });

const controlo = (x: { omissao?: boolean; custos?: boolean } = {}): ControloOrcamento => ({
  horas_eti: 160, intervalos_por_omissao: x.omissao ?? false,
  servicos: [
    { codigo: "S1", nome: "Facility Management", pacote: "Better", area_m2: 1160, indicadores: [ind("eur_mes_1000m2", "€ por mês por 1 000 m²", 320, "€/mês", 100, 600, "dentro")] },
    { codigo: "S3", nome: "Limpeza", pacote: "Better", area_m2: 1160, indicadores: [
      ind("horas_mes", "Horas por mês", 245.3, "h/mês", 40, 1280, "dentro"),
      ind("eti", "ETI", 1.53, "ETI", 0.25, 8, "dentro"),
      ind("preco_m2", "Preço por m² e mês", 0.8, "€/m²", 1, 3.5, "abaixo"),
      ...(x.custos === false ? [] : [ind("custo_m2", "Custo por m² e mês", 0.52, "€/m²", 0.6, 2.3, "abaixo", true)]),
    ] },
    { codigo: "S4", nome: "Concierge", pacote: "Better", horas_posto_mes: 195, seguranca_noturna_mes: 0, indicadores: [
      ind("horas_mes", "Horas por mês (com folgas e férias)", 234, "h/mês", 160, 960, "dentro"),
      ind("eti", "ETI", 1.46, "ETI", 1, 6, "dentro"),
      ind("eur_h_faturado", "€ faturado por hora de posto", 23.4, "€/h", 14, 21, "acima"),
    ] },
  ],
});

const calc = (x: { controlo?: ControloOrcamento | null; custos?: boolean } = {}): CalculoOrcamento => {
  const custos = x.custos ?? true;
  return {
    disponivel: true, motivo: null, metodo: { versao_id: "v1", versao: 1, estado: "validada", validada: true }, aviso_valores_exemplo: false,
    nivel: "Standard", uplift_pct: 0, ...(custos ? { parametros: { margemAlvo: 35, piso: 30, margemSub: 15 } } : { custos_ocultos: true }),
    servicos: (["S1", "S3", "S4"] as const).map((c) => ({ codigo: c, nome: c, base: `base ${c}`, ...(custos ? { custo_proprio: 100, subcontratos: 0 } : {}) })),
    pacotes: (["Good", "Better", "Best"] as const).map((n, k) => ({
      nivel: n, nome: n, descricao: null, modo: "automatica" as const, ajustado: false, servicos: ["S1", "S3", "S4"], margem_pct: 38, desconto_pct: 0,
      preco_mensal: 3000 + k, preco_anual: 36000, ...(custos ? { custo_proprio: 1800, subcontratos: 0, margem_efetiva: 0.4 } : {}),
      cor: "verde" as const, autorizado: false, autorizacao: null, precisa_autorizacao: false, abaixo_piso: false, verde: true,
    })),
    escolhido: "Better", preco_escolhido: 3001, controlo_verde: true, contratos_previstos: [],
    ...(x.controlo === null ? {} : { controlo: x.controlo ?? controlo({ custos }) }),
  };
};

function detalhe(c: CalculoOrcamento, x: { custos?: boolean; pode?: boolean } = {}): DetalheLead {
  return {
    lead: {
      id: "l1", numero: "LD-2026-0007", organization_id: "o1", nome: "Embaixada Lapa", contacto_nome: "Ana", contacto_funcao: null, telefone: null, email: null,
      origem: "Site", direcao: "inbound", decisor_cargo: null, nicho: "Embaixadas", modelo: "corporate", localizacao: "Lapa", zona: null, lat: null, lng: null,
      pisos: 4, caves: 0, fracoes_por_piso: 1, estilo: "pombalino", nivel: "Standard", servicos: ["S3", "S4"], etapa: "orcamento", etapa_idx: 6,
      etapa_desde: "2026-12-10", coluna: "orcamento", classificacao: "sql", motivo_classificacao: null, resultado: null, responsavel_pessoa_id: null,
      responsavel_nome: null, proxima_acao: null, r1_em: null, visita_em: "2026-12-10", notas: null, demo: true, created_at: "2026-12-01", updated_at: "2026-12-02",
    },
    qualificacao: { icp: [], sql: [], icp_estado: "ok", sql_estado: "ok", pode_agendar_visita: true },
    levantamento: {
      oper: { utilizadores: null, dias: null, wc: null, cestos: null, contentores: null, garagem_m2: null, alcatifa_m2: null, distancia_km: null },
      fm_reporting: null, conc: { postos: 1, horas_dia: 9, dias_semana: 5, seguranca_noturna: false }, trans: { nivel: "Standard", janelas: null, fronteira: null },
      zonas: [], fm_tarefas: [], sistemas: [], fotos: [], completude: { itens: [], pct: 100, em_falta: [] },
    },
    diagnostico: { problemas: null, solucao: null, resultado: null, ok: true },
    orcamento: { margens: { Good: 38, Better: 38, Best: 38 }, pacote_escolhido: "Better", pacotes_ajuste: null, congelado: false, congelado_em: null, calculo: c },
    proposta: null,
    fecho: { resultado: null, fechada_em: null, motivo: null, fase: null, concorrente: null, edificio_id: null, edificio_nome: null, arranque_em: null, avaliacao_em: null, contratos: [] },
    reativacoes: [], bloqueios_avancar: [], proxima_etapa: "proposta", historico: [],
    permissoes: { pode_editar: x.pode ?? true, pode_autorizar: false, ve_custos: x.custos ?? true, orcamento_bloqueado: false },
  };
}

let qc: QueryClient;
const desenhar = (d: DetalheLead) => render(
  <QueryClientProvider client={qc}><MemoryRouter><GravacaoProvider><PainelOrcamento d={d} irPara={vi.fn()} /></GravacaoProvider></MemoryRouter></QueryClientProvider>,
);
const celula = (codigo: string) => document.querySelector<HTMLElement>(`[data-controlo="${codigo}"]`)!;
const indicador = (codigo: string, chave: string) => celula(codigo).querySelector<HTMLElement>(`[data-indicador="${chave}"]`)!;

beforeEach(() => {
  qc = new QueryClient();
  est.rpc = vi.fn<(...a: unknown[]) => unknown>().mockResolvedValue("l1");
  est.perms = new Set(["bmg.custos.ver", "bmg.metodo.ver"]);
});
afterEach(cleanup);

describe("Orçamento · indicadores de controlo (F2g)", () => {
  it("cada indicador mostra o número, o selo do estado e o intervalo normal", () => {
    desenhar(detalhe(calc()));
    const eurH = indicador("S4", "eur_h_faturado");
    expect(eurH.dataset.estado).toBe("acima");
    expect(within(eurH).getByText("23,40 €/h")).toBeTruthy();
    expect(within(eurH).getByText("Acima")).toBeTruthy();
    expect(within(eurH).getByText(/Normal: 14–21 €\/h/)).toBeTruthy();
    const preco = indicador("S3", "preco_m2");
    expect(within(preco).getByText("Abaixo")).toBeTruthy();
    expect(within(preco).getByText(/Normal: 1–3,5 €\/m²/)).toBeTruthy();
    const eti = indicador("S3", "eti");
    expect(within(eti).getByText("1,53 ETI")).toBeTruthy();
    expect(within(eti).getByText("Dentro")).toBeTruthy();
    expect(within(indicador("S1", "eur_mes_1000m2")).getByText("320 €/mês")).toBeTruthy();
    // o resumo conta os que estão fora do normal (preço/m², custo/m² e €/h)
    expect(screen.getByTestId("bmg-orc-controlo-resumo").textContent).toMatch(/3 indicadores fora do normal/);
    // não mexe no preço nem nas cores: os pacotes continuam verdes
    expect(document.querySelectorAll('[data-cor="verde"]').length).toBe(3);
    expect(screen.queryByTestId("bmg-orc-controlo-referencia")).toBeNull();
  });

  it("o intervalo aparece ao passar o rato (tooltip)", async () => {
    desenhar(detalhe(calc()));
    const alvo = indicador("S4", "eur_h_faturado").querySelector<HTMLElement>("[tabindex='0']")!;
    fireEvent.focus(alvo);
    await waitFor(() => expect(screen.getAllByText("Normal: 14–21 €/h").length).toBeGreaterThan(0));
  });

  it("intervalos de referência: mostra a nota discreta", () => {
    desenhar(detalhe(calc({ controlo: controlo({ omissao: true }) })));
    expect(screen.getByTestId("bmg-orc-controlo-referencia").textContent).toMatch(/Intervalos de referência — a Direção pode ajustá-los nos Parâmetros/);
  });

  it("sem bmg.custos.ver: sem custos nem custo/m², os outros indicadores aparecem e nada rebenta", () => {
    est.perms = new Set();
    desenhar(detalhe(calc({ custos: false }), { custos: false }));
    expect(indicador("S3", "custo_m2")).toBeNull();
    expect(indicador("S3", "preco_m2")).toBeTruthy();
    expect(screen.queryByText("Custo próprio / mês")).toBeNull();
    expect(screen.getByText("Indicadores de controlo")).toBeTruthy();
    expect(screen.getByTestId("bmg-orc-controlo-resumo").textContent).toMatch(/2 indicadores fora do normal/);
  });

  it("orçamento congelado antes da F2g (sem controlo): sem indicadores nem resumo", () => {
    desenhar(detalhe(calc({ controlo: null })));
    expect(screen.queryByTestId("bmg-orc-controlo-resumo")).toBeNull();
    expect(screen.queryByText("Indicadores de controlo")).toBeNull();
  });
});

describe("Nível de serviço único (F2g)", () => {
  it("gravar o nível chama bmg_guardar_lead e volta a ler o orçamento e a ficha", async () => {
    const inv = vi.spyOn(qc, "invalidateQueries");
    desenhar(detalhe(calc()));
    const grupo = screen.getByRole("group", { name: "Nível de serviço" });
    fireEvent.click(within(grupo).getByRole("button", { name: "Premium" }));
    await waitFor(() => expect(est.rpc).toHaveBeenCalledWith("bmg_guardar_lead", { p_dados: { id: "l1", nivel: "Premium" } }));
    await waitFor(() => expect(inv).toHaveBeenCalledWith({ queryKey: ["bmg", "o1"] }));
  });

  it("quem não pode editar só vê o nível", () => {
    desenhar(detalhe(calc(), { pode: false }));
    expect(screen.queryByRole("group", { name: "Nível de serviço" })).toBeNull();
    expect(screen.getByText("Nível de serviço")).toBeTruthy();
  });

  it("a pergunta «Nível do edifício» da ficha diz que é igual ao nível da lead", () => {
    const p = { chave: "nivel", rotulo: "Nível do edifício", tipo: "escolha_unica", ajuda: null, papel_gate: "ficha", opcoes: [], variavel: "trans.nivel" } as unknown as PerguntaQuest;
    expect(defDe(p).ajuda).toBe(AJUDA_NIVEL_LEAD);
    expect(defDe({ ...p, variavel: "conc.postos" }).ajuda).toBeUndefined();
  });
});
