// BMG-Services (16/12): a proposta gerada. Os 13 diapositivos desenham-se com dados simulados; o 11 mostra os três preços e o
// recomendado, nunca custos nem margens; o modo apresentação navega (setas, espaço, End) e sai com Esc no diapositivo onde ficou;
// com a ficha vazia nada rebenta e aparecem os marcadores «A preencher»; um ajuste de texto grava sozinho neste computador.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { CalculoOrcamento, DetalheLead } from "@/hooks/bmg/tiposF2";
import { gerarProposta } from "./gerarProposta";
import { ProvedorProposta, chaveAjustes } from "./ajustes";
import { Diapositivo, TOTAL } from "./Diapositivos";
import { PropostaPagina } from "./PropostaPagina";
import { DIAPOSITIVOS } from "../leads/regrasLeads";

const est = vi.hoisted(() => ({ d: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/bmg/useLeads", () => ({
  useLead: () => ({ detalhe: est.d, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));

const calc: CalculoOrcamento = {
  disponivel: true, motivo: null, metodo: { versao_id: "v1", versao: 1, estado: "validada", validada: true }, aviso_valores_exemplo: false,
  nivel: "Standard", uplift_pct: 0, parametros: { margemAlvo: 35, piso: 28 },
  servicos: [{ codigo: "S1", nome: "Facility Management", base: "40 h", custo_proprio: 777.77, subcontratos: 888.88 }],
  pacotes: (["Good", "Better", "Best"] as const).map((n, k) => ({
    nivel: n, nome: n, descricao: k === 1 ? "FM, limpeza e manutenção" : null, modo: "automatica" as const, ajustado: false,
    servicos: k === 0 ? ["S1", "S3"] : ["S1", "S2", "S3"], custo_proprio: 777.77, subcontratos: 888.88,
    margem_pct: 41.3, desconto_pct: k ? 2 : 0, preco_mensal: [2950.5, 3120.25, 3399][k]!, preco_anual: [35406, 37443, 40788][k]!, margem_efetiva: 0.4137,
    cor: "verde" as const, autorizado: false, autorizacao: null, precisa_autorizacao: false, abaixo_piso: false, verde: true,
  })),
  escolhido: "Better", preco_escolhido: 3120.25, controlo_verde: true,
  contratos_previstos: [
    { servico_codigo: "S1", servico_nome: "Facility Management", organization_id: "o1", empresa: "BMGest", valor_mensal: 1, sla_urgente_h: 4, sla_normal_h: 48 },
    { servico_codigo: "S3", servico_nome: "Limpeza", organization_id: "o2", empresa: "BMClean", valor_mensal: 1, sla_urgente_h: 8, sla_normal_h: 72 },
  ],
};

function detalhe(cheio = true): DetalheLead {
  return {
    lead: {
      id: "l1", numero: "LD-2026-0002", organization_id: "o1", nome: cheio ? "Armazém Sacavém" : "", contacto_nome: cheio ? "Rita Sousa" : "",
      contacto_funcao: cheio ? "Facility Manager" : null, telefone: null, email: null, origem: "Prospeção ativa", direcao: "outbound",
      decisor_cargo: cheio ? "COO" : null, nicho: "Logística", modelo: "corporate", localizacao: cheio ? "Rua do Porto 3, Sacavém" : null, zona: null,
      lat: null, lng: null, pisos: cheio ? 3 : 0, caves: cheio ? 1 : 0, fracoes_por_piso: 2, estilo: "moderno", nivel: "Standard", servicos: cheio ? ["S2", "S3"] : [],
      etapa: "proposta", etapa_idx: 7, etapa_desde: "2026-12-01", coluna: "proposta", classificacao: "sql", motivo_classificacao: null, resultado: null,
      responsavel_pessoa_id: null, responsavel_nome: cheio ? "Miguel Costa" : null, proxima_acao: null, r1_em: null, visita_em: "2026-12-10",
      notas: cheio ? "Temos sete fornecedores e ninguém responde por nada.\nQueixas constantes na receção" : null, demo: true,
      created_at: "2026-12-01", updated_at: "2026-12-02",
    },
    qualificacao: {
      icp: [], sql: cheio ? [{ chave: "decisao", texto: "Decisão prevista em 30 a 90 dias", resposta: "sim" }, { chave: "decisor", texto: "O decisor está envolvido", resposta: "sim" }] : [],
      icp_estado: "ok", sql_estado: "ok", pode_agendar_visita: true,
    },
    levantamento: {
      oper: { utilizadores: cheio ? 180 : null, dias: cheio ? 5 : null, wc: null, cestos: null, contentores: null, garagem_m2: null, alcatifa_m2: null, distancia_km: null },
      fm_reporting: cheio ? "Relatório mensal ao COO" : null, conc: { postos: null, horas_dia: null, dias_semana: null, seguranca_noturna: null },
      trans: { nivel: null, janelas: null, fronteira: null },
      zonas: cheio ? [{ zona: "Escritórios", area_m2: 850, cenario: 1, vezes_semana: 5 }, { zona: "Armazém", area_m2: 4000, cenario: 2, vezes_semana: 2 }] : [],
      fm_tarefas: [], fotos: [], completude: { itens: [], pct: cheio ? 80 : 0, em_falta: [] },
      sistemas: cheio ? [{ sistema: "avac", rotulo: "AVAC", existe: "sim", unidades: 6, executa: "bm24", visitas_ano: 4, horas_visita: 2, euro_visita: 55.55 }] : [],
    },
    diagnostico: cheio
      ? { problemas: "Sete fornecedores sem responsável\nPreventiva inexistente", solucao: "Gestor de FM dedicado\nPlano de preventivas", resultado: "Um só contacto\nMenos avarias", ok: true }
      : { problemas: null, solucao: null, resultado: null, ok: false },
    orcamento: { margens: { Good: 41.3, Better: 41.3, Best: 41.3 }, pacote_escolhido: "Better", pacotes_ajuste: null, congelado: false, congelado_em: null,
      calculo: cheio ? calc : { disponivel: false, motivo: "sem_visita" } },
    proposta: cheio ? { id: "p1", versao: 1, estado: "preparacao", slides: Array(13).fill(true), slides_prontos: 13, r2_em: "2026-12-18", apresentada_em: null,
      valida_ate: null, d_mais: null, alerta_d30: false, preco_mensal: null, pacote: null, followups: [], versoes_anteriores: 0 } : null,
    fecho: { resultado: null, fechada_em: null, motivo: null, fase: null, concorrente: null, edificio_id: null, edificio_nome: null, arranque_em: null, avaliacao_em: null, contratos: [] },
    reativacoes: [], bloqueios_avancar: [], proxima_etapa: "r2", historico: [],
    permissoes: { pode_editar: true, pode_autorizar: false, ve_custos: true, orcamento_bloqueado: false },
  };
}

function umDiapositivo(d: DetalheLead, i: number) {
  const p = gerarProposta(d, new Date("2026-12-16T10:00:00"));
  return render(<ProvedorProposta p={p} ajustes={{}} editavel={false} definir={() => undefined}><Diapositivo i={i} /></ProvedorProposta>);
}

const pagina = (url = "/edificios/leads/l1/proposta") => render(
  <MemoryRouter initialEntries={[url]}>
    <div className="bmg-mod"><Routes><Route path="/edificios/leads/:id/proposta" element={<PropostaPagina />} /></Routes></div>
  </MemoryRouter>,
);

beforeEach(() => { localStorage.clear(); est.d = detalhe(); });
afterEach(cleanup);

describe("Proposta gerada", () => {
  it("os 13 diapositivos desenham-se com os dados da ficha", () => {
    expect(TOTAL).toBe(13);
    for (let i = 0; i < 13; i++) {
      const { container, unmount } = umDiapositivo(detalhe(), i);
      if (i > 0 && i < 12) expect(container.querySelector(".bmg-prop-kicker")?.textContent).toContain(DIAPOSITIVOS[i]);
      unmount();
    }
    const capa = umDiapositivo(detalhe(), 0);
    expect(capa.getByRole("heading", { level: 1, name: "Armazém Sacavém" })).toBeTruthy();
    expect(capa.getByText("Preparada para Rita Sousa, Facility Manager")).toBeTruthy();
    expect(capa.getByRole("img", { name: /Fachada de Armazém Sacavém/ })).toBeTruthy();
    cleanup();
    const ouvimos = umDiapositivo(detalhe(), 2);
    expect(ouvimos.getByText("Temos sete fornecedores e ninguém responde por nada.")).toBeTruthy();
    expect(ouvimos.getByText("Querem decidir nos próximos 30 a 90 dias.")).toBeTruthy();
    expect(ouvimos.getByText(/^4\D?850 m²$/)).toBeTruthy();
    cleanup();
    const psr = umDiapositivo(detalhe(), 3);
    expect(psr.getByText("Sete fornecedores sem responsável")).toBeTruthy();
    expect(psr.getByText("Plano de preventivas")).toBeTruthy();
    expect(psr.getByText("Menos avarias")).toBeTruthy();
    cleanup();
    const sla = umDiapositivo(detalhe(), 7);
    expect(sla.getByText("4 h")).toBeTruthy();
    expect(sla.getByText("3 dias")).toBeTruthy();
  });

  it("o diapositivo 11 mostra os três preços e o recomendado, e nunca custos nem margens", () => {
    const { getByTestId } = umDiapositivo(detalhe(), 10);
    const caixa = getByTestId("bmg-prop-pacotes");
    const txt = caixa.closest(".bmg-prop-diapo")!.textContent ?? "";
    expect(txt).toMatch(/2950,50/);
    expect(txt).toMatch(/3120,25/);
    expect(txt).toMatch(/3399,00/);
    expect(caixa.querySelector('[data-nivel="Better"]')!.className).toContain("rec");
    expect(within(caixa.querySelector('[data-nivel="Better"]') as HTMLElement).getByText("Recomendado")).toBeTruthy();
    expect(caixa.querySelectorAll(".rec")).toHaveLength(1);
    for (const proibido of [/777/, /888/, /41,3/, /41\.3/, /0,41/, /margem/i, /custo/i, /semáforo/i, /verde/i, /autoriza/i, /55,55/]) {
      expect(txt).not.toMatch(proibido);
    }
    // o modelo da proposta nem sequer recebe os campos de custo
    const p = gerarProposta(detalhe());
    expect(JSON.stringify(p.pacotes)).not.toMatch(/custo|margem|subcontratos|autoriz|cor/);
  });

  it("com a ficha vazia não rebenta e mostra «A preencher»", () => {
    const vazio = detalhe(false);
    for (let i = 0; i < 13; i++) {
      const { unmount } = umDiapositivo(vazio, i);
      unmount();
    }
    const capa = umDiapositivo(vazio, 0);
    expect(capa.getByText(/A preencher · Nome do edifício/)).toBeTruthy();
    cleanup();
    const inv = umDiapositivo(vazio, 10);
    expect(inv.getByText(/A preencher · os três pacotes/)).toBeTruthy();
    cleanup();
    const psr = umDiapositivo(vazio, 3);
    expect(psr.getAllByText(/A preencher/).length).toBeGreaterThanOrEqual(3);
    cleanup();
    est.d = vazio;
    pagina();
    expect(screen.getByText(/campos a preencher/)).toBeTruthy();
  });

  it("modo apresentação: setas, espaço, End, contador e Esc sai no diapositivo onde ficou", () => {
    pagina("/edificios/leads/l1/proposta?apresentar=1");
    const apres = screen.getByTestId("bmg-prop-apresentacao");
    const cont = () => within(apres).getByTestId("bmg-prop-contador").textContent ?? "";
    expect(cont()).toMatch(/^1 \/ 13/);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(cont()).toMatch(/^2 \/ 13/);
    fireEvent.keyDown(window, { key: " " });
    expect(cont()).toMatch(/^3 \/ 13/);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(cont()).toMatch(/^2 \/ 13/);
    fireEvent.keyDown(window, { key: "End" });
    expect(cont()).toMatch(/^13 \/ 13/);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(cont()).toMatch(/^13 \/ 13/);
    fireEvent.click(within(apres).getByRole("button", { name: "Diapositivo anterior" }));
    expect(cont()).toMatch(/^12 \/ 13/);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("bmg-prop-apresentacao")).toBeNull();
    expect(screen.getByText(/· Condições contratuais$/)).toBeTruthy();
  });

  it("abre no diapositivo pedido (?d=4), navega pelas miniaturas e o email fica desativado", () => {
    pagina("/edificios/leads/l1/proposta?d=4");
    expect(screen.getByRole("region", { name: /Diapositivo 4: Problemas/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Diapositivo 11: Investimento: Good, Better, Best" }));
    expect(screen.getByRole("region", { name: /Diapositivo 11/ })).toBeTruthy();
    expect((screen.getByRole("button", { name: /Enviar por email/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Apresentar/ }));
    expect(within(screen.getByTestId("bmg-prop-apresentacao")).getByTestId("bmg-prop-contador").textContent).toMatch(/^11 \/ 13/);
  });

  it("um texto ajustado grava sozinho neste computador e pode repor-se", () => {
    pagina("/edificios/leads/l1/proposta?d=1");
    const palco = screen.getByTestId("bmg-prop-palco");
    fireEvent.click(within(palco).getByRole("button", { name: "Preparada para Rita Sousa, Facility Manager" }));
    const campo = within(palco).getByRole("textbox", { name: "Contacto do cliente" });
    act(() => { (campo as HTMLElement & { innerText: string }).innerText = "Preparada para a Administração"; });
    fireEvent.blur(campo);
    expect(within(palco).getByText("Preparada para a Administração")).toBeTruthy();
    const guardado = JSON.parse(localStorage.getItem(chaveAjustes("l1")) ?? "{}");
    expect(guardado.textos["s01.para"]).toBe("Preparada para a Administração");
    fireEvent.click(screen.getByRole("button", { name: /Repor textos gerados/ }));
    expect(within(palco).getByText("Preparada para Rita Sousa, Facility Manager")).toBeTruthy();
    expect(localStorage.getItem(chaveAjustes("l1"))).toBeNull();
  });

  it("proposta apresentada: textos bloqueados", () => {
    const d = detalhe();
    d.proposta = { ...d.proposta!, estado: "apresentada", apresentada_em: "2026-12-18", valida_ate: "2027-01-17" };
    est.d = d;
    pagina("/edificios/leads/l1/proposta?d=1");
    expect(within(screen.getByTestId("bmg-prop-palco")).queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText(/os textos ficam como foram apresentados/)).toBeTruthy();
    expect(within(screen.getByTestId("bmg-prop-palco")).getByText(/válida até 17\/01\/2027/)).toBeTruthy();
  });
});
