import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG, type QualidadeCG, type SaudeCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 11/12 · cartão «Qualidade dos dados» nas Ligações (Análise de gestão, Rede e Lista): por módulo, contagem, impacto e onde se
// corrige; as verificações a 0 ficam em «Sem problemas»; sem a leitura, «—». Só acrescenta: o resto das Ligações fica igual.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = (pf: number, custo: number, mat = 0) => ({ preco_linhas: pf, custo_linhas: custo, mao_obra: custo - mat, custo_materiais: mat, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 10, n_linhas: 3, n_congeladas: 3 });
const orc = (id: string, pf: number) => ({ id, versao: 1, estado: "aceite", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite: "2026-11-03T10:00:00Z", preco_final: pf, total_com_iva: pf * 1.23, calc: calc(pf, pf * 0.6, pf * 0.2) });
const fat = (numero: string, total: number, vencimento: string | null) => ({ numero, estado: "emitida", emitida: "2026-11-05", vencimento, total, base_materiais: total / 1.23, base_mao_obra: 0, iva: total - total / 1.23, pagamentos: [] });
const base = (): J => ({
  versao: 1, gerado_em: "2026-12-11T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
    oficios: [
      { id: "of1", nome: "Pedreiro", fonte: "rh", n: 3, nomes: ["A", "B", "C"], custo_hora: 15, ativo: true },
      { id: "of2", nome: "Canalizador", fonte: "referencia", n: 0, nomes: [], custo_hora: 14, ativo: true },
    ],
    pessoas: [
      { id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Pedreiro"], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" },
      { id: "p2", nome: "Tiago Reis", cargo: "Ajudante", oficios: ["Pedreiro"], tecnica: true, custo_hora: null, custo_hora_origem: null, estado: "ativo" },
    ],
    equipamentos: [{ id: "e1", nome: "Martelo", ativo: true, warehouse_id: null }], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [
    { id: "n1", numero: 1, titulo: "Casa de banho", cliente: "Carla Nunes", cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", obra_ids: ["ob1"], estado: "ganho", fase: 5,
      orcamentos: [orc("q1", 1000)],
      contratos: [{ id: "c1", numero: "CT-1", estado: "signed", assinado: "2026-11-04", ec: "EC-1", ec_emitida_em: "2026-11-05", total: 1230, total_sem_iva: 1000, adenda: false,
        pos: [{ numero: "PO-1", data: "2026-11-06", estado: "received", fornecedor: "Fornecedor Demo", total: 80, recebido_valor: 80 }] }],
      faturas: [fat("FT 2026/1", 615, "2026-12-30"), fat("FT 2026/TESTE-1", 500, "2026-12-30"), fat("FT 2026/3", 100, null)] },
    // cliente da equipa interna: fora da carteira
    { id: "n2", numero: 2, titulo: "Cozinha", cliente: "Rui Melo", cliente_colaborador: true, linha: "coz", comercial: "Ana Silva", obra_ids: [], estado: "aberto", fase: 3,
      orcamentos: [orc("q2", 2000)], contratos: [], faturas: [] },
    // nome com TESTE
    { id: "n3", numero: 3, titulo: "TESTE remodelação", cliente: "Sara Lopes", cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", obra_ids: [], estado: "aberto", fase: 3,
      orcamentos: [orc("q3", 500)], contratos: [], faturas: [] },
  ],
  // obra «planeada» com data de início
  sC: [{ id: "ob1", codigo: "OB-0001", estado: "planeada", titulo: "Casa de banho", negocio_id: "n1", negocio_numero: 1, iniciada_em: "2026-11-10T08:00:00Z", fases: [], emylia: { plano_estado: "aprovado", tarefas: [] } }],
  gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});
const SAUDE: SaudeCG = {
  "t.faturas.numero": { n: 1, total: 3, exemplos: ["FT 2026/TESTE-1"], pagas: 0 },
  "t.faturas.base_mao_obra": { n: 0, total: 3, exemplos: [] },
  "t.client_contracts.signature_method": { n: 0, total: 5, exemplos: [], aviso: 2, exemplos_aviso: ["CT-1"] },
  "t.ops_obra.iniciada_em": { n: 1, total: 1, exemplos: ["OB-0001"] },
  "t.ops_obra.real": { n: 0, total: 1, exemplos: [] },
  "t.ops_obra.plano.exec": { n: 1, total: 3, exemplos: ["OB-0001"] },
  "i.al.sem_custo_real": { n: 0, total: 1, exemplos: [] },
  "t.pessoas_vinculos": { n: 0, total: 2, exemplos: [] },
  "t.stocks": { n: 4, total: 10, exemplos: ["SKU-1"] },
  "i.com.custo": { n: 1, total: 2, exemplos: [], processamento_salarial: false },
  "i.cm.taxa_aceitacao": { n: 0, total: 2, exemplos: [] },
  "i.op.vazios": { n: 3, total: 41, exemplos: ["visitas"] },
};
const QUAL: QualidadeCG = { pessoas_sem_retribuicao: { n: 2, tecnicas: 1, escritorio: 1, total: 5 }, meses_processados: 0, gerado_em: "2026-12-11T08:00:00Z" };

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
// a vista Rede desenha num canvas (o jsdom não o tem): um contexto que aceita tudo e não desenha nada
{ const ctx: J = new Proxy({}, { get: (_t, k) => (k === "canvas" ? null : () => ctx), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as J; }
type Msg = { role: string; content: string };
type Ferr = { name: string; execute: (i: unknown, c: object) => Promise<unknown> };
let aoPerguntar: ((tools: Ferr[]) => Promise<void>) | null = null;
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (_input: Msg[], o: { tools?: Ferr[] }) => { if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: "Feito." }; },
    user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const txt = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
async function montar(hash: string, b: J = base(), saude: SaudeCG | null = SAUDE, qual: QualidadeCG | null = QUAL) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(b as BaseCG, {}, linhagem as J, saude, null, null, qual), raiz, { semAnimacao: true, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
async function ir(raiz: HTMLElement, hash: string) { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); await espera(40); return raiz.querySelector("#view")!; }
const linha = (raiz: Element, id: string) => raiz.querySelector(`#lgQual [data-q="${id}"]`);
const conta = (raiz: Element, id: string) => txt(linha(raiz, id)?.querySelector("b .n") ?? null);

beforeEach(() => { aoPerguntar = null; sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("Qualidade dos dados · cartão das Ligações", () => {
  it("aparece na Análise de gestão (a vista que abre) com cada problema contado, por módulo, e onde se corrige", async () => {
    const raiz = await montar("#/ligacoes");
    const c = raiz.querySelector("#lgQual")!;
    expect(c).toBeTruthy();
    expect(txt(c.querySelector("h2"))).toBe("Qualidade dos dados");
    expect(conta(raiz, "fat.teste")).toBe("1");
    expect(txt(linha(raiz, "fat.teste"))).toMatch(/615|500/); // € fora dos totais
    expect(conta(raiz, "fat.venc")).toBe("1");
    expect(conta(raiz, "neg.interno")).toBe("1");
    expect(txt(linha(raiz, "neg.interno"))).toContain("Nº 2");
    expect(conta(raiz, "neg.excluidos")).toBe("1");
    expect(txt(linha(raiz, "neg.excluidos"))).toContain("Nome com «TESTE»: 1");
    expect(conta(raiz, "ct.assinatura")).toBe("2 de 5");
    expect(conta(raiz, "obra.planeada_inicio")).toBe("1");
    expect(txt(linha(raiz, "obra.planeada_inicio"))).toContain("OB-0001");
    expect(conta(raiz, "obra.tarefas_sem_horas")).toBe("1 de 3");
    expect(conta(raiz, "rh.sem_retribuicao")).toBe("2 de 5");
    expect(txt(linha(raiz, "rh.sem_retribuicao"))).toContain("1 técnica · 1 de escritório, de 5 pessoas ativas");
    expect(conta(raiz, "rh.processamento")).toBe("0 meses");
    expect(conta(raiz, "cat.oficios_referencia")).toBe("1");
    expect(conta(raiz, "cat.equip_sem_armazem")).toBe("1 de 1");
    expect(conta(raiz, "inv.fornecedor_demo")).toBe("1");
    expect(conta(raiz, "inv.stock_sem_custo")).toBe("4 de 10");
    expect(conta(raiz, "par.modulos_vazios")).toBe("3 de 41");
    // agrupado por módulo, pela ordem do plano
    const mods = [...c.querySelectorAll(".sec")].map((s) => txt(s).replace(/ · \d+$/, ""));
    expect(mods).toEqual(["Financeiro", "Negócios e Portal", "Obras e Estúdio", "RH", "Catálogo", "Inventário e Compras", "Parâmetros do painel"]);
    // «Corrige-se em …» com a ligação à app (data-app) e «Rastrear no mapa» quando há nó
    const l = linha(raiz, "fat.teste")!;
    expect(txt(l)).toContain("Corrige-se em Financeiro");
    expect(l.querySelector("a[data-app]")!.getAttribute("data-app")).toBe("/negocios?negocio=1");
    expect(l.querySelector('a[href^="#/ligacoes/no/"]')).toBeTruthy();
    expect(linha(raiz, "inv.fornecedor_demo")!.querySelector("a[data-app]")!.getAttribute("data-app")).toBe("/suppliers");
    expect(linha(raiz, "rh.sem_retribuicao")!.querySelector("a[data-app]")!.getAttribute("data-app")).toBe("/rh-exemplo/pessoas");
    // rodapé
    expect(txt(c.querySelector(".src"))).toBe("Contas do painel e verificação em direto (cg_ler_saude, cg_ler_qualidade). O painel não corrige nada noutros módulos.");
  });

  it("as verificações a 0 ficam fechadas em «Sem problemas (N verificações)» e as sem leitura em «Sem dados»", async () => {
    const raiz = await montar("#/ligacoes");
    const c = raiz.querySelector("#lgQual")!;
    for (const id of ["fat.base_mo", "obra.dois_reais", "obra.sem_custo_real", "rh.termo_sem_fim", "neg.aceite_dia", "par.catalogo", "par.estrutura", "par.horas_mes"]) expect(linha(raiz, id), id).toBeNull();
    const det = [...c.querySelectorAll("details.q")];
    const semP = det.find((d) => /^Sem problemas/.test(txt(d.querySelector("summary"))))!;
    expect(semP.hasAttribute("open")).toBe(false);
    expect(txt(semP.querySelector("summary"))).toMatch(/^Sem problemas \(\d+ verificações\)$/);
    expect(txt(semP)).toContain("Faturas com a base de mão de obra a 0");
    expect(txt(semP)).toContain("Parâmetros do Catálogo em falta");
    const semD = det.find((d) => /^Sem dados/.test(txt(d.querySelector("summary"))))!;
    expect(txt(semD)).toContain("Obras sem prazo prometido na proposta: —");
    // total = problemas + sem problemas + sem dados
    const n = c.querySelectorAll("[data-q]").length + semP.querySelectorAll("li").length + semD.querySelectorAll("li").length;
    expect(txt(c.querySelector(".ch p"))).toContain(`em ${n}:`);
  });

  it("sem as leituras em direto (cg_ler_saude/cg_ler_qualidade por instalar ou falharam): «—» nessas linhas, as contas do painel continuam", async () => {
    const raiz = await montar("#/ligacoes", base(), null, null);
    const c = raiz.querySelector("#lgQual")!;
    expect(linha(raiz, "rh.sem_retribuicao")).toBeNull();
    const semD = [...c.querySelectorAll("details.q")].find((d) => /^Sem dados/.test(txt(d.querySelector("summary"))))!;
    expect(txt(semD)).toContain("Pessoas ativas sem retribuição em vigor no RH: —");
    expect(txt(semD)).toContain("Linhas de stock com quantidade e sem custo médio: —");
    expect(conta(raiz, "fat.teste")).toBe("1");
    expect(conta(raiz, "inv.fornecedor_demo")).toBe("1");
  });

  it("sem permissão de ver retribuições (€/h a null para todos): a contagem vem do servidor e não diz «sem €/h»", async () => {
    const b = base();
    b.sA.pessoas.forEach((p: J) => { p.custo_hora = null; p.custo_hora_origem = null; });
    const raiz = await montar("#/ligacoes", b, SAUDE, { pessoas_sem_retribuicao: { n: 0, tecnicas: 0, escritorio: 0, total: 5 }, meses_processados: 2 });
    const c = raiz.querySelector("#lgQual")!;
    expect(linha(raiz, "rh.sem_retribuicao")).toBeNull(); // 0 pessoas sem retribuição: «Sem problemas», não «2 sem €/h»
    expect(linha(raiz, "rh.processamento")).toBeNull();
    expect(txt(c)).not.toMatch(/sem €\/h/);
    expect(txt(c)).not.toMatch(/Lucas|Tiago|Andrade|Reis/);
    // com pessoas sem retribuição e sem a permissão: diz de onde vem a contagem
    const r2 = await montar("#/ligacoes", b, SAUDE, QUAL);
    expect(txt(linha(r2, "rh.sem_retribuicao"))).toContain("esta contagem vem do servidor e não revela salários");
  });

  it("nas vistas Rede e Lista aparece antes de «Problemas encontrados», que fica igual", async () => {
    const raiz = await montar("#/ligacoes");
    for (const v of ["rede", "lista"]) {
      (raiz.querySelector(`[data-lgv="${v}"]`) as HTMLButtonElement).click(); await espera(40);
      const q = raiz.querySelector("#lgQual")!, p = raiz.querySelector("#lgPT")!;
      expect(q, v).toBeTruthy();
      expect(p, v).toBeTruthy();
      expect(q.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(txt(p)).toBe("Problemas encontrados");
    }
  });

  it("Visão geral: a secção «Qualidade dos dados» fica igual e ganha a ligação para o cartão das Ligações", async () => {
    const raiz = await montar("#/geral");
    const a = raiz.querySelector('a[href="#/ligacoes/qualidade"]')!;
    expect(txt(a)).toBe("Ver tudo o que falseia os números → Ligações");
    expect([...raiz.querySelectorAll("details.q summary")].map((x) => txt(x))).toContain("Excluídos por qualidade: 2 negócios, 1 fatura");
    const v = await ir(raiz, "#/ligacoes/qualidade");
    expect(v.querySelector("#lgQual")).toBeTruthy();
  });

  it("Analista · diagnostico: acrescenta as verificações do cartão sem tirar o que já devolvia, sem nomes de pessoas", async () => {
    const raiz = await montar("");
    let r: J = null;
    aoPerguntar = async (tools) => { const t = tools.find((x) => x.name === "diagnostico"); expect(t).toBeTruthy(); r = await t!.execute({}, {}); };
    if (raiz.querySelector<HTMLElement>("#an")!.hidden) raiz.querySelector<HTMLButtonElement>("#anBtn")!.click();
    raiz.querySelector<HTMLTextAreaElement>("#anQ")!.value = "diagnóstico";
    raiz.querySelector<HTMLFormElement>("#anF")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await espera(80);
    expect(r).toBeTruthy();
    expect(r.dados.qualidade_dos_dados.excluidos_dos_totais.fora_dos_totais).toBe(2); // o que já devolvia
    const v = r.dados.verificacoes_de_qualidade;
    const fat = v.com_problemas.find((x: J) => x.problema === "Faturas com numeração de teste");
    expect(fat).toMatchObject({ modulo: "Financeiro", quantos: "1" });
    expect(fat.onde_corrigir).toMatch(/^Financeiro/);
    expect(v.com_problemas.find((x: J) => x.modulo === "RH" && x.quantos === "2 de 5")).toBeTruthy();
    expect(v.sem_problemas).toContain("Parâmetros do Catálogo em falta");
    expect(v.sem_dados).toContain("Obras sem prazo prometido na proposta");
    expect(JSON.stringify(v)).not.toMatch(/Lucas|Tiago|Andrade|Reis|Carla|Rui Melo|Sara/);
  });
});
