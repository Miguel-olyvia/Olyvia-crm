import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ocupado } from "./aoVivo";
import { desmontar, espera, mesAtual, mesMais, montar, regras, txt, versao } from "./comissoesFixture";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

// 14/12 · comissões comerciais · S3: o botão «Regras de comissão» em Comerciais e a gaveta das regras (versões, formulário,
// validação na linha, exceções, código de processamento, simulador com espera de 400 ms, só leitura sem a permissão).
beforeEach(() => { sessionStorage.clear(); });
afterEach(() => desmontar());

const abrir = async (raiz: HTMLElement) => {
  (raiz.querySelector('[data-go="regras:"]') as HTMLButtonElement).click();
  await espera(80);
  return raiz.querySelector("#dB") as HTMLElement;
};
const escrever = (el: Element | null, v: string) => { const i = el as HTMLInputElement; i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); };
const clicar = (raiz: HTMLElement, sel: string) => (raiz.querySelector(sel) as HTMLElement).click();

describe("S3 · botão e estrutura", () => {
  it("o botão «Regras de comissão» só aparece em Comerciais", async () => {
    let { raiz } = await montar("#/comerciais");
    const b = raiz.querySelector('[data-go="regras:"]');
    expect(b).not.toBeNull();
    expect(txt(b)).toBe("Regras de comissão");
    for (const h of ["#/pulso", "#/geral", "#/negocios", "#/obras"]) {
      ({ raiz } = await montar(h));
      expect(raiz.querySelector('[data-go="regras:"]'), h).toBeNull();
    }
    // sem opts.comissoes (a Edge Function da análise diária) também não aparece
    ({ raiz } = await montar("#/comerciais", { semComissoes: true }));
    expect(raiz.querySelector('[data-go="regras:"]')).toBeNull();
    expect(raiz.querySelector("#cmMes")).toBeNull();
  }, 30_000);

  it("os separadores e o Pulso ficam iguais (sem separadores novos)", async () => {
    const sem = (await montar("#/pulso", { semComissoes: true })).raiz;
    const tabsSem = sem.querySelector("#tabs")!.innerHTML, pulsoSem = txt(sem.querySelector("#view"));
    const com = (await montar("#/pulso")).raiz;
    expect(com.querySelector("#tabs")!.innerHTML).toBe(tabsSem);
    expect(txt(com.querySelector("#view"))).toBe(pulsoSem);
    expect(com.querySelectorAll("#tabs .tab")).toHaveLength(9);
  });

  it("os textos «sem regra definida» passam a vir da regra em vigor", async () => {
    const { raiz } = await montar("#/comerciais");
    await espera(30);
    const v = txt(raiz.querySelector("#view"));
    expect(v).not.toContain("Não existem tabelas nem regras de comissão");
    expect(v).toContain("Regra de comissão em vigor desde");
    expect(txt(raiz.querySelector("#phSub"))).toContain("as comissões seguem a regra em vigor desde");
    // sem nenhuma versão: diz que ainda não há regra
    const r2 = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras({ versoes: [], em_vigor_id: null }) } });
    await espera(30);
    expect(txt(r2.raiz.querySelector("#view"))).toContain("Ainda não há regra de comissão");
  });
});

describe("S3 · gaveta das regras", () => {
  it("abre e fecha; mostra as versões com a em vigor destacada; conta como «ocupado» para os redesenhos ao vivo", async () => {
    const { raiz } = await montar("#/comerciais");
    const dB = await abrir(raiz);
    expect(raiz.querySelector("#drawer")!.classList.contains("on")).toBe(true);
    expect(txt(raiz.querySelector("#dT"))).toBe("Regras de comissão");
    const on = dB.querySelector('.cm-v.on[data-cm-versao="v1"]');
    expect(on).not.toBeNull();
    expect(txt(on)).toContain("em vigor");
    expect(ocupado(raiz)).toBe(true);
    clicar(raiz, "#dX");
    await espera(30);
    expect(raiz.querySelector("#drawer")!.classList.contains("on")).toBe(false);
    expect(ocupado(raiz)).toBe(false);
  });

  it("acrescenta e retira escalões; o novo começa onde o anterior acaba", async () => {
    const { raiz } = await montar("#/comerciais");
    const dB = await abrir(raiz);
    expect(dB.querySelectorAll('[data-cm-row^="b:"]')).toHaveLength(2);
    clicar(raiz, '[data-cm="add:b"]');
    expect(dB.querySelectorAll('[data-cm-row^="b:"]')).toHaveLength(3);
    // o último estava aberto: fecha em de + 10 e o novo começa aí
    expect((dB.querySelector('[data-cm-esc="b:1:ate"]') as HTMLInputElement).value).toBe("30");
    expect((dB.querySelector('[data-cm-esc="b:2:de"]') as HTMLInputElement).value).toBe("30");
    expect(document.activeElement).toBe(dB.querySelector('[data-cm-esc="b:2:ate"]'));
    clicar(raiz, '[data-cm="rm:b:2"]');
    expect(dB.querySelectorAll('[data-cm-row^="b:"]')).toHaveLength(2);
  });

  it("mensagens na linha: buraco e sobreposição; o botão de gravar fica desligado", async () => {
    const { raiz } = await montar("#/comerciais");
    const dB = await abrir(raiz);
    escrever(dB.querySelector('[data-cm-esc="b:1:de"]'), "25");
    expect(txt(dB.querySelector('[data-cm-er="b:1"]'))).toBe("Escalão 2: há um buraco — tem de começar onde acaba o anterior (20 %).");
    expect(dB.querySelector('[data-cm-esc="b:1:de"]')!.getAttribute("aria-invalid")).toBe("true");
    expect((dB.querySelector("#cmGravar") as HTMLButtonElement).disabled).toBe(true);
    escrever(dB.querySelector('[data-cm-esc="b:1:de"]'), "15");
    expect(txt(dB.querySelector('[data-cm-er="b:1"]'))).toContain("sobrepõe-se ao anterior");
    escrever(dB.querySelector('[data-cm-esc="b:1:de"]'), "20");
    expect(txt(dB.querySelector('[data-cm-er="b:1"]'))).toBe("");
    expect((dB.querySelector("#cmGravar") as HTMLButtonElement).disabled).toBe(false);
  });

  it("combinações: progressivo só com base na margem; margem real só com vencimento no fim da obra", async () => {
    const { raiz } = await montar("#/comerciais");
    const dB = await abrir(raiz);
    const sel = (c: string, v: string) => { const s = dB.querySelector(`[data-cm-f="${c}"]`) as HTMLSelectElement; s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); };
    sel("modo", "progressivo"); sel("base", "venda");
    expect(txt(dB.querySelector("#cmErrRegra"))).toContain("O modo progressivo só funciona com a base na margem.");
    sel("base", "margem"); sel("margem", "real");
    expect(txt(dB.querySelector("#cmErrRegra"))).toContain("só vence no fim da obra");
    sel("vencimento", "fim_obra");
    expect(txt(dB.querySelector("#cmErrRegra"))).toBe("");
  });

  it("código de processamento inativo avisa; exceções por pessoa com escalões próprios", async () => {
    const { raiz } = await montar("#/comerciais");
    const dB = await abrir(raiz);
    const s = dB.querySelector('[data-cm-f="codigo"]') as HTMLSelectElement;
    s.value = "c2"; s.dispatchEvent(new Event("change", { bubbles: true }));
    expect(txt(dB.querySelector("#cmCodAviso"))).toContain("inativo — ative-o no Processamento Salarial para poder confirmar comissões");
    clicar(raiz, '[data-cm="addx"]');
    const p = dB.querySelector('[data-cm-xp="0"]') as HTMLSelectElement;
    // só quem tem o perfil Comercial
    expect([...p.options].map((o) => o.textContent)).toEqual(["— escolher —", "Ana Silva", "Bruno Lopes"]);
    expect(dB.querySelectorAll('[data-cm-row^="x0:"]')).toHaveLength(2);
    expect(txt(dB.querySelector("#cmErrRegra"))).toContain("Exceção 1: escolhe a pessoa.");
  });

  it("gravar envia a regra normalizada a cg_comissao_regras_gravar e relê as versões", async () => {
    const { raiz, chamadas } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_comissao_regras_gravar: "v2", cg_comissoes_simular: { erro: null, exemplo: null, meses: [] } } });
    const dB = await abrir(raiz);
    escrever(dB.querySelector('[data-cm-esc="b:1:taxa"]'), "4,5");
    clicar(raiz, '[data-cm="addx"]');
    const p = dB.querySelector('[data-cm-xp="0"]') as HTMLSelectElement;
    p.value = "p2"; p.dispatchEvent(new Event("change", { bubbles: true }));
    escrever(dB.querySelector('[data-cm-esc="x0:1:taxa"]'), "6");
    escrever(dB.querySelector('[data-cm-f="nota"]'), "  Nova tabela  ");
    (dB.querySelector("#cmF") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await espera(60);
    const g = chamadas.find((c) => c[0] === "cg_comissao_regras_gravar");
    expect(g?.[1]).toEqual({
      p_org: "o1",
      p_regra: {
        em_vigor_desde: `${mesMais(1)}-01`, base: "margem", margem: "proposta", modo: "unica", vencimento: "fecho", estorno: true,
        escaloes: [{ de: 0, ate: 20, taxa: 2 }, { de: 20, ate: null, taxa: 4.5 }],
        excecoes: [{ pessoa_id: "p2", escaloes: [{ de: 0, ate: 20, taxa: 2 }, { de: 20, ate: null, taxa: 6 }] }],
        codigo_processamento_id: "c1", nota: "Nova tabela",
      },
    });
    expect(chamadas.filter((c) => c[0] === "cg_comissao_regras_ler").length).toBeGreaterThanOrEqual(2);
    expect(txt(raiz.querySelector("#cmMsg"))).toContain("Versão gravada");
  });

  it("erro do servidor aparece traduzido", async () => {
    const { raiz } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_comissao_regras_gravar: () => ({ data: null, error: { code: "22023", message: "versao_com_confirmadas" } }) } });
    const dB = await abrir(raiz);
    (dB.querySelector("#cmF") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await espera(60);
    expect(txt(raiz.querySelector("#cmMsg"))).toBe("Já há comissões confirmadas com esta versão: cria uma versão nova a partir do mês seguinte.");
  });

  it("só leitura sem a permissão: campos desligados, sem acrescentar nem gravar", async () => {
    const { raiz, chamadas } = await montar("#/comerciais", { podeGerir: false, respostas: { cg_comissao_regras_ler: regras({ pode_gerir: false }) } });
    const dB = await abrir(raiz);
    expect(txt(dB)).toContain("Só leitura");
    expect(dB.querySelector("#cmGravar")).toBeNull();
    expect(dB.querySelector('[data-cm^="add"]')).toBeNull();
    expect(dB.querySelector('[data-cm^="usar"]')).toBeNull();
    expect([...dB.querySelectorAll("#cmF input, #cmF select, #cmF textarea")].every((i) => (i as HTMLInputElement).disabled)).toBe(true);
    // mostra a regra em vigor (a data dela)
    expect((dB.querySelector('[data-cm-f="desde"]') as HTMLInputElement).value).toBe(mesAtual());
    expect(chamadas.some((c) => c[0] === "cg_comissao_regras_gravar")).toBe(false);
  });

  it("simulador: espera 400 ms depois da última tecla e mostra «escalão X % → comissão Y €» e os 6 meses", async () => {
    const sim = { erro: null, exemplo: { venda: 10000, margem_eur: 3000, valor: 120, margem_pct: 30, escalao: { i: 1, de: 20, ate: null, taxa: 4 }, partes: [], motivo: null },
      meses: [{ mes: "2026-06", total: 50, n_negocios: 1, por_comercial: [] }, { mes: "2026-07", total: null, n_negocios: 2, por_comercial: null }] };
    const { raiz, chamadas } = await montar("#/comerciais", { respostas: { cg_comissao_regras_ler: regras(), cg_comissoes_simular: sim } });
    const dB = await abrir(raiz);
    await espera(450); // a simulação de quando a gaveta abriu
    const antes = chamadas.filter((c) => c[0] === "cg_comissoes_simular").length;
    expect(antes).toBe(1);
    escrever(dB.querySelector('[data-cm-ex="venda"]'), "1");
    await espera(100);
    escrever(dB.querySelector('[data-cm-ex="venda"]'), "10");
    await espera(100);
    escrever(dB.querySelector('[data-cm-ex="venda"]'), "10000");
    await espera(150);
    expect(chamadas.filter((c) => c[0] === "cg_comissoes_simular").length).toBe(antes);
    await espera(350);
    const sims = chamadas.filter((c) => c[0] === "cg_comissoes_simular");
    expect(sims.length).toBe(antes + 1);
    expect(sims[sims.length - 1]?.[1]).toMatchObject({ p_exemplo: { venda: 10000, margem_pct: 30 } });
    expect(txt(dB.querySelector("#cmSimEx"))).toMatch(/escalão 4 % → comissão 120,00\s€/);
    expect(txt(dB.querySelector("#cmSimMeses"))).toContain("junho de 2026");
  });
});
