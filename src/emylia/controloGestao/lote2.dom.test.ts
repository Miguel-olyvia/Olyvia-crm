/**
 * Lote 2 (desempenho, 09/12) · o servidor deixa de mandar as tarefas do plano em sC[].emylia.tarefas (vinham repetidas no gantt).
 * O montarDados reconstrói-as a partir do gantt da mesma obra: o painel tem de ficar IGUAL, com sC completo (leitura antiga) e sem tarefas.
 * As duas leituras saem aqui do mesmo estado_emylia.plano.tasks, com as projeções do cg_ler_base (sC: jsonb_build_object com nulls;
 * gantt: json_strip_nulls, ex/env abreviados, tecNome).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { montarD, tarefasDoGantt, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

type T = Record<string, any>;
const PESSOAS: Record<string, string> = { p1: "Lucas Andrade", p2: "Rita Sousa" };
const nn = (v: unknown) => (v === undefined ? null : v);
const obj = (v: unknown): v is T => !!v && typeof v === "object" && !Array.isArray(v);
const semNulls = (v: any): any => (Array.isArray(v) ? v.map(semNulls) : obj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, semNulls(x)])) : v);

/** sC[].emylia.tarefas (cg_ler_base, ret = pode ver retribuições) */
const projSC = (ts: T[], ret: boolean) => (ts.length ? ts.map((t) => {
  const ex = obj(t.exec) ? t.exec : null, env = ex && Array.isArray(ex.envios) ? ex.envios : [];
  return { nome: nn(t.nome), oficio: nn(t.sk), perfil: nn(t.perfilId), fase: nn(t.fase), h_prev: nn(t.h), dia: nn(t.dia), dur: nn(t.dur),
    tecnico: (t.tec && PESSOAS[t.tec]) ?? nn(t.tec), exec_estado: ex ? nn(ex.estado) : null, h_real: ex ? nn(ex.horas) : null, ch: ret && ex ? nn(ex.ch) : null,
    envios: env.length ? env.map((v: T) => ({ k: nn(v.k), horas: nn(v.horas), ch: ret ? nn(v.ch) : null, quem: nn(v.quem), dia: nn(v.dia) })) : null };
}) : null);
/** gantt[].plano.tasks (json_strip_nulls) */
const projGantt = (ts: T[], ret: boolean) => (ts.length ? ts.map((t) => {
  const ex = obj(t.exec) ? t.exec : null, env = ex && Array.isArray(ex.envios) ? ex.envios : [];
  return semNulls({ nome: t.nome, fase: t.fase, dia: t.dia, dur: t.dur, h: t.h, hNossa: t.hNossa, ordem: t.ordem, sk: t.sk, tec: t.tec, tecNome: t.tec && PESSOAS[t.tec], svcs: t.svcs, adenda: t.adenda,
    ex: ex ? { e: ex.estado, h: ex.horas, ch: ret ? ex.ch : null, pausa: ex.pausa != null ? true : null, env: env.length ? env.map((v: T) => ({ k: v.k, dia: v.dia, h: v.horas, ch: ret ? v.ch : null, quem: v.quem })) : null } : null });
}) : null);

/** estado_emylia.plano.tasks de duas obras (uma com execução e registos de horas, outra sem tarefas) */
const TASKS: Record<string, T[]> = {
  ob1: [
    { nome: "Demolir azulejo", fase: 1, dia: 0, dur: 2, h: 16, sk: "Servente", perfilId: "servente", tec: "p1", svcs: ["demol"],
      exec: { estado: "validada", horas: 18, ch: 15, envios: [{ k: "feita", dia: 1, horas: 18, ch: 15, quem: "Lucas Andrade" }, { k: "validada", dia: 2, quem: "Gestor" }] } },
    { nome: "Canalização", fase: 2, dia: 2, dur: 2, h: 10, sk: "Canalizador", tec: "p2", exec: { estado: "feita", horas: 8, ch: null, envios: [] } },
    { nome: "Pontos elétricos", fase: 2, dia: 4, dur: 1, h: 6, sk: "Eletricista", tec: "pessoa-que-saiu", exec: { estado: "em curso", horas: 2, pausa: { desde: 1 } } },
    { nome: "Assentar azulejo", fase: 3, dia: 5, dur: 3, h: 24, sk: "Ladrilhador", tec: null, exec: null },
    { nome: "Pintura (adenda A1)", fase: 4, dia: 8, dur: 1, h: 6, sk: "Pintor", tec: "p2", adenda: "A1", exec: { estado: "validada", horas: 7, envios: [{ k: "feita", dia: 8, horas: 7, ch: 14, quem: "Rita Sousa" }] } },
    { nome: "Sem fase", dia: 9, dur: 1, h: 2 },
  ],
  ob2: [],
};

function base(ret: boolean, comTarefasEmSC: boolean): BaseCG {
  const obra = (id: string, codigo: string, neg: string, num: number) => ({
    id, codigo, estado: "em_curso", titulo: codigo, negocio_id: neg, negocio_numero: num, iniciada_em: "2026-11-30", fases: [],
    emylia: { plano_estado: "em curso", plano_inicio: "2026-11-30", plano_origem: "orcamento", alteracoes: null, imprevistos: null, real: null, realFases: null,
      ...(comTarefasEmSC ? { tarefas: projSC(TASKS[id], ret) } : {}) },
  });
  return {
    versao: 1, gerado_em: "2026-12-09T10:00:00Z", org: "o1",
    sA: {
      org: { id: "o1", nome: "Empresa X" },
      parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
      margem_linha: [], estrutura: [{ nome: "Renda", categoria: "x", mensal: 1000, ativo: true }],
      oficios: [{ id: "k1", nome: "Servente", fonte: "rh", n: 1, nomes: [], custo_hora: 12, ativo: true }, { id: "k2", nome: "Canalizador", fonte: "rh", n: 1, nomes: [], custo_hora: 16, ativo: true },
        { id: "k3", nome: "Eletricista", fonte: "rh", n: 0, nomes: [], custo_hora: 17, ativo: true }, { id: "k4", nome: "Ladrilhador", fonte: "rh", n: 0, nomes: [], custo_hora: 15, ativo: true }],
      cargos: [],
      pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: [], tecnica: true, custo_hora: ret ? 15 : null, custo_hora_origem: "retribuicao", estado: "ativo" },
        { id: "p2", nome: "Rita Sousa", cargo: "Oficial", oficios: [], tecnica: true, custo_hora: ret ? 14 : null, custo_hora_origem: "retribuicao", estado: "ativo" }],
      equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
    },
    sB: [
      { id: "n1", numero: 1, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: ["ob1"], estado: "ganho", criado: "2026-11-20", ganho_em: "2026-11-25",
        orcamentos: [{ id: "q1", versao: 1, estado: "aceite", adenda: false, aceite: "2026-11-25", preco_final: 3000, calc: { preco_linhas: 3000, custo_linhas: 1800, horas: 64, mao_obra: 900 } }] },
      { id: "n2", numero: 2, titulo: "Cozinha", cliente: "Ana Lima", cliente_colaborador: false, obra_ids: ["ob2"], estado: "ganho", criado: "2026-11-21", ganho_em: "2026-11-26",
        orcamentos: [{ id: "q2", versao: 1, estado: "aceite", adenda: false, aceite: "2026-11-26", preco_final: 5000, calc: { preco_linhas: 5000, custo_linhas: 3000, horas: 40, mao_obra: 600 } }] },
    ],
    sC: [obra("ob1", "OB-0001", "n1", 1), obra("ob2", "OB-0002", "n2", 2)],
    gantt: [
      { id: "ob1", codigo: "OB-0001", plano: { inicio: "2026-11-30", estado: "em curso", dia: 0, origem: "orcamento", tasks: projGantt(TASKS.ob1, ret) } },
      { id: "ob2", codigo: "OB-0002", plano: { inicio: "2026-12-01", estado: "aprovado", dia: 0, origem: "orcamento", tasks: projGantt(TASKS.ob2, ret) } },
    ],
    q3: { neg: [], users: [], comerciais_org: [] },
  } as unknown as BaseCG;
}

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
// sem a contagem animada dos números (o texto final fica logo escrito; senão o HTML dependia do tempo)
const mmOriginal = window.matchMedia;
let parar: (() => void) | null = null;
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; vi.useRealTimers(); window.matchMedia = mmOriginal; });

const ROTAS = ["#/geral", "#/operacao", "#/obras", "#/obras/obra/OB-0001", "#/obras/obra/OB-0002", "#/pessoas", "#/pessoas/pessoa/p1", "#/pessoas/pessoa/p2", "#/negocios", "#/pulso"];
async function painel(b: BaseCG) {
  document.body.innerHTML = ""; location.hash = ROTAS[0];
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const D = montarD(b, {}, null);
  const r = arrancarMaquete(D, raiz, { semAnimacao: true }) as unknown;
  const html: Record<string, string> = {};
  for (const h of ROTAS) {
    location.hash = h; window.dispatchEvent(new HashChangeEvent("hashchange"));
    await new Promise((ok) => setTimeout(ok, 40));
    html[h] = raiz.innerHTML;
  }
  const obras = D.obras.map((o: T) => ({ c: o.codigo, n: o.tar.length, hPrev: o.hPrev, hPlano: o.hPlano, hReal: o.hReal, hRem: o.hRem, desvio: o.desvio, nAcab: o.nAcab, nVal: o.nVal,
    tar: o.tar.map((t: T) => ({ nome: t.nome, hReal: t.hReal, chReal: t.chReal, chFonte: t.chFonte, quem: t.quem, exec: t.exec, tecnico: t.tecnico, ad: t.ad, desvio: t.desvio, ini: t.ini, fim: t.fim })) }));
  if (typeof r === "function") (r as () => void)(); else (r as { parar?: () => void } | null)?.parar?.();
  return { html, obras };
}

describe("lote 2 · tarefas do plano reconstruídas a partir do gantt", () => {
  for (const ret of [true, false]) {
    it(`tarefasDoGantt dá a mesma lista que sC (sem perfil) · ${ret ? "com" : "sem"} permissão de ver retribuições`, () => {
      const b = base(ret, true);
      const sem = (x: T[] | null) => x && x.map(({ perfil: _p, ...r }) => r);
      expect(tarefasDoGantt(b.gantt![0])).toEqual(sem(b.sC![0].emylia.tarefas));
      expect(tarefasDoGantt(b.gantt![1])).toBeNull();
      expect(b.sC![1].emylia.tarefas).toBeNull();
      expect(tarefasDoGantt(undefined)).toBeNull();
    });

    it(`montarD igual com sC completo e com sC sem tarefas · ${ret ? "com" : "sem"} retribuições`, () => {
      vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
      const com = montarD(base(ret, true), {}, null), sem = montarD(base(ret, false), {}, null);
      expect(com.obras[0].em.tarefas).toHaveLength(6);
      expect(com.obras[0].em.tarefas[0]).toMatchObject({ tecnico: "Lucas Andrade", exec: "validada", h_real: 18, ch: ret ? 15 : null, envios: [{ k: "feita", horas: 18, quem: "Lucas Andrade" }, { k: "validada" }] });
      expect(com.obras[0].em.tarefas[2].tecnico).toBe("pessoa-que-saiu");
      expect(JSON.stringify(sem)).toBe(JSON.stringify(com));
    });

    it(`o painel (vistas, gavetas, horas, desvios, ocupação e Gantt) fica igual · ${ret ? "com" : "sem"} retribuições`, async () => {
      vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
      window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
      const A = await painel(base(ret, true)), B = await painel(base(ret, false));
      // o teste vê as tarefas: horas reais, desvio e o Gantt na gaveta da obra
      expect(A.obras[0]).toMatchObject({ n: 6, hReal: 35, nVal: 2 });
      expect(A.html["#/obras/obra/OB-0001"]).toContain("Plano (Gantt)");
      expect(A.html["#/obras/obra/OB-0001"]).toContain("Fases e tarefas (plano da obra no Estúdio)");
      expect(B.obras).toEqual(A.obras);
      for (const h of ROTAS) expect(B.html[h], h).toBe(A.html[h]);
      // controlo: sem tarefas e sem as reconstruir (lista vazia em sC), o painel muda — a comparação acima vê a diferença
      const vazio = base(ret, true); vazio.sC![0].emylia.tarefas = [];
      const C = await painel(vazio);
      expect(C.obras[0].hReal).not.toBe(A.obras[0].hReal);
    });
  }

  it("sC antigo com a lista é usado tal e qual (não é substituído pelo gantt)", () => {
    const b = base(true, true);
    b.sC![0].emylia.tarefas = [{ nome: "Só em sC", fase: 1, dia: 0, dur: 1, h_prev: 3, envios: null }];
    const D = montarD(b, {}, null);
    expect(D.obras[0].em.tarefas.map((t: T) => t.nome)).toEqual(["Só em sC"]);
  });

  it("obra sem entrada no gantt e sem tarefas em sC: lista vazia, sem rebentar", () => {
    const b = base(true, false);
    b.gantt = [];
    const D = montarD(b, {}, null);
    expect(D.obras.map((o: T) => o.em.tarefas)).toEqual([[], []]);
    expect(D.obras[0].pl).toBeNull();
  });
});
