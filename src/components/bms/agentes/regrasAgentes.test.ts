import { describe, expect, it } from "vitest";
import type { Cliente } from "@/lib/bms/tipos";
import type { DadosGestao } from "../gestao/contasGestao";
import { PASSOS_A_VER, agentes, momento, resumoDosAchados, type FontesAgentes } from "./regrasAgentes";
const cli = (id: string, x = {}) => ({ id, nome: `Cliente ${id}`, contacto_telefone: "912", contacto_email: null, ...x }) as Cliente;
const k = (id: string, x = {}) => ({ id, cliente_id: "a", titulo: "Avença", estado: "ativo", data_inicio: "2026-01-01", data_fim: null, tem_avenca: true, valor_avenca: 300, periodicidade_pagamento: "Mensal", ...x });
const g = (x = {}) => ({ contratos: [k("1", { data_fim: "2027-01-20" }), k("2", { valor_avenca: null, cliente_id: "b" }), k("3", { periodicidade_pagamento: "Trimestral" }), k("4", { estado: "terminado" })], faturas: [{ cliente_id: "a", contrato_id: "1", total: 369, vencimento: "2026-12-01", estado: "preparada", created_at: "2026-11-20T10:00:00Z", paga_em: null }],
  tarefas: [], custos: new Map(), estrelas: new Map(), hoje: "2026-12-30", marcadas: [{ cliente_id: "a", servico: "limpeza", inicio_previsto: "2026-12-30T10:00:00Z", estado: "atribuida" }, { cliente_id: "a", servico: "limpeza", inicio_previsto: "2027-01-04T10:00:00Z", estado: "por_atribuir" }], ...x }) as unknown as DadosGestao;
const f = (x: Partial<FontesAgentes> = {}): FontesAgentes => ({ gestao: g(), semCobrancas: false, clientes: [cli("a"), cli("b", { contacto_telefone: " " })], edificios: [], ativos: [{ nome: "AVAC", edificio_id: "e", estado: "avaria" }], porFechar: [], semArquivo: false, falhas: {}, ...x });
const de = (l: ReturnType<typeof agentes>, id: string) => l.find((a) => a.id === id)!;
describe("os agentes do Overview", () => {
  it("dizem só o que está na base", () => {
    const l = agentes(f()), t = (id: string) => de(l, id).achados.map((a) => a.texto.replace(/\s/g, " "));
    expect(t("contratos")).toEqual(["1 contrato acaba nos próximos 60 dias", "1 contrato ativo sem valor escrito", "As avenças ativas somam 400 € por mês"]); expect(de(l, "contratos").total).toBe(4);
    expect(t("cobrancas")).toEqual(["1 pagamento passou do prazo: 369 €", "369 € por receber", "1 contrato ainda não tem cobranças feitas aqui"]);
    expect(t("agenda")).toEqual(["1 serviço sem técnico nos próximos 28 dias", "1 serviço por fazer hoje"]); expect(t("equipamentos")[0]).toBe("1 equipamento precisa de atenção");
    expect(t("clientes")).toEqual(["1 cliente ativo sem telefone nem email", "2 clientes com contrato ativo"]);
    expect(resumoDosAchados(l).map((x) => x.achado.tom)).toEqual(["alerta", "alerta", "alerta", "aviso", "aviso", "aviso"]);
  });
  it("sem dados não inventam: a ler, vazio ou falhou", () => {
    const l = agentes(f({ gestao: null, ativos: [], falhas: { vendas: true } }));
    expect(momento(de(l, "contratos"), 3, 0).fase).toBe("a_ler"); expect(de(l, "contratos").achados).toEqual([]); expect(momento(de(l, "equipamentos"), 3, 0).fase).toBe("vazio"); expect(momento(de(l, "vendas"), 3, 0).fase).toBe("falhou");
  });
  it("a volta vai de um até todos os registos e acaba no que encontrou", () => {
    const a = { ...de(agentes(f()), "contratos"), total: 100 };
    expect(momento(a, 0, 0)).toMatchObject({ fase: "a_ver", vistos: 6 }); expect(momento(a, PASSOS_A_VER - 1, 0).vistos).toBe(100); expect(momento(a, PASSOS_A_VER, 0)).toMatchObject({ fase: "encontrou", parte: 1 });
    expect(momento({ ...a, total: 1 }, 0, 0).vistos).toBe(1); expect(momento(a, 0, 0, true).fase).toBe("encontrou");
  });
});
