// 27/11 (Rúben: «passa todos os negócios que importamos via contrato para o arranque de obra»): levar um negócio com a proposta aceite
// até à obra em curso, pelas ações da app. Aqui com o motor do protótipo (sem base): a assinatura e os materiais são simulados.
import { describe, expect, it, vi } from "vitest";
import { acoes, seed } from "../motor";
import { levarAoArranque, lerNumeros, valorDeTeste, type DependenciasArranque } from "./levarAoArranque";
import { obraParaMotor } from "../importarObra/ligar";
import type { ObraLida } from "../importarObra/tipos";

const lida = (): ObraLida => ({
  cliente: { nome: "Cliente Importado", telefone: "910 000 000", email: "importado@exemplo.pt", rua: "Rua do Teste 1", codigo_postal: "4000 001", localidade: "Porto" },
  referencias: { proposta: null, contrato: null, processo: "MD 9999" },
  divisoes: [{ nome: "Casa de banho", tipo: "casa de banho", area_m2: 4, pe_direito_m: 2.4, pavimento_m2: 5, revestimento_m2: 20, escolhas: null, notas: null }],
  linhas: [], totais: {}, pagamento: [], prazo_dias_uteis: null, resumo: null, avisos: [],
} as unknown as ObraLida);

function montar() {
  const S = seed();
  const d = S.deals.find((x) => x.id === 1031)!;
  const A = acoes(S, () => {}, (fn) => fn());
  A.aceitar(d.id);
  const dep: DependenciasArranque = {
    S, A, run: (fn) => fn(), esperarGravacao: async () => {}, reler: async () => {}, hoje: () => "2026-11-27",
    prepararMinuta: vi.fn(async () => {}),
    assinarContrato: vi.fn(async (x) => { A.assinar(x.id); }),
    garantirMateriais: vi.fn(async () => {}),
  };
  return { S, d, A, dep };
}

describe("levar até ao arranque (teste)", () => {
  it("da proposta aceite à obra em curso, pelos passos da app", async () => {
    const { S, d, dep } = montar();
    const passos: string[] = [];
    const r = await levarAoArranque(dep, d.id, (t) => passos.push(t));
    expect(dep.prepararMinuta).toHaveBeenCalled();
    expect(dep.assinarContrato).toHaveBeenCalled();
    expect(passos).toEqual(expect.arrayContaining(["contrato assinado (teste)", "fatura registada", "1.º pagamento validado", "medidas aceites", "plano aprovado"]));
    expect(S.deals.find((x) => x.id === d.id)!.fin.pago).toBe(true);
    // no protótipo a obra pode arrancar (sem a prontidão real) ou parar num passo; nunca fica num ciclo
    expect(r.feito.length).toBeLessThanOrEqual(14);
    if (!r.ok) expect(r.ficou).toBeTruthy();
  });
  it("sem proposta aceite não faz nada", async () => {
    const S = seed();
    const d = S.deals.find((x) => x.orc && !x.orc.aceite)!;
    const A = acoes(S, () => {}, (fn) => fn());
    const r = await levarAoArranque({ S, A, run: (fn) => fn(), esperarGravacao: async () => {}, reler: async () => {}, hoje: () => "2026-11-27",
      prepararMinuta: vi.fn(), assinarContrato: vi.fn(), garantirMateriais: vi.fn() }, d.id);
    expect(r).toMatchObject({ ok: false, ficou: "a proposta ainda não está aceite", feito: [] });
  });
  it("lê os números (intervalos e listas) e os valores de teste", () => {
    expect(lerNumeros("1017-1020, 1015 1017")).toEqual([1017, 1018, 1019, 1020, 1015]);
    expect(valorDeTeste({ k: "condominio", l: "", t: "sim_nao" }, "2026-11-27", "condominio")).toBe("Sim");
    expect(valorDeTeste({ k: "multa", l: "", t: "sim_nao" }, "2026-11-27", "multa")).toBe("Não");
    expect(valorDeTeste({ k: "x", l: "", t: "escolha", op: ["A", "B"] }, "2026-11-27", "x")).toBe("A");
  });
  it("refazer o plano (8/12, como na Schroeder): gera outra vez do orçamento, sem técnicos, e volta a levar", async () => {
    const { S, d, dep } = montar();
    await levarAoArranque(dep, d.id);
    const p0 = S.deals.find((x) => x.id === d.id)!.obra.plano!;
    expect(p0).toBeTruthy();
    // uma mudança à mão que o refazer tira
    p0.tasks[0].nomeObra = "MUDADA À MÃO";
    const passos: string[] = [];
    const r = await levarAoArranque(dep, d.id, (t) => passos.push(t), { refazerPlano: true });
    const dd = S.deals.find((x) => x.id === d.id)!;
    expect(passos[0]).toMatch(/^plano refeito do orçamento \(\d+ tarefas, técnicos escolhidos depois\)$/);
    expect(dd.f.tecnicos_depois).toBe("Sim");
    expect(dd.obra.plano!.tasks.some((t) => t.nomeObra === "MUDADA À MÃO")).toBe(false);
    expect(dd.obra.plano!.tasks.every((t) => !t.tec)).toBe(true);
    if (!r.ok) expect(r.ficou).toBeTruthy();
  });
  it("obra importada (Operações à parte, 9/12): plano refeito sem técnicos e arrancada sem fatura nem pagamento de teste", async () => {
    const S = seed(); S.role = "direcao";
    const A = acoes(S, () => {}, (fn) => fn());
    const o = lida();
    const id = A.importarObra(obraParaMotor(o, [], { inicio: "2026-12-14", semContrato: true }));
    expect(id).toBeGreaterThan(0);
    const dep: DependenciasArranque = {
      S, A, run: (fn) => fn(), esperarGravacao: async () => {}, reler: async () => {}, hoje: () => "2026-12-09",
      prepararMinuta: vi.fn(async () => {}), assinarContrato: vi.fn(async () => {}), garantirMateriais: vi.fn(async () => {}),
    };
    const passos: string[] = [];
    const r = await levarAoArranque(dep, id, (t) => passos.push(t), { refazerPlano: true });
    const d = S.deals.find((x) => x.id === id)!;
    expect(passos[0]).toMatch(/^plano refeito do orçamento/);
    expect(passos).not.toContain("fatura registada");
    expect(passos).not.toContain("1.º pagamento validado");
    expect(d.fin.fatura).toBeNull();
    expect(d.f.tecnicos_depois).toBe("Sim");
    expect(r).toMatchObject({ ok: true, ficou: "obra em curso" });
    expect(d.obra.plano!.estado).toBe("em curso");
    expect(dep.prepararMinuta).not.toHaveBeenCalled();
  });
  it("não refaz um plano com tarefas começadas", async () => {
    const { S, d, dep } = montar();
    await levarAoArranque(dep, d.id);
    const p0 = S.deals.find((x) => x.id === d.id)!.obra.plano!;
    (p0.tasks[0] as { exec?: unknown }).exec = { estado: "em curso" };
    const r = await levarAoArranque(dep, d.id, undefined, { refazerPlano: true });
    expect(r).toMatchObject({ ok: false, ficou: "o plano já tem tarefas começadas: não se refaz" });
  });
});
