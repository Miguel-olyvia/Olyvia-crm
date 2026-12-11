// 11/12: a análise da gestora de obra ao plano da obra 1048 (Tiago Bandarra) e os rendimentos das equipas.
import { afterEach, describe, expect, it } from "vitest";
import type { Plano, Tarefa } from "./motor";
import type { Micro } from "./microtarefas";
import { acoes, seed, type Estado } from "./motor";
import {
  A_CONFIRMAR, ORIGEM_GESTORA, RENDIMENTOS, WC_1048, aplicarRendimentosNaLista, definirRendimentos, defRendimento, desviosDoPlano, horasPelo,
  rendimentoPara, rendimentosAprendidos, type MedidasDivisao,
} from "./rendimentos";
import { corrigirLista, definirAnaliseGestora, divisaoParaRendimento, faseDaGestora, medidasDoServico, tarefaDaCasaDeBanho } from "./analiseGestora";
import type { Negocio } from "./motor";
import { catalogo0 } from "./v2/catalogoModelo";
import { ligarCatalogo } from "./produtosVisita";
import { planoDoOrcamento } from "./preparacaoObra";
import { emFalta, AREA, ESCOLHAS, EXTERIOR, INTERIOR, type Grupo } from "./campos";

afterEach(() => { definirRendimentos(null); definirAnaliseGestora(false); });

const WC = "MO Modelo Remodelação Completa - Casa de Banho Comum · ";
const L = (...xs: [string, number?][]): Micro[] => xs.map(([n, h], id) => ({ id, n, ...(h != null ? { h } : {}) }));
const tarefa = (nome: string, micro: Micro[], extra: Partial<Tarefa> = {}): Tarefa => ({ nome, svcs: ["x"], dia: 0, dur: 1, sk: "", h: 1, tec: null, fase: 1, micro, ...extra });
const horas = (M: Micro[]) => Object.fromEntries(M.map((m) => [m.n, m.h]));

/** As tarefas da casa de banho do plano gerado a 25/11 para a 1048 (as microtarefas e as horas de então). */
function plano1048(): Plano {
  const tasks: Tarefa[] = [
    tarefa(`${WC}demolição e remoção`, L(["Delimitação da Zona de Intervenção", 1], ["Proteção do Pavimento Existente", 1], ["Proteção de Paredes, Rodapés e Portas", 1],
      ["Isolamento Contra Poeiras e Ruído", 0.5], ["Proteção de Instalações e Equipamentos Existentes", 1], ["Remoção de revestimentos e pavimentos", 1],
      ["Demolição de paredes (parcial ou total)", 4], ["Demolição de pisos (betonilha e revestimentos)", 4], ["Recolha, triagem e limpeza final", 2],
      ["Recolha e triagem inicial dos resíduos", 0.75], ["Transporte interno e armazenamento temporário", 1], ["Remoção para destino final", 2])),
    tarefa(`${WC}canalização`, L(["Levantamento e marcação", 1.5], ["Remoção das instalações existentes", 1.5], ["Execução de rasgos e aberturas", 2.5],
      ["Instalação das novas tubagens", 2.5], ["Ensaios e verificação", 1], ["Fecho dos rasgos e limpeza final", 4])),
    tarefa(`${WC}eletricidade`, L(["Marcar caixas e tomadas"], ["Passar os tubos e os cabos"], ["Ligar as tomadas e os pontos de luz"], ["Testar o circuito e o diferencial"])),
    tarefa("Mão de Obra - Instalação de teto Falso em Pladur C/ focos Led", L(["Levantamento e planeamento da instalação", 1], ["Execução de rasgos e passagens", 2.5],
      ["Lançamento e ligação dos condutores", 2], ["Montagem dos equipamentos e aparelhagem", 4], ["Ensaios, medições e verificações", 1], ["Fecho de roços e limpeza", 1])),
    tarefa(`${WC}revestimento e pavimento`, L(["Preparação das superfícies", 1], ["Seleção e preparação dos materiais", 0.5], ["Colocação de revestimentos em paredes", 6],
      ["Colocação de revestimentos em pavimentos", 6], ["Betumação (rejuntamento)", 6], ["Acabamentos e inspeção", 1])),
    tarefa("Mão de Obra - Pintura de Teto", L(["Preparação e proteção", 1.4], ["Duas demãos", 3.6], ["Limpeza", 0.6])),
    tarefa("Mão de Obra - Pintura e Estuque Paredes m2", L(["Preparação das superfícies", 1], ["Instalação de tetos falsos (gesso cartonado ou PVC)", 1],
      ["Pintura de tetos e paredes superiores", 12], ["Montagem de sancas (gesso, poliuretano, EPS ou madeira)", 2], ["Instalação de rodapés e acabamentos base", 4], ["Acabamentos e inspeção final", 1])),
    tarefa(`${WC}regularização e rebocos`, L(["Preparação das superfícies", 2], ["Regularização das paredes", 1], ["Regularização dos pavimentos", 1],
      ["Impermeabilização das paredes e pavimentos", 1], ["Acabamentos e limpeza", 2])),
    tarefa("Instalação de Base de Duche", L(["Nivelamento e assentamento", 1.2], ["Ligação ao esgoto e vedação", 0.8])),
    tarefa("Instalação de Coluna de Duche", L(["Marcar os pontos de água às alturas do desenho"], ["Abrir os roços"], ["Passar o tubo multicamada e prensar as uniões"],
      ["Fotografar os tubos à vista antes de fechar"], ["Fechar os roços"])),
    tarefa(`${WC}montagem de louças e móveis`, L(["Preparação e verificação", 0.5], ["Montagem da sanita", 1], ["Montagem do lavatório", 0.75],
      ["Montagem da base de duche ou banheira", 1.5], ["Verificação e limpeza final", 0.5])),
    tarefa("Instalação de torneira de lavatório", L(["Montar a estrutura e a sanita suspensa"], ["Assentar a base de duche e ligar o ralo"], ["Montar as torneiras e o chuveiro"], ["Selar com silicone"])),
  ];
  return { tasks, estado: "por aprovar", dia: 0 };
}
const corrigida = (p: Plano, i: number) => corrigirLista(p.tasks[i], p.tasks[i].micro!.map((m) => ({ ...m })), p);

describe("as correções da gestora (obra 1048)", () => {
  it("demolição: delimitação e proteções a meia hora; revestimentos 3 h, paredes 8 h, transporte 3 h", () => {
    const p = plano1048(), { L: M, ditas } = corrigida(p, 0);
    expect(horas(M)).toMatchObject({ "Delimitação da Zona de Intervenção": 0.5, "Proteção do Pavimento Existente": 0.5, "Proteção de Paredes, Rodapés e Portas": 0.5,
      "Proteção de Instalações e Equipamentos Existentes": 0.5, "Remoção de revestimentos e pavimentos": 3, "Demolição de paredes (parcial ou total)": 8,
      "Transporte interno e armazenamento temporário": 3, "Isolamento Contra Poeiras e Ruído": 0.5, "Demolição de pisos (betonilha e revestimentos)": 4 });
    expect(M.find((m) => m.n.startsWith("Demolição de paredes"))!.hBase).toBe(4);
    expect(ditas).toHaveLength(1);
  });
  it("canalização: levantamento em meia hora e o registo fotográfico (e os pontos da coluna) antes de fechar os rasgos", () => {
    const p = plano1048(), { L: M } = corrigida(p, 1);
    expect(horas(M)["Levantamento e marcação"]).toBe(0.5);
    const nomes = M.map((m) => m.n);
    const k = nomes.indexOf("Fecho dos rasgos e limpeza final");
    expect(nomes.indexOf("Fotografar os tubos à vista antes de fechar os roços")).toBe(k - 1);
    expect(nomes.indexOf("Marcar os pontos de água da coluna de duche às alturas do desenho")).toBe(k - 2);
    expect(nomes).not.toContain("Montar a estrutura da sanita suspensa"); // a 1048 tem sanita compacta
    expect(new Set(M.map((m) => m.id)).size).toBe(M.length);
  });
  it("eletricidade: as horas que faltavam", () => {
    expect(horas(corrigida(plano1048(), 2).L)).toEqual({ "Marcar caixas e tomadas": 0.5, "Passar os tubos e os cabos": 2, "Ligar as tomadas e os pontos de luz": 1, "Testar o circuito e o diferencial": 0.5 });
  });
  it("teto falso: a lista do teto falso em vez da da eletricidade", () => {
    const { L: M } = corrigida(plano1048(), 3);
    expect(M.map((m) => [m.n, m.h])).toEqual([["Levantamento e planeamento da instalação", 1], ["Corte e fixação da estrutura", 2.5], ["Lançamento e ligação dos condutores", 0.5],
      ["Montagem das placas", 1], ["Regularização das juntas e barramento total", 2], ["Lixar o excesso, rever as juntas e finalizar (preparar para pintar)", 2]]);
  });
  it("revestimento, pintura do teto, rebocos e montagem como a gestora deixou", () => {
    const p = plano1048();
    expect(horas(corrigida(p, 4).L)).toMatchObject({ "Seleção e preparação dos materiais": 1.5, "Colocação de revestimentos em paredes": 10, "Colocação de revestimentos em pavimentos": 4, "Betumação (rejuntamento)": 6 });
    expect(horas(corrigida(p, 5).L)).toEqual({ "Preparação e proteção": 1, "Duas demãos": 3, "Limpeza": 0.5 });
    expect(Object.keys(horas(corrigida(p, 7).L))).toEqual(["Preparação das superfícies", "Regularização das paredes", "Acabamentos e limpeza"]);
    expect(horas(corrigida(p, 7).L)).toMatchObject({ "Preparação das superfícies": 0.5, "Regularização das paredes": 3 });
    expect(corrigida(p, 10).L.map((m) => m.n)).not.toContain("Montagem da base de duche ou banheira");
    expect(corrigida(p, 11).L.map((m) => m.n)).toEqual(["Montar as torneiras e o chuveiro", "Selar com silicone"]);
    expect(corrigida(p, 9).L.map((m) => m.n)).toEqual(["Montar a coluna de duche nos pontos de água já feitos"]);
  });
  it("pintura e estuque: sai o que é de outras tarefas; as horas só mudam numa obra só de casa de banho", () => {
    const p = plano1048();
    const a = corrigida(p, 6).L;
    expect(a.map((m) => m.n)).toEqual(["Preparação das superfícies", "Pintura de tetos e paredes superiores", "Acabamentos e inspeção final"]);
    // o plano só tem a casa de banho: as horas da gestora
    expect(tarefaDaCasaDeBanho(p.tasks[6], p)).toBe(true);
    expect(horas(a)["Pintura de tetos e paredes superiores"]).toBe(8);
    // com a cozinha no mesmo plano (como na 1048), a pintura é da casa toda: as horas ficam
    p.tasks.push(tarefa("MO Modelo Remodelação Completa - Cozinha · pintura", L(["Retoques", 1])));
    expect(tarefaDaCasaDeBanho(p.tasks[6], p)).toBe(false);
    expect(horas(corrigida(p, 6).L)["Pintura de tetos e paredes superiores"]).toBe(12);
    expect(corrigida(p, 6).L).toHaveLength(3);
  });
  it("a base de duche vai para a fase dos revestimentos; a montagem e a coluna não", () => {
    expect(faseDaGestora("Instalação de Base de Duche")).toBe(3);
    expect(faseDaGestora("Instalação de Banheira")).toBe(3);
    expect(faseDaGestora(`${WC}montagem de louças e móveis`)).toBeNull();
    expect(faseDaGestora("Instalação de Coluna de Duche")).toBeNull();
  });
  it("aplicar duas vezes não muda mais nada", () => {
    const p = plano1048();
    for (const i of p.tasks.keys()) p.tasks[i].micro = corrigida(p, i).L;
    for (const i of p.tasks.keys()) expect(corrigida(p, i).ditas).toEqual([]);
  });
});

const WC1048: MedidasDivisao = { nome: "Casa de banho", tipo: "casa de banho", chao: WC_1048.chao, paredes: WC_1048.paredes, revestimento: WC_1048.revestimento };

describe("os rendimentos", () => {
  it("os da gestora dão as horas dela na casa de banho da 1048", () => {
    const h = (t: Parameters<typeof defRendimento>[0], m: number) => horasPelo(defRendimento(t), defRendimento(t).gestora, m);
    expect(h("demolicaoRevestimento", WC_1048.paredes)).toBeCloseTo(8, 0);
    expect(h("demolicaoPavimento", WC_1048.chao)).toBeCloseTo(4, 0);
    expect(h("aplicacaoRevestimento", WC_1048.revestimento)).toBeCloseTo(10, 1);
    expect(h("tetoFalso", 5)).toBe(7.5);
    expect(h("tetoFalso", 20)).toBe(30);
    expect(RENDIMENTOS.every((x) => x.gestora > 0 && x.pergunta.endsWith("?"))).toBe(true);
  });
  it("o do técnico ganha ao da equipa, que ganha ao da empresa; sem nenhum, o da gestora a confirmar", () => {
    expect(rendimentoPara("aplicacaoRevestimento")).toMatchObject({ de: "gestora", confirmado: false, origem: ORIGEM_GESTORA });
    definirRendimentos([
      { tipo: "aplicacaoRevestimento", alvo: "empresa", valor: 1.8, origem: "supervisor", confirmado: true },
      { tipo: "aplicacaoRevestimento", alvo: "equipa:e1", valor: 2, origem: "supervisor", confirmado: true },
      { tipo: "aplicacaoRevestimento", alvo: "tec:t1", valor: 2.5, origem: "supervisor", confirmado: true },
    ]);
    expect(rendimentoPara("aplicacaoRevestimento", "t1", "e1")).toMatchObject({ valor: 2.5, de: "tec" });
    expect(rendimentoPara("aplicacaoRevestimento", "t2", "e1")).toMatchObject({ valor: 2, de: "equipa" });
    expect(rendimentoPara("aplicacaoRevestimento", "t2", null)).toMatchObject({ valor: 1.8, de: "empresa", confirmado: true });
  });
  it("na lista: o revestimento pelos m² da divisão e o rendimento de quem faz", () => {
    const M = L(["Seleção e preparação dos materiais", 1.5], ["Colocação de revestimentos em paredes", 10], ["Colocação de revestimentos em pavimentos", 4], ["Betumação (rejuntamento)", 6]);
    const ditas = aplicarRendimentosNaLista({ nome: `${WC}revestimento e pavimento` }, M, { ...WC1048, revestimento: 30 });
    expect(horas(M)["Colocação de revestimentos em paredes"]).toBe(20);
    expect(M[1].rend).toMatchObject({ tipo: "aplicacaoRevestimento", medida: 30, confirmado: false });
    expect(horas(M)["Betumação (rejuntamento)"]).toBe(6);
    expect(ditas[0]).toContain(A_CONFIRMAR);
  });
  it("avisa a tarefa que foge muito do rendimento conhecido", () => {
    const t = tarefa(`${WC}revestimento e pavimento`, L(["Colocação de revestimentos em paredes", 3], ["Colocação de revestimentos em pavimentos", 4]));
    const D = desviosDoPlano({ tasks: [t], estado: "por aprovar", dia: 0 }, [WC1048]);
    expect(D).toHaveLength(1);
    expect(D[0]).toMatchObject({ ti: 0, tipo: "aplicacaoRevestimento", h: 3, esperado: 10 });
  });
  it("aprende o rendimento real das obras acabadas (3 ou mais)", () => {
    const planta = JSON.stringify({ paredes: [{ c: 173, r: "E" }, { c: 197, r: "S" }, { c: 173, r: "W" }, { c: 197, r: "N" }], pecas: [] });
    const deal = (id: number) => ({ id, perdido: false, linha: "wc", f: { planta, diag_pe_direito_m: "2,5" },
      obra: { plano: { tasks: [{ ...tarefa(`${WC}revestimento e pavimento`, L(["Colocação de revestimentos em paredes", 10])), exec: { estado: "feita", horas: 20 } }] } } });
    const A = rendimentosAprendidos([deal(1), deal(2), deal(3)] as never);
    const emp = A.find((x) => x.tipo === "aplicacaoRevestimento" && x.alvo === "empresa");
    expect(emp).toBeTruthy();
    expect(emp!.razao).toBeLessThan(1);
  });
});

describe("a medida da linha do orçamento (11/12, negócio de teste 1593 no testarh)", () => {
  // a 1593: casa de banho importada sem planta, 3,41 m² de chão e 17,1 m² de paredes; a demolição vende-se em m² de chão e o revestimento
  // de parede em m² de parede. Antes, a linha dava a mesma medida a tudo (demolir o azulejo por 3,41 m²; o pavimento por 17,1 m²).
  const S = { svc: { dem: { n: "Demolição de pavimento", un: "m²" }, rev: { n: "Revestimento de parede", un: "m2" }, tet: { n: "Teto falso em pladur", un: "m²" } } } as unknown as Estado;
  const d = { orc: { linhas: [{ t: "svc", sid: "dem", q: 3.41 }, { t: "svc", sid: "rev", q: 17.1 }, { t: "svc", sid: "tet", q: 20 }] } } as unknown as Negocio;
  const dem = tarefa(`${WC}demolição`, [], { svcs: ["dem"] }), rev = tarefa(`${WC}revestimento de parede`, [], { svcs: ["rev"] }), tet = tarefa("Teto falso", [], { svcs: ["tet"] });
  const p = { tasks: [dem, rev, tet] } as unknown as Plano;
  it("cada serviço só dá a medida que mede", () => {
    expect([...medidasDoServico("Revestimento de parede")].sort()).toEqual(["paredes", "revestimento"]);
    expect([...medidasDoServico("Demolição de pavimento")]).toEqual(["chao"]);
    expect([...medidasDoServico("Mão de Obra - Pintura de Teto")]).toEqual(["teto"]);
    const a = divisaoParaRendimento(d, S, dem, p, [])!, b = divisaoParaRendimento(d, S, rev, p, [])!;
    expect([a.chao, a.paredes, a.revestimento]).toEqual([3.41, null, null]);
    expect([b.chao, b.paredes, b.revestimento]).toEqual([null, 17.1, 17.1]);
    expect(divisaoParaRendimento(d, S, tet, p, [])!.teto).toBe(20);
  });
  it("com a planta, a planta manda nas paredes e no chão; a linha só no teto", () => {
    const M: MedidasDivisao[] = [{ nome: "Casa de banho", tipo: "casa de banho", chao: 3.41, paredes: 17.1, revestimento: 15 }];
    const a = divisaoParaRendimento(d, S, dem, p, M)!;
    expect([a.chao, a.paredes, a.revestimento]).toEqual([3.41, 17.1, 15]);
    expect(divisaoParaRendimento(d, S, tet, p, M)!.teto).toBe(20);
  });
  it("numa obra só de casa de banho, «Demolição e entulho» (sem divisão no nome) recebe as correções da gestora", () => {
    const t = tarefa("Demolição e entulho", L(["Remoção de revestimentos e pavimentos", 1], ["Transporte interno e armazenamento temporário", 1]));
    const pp = { tasks: [t, tarefa("Canalização", []), tarefa("Revestimento de parede", [])] } as unknown as Plano;
    expect(tarefaDaCasaDeBanho(t, pp)).toBe(false);
    expect(tarefaDaCasaDeBanho(t, pp, true)).toBe(true);
    expect(horas(corrigirLista(t, t.micro!.map((m) => ({ ...m })), pp).L)).toEqual(horas(t.micro!));
    expect(horas(corrigirLista(t, t.micro!.map((m) => ({ ...m })), pp, true).L)).toEqual({ "Remoção de revestimentos e pavimentos": 3, "Transporte interno e armazenamento temporário": 3 });
  });
  it("o pavimento na tarefa do revestimento de parede, sem a medida do chão, fica com as horas que tinha", () => {
    const lista = L(["Colocação de revestimentos em paredes", 6], ["Colocação de revestimentos em pavimentos", 4]);
    aplicarRendimentosNaLista(rev, lista, divisaoParaRendimento(d, S, rev, p, [])!);
    expect(horas(lista)).toEqual({ "Colocação de revestimentos em paredes": 11.5, "Colocação de revestimentos em pavimentos": 4 });
  });
});

describe("o plano gerado", () => {
  it("nasce com as correções da gestora e diz de onde vieram", () => {
    definirAnaliseGestora(true);
    const S: Estado = seed(); S.role = "direcao";
    const A = acoes(S, () => undefined, (fn) => fn());
    const K = catalogo0(); ligarCatalogo(() => K);
    const d = S.deals.find((x) => x.id === 1035)!;
    const gs: Grupo[] = [EXTERIOR, INTERIOR, AREA, ESCOLHAS];
    for (let i = 0; i < 5; i++) for (const c of emFalta(gs, d.f)) d.f[c.k] = c.op ? c.op[0] : c.t === "sim_nao" ? "Não" : "1";
    A.manter(d.id, "loucas", "sim"); A.manter(d.id, "pav", "sim");
    A.fecharVisita(d.id);
    const p = planoDoOrcamento(d, S);
    expect(p.tasks.length).toBeGreaterThan(0);
    const mudadas = p.tasks.filter((t) => t.licoes?.some((x) => x.includes(ORIGEM_GESTORA) || x.startsWith("Rendimento")));
    expect(mudadas.map((t) => t.nome)).toContain("Demolição e entulho");
    // desligada (o protótipo sem empresa), o plano de sempre
    definirAnaliseGestora(false);
    expect(planoDoOrcamento(d, S).tasks.some((t) => t.licoes?.some((x) => x.includes(ORIGEM_GESTORA)))).toBe(false);
    for (const t of mudadas) {
      expect(t.microFixa).toBe(true);
      expect(t.microMao).toBeUndefined();
      const soma = t.micro!.reduce((a, m) => a + (m.h ?? 0), 0);
      if (soma > 0) expect(t.h).toBeGreaterThanOrEqual(Math.round(soma * 100) / 100 - 0.01);
    }
  });
});
