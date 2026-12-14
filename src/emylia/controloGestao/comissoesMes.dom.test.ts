import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustoRh } from "./comissoes/apiComissoes";
import { desmontar, espera, mesAtual, montar, regras, txt } from "./comissoesFixture";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

// 14/12 · comissões comerciais · S4: cartão «Mês a mês» em Comerciais (cg_ler_comissoes + RH › Custos + Frota), a secção do mês na
// gaveta do comercial, a regra dos 3 sem ver retribuições, «Margem − custo» sem contar a comissão duas vezes, e a coluna
// «Custo do comercial» igual ao RH (pedido do PM).
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
beforeEach(() => { sessionStorage.clear(); });
afterEach(() => desmontar());

const linhaNeg = { negocio_id: "n1", numero: 101, regra_id: "v1", excecao: false, evento: "fecho", base_valor: 400, venda: 1000, margem_eur: 400, margem_pct: 40,
  escalao: { i: 1, de: 20, ate: null, taxa: 4 }, partes: [], comissao_total: 16, fracao_antes: 0, fracao_ate: 1, valor: 16, pendente: null };
const mes = (o: J = {}): J => ({
  mes: mesAtual(), ver_valores: true, regra: null,
  comerciais: [
    { pessoa_id: "p1", nome: "Ana Silva", anew_user_id: "u1", perfil_comercial: true, inativo: false, excecao: false,
      fechados: [{ negocio_id: "n1", numero: 101, cliente: "Carla", data_fecho: `${mesAtual()}-04`, venda: 1000, margem_eur: 400, margem_pct: 40 }],
      margem_gerada: 5000, comissao: { calculada: 300, confirmada: 100, estado: "diferente" }, linhas: [linhaNeg],
      viatura: [{ matricula: "AA-00-BB", kind: "permanent", renda_mes: 400, despesas_mes: 50 }] },
    { pessoa_id: "p9", nome: "Rui Saiu", anew_user_id: "u9", perfil_comercial: false, inativo: true, excecao: false,
      fechados: [{ negocio_id: "n9", numero: 109, cliente: "X", data_fecho: `${mesAtual()}-02`, venda: 500, margem_eur: 100, margem_pct: 20 }],
      margem_gerada: 100, comissao: { calculada: 0, confirmada: null, estado: "sem_comissao" }, linhas: [], viatura: [] },
  ],
  totais: { margem_gerada: 5100, comissao: 300 },
  pendentes: { sem_regra: 2, sem_data_fecho: 0, sem_margem_real: 1 },
  sem_comercial: [120, 121],
  ...o,
});
const rhLinha = (o: J = {}) => ({ pessoaId: "p1", retribuicao: 1200, estimado: false, provisao: 200, encargos: 332.5, seguro: 36, avulsosMes: 150, equipamentosMes: 20, total: 1938.5, ...o });
const custoRhCom = (linhas: J[], extra: Partial<CustoRh> = {}) => {
  const pedidos: string[] = [];
  const f = (m: string, cb: (c: CustoRh) => void) => { pedidos.push(m); setTimeout(() => cb({ mes: m, recusado: false, aCarregar: false, linhas, ...extra }), 5); return () => {}; };
  return { f, pedidos };
};
const linhaDe = (raiz: HTMLElement, pid: string) => [...raiz.querySelectorAll(`#cmMesT tbody tr[data-cm-pessoa="${pid}"] td`)].map((td) => txt(td));
const eurRe = (s: string) => new RegExp(s.replace(/\./g, "\\.").replace(/ /g, "\\s?").replace(/€/, "\\s?€"));

describe("S4 · Mês a mês", () => {
  it("linhas da fixture: negócios, margem, comissão com estado, RH, viatura, custo total e margem − custo (sem contar a comissão duas vezes)", async () => {
    const rh = custoRhCom([rhLinha()]);
    const { raiz, chamadas } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes() }, custoRh: rh.f });
    await espera(60);
    expect(chamadas).toContainEqual(["cg_ler_comissoes", { p_org: "o1", p_mes: mesAtual() }]);
    expect(rh.pedidos).toContain(mesAtual());
    const c = linhaDe(raiz, "p1");
    expect(c[0]).toBe("Ana Silva");
    expect(c[1]).toBe("1");
    expect(c[2]).toMatch(eurRe("5000,00 €"));
    expect(c[3]).toMatch(eurRe("300,00 €"));
    expect(c[3]).toContain("difere do processamento");
    expect(c[4]).toMatch(eurRe("1768,50 €")); // 1200 + provisão 200 + TSU 332,50 + seguro 36, como no RH
    expect(c[5]).toMatch(eurRe("450,00 €")); // renda 400 + despesas 50
    // equipamentos 20 + avulsos 150 − a comissão confirmada (100, é um lançamento manual que o RH mostra nos avulsos)
    expect(c[6]).toMatch(eurRe("70,00 €"));
    // custo = RH sem a comissão (1691 − 100) + viatura 450 + comissão 300 = 2341; margem − custo = 5000 − 2341 = 2659
    expect(c[7]).toMatch(eurRe("2588,50 €"));
    expect(c[8]).toMatch(eurRe("2411,50 €"));
    // quem saiu aparece com o distintivo, pelos negócios que fechou
    expect(linhaDe(raiz, "p9")[0]).toBe("Rui Saiu saiu");
    const card = txt(raiz.querySelector("#cmMes"));
    expect(card).toContain("2 negócios sem regra");
    expect(card).toContain("1 negócio sem margem real");
    expect(card).toContain("Nº 120, Nº 121");
    expect(card).toContain("já estão na Estrutura");
  });

  it("se o RH já somar a comissão no total (campo «comissao»), tira-se essa parte e não se mexe nos avulsos", async () => {
    const rh = custoRhCom([rhLinha({ total: 1991, comissao: 300 })]);
    const { raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes() }, custoRh: rh.f });
    await espera(60);
    const c = linhaDe(raiz, "p1");
    expect(c[6]).toMatch(eurRe("170,00 €"));
    expect(c[7]).toMatch(eurRe("2441,00 €")); // 1991 − 300 + 450 + 300
    expect(c[8]).toMatch(eurRe("2559,00 €"));
  });

  it("sem ver retribuições: por pessoa «sem acesso»; o total da comissão só com 3 ou mais pessoas (vem do servidor)", async () => {
    const semVer = (total: number | null) => mes({ ver_valores: false, totais: { margem_gerada: 5100, comissao: total },
      comerciais: mes().comerciais.map((c: J) => ({ ...c, comissao: null, linhas: null, viatura: null })) });
    const rh = { f: (m: string, cb: (c: CustoRh) => void) => { setTimeout(() => cb({ mes: m, recusado: true, aCarregar: false, linhas: [] }), 5); return () => {}; } };
    let { raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: semVer(null) }, custoRh: rh.f });
    await espera(60);
    const c = linhaDe(raiz, "p1");
    expect(c[3]).toBe("sem acesso");
    expect(c[4]).toBe("sem acesso");
    expect(c[5]).toBe("sem acesso");
    expect(c[7]).toBe("—");
    const foot = () => [...raiz.querySelectorAll("#cmMesT tfoot td")].map((td) => txt(td));
    expect(foot()[3]).toBe("—");
    ({ raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: semVer(900) }, custoRh: rh.f }));
    await espera(60);
    expect(foot()[3]).toMatch(eurRe("900,00 €"));
  });

  it("gaveta do comercial: cada negócio da comissão e cada custo com a origem", async () => {
    const rh = custoRhCom([rhLinha()]);
    const { raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes() }, custoRh: rh.f });
    await espera(60);
    (raiz.querySelector('#cmMesT tr[data-go="com:p1"]') as HTMLElement).click();
    await espera(60);
    const s = raiz.querySelector("#cmComMes") as HTMLElement;
    expect(s).not.toBeNull();
    const t = txt(s);
    expect(t).toContain("101");
    expect(t).toContain("fecho");
    expect(t).toMatch(eurRe("16,00 €"));
    expect(t).toContain("RH › Custos");
    expect(t).toContain("Frota: AA-00-BB");
    expect(t).toMatch(eurRe("2411,50 €"));
  });

  it("o mês escolhido fica guardado na sessão e o ‹ pede o mês anterior", async () => {
    const { raiz, chamadas } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: (a: J) => ({ data: mes({ mes: a.p_mes }), error: null }) } });
    await espera(40);
    expect((raiz.querySelector('[data-cm="mes:1"]') as HTMLButtonElement).disabled).toBe(true);
    (raiz.querySelector('[data-cm="mes:-1"]') as HTMLButtonElement).click();
    await espera(40);
    const d = new Date(); const ant = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    const m = `${ant.getFullYear()}-${String(ant.getMonth() + 1).padStart(2, "0")}`;
    expect(sessionStorage.getItem("cg-comissoes-mes")).toBe(m);
    expect(chamadas).toContainEqual(["cg_ler_comissoes", { p_org: "o1", p_mes: m }]);
  });

  it("sem as funções na base (PGRST202): «—» e o aviso", async () => {
    const { raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: () => ({ data: null, error: { code: "PGRST202", message: "x" } }) } });
    await espera(40);
    const t = txt(raiz.querySelector("#cmMesB"));
    expect(t).toContain("—");
    expect(t).toContain("ainda não estão instaladas");
  });
});

describe("Custo do comercial = o do RH (pedido do PM)", () => {
  const celCusto = (raiz: HTMLElement) => { const tr = raiz.querySelector('#view table tbody tr[data-go="com:p1"]')!; const tds = tr.querySelectorAll("td"); return txt(tds[tds.length - 1]); };
  it("com o RH do mês atual: o mesmo valor que a ficha (1200 + provisão 200 + TSU 332,50 + seguro 36 = 1768,50 €), sem avulsos nem equipamentos, e «como no RH»", async () => {
    const rh = custoRhCom([rhLinha()]);
    const { raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes() }, custoRh: rh.f });
    await espera(80);
    expect(celCusto(raiz)).toMatch(eurRe("1768,50 €"));
    expect(celCusto(raiz)).toContain("como no RH");
    expect(celCusto(raiz)).not.toContain("estimado pelo cargo");
  });
  it("estimativa pelo cargo no RH: «estimado pelo cargo»; a comissão que o RH venha a somar não entra", async () => {
    const rh = custoRhCom([rhLinha({ avulsosMes: 0, equipamentosMes: 0, total: 1821, comissao: 300, estimado: true })]);
    const { raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes() }, custoRh: rh.f });
    await espera(80);
    expect(celCusto(raiz)).toMatch(eurRe("1768,50 €"));
    expect(celCusto(raiz)).toContain("estimado pelo cargo");
  });
  it("sem acesso ao RH: o valor de cg_ler_base, como antes (e «estimado pelo cargo» se a base o disser)", async () => {
    const rh = { f: (m: string, cb: (c: CustoRh) => void) => { setTimeout(() => cb({ mes: m, recusado: true, aCarregar: false, linhas: [] }), 5); return () => {}; } };
    const { raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes() }, custoRh: rh.f });
    await espera(80);
    expect(celCusto(raiz)).toMatch(eurRe("1000,00 €"));
    expect(celCusto(raiz)).not.toContain("como no RH");
    const { baseCG } = await import("./comissoesFixture");
    const b = baseCG(); b.q3.comerciais_org[0].pelo_cargo = true;
    const r2 = await montar("#/comerciais", { b, respostas: { cg_comissao_regras_ler: regras(), cg_ler_comissoes: mes() }, custoRh: rh.f });
    await espera(80);
    expect(celCusto(r2.raiz)).toContain("estimado pelo cargo");
  });
});
