import { afterEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 09/12 · correções de erros do Controlo de Gestão (o ecrã fica como está): plural do cartão «Em obra», «Negócios ganhos» com a regra
// da app nos dois sítios, «Sem decomposição» em «Para onde vai cada euro» e «Precisa de atenção» por gravidade.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = (pf: number, custo: number, mo: number, mat: number) => ({ preco_linhas: pf, custo_linhas: custo, mao_obra: mo, custo_materiais: mat, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: mo ? 20 : 0, n_linhas: 4, n_congeladas: mo ? 4 : 0 });
const ct = (id: string, assinado: string | null, ec: string | null) => ({ id, numero: "CT-" + id, estado: assinado ? "signed" : "draft", assinado, ec, ec_emitida_em: ec ? assinado : null, total: 1230, total_sem_iva: 1000, adenda: false, pos: [] });
const orc = (id: string, c: J, aceite: string | null) => ({ id, versao: 1, estado: aceite ? "aceite" : "enviado", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite, preco_final: 1000, total_com_iva: 1230, calc: c });
const base = (): J => ({
  versao: 1, gerado_em: "2026-12-09T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
    oficios: [{ id: "of1", nome: "Pedreiro", fonte: "rh", n: 1, nomes: ["Lucas Andrade"], custo_hora: 15, ativo: true }],
    pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Pedreiro"], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" }],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [
    // ganho na coluna estado, em obra, custo repartido; margem 20 % (abaixo do mínimo de 25 %)
    { id: "n1", numero: 101, titulo: "Casa de banho Carla", cliente: "Carla Nunes", cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", obra_ids: [],
      estado: "ganho", fase: 5, criado: "2026-10-20", ganho_em: "2026-11-04T10:00:00Z",
      orcamentos: [orc("q1", calc(1000, 800, 500, 300), "2026-11-03T10:00:00Z")], contratos: [ct("c1", "2026-11-04", "EC-1")], faturas: [] },
    // contrato assinado e EC, mas a coluna estado ficou «aberto» e sem ganho_em; orçamento sem custo fixado por linha (só materiais repartidos)
    { id: "n2", numero: 102, titulo: "Cozinha Bruno", cliente: "Bruno Costa", cliente_colaborador: false, linha: "coz", comercial: "Ana Silva", obra_ids: [],
      estado: "aberto", fase: 5, criado: "2026-10-21", ganho_em: null,
      orcamentos: [orc("q2", calc(1000, 600, 0, 200), "2026-11-05T10:00:00Z")], contratos: [ct("c2", "2026-11-08", "EC-2")], faturas: [] },
    // proposta aceite e contrato assinado, ainda sem EC (aviso de informação «contrato assinado ainda sem EC»)
    { id: "n3", numero: 103, titulo: "Remodelação Duarte", cliente: "Duarte Reis", cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", obra_ids: [],
      estado: "aberto", fase: 4, criado: "2026-10-22", ganho_em: null,
      orcamentos: [orc("q3", calc(1000, 500, 300, 200), "2026-11-10T10:00:00Z")], contratos: [ct("c3", "2026-11-12", null)], faturas: [] },
    // proposta enviada, por decidir: não é ganho
    { id: "n4", numero: 104, titulo: "Lavandaria Eva", cliente: "Eva Lopes", cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", obra_ids: [],
      estado: "aberto", fase: 3, criado: "2026-11-15", ganho_em: null,
      orcamentos: [orc("q4", calc(1000, 600, 300, 300), null)], contratos: [], faturas: [] },
  ],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const txt = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
async function montar(hash: string, b: J = base()) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(b as BaseCG, {}, linhagem as J), raiz, { semAnimacao: true }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
async function ir(raiz: HTMLElement, hash: string) { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); await espera(40); return raiz.querySelector("#view")!; }
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("1 · cartão «Em obra»: conta negócios, com o plural certo", () => {
  it("1 negócio em obra abaixo do mínimo: «1 negócio com margem abaixo do mínimo», nunca «obra(s)»", async () => {
    const raiz = await montar("#/pulso");
    const v = txt(raiz.querySelector("#view"));
    expect(v).toContain("1 negócio com margem abaixo do mínimo");
    expect(v).not.toContain("obra(s)");
  });
  it("2 negócios em obra abaixo do mínimo: plural", async () => {
    const b = base(); b.sB[1].orcamentos[0].calc = calc(1000, 900, 0, 200);
    const raiz = await montar("#/pulso", b);
    expect(txt(raiz.querySelector("#view"))).toContain("2 negócios com margem abaixo do mínimo");
  });
});

describe("2 · atalho «Ir para → Cérebro» abre a rota da app", () => {
  // o atalho do Cérebro só existe com as fontes novas (D.extra, bloco 10), que este teste não monta: verifica-se a fonte
  it("leva a /cerebro com data-app (o separador #/cerebro já não existe)", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const f = readFileSync(resolve(__dirname, "maquete/maquete.js"), "utf8");
    expect(f).toMatch(/\{ k: "cerebro", app: "\/cerebro", ic: "spark", n: "Cérebro"/);
    expect(f).toContain('<a class="pz-sc" href="${a.app ? a.app : "#/" + a.k}"${a.app ? ` data-app="${a.app}"` : ""}');
    // os outros atalhos continuam nos separadores do painel
    const raiz = await montar("#/pulso");
    expect(raiz.querySelector('a.pz-sc[href="#/geral"]')).toBeTruthy();
    expect(raiz.querySelector("a.pz-sc[data-app]")).toBeNull();
  });
});

describe("3 · «Negócios ganhos» com a regra da app (negociosApp.ts, ehGanho) nos dois sítios", () => {
  it("«O que aconteceu» conta o contrato assinado mesmo com a coluna estado em «aberto», com a data da assinatura", async () => {
    const raiz = await montar("#/pulso");
    const v = raiz.querySelector("#view")!;
    expect(txt(v.querySelector('.tm-kb .v[data-k="gan"]'))).toBe("3");
    expect(txt(v.querySelector("#tm"))).not.toMatch(/negócios ganhos sem data/);
  });
  it("«Como a empresa está a funcionar» dá o mesmo número", async () => {
    const raiz = await montar("#/pulso");
    const v = await ir(raiz, "#/ligacoes");
    const k = [...v.querySelectorAll(".lgg-k")].find((x) => txt(x.querySelector(".l")) === "Negócios ganhos");
    expect(txt(k!.querySelector(".v"))).toBe("3 em 3");
  });
  it("proposta só enviada, perdido ou anulado não contam", async () => {
    const b = base(); b.sB[2].estado = "perdido"; b.sB[2].perdido_em = "2026-11-20";
    const raiz = await montar("#/pulso", b);
    expect(txt(raiz.querySelector('#view .tm-kb .v[data-k="gan"]'))).toBe("2");
    const v = await ir(raiz, "#/ligacoes");
    const k = [...v.querySelectorAll(".lgg-k")].find((x) => txt(x.querySelector(".l")) === "Negócios ganhos");
    expect(txt(k!.querySelector(".v"))).toBe("2 em 3");
  });
});

describe("4 · «Para onde vai cada euro»: as partes somam o custo estimado", () => {
  it("o custo sem decomposição entra como «Sem decomposição» e a margem deixa de estar inflacionada", async () => {
    const raiz = await montar("#/geral");
    const linhas = [...raiz.querySelectorAll("#view .skc > div")].map(txt);
    const sd = linhas.find((l) => l.startsWith("Sem decomposição"));
    // n2: custo 600, só 200 de materiais repartidos → 400 sem decomposição; carteira 3000, custo 1900 → margem 1100 (36,7 %)
    expect(sd).toMatch(/400\s?€ · 13,3\s?%/);
    expect(linhas.find((l) => l.startsWith("Margem"))).toMatch(/1100\s?€ · 36,7\s?%/);
    expect(txt(raiz.querySelector("#view #flow"))).toContain("Sem decomposição");
    const sec = [...raiz.querySelectorAll("#view section.card")].find((s) => txt(s.querySelector("h2")) === "Para onde vai cada euro contratado")!;
    expect(txt(sec.querySelector(".lg"))).toContain("Sem decomposição");
  });
  it("a fatia abre a lista dos negócios sem decomposição", async () => {
    const raiz = await montar("#/geral");
    await ir(raiz, "#/geral/set/cat-sd");
    expect(txt(raiz.querySelector("#dT"))).toBe("Sem decomposição na carteira");
    const b = txt(raiz.querySelector("#dB"));
    expect(b).toContain("Nº 102");
    expect(b).not.toContain("Nº 101");
  });
  it("sem orçamentos por decompor, o gráfico fica como estava (sem a fatia nem a legenda)", async () => {
    const b = base(); b.sB[1].orcamentos[0].calc = calc(1000, 600, 400, 200);
    const raiz = await montar("#/geral", b);
    expect(txt(raiz.querySelector("#view .skc"))).not.toContain("Sem decomposição");
    expect(txt(raiz.querySelector("#view #flow"))).not.toContain("Sem decomposição");
  });
});

describe("5 e 6 · textos", () => {
  it("sem «na proposta na proposta» nem nomes de fornecedor do modelo nas mensagens do Analista", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const f = readFileSync(resolve(__dirname, "maquete/maquete.js"), "utf8");
    expect(f).not.toMatch(/na proposta na proposta|fixad[oa]s? na proposta no envio/);
    expect(f).not.toMatch(/"[^"\n]*\b(Claude|claude\.ai)\b[^"\n]*"/);
    expect(f).not.toContain("Erro da maquete");
    expect(f).not.toMatch(/"[^"\n]*O ⌘K continua[^"\n]*"/);
  });
});

describe("7 · «Precisa de atenção»: os mais graves primeiro", () => {
  it("crítico → atenção → informação, mesmo quando o aviso de informação é criado antes", async () => {
    // «1 contrato assinado ainda sem EC» (informação, n3) é criado antes de «1 tarefas atribuídas a pessoas sem €/h» (atenção, obra do n1)
    const b = base();
    b.sA.pessoas.push({ id: "p2", nome: "Tiago Reis", cargo: "Ajudante", oficios: ["Pedreiro"], tecnica: true, custo_hora: null, custo_hora_origem: null, estado: "ativo" });
    b.sB[0].obra_ids = ["ob1"];
    b.sC = [{ id: "ob1", codigo: "OB-0101", estado: "em_curso", titulo: "Casa de banho Carla", negocio_id: "n1", negocio_numero: 101, iniciada_em: "2026-11-10T08:00:00Z", fases: [],
      emylia: { plano_estado: "aprovado", tarefas: [{ nome: "Pintura", fase: 1, h_prev: 2, oficio: "Pedreiro", tecnico: "Tiago Reis", exec_estado: null, envios: [] }] } }];
    const raiz = await montar("#/geral", b);
    const sec = raiz.querySelector("#view #alertas")!;
    const ss = [...sec.querySelectorAll("a.al")].map((a) => ["bad", "warn", "info"].find((s) => a.classList.contains(s))!);
    // n3: «1 negócio aceite sem EC» (atenção) seguido de «1 contrato assinado ainda sem EC» (informação); n1/n2 abaixo do mínimo (crítico)
    expect(ss).toContain("bad"); expect(ss).toContain("warn"); expect(ss).toContain("info");
    const ts = [...sec.querySelectorAll("a.al b")].map(txt);
    expect(ts.findIndex((t) => /pessoas sem €\/h/.test(t) && /tarefas/.test(t))).toBeLessThan(ts.findIndex((t) => /contrato assinado ainda sem EC/.test(t)));
    const G = { bad: 0, warn: 1, info: 2 } as const;
    expect(ss.map((s) => G[s as keyof typeof G])).toEqual([...ss.map((s) => G[s as keyof typeof G])].sort((a, b) => a - b));
    expect(txt(sec.querySelector(".d"))).toMatch(/os mais graves primeiro/);
  });
});
