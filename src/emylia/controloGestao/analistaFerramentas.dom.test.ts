import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustoRh } from "./comissoes/apiComissoes";
import { baseCG, desmontar, espera, mesAtual, mesMais, montar, regras, versao } from "./comissoesFixture";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

// 14/12 · Analista: ferramentas novas sobre o que o painel já lê — comissoes (regra, mês, simulação de escalões e o custo da equipa
// comercial: o «Mês a mês» em totais da equipa), tesouraria (antiguidade, atraso por cliente, entradas a 30/60/90 dias) e a estrutura em recursos.
// Privacidade: nada de comissão nem custo por pessoa; totais só com 3 ou mais comerciais com valor.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Ferr = { name: string; execute: (i: unknown, c: object) => Promise<unknown> };

let aoPerguntar: ((tools: Ferr[]) => Promise<void>) | null = null;
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (_input: unknown, o: { tools?: Ferr[] }) => { if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: "Feito." }; },
    db: { collection: () => ({ doc: () => ({ get: async () => ({ exists: false, data: () => null }), set: async () => {} }) }) },
    user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};

async function perguntar(raiz: HTMLElement) {
  if (raiz.querySelector<HTMLElement>("#an")!.hidden) raiz.querySelector<HTMLButtonElement>("#anBtn")!.click();
  raiz.querySelector<HTMLTextAreaElement>("#anQ")!.value = "pergunta";
  raiz.querySelector<HTMLFormElement>("#anF")!.dispatchEvent(new Event("submit", { cancelable: true }));
  for (let k = 0; k < 40 && aoPerguntar; k++) await espera(20);
}
/** monta o painel (com ou sem as comissões) e corre uma ferramenta do Analista: devolve o resultado que o modelo recebe */
async function correr(nome: string, i: Record<string, unknown>, o: Parameters<typeof montar>[1] = {}) {
  const { raiz, chamadas } = await montar("", { ...o, opts: { claude: motor, ...(o.opts ?? {}) } });
  let r: J = null, nomes: string[] = [];
  aoPerguntar = async (tools) => { nomes = tools.map((t) => t.name); const t = tools.find((x) => x.name === nome); expect(t, nome).toBeTruthy(); r = await t!.execute(i, {}); aoPerguntar = null; };
  await perguntar(raiz);
  return { r, chamadas, nomes, raiz };
}
const e = (s: string) => new RegExp("^" + s.replace(/\./g, "\\.").replace(/\+/g, "\\+").replace(/ /g, "\\s?").replace(/€/, "\\s?€") + "$");

beforeEach(() => { sessionStorage.clear(); aoPerguntar = null; });
afterEach(() => desmontar());

/* ---------------------------------------------------------------- dados das comissões */
const com = (pid: string, nome: string, calc: number, margem: number, o: J = {}) => ({
  pessoa_id: pid, nome, anew_user_id: "u" + pid, perfil_comercial: true, inativo: false, excecao: false,
  fechados: [{ negocio_id: "n" + pid, numero: 100 + Number(pid.slice(1)), cliente: "Cliente", data_fecho: `${mesAtual()}-04`, venda: margem * 2, margem_eur: margem, margem_pct: 50 }],
  margem_gerada: margem, comissao: { calculada: calc, confirmada: null, estado: calc ? "por_confirmar" : "sem_comissao" }, linhas: [], viatura: [], ...o,
});
const mes3 = (o: J = {}) => ({
  mes: mesAtual(), ver_valores: true, regra: null,
  comerciais: [com("p1", "Ana Silva", 300, 5000, { viatura: [{ matricula: "AA-00-BB", kind: "permanent", renda_mes: 400, despesas_mes: 50 }] }), com("p2", "Bruno Lopes", 200, 3000), com("p3", "Carla Dias", 100, 1000)],
  totais: { margem_gerada: 9000, comissao: 600 }, pendentes: { sem_regra: 1, sem_data_fecho: 0, sem_margem_real: 2 }, sem_comercial: [120], ...o,
});
const mes1 = () => mes3({ comerciais: [com("p1", "Ana Silva", 300, 5000)], totais: { margem_gerada: 5000, comissao: 300 } });

describe("ferramentas novas: a lista que vai ao modelo", () => {
  it("27 ferramentas (o motor da app aceita 28), com comissoes e tesouraria", async () => {
    const { nomes } = await correr("tesouraria", {});
    // ligacoes_de só existe com o mapa de Ligações (na app existe): 26 aqui + 1 = 27
    expect(nomes.length + (nomes.includes("ligacoes_de") ? 0 : 1)).toBe(27);
    expect(nomes).not.toContain("custo_comerciais");
    expect(nomes).toEqual(expect.arrayContaining(["comissoes", "tesouraria", "recursos", "faturacao", "comerciais", "acompanhamento", "lembrar"]));
  });
});

describe("comissoes", () => {
  it("ler: a regra em vigor e o mês, com o total da equipa só com 3 ou mais comerciais com comissão", async () => {
    const { r } = await correr("comissoes", {}, { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes3() } });
    const d = r.dados;
    expect(d.regras.em_vigor.estado).toBe("em vigor");
    expect(d.regras.em_vigor.escaloes).toEqual([{ escalao: 1, margem_de: "0 %", margem_ate: "20 %", taxa: "2 %" }, { escalao: 2, margem_de: "20 %", margem_ate: "sem limite", taxa: "4 %" }]);
    expect(d.regras.em_vigor.quando_vence).toBe("vence no fecho do negócio");
    expect(d.negocios_fechados).toBe(3);
    expect(d.margem_gerada_sem_iva).toMatch(e("9 000,00 €"));
    expect(d.total_calculado).toMatch(e("600,00 €"));
    expect(d.total_confirmado_no_processamento).toBe("nada confirmado no processamento salarial");
    expect(d.por_calcular).toEqual({ sem_regra: 1, sem_data_de_fecho: 0, sem_margem_real: 2, unidade: "negócios" });
    expect(d.fechados_sem_comercial.numeros).toEqual([120]);
    // nunca a comissão de cada comercial
    const s = JSON.stringify(r);
    expect(s).not.toMatch(/300,00|200,00|100,00/);
    // por comercial só o nome, os negócios fechados e a margem gerada (nunca a comissão nem o custo)
    for (const x of d.custo_e_margem_da_equipa_comercial.margem_por_comercial) expect(Object.keys(x).sort()).toEqual(["margem_gerada", "negocios_fechados", "nome"]);
  });

  it("ler: com 1 comercial com comissão o total fica oculto", async () => {
    const { r } = await correr("comissoes", { mes: mesAtual() }, { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes1() } });
    expect(r.dados.total_calculado).toMatch(/oculto ao Analista: só 1 comercial com comissão/);
    expect(JSON.stringify(r)).not.toMatch(/300/);
  });

  it("simular: o escalão de cima a 6 %, mês a mês contra a regra em vigor; o mês com menos de 3 comerciais fica fora", async () => {
    const meses = [mesMais(-2), mesMais(-1)];
    const sim = (a: J) => {
      const topo = a.p_regra.escaloes[a.p_regra.escaloes.length - 1].taxa, f = topo === 6 ? 1.5 : 1;
      const pc = (v: number[]) => v.map((x, k) => ({ pessoa_id: "p" + k, nome: "N" + k, valor: x * f }));
      return { data: { erro: null, exemplo: null, meses: [
        { mes: meses[0], total: 600 * f, n_negocios: 4, por_comercial: pc([300, 200, 100]) },
        { mes: meses[1], total: 500 * f, n_negocios: 2, por_comercial: pc([300, 200]) },
      ] }, error: null };
    };
    const { r, chamadas } = await correr("comissoes", { acao: "simular", taxa_escalao_de_cima: 6 }, { respostas: { cg_comissao_regras_ler: regras(), cg_comissoes_simular: sim } });
    const s = chamadas.filter((c) => c[0] === "cg_comissoes_simular");
    expect(s).toHaveLength(2);
    expect((s[1][1] as J).p_regra.escaloes.map((x: J) => x.taxa)).toEqual([2, 6]);
    expect(r.simulacao).toBe(true);
    expect(r.parametros_simulacao.taxa_escalao_de_cima).toBe("4 % → 6 % (margem de 20 % ou mais)");
    const d = r.dados;
    expect(d.por_mes[0].com_a_regra_em_vigor).toMatch(e("600,00 €"));
    expect(d.por_mes[0].com_a_regra_simulada).toMatch(e("900,00 €"));
    expect(d.por_mes[0].diferenca).toMatch(e("+300,00 €"));
    expect(d.por_mes[1].com_a_regra_simulada).toMatch(/oculto ao Analista/);
    expect(d.soma_dos_meses_comparaveis.meses).toBe(1);
    expect(d.media_mensal_da_diferenca).toMatch(e("+300,00 €"));
    expect(d.equivalente_a_12_meses.diferenca).toMatch(e("+3 600,00 €"));
    expect(r.sem_registo.join(" ")).toMatch(/1 mês ficou fora da soma/);
    expect(JSON.stringify(r)).not.toMatch(/"N0"|"N1"/);
  });

  it("simular sem dizer o que muda: pede o que mudar, não inventa números", async () => {
    const { r, chamadas } = await correr("comissoes", { acao: "simular" }, { respostas: { cg_comissao_regras_ler: regras() } });
    expect(chamadas.some((c) => c[0] === "cg_comissoes_simular")).toBe(false);
    expect(r.sem_registo[0]).toMatch(/Diz o que mudar/);
  });

  it("escalões inválidos: a mensagem do formulário, sem simular", async () => {
    const { r, chamadas } = await correr("comissoes", { acao: "simular", escaloes: [{ de: 0, ate: 20, taxa: 2 }, { de: 25, taxa: 5 }] }, { respostas: { cg_comissao_regras_ler: regras() } });
    expect(chamadas.some((c) => c[0] === "cg_comissoes_simular")).toBe(false);
    expect(r.sem_registo[0]).toMatch(/^A regra simulada não é válida/);
  });

  it("sem as comissões (leitura do servidor): sem registo e sem números", async () => {
    const { r } = await correr("comissoes", {}, { semComissoes: true });
    expect(r.sem_registo[0]).toMatch(/só na app/);
    expect(Object.keys(r.dados)).toEqual(["custo_e_margem_da_equipa_comercial"]); // sem regra nem totais de comissões
    const d = r.dados.custo_e_margem_da_equipa_comercial;
    expect(d.margem_gerada_menos_custo).toMatch(/sem registo/);
    expect(d.custo_mensal_recorrente_da_equipa).toMatch(/oculto ao Analista/); // 1 comercial na fixture
  });

  it("sem regra nenhuma: diz que não há regra", async () => {
    const { r } = await correr("comissoes", {}, { respostas: { cg_comissao_regras_ler: regras({ versoes: [], em_vigor_id: null }), cg_ler_comissoes: mes3({ comerciais: [], totais: { margem_gerada: 0, comissao: null } }) } });
    expect(r.dados.regras.em_vigor).toBe("sem regra de comissão definida");
    expect(r.sem_registo.join(" ")).toMatch(/Sem regra de comissão em vigor/);
  });

  it("versão futura conta como futura", async () => {
    const { r } = await correr("comissoes", {}, { respostas: { cg_comissao_regras_ler: regras({ versoes: [versao(), versao({ id: "v2", em_vigor_desde: `${mesMais(2)}-01` })] }), cg_ler_comissoes: mes3() } });
    expect(r.dados.regras.outras_versoes[0].estado).toBe("futura");
  });
});

describe("comissoes · custo e margem da equipa comercial", () => {
  const rh = (o: J = {}) => ({ retribuicao: 1200, estimado: false, provisao: 200, encargos: 300, seguro: 36, avulsosMes: 0, equipamentosMes: 0, ...o });
  const custoRh = (linhas: J[]) => (m: string, cb: (c: CustoRh) => void) => { setTimeout(() => cb({ mes: m, recusado: false, aCarregar: false, linhas }), 5); return () => {}; };

  it("3 comerciais: os totais batem com o «Mês a mês» e nada por pessoa", async () => {
    const linhas = [rh({ pessoaId: "p1", total: 2000 }), rh({ pessoaId: "p2", total: 1500 }), rh({ pessoaId: "p3", total: 1000 })];
    const { r, raiz } = await correr("comissoes", {}, { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes3() }, custoRh: custoRh(linhas) });
    const d = r.dados.custo_e_margem_da_equipa_comercial;
    // custo = total do RH + viatura + comissão: 2000+450+300, 1500+200, 1000+100 = 5550; margem − custo = 9000 − 5550 = 3450
    expect(d.custo_da_equipa.custo_total).toMatch(e("5 550,00 €"));
    expect(d.margem_gerada_menos_custo).toMatch(e("3 450,00 €"));
    expect(d.custo_da_equipa.salario_e_encargos_como_no_rh).toMatch(e("5 208,00 €")); // 3 × (1200 + 200 + 300 + 36)
    expect(d.custo_da_equipa.viaturas_frota).toMatch(/oculto ao Analista: só 1 pessoa com viatura/); // só a Ana tem viatura
    expect(d.custo_da_equipa.comissao_calculada).toMatch(e("600,00 €"));
    expect(d.margem_por_comercial.map((x: J) => x.nome)).toEqual(["Ana Silva", "Bruno Lopes", "Carla Dias"]);
    expect(d.equipa).toMatch(/não tem equipas de comerciais/);
    const s = JSON.stringify(r);
    expect(s).not.toMatch(/2\s?750|1\s?700|1\s?100|1\s?736/); // o custo de cada um nunca vai
    // o mesmo total do ecrã (rodapé do «Mês a mês»)
    location.hash = "#/comerciais"; await espera(80);
    const pe = [...raiz.querySelectorAll("#cmMesT tfoot td")].map((t) => (t.textContent || "").replace(/\s+/g, " ").trim());
    if (pe.length) { expect(pe[7]).toMatch(/5\s?550,00\s?€/); expect(pe[8]).toMatch(/3\s?450,00\s?€/); }
  });

  it("1 comercial: oculto (revelaria o custo de alguém)", async () => {
    const { r } = await correr("comissoes", {}, { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes1() }, custoRh: custoRh([rh({ pessoaId: "p1", total: 2000 })]) });
    const d = r.dados.custo_e_margem_da_equipa_comercial;
    expect(d.custo_da_equipa.custo_total).toMatch(/oculto ao Analista: só 1 pessoa com custo/);
    expect(d.margem_gerada_menos_custo).toMatch(/oculto ao Analista/);
    expect(JSON.stringify(r)).not.toMatch(/2\s?300|1\s?736/);
  });
});

/* ---------------------------------------------------------------- tesouraria: dados de 09/12/2026 (gerado_em da fixture) */
const ft = (numero: string, emitida: string, venc: string | null, total: number, pago = 0) => ({ numero, estado: "emitida", emitida, vencimento: venc, total, iva: total - total / 1.23, base_mao_obra: total / 1.23, base_materiais: 0, pagamentos: pago ? [{ valor: pago, validado: "2026-12-01T10:00:00Z" }] : [] });
const ct = (id: string, total: number) => ({ id, numero: "CT-" + id, estado: "signed", assinado: "2026-10-01", ec: null, ec_emitida_em: null, total, total_sem_iva: total / 1.23, adenda: false, pos: [] });
function baseTes(): J {
  const b = baseCG();
  b.sB = [
    { ...b.sB[0], contratos: [ct("1", 20000)], faturas: [ft("FT 2026/1", "2026-09-01", "2026-09-30", 5000, 1000), ft("FT 2026/2", "2026-11-01", "2026-11-20", 3000)] },
    { ...b.sB[0], id: "n2", numero: 102, cliente: "Bruno Costa", orcamentos: [{ ...b.sB[0].orcamentos[0], id: "q2", parcelas: [{ rotulo: "Adjudicação", pct: 0.5 }, { rotulo: "Fim", pct: 0.5 }] }],
      contratos: [ct("2", 10000)], faturas: [ft("FT 2026/3", "2026-12-01", "2026-12-20", 4000), ft("FT 2026/4", "2026-12-05", "2027-01-25", 2000), ft("FT 2026/5", "2026-12-05", null, 500)] },
  ];
  b.q3.neg.push({ numero: 102, assigned_to: "u1" });
  return b;
}

describe("tesouraria", () => {
  it("vencidas por antiguidade, atraso por cliente, entradas a 30/60/90 dias e o que não tem data; só entradas", async () => {
    const { r } = await correr("tesouraria", {}, { b: baseTes(), semComissoes: true });
    const d = r.dados;
    // vencidas: FT1 (4 000 por pagar, 70 dias) e FT2 (3 000, 19 dias) da Carla Nunes
    expect(d.vencidas.total).toMatch(e("7 000,00 €"));
    expect(d.vencidas.por_antiguidade.find((x: J) => x.dias_desde_o_vencimento === "0-30 dias").valor).toMatch(e("3 000,00 €"));
    expect(d.vencidas.por_antiguidade.find((x: J) => x.dias_desde_o_vencimento === "61-90 dias").valor).toMatch(e("4 000,00 €"));
    expect(d.atraso_por_cliente).toHaveLength(1);
    expect(d.atraso_por_cliente[0]).toMatchObject({ cliente: "Carla Nunes", negocios: [101], faturas_vencidas: 2, dias_de_atraso_da_mais_antiga: 70 });
    // a vencer: FT3 a 11 dias (4 000) e FT4 a 47 dias (2 000); FT5 sem vencimento à parte
    expect(d.previsao_de_entradas.ate_30_dias).toEqual({ faturas: 1, valor: expect.stringMatching(e("4 000,00 €")) });
    expect(d.previsao_de_entradas.ate_60_dias.valor).toMatch(e("6 000,00 €"));
    expect(d.previsao_de_entradas.ate_90_dias.valor).toMatch(e("6 000,00 €"));
    expect(d.previsao_de_entradas.sem_data.faturas_sem_vencimento.valor).toMatch(e("500,00 €"));
    // por faturar: 20 000 − 8 000 e 10 000 − 6 500
    expect(d.por_receber.contratado_ainda_por_faturar).toMatch(e("15 500,00 €"));
    expect(d.ainda_por_faturar_por_negocio[0]).toMatchObject({ numero: 101 });
    expect(d.ainda_por_faturar_por_negocio[1].plano_de_pagamento).toMatch(/^Adjudicação 50\s?% · Fim 50\s?%$/);
    expect(r.sem_registo.join(" ")).toMatch(/Saídas previstas: sem registo/);
    expect(r.sem_registo.join(" ")).toMatch(/parcelas do plano de pagamento não têm data/);
    expect(JSON.stringify(r)).not.toContain('"vencimento"'); // a chave seria retirada pelo filtro de privacidade
  });

  it("bate com a ferramenta faturacao (antiguidade)", async () => {
    const t = await correr("tesouraria", {}, { b: baseTes(), semComissoes: true });
    desmontar();
    const f = await correr("faturacao", {}, { b: baseTes(), semComissoes: true });
    expect(t.r.dados.vencidas.total.replace(/,00/, "")).toBe(f.r.dados.antiguidade.vencido);
    expect(t.r.dados.por_receber.em_divida_nas_faturas.replace(/,00/, "")).toBe(f.r.dados.antiguidade.em_divida);
  });

  it("com os nomes ocultos, o cliente vai só pelas iniciais", async () => {
    const { raiz } = await montar("", { b: baseTes(), semComissoes: true, opts: { claude: motor } });
    raiz.querySelector<HTMLButtonElement>("#anBtn")!.click();
    raiz.querySelector<HTMLButtonElement>("#anPriv")!.click();
    let r: J = null;
    aoPerguntar = async (tools) => { r = await tools.find((x) => x.name === "tesouraria")!.execute({}, {}); aoPerguntar = null; };
    await perguntar(raiz);
    expect(r.dados.atraso_por_cliente[0].cliente).toBe("C. N.");
    expect(JSON.stringify(r)).not.toMatch(/Carla|Nunes|Bruno|Costa/);
  });

  it("sem faturas: diz que não há nada com data, sem inventar entradas", async () => {
    const { r } = await correr("tesouraria", {}, { semComissoes: true });
    expect(r.sem_registo.join(" ")).toMatch(/Sem faturas válidas emitidas/);
    expect(r.dados.previsao_de_entradas.ate_90_dias).toEqual({ faturas: 0, valor: expect.stringMatching(e("0,00 €")) });
  });
});

describe("recursos · estrutura", () => {
  it("o que está a zero, a comparação com a taxa fixada nas propostas e a falta de histórico", async () => {
    const b = baseCG();
    b.sA.estrutura.push({ nome: "Seguro", mensal: 0, ativo: true, categoria: "Seguros", origem: "ativos" });
    b.sB[0].orcamentos[0].calc.estrutura = 50; // 10 h × 5 €/h fixados na proposta
    const { r } = await correr("recursos", { area: "estrutura" }, { b, semComissoes: true });
    const d = r.dados.estrutura;
    expect(d.origens_sem_custos).toEqual(["Frota", "Licenças", "Linhas", "RH"]);
    expect(d.linhas_a_zero).toEqual(["Seguro"]);
    expect(d.linhas[0].por_hora).toMatch(/€\/h$/);
    expect(d.comparacao.historico).toMatch(/não guarda o histórico/);
    expect(d.comparacao.fixada_nas_propostas_aceites.taxa_media).toMatch(/^5,00\s?€\/h$/);
    expect(d.comparacao.fixada_nas_propostas_aceites.propostas).toBe(1);
  });
});
