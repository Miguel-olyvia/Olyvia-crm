import { describe, expect, it } from "vitest";
import type { Frequencia } from "@/lib/bms/tiposOperacao";
import {
  CASTIGO_PROBLEMA, CREDITO_EM_DIA, HORAS_GRACA_PROBLEMA, LIMIARES_COR, PESOS_SAUDE, SAUDE_NEUTRA, VALOR_SEM_ROTINA,
  calcularSaude, camposEmFalta, castigoProblema, corDoValor, creditoDaBarra, diaCurto, estrelasDaMedia, historicoDaSaude, ordenarLiga,
  pontuacaoPorEmpresa, proximoDiaDaRotina, saudeNoDia, sequenciaDeSemanas, somarMeses, tendencia7Dias,
  type AtivoSaude, type DadosSaude, type PedidoSaude, type RotinaSaude, type SaudeEdificio, type TarefaSaude,
} from "./regrasSaude";
import { inicioDiaLisboa, somarDias } from "@/components/bms/tarefas/regrasTarefas";

// Inverno: Lisboa = UTC. 18/12/2026 é uma sexta-feira.
const AGORA = new Date("2026-12-18T12:00:00Z");
const HORA = 3_600_000;
const DIA = 24 * HORA;
const antes = (ms: number, base = AGORA) => new Date(base.getTime() - ms).toISOString();

const ativo = (p: Partial<AtivoSaude> & { id: string }): AtivoSaude => ({
  edificio_id: "e1",
  nome: `Ativo ${p.id}`,
  tipo: "equipamento",
  estado: "ok",
  criticidade: "media",
  piso: "R/C",
  espaco_id: null,
  pos_x: 1,
  categoria: "AVAC",
  marca: "Daikin",
  modelo: "FTXM",
  uso: null,
  area_m2: null,
  tipo_posto: null,
  horario: null,
  ...p,
});
const rotina = (p: Partial<RotinaSaude> & { id: string }): RotinaSaude => ({
  edificio_id: "e1",
  ativo_id: null,
  servico: "manutencao",
  frequencia: "mensal",
  dias_semana: [],
  data_inicio: "2026-01-01",
  data_fim: null,
  ativa: true,
  ...p,
});
const feita = (id: string, ativoId: string | null, quando: string, p: Partial<TarefaSaude> = {}): TarefaSaude => ({
  id, ativo_id: ativoId, rotina_id: null, pedido_id: null, servico: "manutencao", estado: "concluida", checkout_em: quando, ...p,
});
const pedido = (p: Partial<PedidoSaude> & { id: string }): PedidoSaude => ({
  ativo_id: null,
  tipo: "avaria",
  titulo: `Pedido ${p.id}`,
  estado: "recebido",
  origem: "portal",
  pre_visualizacao: false,
  tarefa_id: null,
  respondido_em: null,
  resposta_pre_visualizacao: false,
  created_at: antes(DIA),
  updated_at: antes(DIA),
  ...p,
});
const dados = (p: Partial<DadosSaude> = {}): DadosSaude => ({ agora: AGORA, ativos: [], rotinas: [], tarefas: [], pedidos: [], ...p });

/** Um equipamento com rotina da frequência dada e a última tarefa concluída em `ultima`. */
const umComRotina = (freq: Frequencia, ultima: string, agora = AGORA, extra: Partial<AtivoSaude> = {}) =>
  dados({
    agora,
    ativos: [ativo({ id: "a1", ...extra })],
    rotinas: [rotina({ id: "r1", ativo_id: "a1", frequencia: freq, dias_semana: freq === "diaria" ? [1, 2, 3, 4, 5, 6, 7] : [] })],
    tarefas: [feita("t1", "a1", ultima)],
  });

/* ------------------------------------------------------------------ datas ------------------------------------------------------------------ */

describe("datas das rotinas", () => {
  it("diária sem dias salta o fim de semana", () => {
    expect(proximoDiaDaRotina({ frequencia: "diaria", dias_semana: [] }, "2026-12-18")).toBe("2026-12-21");
  });
  it("diária com todos os dias passa ao dia seguinte", () => {
    expect(proximoDiaDaRotina({ frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5, 6, 7] }, "2026-12-18")).toBe("2026-12-19");
  });
  it("semanal sem dias soma 7 dias", () => {
    expect(proximoDiaDaRotina({ frequencia: "semanal", dias_semana: [] }, "2026-12-14")).toBe("2026-12-21");
  });
  it("semanal à segunda e quinta: de segunda passa a quinta", () => {
    expect(proximoDiaDaRotina({ frequencia: "semanal", dias_semana: [1, 4] }, "2026-12-14")).toBe("2026-12-17");
  });
  it("quinzenal soma 14 dias", () => {
    expect(proximoDiaDaRotina({ frequencia: "quinzenal", dias_semana: [] }, "2026-12-14")).toBe("2026-12-28");
  });
  it("mensal fica no último dia quando o mês é mais curto", () => {
    expect(proximoDiaDaRotina({ frequencia: "mensal", dias_semana: [] }, "2027-01-31")).toBe("2027-02-28");
  });
  it("trimestral, semestral e anual", () => {
    expect(proximoDiaDaRotina({ frequencia: "trimestral", dias_semana: [] }, "2026-11-30")).toBe("2027-02-28");
    expect(proximoDiaDaRotina({ frequencia: "semestral", dias_semana: [] }, "2026-12-18")).toBe("2027-06-18");
    expect(proximoDiaDaRotina({ frequencia: "anual", dias_semana: [] }, "2028-02-29")).toBe("2029-02-28");
  });
  it("somarMeses atravessa o ano para trás e para a frente", () => {
    expect(somarMeses("2026-01-15", -2)).toBe("2025-11-15");
    expect(somarMeses("2026-11-15", 3)).toBe("2027-02-15");
  });
  it("diaCurto não depende do idioma da máquina", () => {
    expect(diaCurto("2027-01-12")).toBe("12 de janeiro");
  });
});

/* ------------------------------------------------------------------ barras ------------------------------------------------------------------ */

describe("barra «Em dia» de cada ativo", () => {
  const FREQS: [Frequencia, string][] = [
    ["diaria", "2026-12-19"],
    ["semanal", "2026-12-25"],
    ["quinzenal", "2027-01-01"],
    ["mensal", "2027-01-18"],
    ["trimestral", "2027-03-18"],
    ["semestral", "2027-06-18"],
    ["anual", "2027-12-18"],
  ];
  it.each(FREQS)("%s: cheia ao concluir, desce até ao prazo e fica a 0 depois", (freq, prazo) => {
    const d0 = umComRotina(freq, AGORA.toISOString());
    const b0 = calcularSaude(d0).barras.a1!;
    expect(b0.valor).toBe(100);
    expect(b0.cor).toBe("verde");
    expect(b0.ultima?.toISOString()).toBe(AGORA.toISOString());
    expect(b0.proxima?.toISOString()).toBe(inicioDiaLisboa(prazo).toISOString()); // meia-noite de Lisboa (no verão, 23:00 UTC)

    const limite = inicioDiaLisboa(somarDias(prazo, 1)).getTime();
    const total = limite - AGORA.getTime();
    const meio = new Date(AGORA.getTime() + total / 2);
    expect(calcularSaude({ ...d0, agora: meio }).barras.a1!.valor).toBe(50);

    const depois = calcularSaude({ ...d0, agora: new Date(limite + HORA) }).barras.a1!;
    expect(depois.valor).toBe(0);
    expect(depois.cor).toBe("vermelho");
    expect(depois.motivo).toMatch(/^Atrasado/);
  });

  it("enche outra vez quando se conclui uma tarefa nova", () => {
    const d = umComRotina("mensal", "2026-10-01T10:00:00Z");
    expect(calcularSaude(d).barras.a1!.valor).toBe(0);
    const d2 = { ...d, tarefas: [...d.tarefas, feita("t2", "a1", antes(HORA))] };
    expect(calcularSaude(d2).barras.a1!.valor).toBeGreaterThanOrEqual(99);
  });

  it("amarelo perto do prazo e verde antes", () => {
    expect(corDoValor(LIMIARES_COR.verde)).toBe("verde");
    expect(corDoValor(LIMIARES_COR.verde - 1)).toBe("amarelo");
    expect(corDoValor(0)).toBe("vermelho");
    // mensal concluída a 20/11: prazo 20/12, a 18/12 falta pouco
    const b = calcularSaude(umComRotina("mensal", "2026-11-20T12:00:00Z")).barras.a1!;
    expect(b.cor).toBe("amarelo");
    expect(b.motivo).toMatch(/^Está quase/);
  });

  it("vale a rotina mais apertada que cobre o ativo", () => {
    const d = dados({
      ativos: [ativo({ id: "a1" })],
      rotinas: [rotina({ id: "r1", ativo_id: "a1", frequencia: "anual" }), rotina({ id: "r2", ativo_id: "a1", frequencia: "semanal" })],
      tarefas: [feita("t1", "a1", "2026-12-01T10:00:00Z")],
    });
    expect(calcularSaude(d).barras.a1!.proxima?.toISOString()).toBe("2026-12-08T00:00:00.000Z");
  });

  it("rotina do edifício inteiro cobre só os ativos do tipo do serviço", () => {
    const d = dados({
      ativos: [ativo({ id: "eq" }), ativo({ id: "sala", tipo: "espaco", uso: "Copa", area_m2: 10 })],
      rotinas: [rotina({ id: "r1", ativo_id: null, servico: "limpeza", frequencia: "semanal" })],
      tarefas: [feita("t1", null, antes(HORA), { rotina_id: "r1", servico: "limpeza" })],
    });
    const s = calcularSaude(d);
    expect(s.barras.sala!.semRotina).toBe(false);
    expect(s.barras.sala!.valor).toBeGreaterThan(95);
    expect(s.barras.eq!.semRotina).toBe(true);
  });

  it("rotina de manutenção de um espaço cobre os equipamentos que lá estão", () => {
    const d = dados({
      ativos: [ativo({ id: "sala", tipo: "espaco", uso: "Sala técnica", area_m2: 8 }), ativo({ id: "q", espaco_id: "sala" }), ativo({ id: "fora" })],
      rotinas: [rotina({ id: "r1", ativo_id: "sala", servico: "manutencao", frequencia: "mensal" })],
    });
    const s = calcularSaude(d);
    expect(s.barras.q!.semRotina).toBe(false);
    expect(s.barras.fora!.semRotina).toBe(true);
    expect(s.barras.sala!.semRotina).toBe(false); // ligada diretamente: a equipa escolheu este ativo
  });

  it("rotina inativa ou que ainda não começou não conta", () => {
    const base = { ativos: [ativo({ id: "a1" })] };
    expect(calcularSaude(dados({ ...base, rotinas: [rotina({ id: "r", ativo_id: "a1", ativa: false })] })).barras.a1!.semRotina).toBe(true);
    expect(calcularSaude(dados({ ...base, rotinas: [rotina({ id: "r", ativo_id: "a1", data_inicio: "2027-01-01" })] })).barras.a1!.semRotina).toBe(true);
    expect(calcularSaude(dados({ ...base, rotinas: [rotina({ id: "r", ativo_id: "a1", data_fim: "2026-12-01" })] })).barras.a1!.semRotina).toBe(true);
  });

  it("rotina sem tarefas feitas começa cheia no dia de início", () => {
    const d = dados({ ativos: [ativo({ id: "a1" })], rotinas: [rotina({ id: "r", ativo_id: "a1", frequencia: "mensal", data_inicio: "2026-12-18" })] });
    const b = calcularSaude(d).barras.a1!;
    expect(b.ultima).toBeNull();
    expect(b.valor).toBeGreaterThan(95);
    expect(b.motivo).toMatch(/^Rotina a começar/);
  });

  it("uma tarefa de outro serviço não enche a barra", () => {
    const d = umComRotina("mensal", "2026-10-01T10:00:00Z");
    const d2 = { ...d, tarefas: [...d.tarefas, feita("t2", "a1", antes(HORA), { servico: "limpeza" })] };
    expect(calcularSaude(d2).barras.a1!.valor).toBe(0);
  });

  it("ativo sem rotina: cinza, valor neutro e marcado", () => {
    const b = calcularSaude(dados({ ativos: [ativo({ id: "a1" })] })).barras.a1!;
    expect(b).toMatchObject({ cor: "cinza", valor: VALOR_SEM_ROTINA, semRotina: true, problema: false, proxima: null, ultima: null });
    expect(creditoDaBarra(b)).toBe(VALOR_SEM_ROTINA);
  });

  it("problema aberto: vermelho e marcado, mas o valor da barra não muda", () => {
    const d = umComRotina("semestral", antes(DIA));
    const sem = calcularSaude(d).barras.a1!;
    const com = calcularSaude({ ...d, pedidos: [pedido({ id: "p1", ativo_id: "a1" })] }).barras.a1!;
    expect(com.problema).toBe(true);
    expect(com.cor).toBe("vermelho");
    expect(com.valor).toBe(sem.valor);
    expect(com.motivo).toBe("Tem um problema por resolver.");
  });

  it("ativo fora de serviço ou com avaria conta como problema", () => {
    const b = calcularSaude(dados({ ativos: [ativo({ id: "a1", estado: "fora_servico" })] })).barras.a1!;
    expect(b.problema).toBe(true);
    expect(b.cor).toBe("vermelho");
    expect(b.motivo).toBe("Está fora de serviço.");
  });
});

/* ------------------------------------------------------------------ saúde ------------------------------------------------------------------ */

describe("saúde do edifício", () => {
  it("os pesos somam 100 e seguem a proposta 60/25/15", () => {
    expect(PESOS_SAUDE).toEqual({ emDia: 60, problemas: 25, inventario: 15 });
  });

  it("edifício sem ativos: saúde neutra e sugestão de começar o levantamento", () => {
    const s = calcularSaude(dados());
    expect(s.valor).toBe(SAUDE_NEUTRA);
    expect(s.contagens.ativos).toBe(0);
    expect(s.sugestoes).toHaveLength(1);
    expect(s.sugestoes[0]!.texto).toMatch(/levantamento/);
  });

  it("tudo em dia, sem problemas e com o inventário completo dá 100", () => {
    const s = calcularSaude(umComRotina("semestral", antes(HORA)));
    expect(s.partes).toEqual({ emDia: 100, problemas: 100, inventario: 100 });
    expect(s.valor).toBe(100);
  });

  it("feito a tempo vale tudo, mesmo com a barra a meio", () => {
    const s = calcularSaude(umComRotina("mensal", "2026-12-03T12:00:00Z"));
    expect(s.barras.a1!.valor).toBeLessThan(60);
    expect(s.partes.emDia).toBe(CREDITO_EM_DIA.verde);
  });

  it("a criticidade pesa: um crítico atrasado puxa mais do que um de baixa", () => {
    const d = dados({
      ativos: [ativo({ id: "alta", criticidade: "alta" }), ativo({ id: "baixa", criticidade: "baixa" })],
      rotinas: [rotina({ id: "r1", ativo_id: "alta", frequencia: "mensal" }), rotina({ id: "r2", ativo_id: "baixa", frequencia: "mensal" })],
      tarefas: [feita("t1", "alta", "2026-09-01T10:00:00Z"), feita("t2", "baixa", antes(HORA))],
    });
    expect(calcularSaude(d).partes.emDia).toBe(25); // (3 × 0 + 1 × 100) / 4
    const inverso = { ...d, tarefas: [feita("t1", "alta", antes(HORA)), feita("t2", "baixa", "2026-09-01T10:00:00Z")] };
    expect(calcularSaude(inverso).partes.emDia).toBe(75);
  });

  it("problema nas primeiras horas não castiga; depois cresce com a idade até ao máximo", () => {
    expect(castigoProblema("alta", HORAS_GRACA_PROBLEMA - 1)).toBe(0);
    expect(castigoProblema("alta", HORAS_GRACA_PROBLEMA)).toBe(CASTIGO_PROBLEMA.alta);
    expect(castigoProblema("alta", HORAS_GRACA_PROBLEMA + 7 * 24)).toBe(2 * CASTIGO_PROBLEMA.alta);
    expect(castigoProblema("alta", 24 * 365)).toBe(3 * CASTIGO_PROBLEMA.alta);
    expect(castigoProblema("baixa", 24 * 10)).toBeLessThan(castigoProblema("alta", 24 * 10));
  });

  it("um problema antigo e crítico tira mais à parte «problemas»", () => {
    const base = umComRotina("semestral", antes(HORA), AGORA, { criticidade: "alta" });
    const recente = calcularSaude({ ...base, pedidos: [pedido({ id: "p", ativo_id: "a1", created_at: antes(2 * DIA) })] });
    const antigo = calcularSaude({ ...base, pedidos: [pedido({ id: "p", ativo_id: "a1", created_at: antes(40 * DIA) })] });
    expect(recente.partes.problemas).toBe(77); // 100 − 20 × (1 + 1/7)
    expect(antigo.partes.problemas).toBe(40); // 100 − 20 × 3
    expect(antigo.valor).toBeLessThan(recente.valor);
  });

  it("reportar um problema não baixa a saúde no próprio momento", () => {
    const base = umComRotina("semestral", antes(HORA));
    const com = { ...base, pedidos: [pedido({ id: "p", ativo_id: "a1", created_at: antes(HORA) })] };
    expect(calcularSaude(com).valor).toBe(calcularSaude(base).valor);
    expect(calcularSaude(com).contagens.problemasAbertos).toBe(1);
  });

  it("reportar e resolver no mesmo dia não baixa a saúde no dia seguinte", () => {
    const amanha = new Date("2026-12-19T12:00:00Z");
    const base = umComRotina("semestral", "2026-12-17T10:00:00Z", amanha);
    const com: DadosSaude = {
      ...base,
      pedidos: [pedido({ id: "p", ativo_id: "a1", estado: "tarefa_criada", tarefa_id: "tp", created_at: "2026-12-18T09:00:00Z", updated_at: "2026-12-18T09:30:00Z" })],
      tarefas: [...base.tarefas, feita("tp", "a1", "2026-12-18T15:00:00Z", { pedido_id: "p" })],
    };
    expect(calcularSaude(com).valor).toBe(calcularSaude(base).valor);
    expect(saudeNoDia(com, new Date("2026-12-18T12:00:00Z"))).toBe(saudeNoDia(base, new Date("2026-12-18T12:00:00Z")));
  });

  it("pedido recusado fecha; tarefa criada só fecha quando a tarefa é concluída", () => {
    const base = umComRotina("semestral", antes(HORA));
    const recusado = pedido({ id: "p", ativo_id: "a1", estado: "recusado", created_at: antes(10 * DIA), updated_at: antes(9 * DIA) });
    expect(calcularSaude({ ...base, pedidos: [recusado] }).contagens.problemasAbertos).toBe(0);
    const porFazer = pedido({ id: "p", ativo_id: "a1", estado: "tarefa_criada", tarefa_id: "tp", created_at: antes(10 * DIA) });
    const tarefaAberta = feita("tp", "a1", "", { estado: "atribuida", checkout_em: null });
    expect(calcularSaude({ ...base, pedidos: [porFazer], tarefas: [...base.tarefas, tarefaAberta] }).contagens.problemasAbertos).toBe(1);
  });

  it("pedidos que não são avarias não são problemas", () => {
    const base = umComRotina("semestral", antes(HORA));
    const s = calcularSaude({ ...base, pedidos: [pedido({ id: "p", tipo: "rotina_nova", created_at: antes(30 * DIA) })] });
    expect(s.contagens.problemasAbertos).toBe(0);
    expect(s.partes.problemas).toBe(100);
  });

  it("inventário: metade pelo lugar no 3D, metade pelos dados essenciais", () => {
    const d = dados({ ativos: [ativo({ id: "a", pos_x: null }), ativo({ id: "b", marca: null }), ativo({ id: "c" }), ativo({ id: "d", pos_x: null, modelo: null })] });
    expect(calcularSaude(d).partes.inventario).toBe(50); // 0,5 + 0,5 + 1 + 0
    expect(camposEmFalta(ativo({ id: "x", tipo: "espaco", uso: null, area_m2: null }))).toEqual(["uso", "área"]);
  });

  it("o conjunto comLugar manda sobre pos_x", () => {
    const d = dados({ ativos: [ativo({ id: "a", pos_x: null }), ativo({ id: "b", pos_x: 3 })], comLugar: new Set(["a"]) });
    const s = calcularSaude(d);
    expect(s.partes.inventario).toBe(75);
    expect(s.conquistas.find((c) => c.id === "edificio_completo")!.progresso).toBe(0.5);
  });

  it("saúde por piso e contagens", () => {
    const d = dados({
      ativos: [ativo({ id: "a", piso: "R/C" }), ativo({ id: "b", piso: "Piso 1" }), ativo({ id: "c", piso: null, estado: "avaria" })],
      rotinas: [rotina({ id: "r", ativo_id: "a", frequencia: "semestral" })],
      tarefas: [feita("t", "a", antes(HORA))],
    });
    const s = calcularSaude(d);
    expect(Object.keys(s.porPiso).sort()).toEqual(["", "Piso 1", "R/C"]);
    expect(s.porPiso["R/C"]).toBe(100);
    expect(s.porPiso["Piso 1"]).toBe(70); // 0,6 × 50 + 25 + 15
    expect(s.porPiso[""]!).toBeLessThan(s.porPiso["Piso 1"]!);
    expect(s.contagens).toEqual({ ativos: 3, verdes: 1, amarelos: 0, vermelhos: 1, semRotina: 2, problemasAbertos: 1 });
  });
});

/* ------------------------------------------------------------------ histórico, estrelas e sequência ------------------------------------------------------------------ */

/** Um equipamento semestral feito a 15/5 (prazo 15/11, atrasado de 16/11 a 30/11) e outra vez a 1/12. */
const prediosBom = (agora = AGORA) =>
  dados({
    agora,
    ativos: [ativo({ id: "a1" })],
    rotinas: [rotina({ id: "r1", ativo_id: "a1", frequencia: "semestral", data_inicio: "2026-05-15" })],
    tarefas: [feita("t1", "a1", "2026-05-15T10:00:00Z"), feita("t2", "a1", "2026-12-01T10:00:00Z")],
  });

describe("histórico", () => {
  it("devolve os dias pedidos, do mais antigo a hoje, em AAAA-MM-DD", () => {
    const h = historicoDaSaude(prediosBom(), 10);
    expect(h).toHaveLength(10);
    expect(h[0]!.dia).toBe("2026-12-09");
    expect(h[9]!.dia).toBe("2026-12-18");
  });

  it("o dia é o de Lisboa (no verão, 23:30 UTC já é o dia seguinte)", () => {
    const h = historicoDaSaude(dados({ agora: new Date("2026-07-01T23:30:00Z") }), 1);
    expect(h[0]!.dia).toBe("2026-07-02");
  });

  it("cada dia só conta com o que já existia: antes da tarefa, a saúde era menor", () => {
    const d = prediosBom();
    const antesDaTarefa = saudeNoDia(d, new Date("2026-11-30T12:00:00Z"));
    const depois = saudeNoDia(d, new Date("2026-12-01T12:00:00Z"));
    expect(antesDaTarefa).toBeLessThan(depois); // a 30/11 a semestral de 15/5 já tinha passado do prazo
    expect(depois).toBe(100);
  });

  it("um pedido de avaria só conta nos dias em que esteve aberto", () => {
    const d = { ...prediosBom(), pedidos: [pedido({ id: "p", ativo_id: "a1", estado: "recusado", created_at: "2026-12-05T10:00:00Z", updated_at: "2026-12-12T10:00:00Z" })] };
    expect(saudeNoDia(d, new Date("2026-12-04T12:00:00Z"))).toBe(100);
    expect(saudeNoDia(d, new Date("2026-12-10T12:00:00Z"))).toBeLessThan(100);
    expect(saudeNoDia(d, new Date("2026-12-13T12:00:00Z"))).toBe(100);
  });

  it("estrelas pela média e pelos limiares", () => {
    expect(estrelasDaMedia([95, 90])).toBe(5);
    expect(estrelasDaMedia([80])).toBe(4);
    expect(estrelasDaMedia([60])).toBe(3);
    expect(estrelasDaMedia([45])).toBe(2);
    expect(estrelasDaMedia([10])).toBe(1);
    expect(estrelasDaMedia([])).toBe(1);
  });

  it("estrelas do edifício pelos últimos 30 dias (descem devagar)", () => {
    const s = calcularSaude(prediosBom());
    // de 19/11 a 30/11 atrasada (0,6 × 0 + 40 = 40) e de 1/12 a 18/12 a 100: média 76
    expect(s.estrelas).toBe(4);
    expect(s.historico).toHaveLength(30);
    expect(calcularSaude(prediosBom(new Date("2027-01-15T12:00:00Z"))).estrelas).toBe(5);
  });

  it("sequência de semanas a 90, a acabar na atual", () => {
    const serie = (valores: number[]) => valores.map((valor, i) => ({ dia: `2026-11-${String(30 - valores.length + 1 + i).padStart(2, "0")}`, valor }));
    // 30/11 é segunda: os dias 9 a 29 de novembro são três semanas inteiras e o 30 abre a quarta
    expect(sequenciaDeSemanas(serie([...Array(21).fill(95), 92]))).toBe(4);
    expect(sequenciaDeSemanas(serie([...Array(7).fill(50), ...Array(14).fill(95), 92]))).toBe(3);
    expect(sequenciaDeSemanas(serie([...Array(21).fill(95), 80]))).toBe(0);
    expect(sequenciaDeSemanas([])).toBe(0);
  });

  it("calcularSaude conta a sequência com o histórico", () => {
    expect(calcularSaude(prediosBom(new Date("2027-01-15T12:00:00Z"))).sequenciaSemanas).toBe(7); // da semana de 30/11 (média 91) à de 11/1
  });
});

/* ------------------------------------------------------------------ conquistas ------------------------------------------------------------------ */

const conq = (s: SaudeEdificio, id: string) => s.conquistas.find((c) => c.id === id)!;

describe("conquistas", () => {
  it("tem as sete conquistas, com nome e descrição", () => {
    const s = calcularSaude(dados({ ativos: [ativo({ id: "a" })] }));
    expect(s.conquistas.map((c) => c.id)).toEqual(["edificio_completo", "olho_atento", "tudo_em_dia", "sem_avarias_criticas", "resposta_rapida", "casa_arrumada", "primeira_semana_90"]);
    for (const c of s.conquistas) {
      expect(c.nome.length).toBeGreaterThan(3);
      expect(c.descricao.length).toBeGreaterThan(10);
      expect(c.progresso).toBeGreaterThanOrEqual(0);
      expect(c.progresso).toBeLessThanOrEqual(1);
    }
  });

  it("Edifício completo: ganha com todos no 3D, progresso parcial sem", () => {
    expect(conq(calcularSaude(dados({ ativos: [ativo({ id: "a" }), ativo({ id: "b" })] })), "edificio_completo").ganha).toBe(true);
    const c = conq(calcularSaude(dados({ ativos: [ativo({ id: "a" }), ativo({ id: "b", pos_x: null })] })), "edificio_completo");
    expect(c.ganha).toBe(false);
    expect(c.progresso).toBe(0.5);
  });

  it("Olho atento: só uma avaria reportada pelo cliente no mapa", () => {
    const base = { ativos: [ativo({ id: "a" })] };
    expect(conq(calcularSaude(dados({ ...base, pedidos: [pedido({ id: "p", ativo_id: "a" })] })), "olho_atento").ganha).toBe(true);
    expect(conq(calcularSaude(dados({ ...base, pedidos: [pedido({ id: "p", ativo_id: "a", pre_visualizacao: true })] })), "olho_atento").ganha).toBe(false);
    expect(conq(calcularSaude(dados({ ...base, pedidos: [pedido({ id: "p", ativo_id: "a", origem: "interno" })] })), "olho_atento").ganha).toBe(false);
    expect(conq(calcularSaude(dados({ ...base, pedidos: [pedido({ id: "p", ativo_id: "a", tipo: "rotina_nova" })] })), "olho_atento").ganha).toBe(false);
  });

  it("Tudo em dia: 7 dias seguidos com todas as barras verdes", () => {
    const limpezas = Array.from({ length: 12 }, (_, i) => feita(`t${i}`, "sala", `2026-12-${String(7 + i).padStart(2, "0")}T10:00:00Z`, { servico: "limpeza" }));
    const d = dados({
      ativos: [ativo({ id: "sala", tipo: "espaco", uso: "Copa", area_m2: 10 })],
      rotinas: [rotina({ id: "r", ativo_id: "sala", servico: "limpeza", frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5, 6, 7], data_inicio: "2026-12-07" })],
      tarefas: limpezas,
    });
    expect(conq(calcularSaude(d), "tudo_em_dia").ganha).toBe(true);
    const poucas = { ...d, tarefas: limpezas.slice(-3), rotinas: [{ ...d.rotinas[0]!, data_inicio: "2026-12-15" }] };
    const c = conq(calcularSaude(poucas), "tudo_em_dia");
    expect(c.ganha).toBe(false);
    expect(c.progresso).toBeGreaterThan(0);
  });

  it("30 dias sem avarias críticas: ganha com histórico limpo, perde com uma crítica aberta", () => {
    const base = umComRotina("semestral", "2026-10-01T10:00:00Z", AGORA, { criticidade: "alta" });
    expect(conq(calcularSaude(base), "sem_avarias_criticas").ganha).toBe(true);
    const curto = dados({
      ativos: [ativo({ id: "a1", criticidade: "alta" })],
      rotinas: [rotina({ id: "r", ativo_id: "a1", data_inicio: "2026-12-01" })],
      pedidos: [pedido({ id: "p", ativo_id: "a1", created_at: "2026-12-10T10:00:00Z" })],
    });
    const c = conq(calcularSaude(curto), "sem_avarias_criticas");
    expect(c.ganha).toBe(false);
    expect(c.progresso).toBe(0);
    // uma avaria de baixa criticidade não conta
    const baixa = { ...curto, ativos: [ativo({ id: "a1", criticidade: "baixa" })], rotinas: [rotina({ id: "r", ativo_id: "a1", data_inicio: "2026-10-01" })] };
    expect(conq(calcularSaude(baixa), "sem_avarias_criticas").ganha).toBe(true);
  });

  it("Resposta rápida: proposta respondida até 48 horas depois do pedido", () => {
    const comResposta = (horas: number, pre = false) =>
      calcularSaude(dados({ pedidos: [pedido({ id: "p", tipo: "servico_pontual", estado: "aceite", created_at: antes(5 * DIA), respondido_em: antes(5 * DIA - horas * HORA), resposta_pre_visualizacao: pre })] }));
    expect(conq(comResposta(30), "resposta_rapida").ganha).toBe(true);
    expect(conq(comResposta(72), "resposta_rapida").ganha).toBe(false);
    expect(conq(comResposta(30, true), "resposta_rapida").ganha).toBe(false);
  });

  it("Casa arrumada: inventário a 100 %", () => {
    expect(conq(calcularSaude(dados({ ativos: [ativo({ id: "a" })] })), "casa_arrumada").ganha).toBe(true);
    const c = conq(calcularSaude(dados({ ativos: [ativo({ id: "a", marca: null })] })), "casa_arrumada");
    expect(c.ganha).toBe(false);
    expect(c.progresso).toBe(0.5);
    expect(conq(calcularSaude(dados()), "casa_arrumada").ganha).toBe(false);
  });

  it("Primeira semana a 90: uma semana inteira com média ≥ 90", () => {
    expect(conq(calcularSaude(prediosBom(new Date("2027-01-15T12:00:00Z"))), "primeira_semana_90").ganha).toBe(true);
    expect(conq(calcularSaude(dados({ ativos: [ativo({ id: "a" })] })), "primeira_semana_90").ganha).toBe(false); // sem rotina: 70
  });
});

/* ------------------------------------------------------------------ sugestões ------------------------------------------------------------------ */

describe("sugestões", () => {
  it("ativo sem rotina: os pontos batem com a saúde recalculada com a rotina", () => {
    const d = dados({ ativos: [ativo({ id: "avac", nome: "AVAC da receção" }), ativo({ id: "q2" })], rotinas: [rotina({ id: "r", ativo_id: "q2", frequencia: "semestral" })], tarefas: [feita("t", "q2", antes(DIA))] });
    const s = calcularSaude(d);
    const sug = s.sugestoes.find((x) => x.id === "rotina:avac")!;
    const comRotina = calcularSaude({ ...d, rotinas: [...d.rotinas, rotina({ id: "nova", ativo_id: "avac", frequencia: "semestral", data_inicio: "2026-12-18" })] });
    expect(sug.pontos).toBe(comRotina.valor - s.valor);
    expect(sug.pontos).toBeGreaterThan(0);
    expect(sug.texto).toBe("«AVAC da receção» não tem rotina. Com manutenção semestral, a saúde sobe.");
    expect(sug.tipo).toBe("rotina");
    expect(sug.ativoId).toBe("avac");
  });

  it("ativos sem lugar no 3D, juntos numa sugestão com os pontos da simulação", () => {
    const d = dados({ ativos: [ativo({ id: "a", pos_x: null }), ativo({ id: "b", pos_x: null }), ativo({ id: "c", pos_x: null }), ativo({ id: "d" })] });
    const s = calcularSaude(d);
    const sug = s.sugestoes.find((x) => x.tipo === "lugar")!;
    const todos = calcularSaude({ ...d, ativos: d.ativos.map((a) => ({ ...a, pos_x: 1 })) });
    expect(sug.pontos).toBe(todos.valor - s.valor);
    expect(sug.texto).toBe("3 equipamentos ainda não têm lugar no 3D.");
    expect(sug.ativoId).toBeNull();
  });

  it("dados por preencher: diz o que falta quando é um só", () => {
    const d = dados({ ativos: [ativo({ id: "a", nome: "Caldeira", marca: null, modelo: null }), ativo({ id: "b" })] });
    const s = calcularSaude(d);
    const sug = s.sugestoes.find((x) => x.tipo === "dados")!;
    const cheio = calcularSaude({ ...d, ativos: [ativo({ id: "a" }), ativo({ id: "b" })] });
    expect(sug.pontos).toBe(cheio.valor - s.valor);
    expect(sug.texto).toBe("«Caldeira» tem dados por preencher (falta marca, modelo). Completar sobe a saúde.");
  });

  it("problema antigo: o que sobe quando ficar resolvido", () => {
    const base = umComRotina("semestral", antes(DIA), AGORA, { criticidade: "alta", nome: "Quadro elétrico" });
    const d = { ...base, pedidos: [pedido({ id: "p", ativo_id: "a1", created_at: antes(10 * DIA) })] };
    const s = calcularSaude(d);
    const sug = s.sugestoes.find((x) => x.tipo === "problema")!;
    expect(sug.pontos).toBe(calcularSaude(base).valor - s.valor);
    expect(sug.texto).toBe("Quando o problema de «Quadro elétrico» ficar resolvido, a saúde sobe.");
  });

  it("ativo atrasado: o que sobe quando a rotina for feita", () => {
    const d = umComRotina("mensal", "2026-09-01T10:00:00Z");
    const sug = calcularSaude(d).sugestoes.find((x) => x.id === "atrasado:a1")!;
    const feitaAgora = calcularSaude({ ...d, tarefas: [...d.tarefas, feita("t2", "a1", AGORA.toISOString())] });
    expect(sug.pontos).toBe(feitaAgora.valor - calcularSaude(d).valor);
  });

  it("no máximo 5, ordenadas pelos pontos, sem preços", () => {
    const ativos = Array.from({ length: 8 }, (_, i) => ativo({ id: `a${i}`, criticidade: i % 2 ? "alta" : "baixa", pos_x: i < 2 ? null : 1 }));
    const s = calcularSaude(dados({ ativos }));
    expect(s.sugestoes.length).toBe(5);
    for (let i = 1; i < s.sugestoes.length; i++) expect(s.sugestoes[i - 1]!.pontos).toBeGreaterThanOrEqual(s.sugestoes[i]!.pontos);
    for (const x of s.sugestoes) expect(x.texto).not.toMatch(/€|euro|\d+ pontos?|\(\+\d+\)/i); // sem preços e sem os pontos no texto
  });

  it("nada a sugerir quando está tudo perfeito", () => {
    expect(calcularSaude(umComRotina("semestral", antes(HORA))).sugestoes).toEqual([]);
  });
});

/* ------------------------------------------------------------------ liga e subempresas ------------------------------------------------------------------ */

describe("liga dos edifícios", () => {
  const saude = (valor: number, problemas = 0, historico?: { dia: string; valor: number }[]): SaudeEdificio => ({
    ...calcularSaude(dados()),
    valor,
    contagens: { ativos: 1, verdes: 0, amarelos: 0, vermelhos: 0, semRotina: 0, problemasAbertos: problemas },
    historico,
  });

  it("os piores em cima; em empate, mais problemas primeiro", () => {
    const l = ordenarLiga([
      { id: "a", nome: "Sede", cliente: "X", saude: saude(90) },
      { id: "b", nome: "Armazém", cliente: "X", saude: saude(40, 1) },
      { id: "c", nome: "Loja", cliente: "Y", saude: saude(40, 3) },
    ]);
    expect(l.map((x) => x.id)).toEqual(["c", "b", "a"]);
    expect(l.map((x) => x.posicao)).toEqual([1, 2, 3]);
  });

  it("tendência a 7 dias quando há histórico desse dia", () => {
    const hist = [{ dia: "2026-12-11", valor: 70 }, { dia: "2026-12-18", valor: 82 }];
    const l = ordenarLiga([{ id: "a", nome: "Sede", cliente: "X", saude: saude(82, 0, hist) }, { id: "b", nome: "Loja", cliente: "X", saude: saude(50) }]);
    expect(l.find((x) => x.id === "a")!.tendencia7d).toBe(12);
    expect(l.find((x) => x.id === "b")!.tendencia7d).toBeNull();
    expect(tendencia7Dias([{ dia: "2026-12-18", valor: 50 }], 50)).toBeNull();
  });
});

describe("pontuação por subempresa (nunca por técnico)", () => {
  const t = (id: string, emp: string | null, inicio: string, estado: "concluida" | "atribuida" | "cancelada", fim: string | null = null) => ({
    id, empresa_responsavel_id: emp, estado, inicio_previsto: inicio, checkout_em: fim,
  });

  it("percentagem a horas: concluída no próprio dia conta, atrasada e por fazer não, canceladas e futuras ficam de fora", () => {
    const r = pontuacaoPorEmpresa(
      [
        t("1", "bm24", "2026-12-10T09:00:00Z", "concluida", "2026-12-10T18:00:00Z"),
        t("2", "bm24", "2026-12-11T09:00:00Z", "concluida", "2026-12-12T09:00:00Z"),
        t("3", "bm24", "2026-12-12T09:00:00Z", "atribuida"),
        t("4", "bm24", "2026-12-13T09:00:00Z", "cancelada"),
        t("5", "bm24", "2026-12-20T09:00:00Z", "atribuida"),
        t("6", "bmclean", "2026-12-10T09:00:00Z", "concluida", "2026-12-10T10:00:00Z"),
        t("7", null, "2026-12-10T09:00:00Z", "concluida", "2026-12-10T10:00:00Z"),
      ],
      AGORA,
    );
    expect(r).toEqual([
      { empresaId: "bmclean", devidas: 1, aHoras: 1, percentagemAHoras: 100, avaliacaoMedia: null, avaliacoes: 0 },
      { empresaId: "bm24", devidas: 3, aHoras: 1, percentagemAHoras: 33, avaliacaoMedia: null, avaliacoes: 0 },
    ]);
  });

  it("avaliação média das tarefas concluídas; estrelas inválidas e repetidas não contam", () => {
    const r = pontuacaoPorEmpresa(
      [t("1", "bm24", "2026-12-10T09:00:00Z", "concluida", "2026-12-10T18:00:00Z"), t("2", "bm24", "2026-12-11T09:00:00Z", "concluida", "2026-12-11T10:00:00Z"), t("3", "bm24", "2026-12-12T09:00:00Z", "atribuida")],
      AGORA,
      [{ tarefa_id: "1", estrelas: 5 }, { tarefa_id: "2", estrelas: 4 }, { tarefa_id: "2", estrelas: 1 }, { tarefa_id: "3", estrelas: 1 }, { tarefa_id: "1", estrelas: 9 }],
    );
    expect(r[0]!.avaliacaoMedia).toBe(4.5);
    expect(r[0]!.avaliacoes).toBe(2);
    expect(Object.keys(r[0]!)).not.toContain("tecnico");
  });
});
