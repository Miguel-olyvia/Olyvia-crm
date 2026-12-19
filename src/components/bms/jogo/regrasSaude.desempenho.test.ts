import { describe, expect, it } from "vitest";
import { calcularSaude, type AtivoSaude, type DadosSaude, type PedidoSaude, type RotinaSaude, type TarefaSaude } from "./regrasSaude";

/** Um edifício grande e determinístico: 100 ativos, 20 rotinas, 3000 tarefas e 50 pedidos. */
export function edificioGrande(): DadosSaude {
  const agora = new Date("2026-12-18T12:00:00Z");
  const tipos = ["equipamento", "espaco", "posto"] as const;
  const crit = ["alta", "media", "baixa"] as const;
  const ativos: AtivoSaude[] = Array.from({ length: 100 }, (_, i) => ({
    id: `a${i}`, edificio_id: "e1", nome: `Ativo ${i}`, tipo: tipos[i % 3]!, estado: i % 37 === 0 ? "avaria" : "ok", criticidade: crit[i % 3]!,
    piso: `Piso ${i % 4}`, espaco_id: i % 3 === 0 ? `a${i + 1}` : null, pos_x: i % 7 === 0 ? null : i, categoria: "AVAC", marca: i % 5 ? "M" : null,
    modelo: "X", uso: "Copa", area_m2: 10, tipo_posto: "rececao", horario: "9-18",
  }));
  const freqs = ["diaria", "semanal", "quinzenal", "mensal", "trimestral", "semestral", "anual"] as const;
  const servicos = ["manutencao", "limpeza", "concierge"] as const;
  const rotinas: RotinaSaude[] = Array.from({ length: 20 }, (_, i) => ({
    id: `r${i}`, edificio_id: "e1", ativo_id: i < 4 ? null : `a${(i * 5) % 100}`, servico: servicos[i % 3]!, frequencia: freqs[i % 7]!,
    dias_semana: i % 7 === 0 ? [1, 2, 3, 4, 5] : [], data_inicio: "2026-03-01", data_fim: null, ativa: true,
  }));
  const tarefas: TarefaSaude[] = Array.from({ length: 3000 }, (_, i) => ({
    id: `t${i}`, ativo_id: i % 2 ? `a${i % 100}` : null, rotina_id: `r${i % 20}`, pedido_id: null, servico: servicos[i % 3]!,
    estado: i % 10 === 0 ? "atribuida" : "concluida", checkout_em: i % 10 === 0 ? null : new Date(agora.getTime() - (i % 290) * 86_400_000 - 3_600_000).toISOString(),
  }));
  const pedidos: PedidoSaude[] = Array.from({ length: 50 }, (_, i) => ({
    id: `p${i}`, ativo_id: `a${(i * 3) % 100}`, tipo: i % 2 ? "avaria" : "rotina_nova", titulo: `P${i}`, estado: i % 4 === 0 ? "recusado" : "recebido",
    origem: "portal", pre_visualizacao: false, tarefa_id: null, respondido_em: null, resposta_pre_visualizacao: false,
    created_at: new Date(agora.getTime() - i * 3 * 86_400_000).toISOString(), updated_at: new Date(agora.getTime() - i * 86_400_000).toISOString(),
  }));
  return { agora, ativos, rotinas, tarefas, pedidos };
}

describe("desempenho", () => {
  it("calcularSaude com 100 ativos, 20 rotinas, 3000 tarefas e 50 pedidos fica abaixo de 250 ms", () => {
    const d = edificioGrande();
    calcularSaude(d); // aquecer
    const vezes = 5;
    const t0 = performance.now();
    for (let i = 0; i < vezes; i++) calcularSaude(d);
    const ms = (performance.now() - t0) / vezes;
    console.log(`calcularSaude (edifício grande): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(250);
  });

  it("no edifício grande, os pontos das sugestões batem com a conta refeita com os dados mudados", () => {
    const d = edificioGrande();
    const s = calcularSaude(d);
    expect(s.sugestoes.length).toBeGreaterThan(0);
    for (const sug of s.sugestoes) {
      let mudado: DadosSaude;
      // «atrasado» e «rotina» estão comparadas com a conta refeita em regrasSaude.test.ts (com dados pequenos e exatos)
      if (sug.id.startsWith("atrasado:") || sug.id.startsWith("rotina:")) continue;
      if (sug.id.startsWith("problema:")) {
        const id = sug.ativoId;
        mudado = id
          ? { ...d, pedidos: d.pedidos.filter((p) => !(p.ativo_id === id && p.tipo === "avaria" && p.estado !== "recusado")), ativos: d.ativos.map((a) => (a.id === id ? { ...a, estado: "ok" as const } : a)) }
          : d;
      } else if (sug.tipo === "lugar") {
        mudado = { ...d, ativos: d.ativos.map((a) => ({ ...a, pos_x: a.pos_x ?? 1 })) };
      } else if (sug.tipo === "dados") {
        mudado = { ...d, ativos: d.ativos.map((a) => ({ ...a, marca: a.marca ?? "M" })) };
      } else continue;
      expect(calcularSaude(mudado).valor - s.valor, sug.id).toBe(sug.pontos);
    }
  });
});
