import { afterEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import fonteMaquete from "./maquete/maquete.js?raw";

const base = (): BaseCG => ({
  versao: 1, gerado_em: "2026-12-02T10:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [], oficios: [], cargos: [],
    pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: [], tecnica: true, custo_hora: 15, custo_hora_origem: "retribuicao", estado: "ativo" }],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 2, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: ["ob1"], orcamentos: [
    { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000, calc: { preco_linhas: 1000, custo_linhas: 600 } }] }],
  sC: [{ id: "ob1", codigo: "OB-0001", estado: "em_curso", titulo: "WC", negocio_id: "n2", negocio_numero: 2, fases: [] }],
  gantt: [{ id: "ob1", plano: { inicio: "2026-12-02", estado: "aprovado", dia: 0, tasks: [
    { nome: "Demolir azulejo", fase: 1, dia: 0, dur: 3, h: 24, tec: "p1" },
    { nome: "Canalização", fase: 2, dia: 3, dur: 2, h: 10, tec: "p1" },
    { nome: "Já feita", fase: 1, dia: 0, dur: 1, h: 8, tec: "p1", ex: { e: "validada", h: 8, env: [] } },
  ] } }],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

// o jsdom não tem scrollIntoView (o sino desloca até aos avisos)
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

let parar: (() => void) | null = null;
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("Pessoas · ocupação: carregar numa célula mostra as obras e tarefas", () => {
  it("abre a gaveta com a obra, as tarefas da semana e as horas", async () => {
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/pessoas";
    const r = arrancarMaquete(montarD(base(), {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : (r && typeof (r as { parar?: () => void }).parar === "function" ? (r as { parar: () => void }).parar : null);
    const abrir = async (k: number) => {
      const cel = raiz.querySelector<HTMLButtonElement>(`button.c[data-go="ocup:p1~${k}"]`);
      expect(cel).not.toBeNull();
      expect(cel!.dataset.tip).toContain("carrega para ver as obras e tarefas");
      cel!.click();
      await new Promise((ok) => setTimeout(ok, 50));
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      await new Promise((ok) => setTimeout(ok, 50));
      return raiz.querySelector("#dB")!.textContent || "";
    };
    // semana de 30/11: a demolição (qua–sex, 24 h); a canalização só começa na segunda seguinte; a validada não conta
    let dB = await abrir(0);
    expect(raiz.querySelector("#dT")!.textContent).toBe("Lucas Andrade");
    expect(dB).toContain("OB-0001 · Nº 2 · Bruno Costa");
    expect(dB).toContain("Demolir azulejo");
    expect(dB).toContain("qua 02/12, qui 03/12, sex 04/12");
    expect(dB).toContain("24,0 h");
    expect(dB).not.toContain("Canalização");
    expect(dB).not.toContain("Já feita");
    // semana de 07/12: a canalização (2 dias úteis; 08/12 é feriado e o plano salta-o, como o Gantt)
    dB = await abrir(1);
    expect(dB).toContain("Canalização");
    expect(dB).toContain("seg 07/12, qua 09/12");
    expect(dB).toContain("10,0 h");
    expect(dB).not.toContain("Demolir azulejo");
  });

  it("Equipa, ficha da pessoa, atrasos e datas da obra vêm do plano; a capacidade é a do contrato menos feriados", async () => {
    const b = base() as unknown as { sA: Record<string, unknown>; gantt: { plano: Record<string, unknown> }[] };
    b.sA.horas_produtivas = { fonte: "rh", tecnicos: [{ id: "p1", nome: "Lucas Andrade", horas_semana: 35, horas_origem: "contrato" }] };
    const pl = b.gantt[0].plano as { estado: string; inicio: string; tasks: Record<string, unknown>[] };
    pl.estado = "em curso"; pl.inicio = "2026-11-25"; (pl as Record<string, unknown>).origem = "orcamento";
    pl.tasks.push({ nome: "Proteções", fase: 1, dia: 0, dur: 1, h: 4, tec: "p1" });
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/pessoas";
    const r = arrancarMaquete(montarD(b as unknown as BaseCG, {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : null;
    // capacidade: 35 h do contrato; semana de 30/11 tem o feriado de 01/12 → 28 h
    const cel = raiz.querySelector<HTMLButtonElement>('button.c[data-go="ocup:p1~0"]');
    expect(cel!.dataset.tip).toContain("de 28 h");
    expect(cel!.dataset.tip).toContain("35 h/semana do contrato · 1 feriado");
    // Equipa: atribuído = todas as tarefas do plano com este técnico (24 + 10 + 8 + 4)
    const linha = raiz.querySelector('tr[data-go="pessoa:p1"]')!.textContent || "";
    expect(linha).toContain("46,0 h");
    expect(linha).toContain("4 tarefas");
    // ficha da pessoa: tarefas do plano, com o estado vivo e o atraso
    location.hash = "#/pessoas/pessoa/p1";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    const dB = raiz.querySelector("#dB")!.textContent || "";
    expect(dB).toContain("Proteções");
    expect(dB).toMatch(/Atrasada \+\d/);
    expect(dB).toContain("Validada");
    // obra: atrasos e início pelo plano
    location.hash = "#/obras";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    const ob = raiz.querySelector('tr[data-go="obra:OB-0001"]')!.textContent || "";
    expect(ob).toContain("25/11");
    // atrasadas pelo plano: Proteções e Demolir (a validada e a em curso não), nos avisos de gestão (07/12: o sino abre
    // os alertas no momento; os avisos ficam em «Ver todos os avisos de gestão»)
    raiz.querySelector<HTMLButtonElement>("#bellBtn")!.click();
    await new Promise((ok) => setTimeout(ok, 50));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    raiz.querySelector<HTMLButtonElement>('[data-alm="avisos"]')!.click();
    await new Promise((ok) => setTimeout(ok, 50));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 100));
    expect(raiz.textContent).toContain("OB-0001: 2 tarefa(s) atrasada(s) no plano");
  });

  it("Obras: as tarefas da obra vêm do plano do Estúdio, mesmo sem par na projeção para o RH", async () => {
    const b = base() as unknown as { sC: Record<string, unknown>[] };
    // a projeção (ops_obra_tarefa) só tem a demolição; o plano tem as 3 tarefas
    b.sC[0].fases = [{ nome: "Fase da projeção", ordem: 1, tarefas: [{ nome: "Demolir azulejo", ordem: 1, estado: "por_fazer", oficio: null, pessoas: [], minutos_previstos: 60 }] }];
    b.sC[0].emylia = { plano_estado: "aprovado", tarefas: [
      { nome: "Demolir azulejo", fase: 1, dia: 0, dur: 3, h_prev: 24, tecnico: "Lucas Andrade", envios: [] },
      { nome: "Canalização", fase: 2, dia: 3, dur: 2, h_prev: 10, tecnico: "Lucas Andrade", envios: [] },
      { nome: "Já feita", fase: 1, dia: 0, dur: 1, h_prev: 8, h_real: 9, tecnico: "Lucas Andrade", exec_estado: "validada", envios: [{ k: "e1", quem: "Lucas Andrade", horas: 9, ch: 15 }] },
    ] };
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/obras/obra/OB-0001";
    const r = arrancarMaquete(montarD(b as unknown as BaseCG, {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : null;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    const dB = raiz.querySelector("#dB")!.textContent || "";
    expect(dB).toContain("Fases e tarefas (plano da obra no Estúdio)");
    expect(dB).toContain("Canalização");
    expect(dB).toContain("Infraestruturas (instalações técnicas)");
    expect(dB).not.toContain("Fase da projeção");
    // horas no plano = 24 + 10 + 8 (e não 1 h da projeção); a validada registou 9 h
    location.hash = "#/obras";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    const ob = raiz.querySelector('tr[data-go="obra:OB-0001"]')!.textContent || "";
    const obN = ob.replace(/\s+/g, " ");
    expect(obN).toContain("2 fases · 3 tarefas");
    expect(obN).toContain("no plano 42,0 h");
    expect(obN).toContain("9,0 h em 1 tarefas");
    expect(obN).toContain("1/3 validadas");
  });

  it("Faturação: uma fatura anulada não é «de teste» nem dá «faturação real a zero»", async () => {
    const b = base() as unknown as { sB: Record<string, unknown>[] };
    b.sB[0].faturas = [
      { numero: "FT 2026/10", estado: "emitida", emitida: "2026-11-20", total: 500, pagamentos: [] },
      { numero: "FT 2026/11", estado: "anulada", emitida: "2026-11-21", total: 200, pagamentos: [] },
    ];
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/faturacao";
    const r = arrancarMaquete(montarD(b as unknown as BaseCG, {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : null;
    await new Promise((ok) => setTimeout(ok, 50));
    const t = (raiz.textContent || "").replace(/\s+/g, " ");
    expect(t).toContain("1 anulada");
    expect(t).not.toMatch(/faturas? de teste/);
    expect(t).not.toContain("faturação real a zero");
  });
});

describe("Regra de dias de trabalho da obra (Estúdio, Plano.trabalho)", () => {
  it("uma obra que trabalha aos sábados conta o sábado, como o Estúdio", async () => {
    const b = base() as unknown as { gantt: { plano: Record<string, unknown> }[] };
    b.gantt[0].plano.trabalho = { sabados: true };
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/pessoas/ocup/p1~0";
    const r = arrancarMaquete(montarD(b as unknown as BaseCG, {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : null;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    const dB = (raiz.querySelector("#dB")!.textContent || "").replace(/\s+/g, " ");
    // demolição qua–sex; a canalização (dia 3) começa no sábado 05/12 e acaba na segunda 07/12
    expect(dB).toContain("qua 02/12, qui 03/12, sex 04/12");
    expect(dB).toContain("Canalização");
    expect(dB).toContain("sáb 05/12");
  });
});

describe("Grupo C: números que batem entre si (04/12)", () => {
  it("gaveta do negócio: estrutura com a taxa fixada na proposta; capacidade com a fonte das horas", async () => {
    const b = base() as unknown as { sA: Record<string, unknown>; sB: { orcamentos: Record<string, unknown>[] }[] };
    b.sB[0].orcamentos[0].calc = { preco_linhas: 1000, custo_linhas: 600, horas: 10, estrutura: 200 };
    b.sA.horas_produtivas = { fonte: "rh", tecnicos_contados: 3, tecnicos: [] };
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/negocios/neg/2";
    const r = arrancarMaquete(montarD(b as unknown as BaseCG, {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : null;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    const dB = (raiz.querySelector("#dB")!.textContent || "").replace(/\s+/g, " ");
    expect(dB).toContain("10,0 h × 20,00 €/h (taxa fixada na proposta");
    location.hash = "#/geral/set/cap";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    const t = (raiz.textContent || "").replace(/\s+/g, " ");
    expect(t).not.toContain("${capFonteTxt");
    expect(t).not.toContain("nº de técnicos × horas produtivas/ano");
  });
  it("Comerciais: «assinado» como no resto do painel e descontos com a regra da base", () => {
    expect(fonteMaquete).toContain("c => !c.adenda && CT_ASS.includes(c.status)");
    expect(fonteMaquete).toContain('["aceite", "enviado"].includes(o.estado)).map(');
    expect(fonteMaquete).toContain("rule: `Meses contratados por fazer");
    expect(fonteMaquete).not.toContain("escalam juntas");
  });
});

describe("Adendas no dinheiro (04/12)", () => {
  it("contam no contratado e no recebido, e aparecem à parte", async () => {
    const b = base() as unknown as { sB: Record<string, unknown>[] };
    b.sB[0].contratos = [
      { id: "c1", numero: "CT-1", estado: "signed", assinado: "2026-11-01", ec: "EC-1", ec_emitida_em: "2026-11-02", total: 1230, total_sem_iva: 1000, adenda: false, pos: [] },
      { id: "c2", numero: "CT-1-A1", estado: "signed", assinado: "2026-11-15", ec: "EC-1-A1", ec_emitida_em: "2026-11-16", total: 246, total_sem_iva: 200, adenda: true, pos: [] },
    ];
    b.sB[0].faturas = [
      { numero: "FT 2026/20", estado: "emitida", emitida: "2026-11-03", total: 1230, pagamentos: [{ valor: 1230, validado: true }] },
      { numero: "FT 2026/21", estado: "emitida", emitida: "2026-11-17", total: 246, adenda: true, pagamentos: [{ valor: 246, validado: true }] },
    ];
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/faturacao";
    const r = arrancarMaquete(montarD(b as unknown as BaseCG, {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : null;
    await new Promise((ok) => setTimeout(ok, 50));
    const t = (raiz.textContent || "").replace(/\s+/g, " ");
    // contratado = 1230 + 246; dos quais 246 de adendas
    expect(t).toContain("1476 €");
    expect(t).toContain("dos quais 246 € de adendas");
    // por receber: tudo pago (principal + adenda) → 0
    location.hash = "#/geral/set/receber";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    const dB = (raiz.querySelector("#dB")!.textContent || "").replace(/\s+/g, " ");
    expect(dB).toContain("Dos quais de adendas");
    expect(dB).not.toContain("fora desta conta");
  });
});

describe("Controlo de Gestão · textos que seguem os dados (04/12)", () => {
  it("Comerciais: a estrutura já inclui o pessoal de escritório", () => {
    expect(fonteMaquete).toContain("já inclui o pessoal de escritório");
    expect(fonteMaquete).not.toContain("não inclui pessoal (nem comercial");
  });
  it("Operação: valor do stock, ruturas, satisfação, assistência e módulos vazios vêm da RPC", () => {
    expect(fonteMaquete).toContain("Valor do stock (custo médio)");
    expect(fonteMaquete).toContain("Rt.com_minimo_definido > 0");
    expect(fonteMaquete).toContain("PO.problemas_cliente_assistencia ?");
    expect(fonteMaquete).toContain("function VAZ()");
    expect(fonteMaquete).not.toContain("O único auto de receção assinado é de teste");
  });
});

describe("Custo do comercial vem do RH (04/12)", () => {
  const abrirCom = async (vis: boolean) => {
    const b = base() as unknown as { q3: Record<string, unknown> };
    b.q3.comerciais_org = [
      { pessoa: "c1", nome: "Ana Comercial", cargo: "Comercial", anew_user: "u1", custo_visivel: vis, tem_ret: vis ? true : null, custo_mes: vis ? 1503.17 : null },
      { pessoa: "c2", nome: "Rui Vendas", cargo: "Comercial", anew_user: "u2", custo_visivel: vis, tem_ret: vis ? false : null, custo_mes: null },
    ];
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/comerciais";
    const r = arrancarMaquete(montarD(b as unknown as BaseCG, {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : null;
    await new Promise((ok) => setTimeout(ok, 50));
    return (raiz.textContent || "").replace(/\s+/g, " ");
  };
  it("mostra o custo de quem tem retribuição e assinala quem não tem", async () => {
    const t = await abrirCom(true);
    expect(t).toContain("1 de 2 com retribuição no RH");
    expect(t).toMatch(/1\s?503 €/);
    expect(t).toContain("sem retribuição no RH");
    expect(t).toContain("em falta: Rui Vendas");
    expect(t).not.toContain("por ligar");
  });
  it("sem a permissão de ver retribuições não mostra valores", async () => {
    const t = await abrirCom(false);
    expect(t).toContain("sem acesso");
    expect(t).not.toMatch(/1\s?503/);
    expect(t).not.toContain("por ligar");
  });
});

describe("Obras concluídas: custo real guardado pela app (04/12)", () => {
  const abrirNeg = async (real: number | null) => {
    const b = base() as unknown as { sC: Record<string, unknown>[] };
    b.sC[0].estado = "concluida";
    b.sC[0].concluida_em = "2026-11-30T10:00:00Z";
    b.sC[0].emylia = { plano_estado: "concluída", ...(real != null ? { real: { custoReal: real, tasks: [] } } : {}) };
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/negocios/neg/2";
    const r = arrancarMaquete(montarD(b as unknown as BaseCG, {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : null;
    await new Promise((ok) => setTimeout(ok, 50));
    const txt = () => (raiz.querySelector("#dB")?.textContent || "").replace(/\s+/g, " ");
    return { raiz, txt };
  };
  it("usa o custo da app e não muda com a simulação", async () => {
    const { raiz, txt } = await abrirNeg(700);
    const t0 = txt();
    expect(t0).toContain("Obra concluída: custo real guardado pela app em");
    expect(t0).toContain("custo real da app");
    const linha = (s: string) => (s.match(/Custo real da app [^.]*\./) || [""])[0];
    expect(linha(t0)).toMatch(/700/);
    const est = raiz.querySelector<HTMLInputElement>("#s-est")!;
    est.value = "50"; est.dispatchEvent(new Event("input"));
    await new Promise((ok) => setTimeout(ok, 400));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 50));
    expect(linha(txt())).toBe(linha(t0));
  });
  it("concluída sem custo guardado: recalcula e avisa", async () => {
    const { txt } = await abrirNeg(null);
    expect(txt()).toContain("sem custo real guardado");
    expect(txt()).not.toContain("Obra concluída: custo real guardado pela app");
  });
  it("o painel diz «orçamentado», não «orçado»", () => {
    expect(fonteMaquete).not.toMatch(/orçad[oa]/);
  });
});
