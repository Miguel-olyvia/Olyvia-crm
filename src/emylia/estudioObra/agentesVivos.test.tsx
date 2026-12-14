// 14/12 (Rúben: «não parecem agentes»; «melhora esta UI»): o estado de cada agente, a próxima volta do robô, o texto das validações,
// o anel do feito e o «Validar N tarefas» do «Precisa de ti».
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { partesDoFeito } from "../obraOps";
import { agentesVivos, eValidacao, fraseDoGrupo, haQuanto, proximaVoltaServidor, quandoCurto } from "./agentesVivos";
import type { EstadoAgentes, Proposta } from "./agentes";
import { textoPorValidar } from "./planoVivo";
import { EstudioObra } from "./EstudioObra";
import { obraDeExemplo } from "./exemploObra";

afterEach(cleanup);

const prop = (id: string, agente: Proposta["agente"], titulo: string, extra: Partial<Proposta> = {}): Proposta =>
  ({ id, agente, nivel: "atencao", titulo, sub: "", acoes: [{ rot: "Ver", a: { k: "tarefa", ti: 0 } }], ...extra });

describe("o estado de cada agente", () => {
  const agora = new Date(2026, 11, 14, 10, 5);
  it("sem nada encontrado: a vigiar (a Aprendizagem, no degrau 0, a observar)", () => {
    const L = agentesVivos([], undefined, agora);
    expect(L).toHaveLength(6);
    expect(L.find((a) => a.id === "plano")).toMatchObject({ estado: "vigia", rotulo: "A vigiar" });
    expect(L.find((a) => a.id === "aprendizagem")).toMatchObject({ estado: "observa", rotulo: "A observar" });
    expect(L[0].frase).toMatch(/^Tudo em ordem: /);
  });
  it("as validações juntam-se numa frase e o agente pede decisão", () => {
    const P = [0, 1, 2].map((ti) => prop(`validar-${ti}`, "plano", `Tarefa ${ti} espera pela validação`, { ti }));
    const plano = agentesVivos(P, undefined, agora).find((a) => a.id === "plano")!;
    expect(plano).toMatchObject({ estado: "pede", rotulo: "Pede 3 decisões" });
    expect(plano.frase).toBe("3 tarefas por validar");
    expect(P.every(eValidacao)).toBe(true);
    expect(eValidacao(prop("atraso-2", "plano", "x"))).toBe(false);
  });
  it("o que se aplica sozinho diz quando; o que é só para saber diz que encontrou", () => {
    const visto = new Date(2026, 11, 14, 9, 0).toISOString();
    const e: EstadoAgentes = { vistos: { b: visto } };
    const auto = prop("b", "plano", "Dia sem ninguém", { auto: { acao: { k: "fecharBuraco", ini: 3, fim: 3 }, texto: "Antecipar" } });
    const plano = agentesVivos([auto], e, agora).find((a) => a.id === "plano")!;
    expect(plano).toMatchObject({ estado: "prazo", rotulo: "Aplica sozinho hoje às 18:00" });
    const info = agentesVivos([prop("r", "margem", "Horas", { info: true })], e, agora).find((a) => a.id === "margem")!;
    expect(info).toMatchObject({ estado: "encontrou", rotulo: "Encontrou 1 coisa" });
  });
  it("o que fez por último, sem os desfeitos", () => {
    const e: EstadoAgentes = { feitos: [
      { id: "f2", q: "2026-12-14T09:00:00Z", agente: "equipa", texto: "Desfeito", auto: true, quem: "Olyvia", antes: [], desfeito: "2026-12-14T09:30:00Z" },
      { id: "f1", q: "2026-12-13T09:00:00Z", agente: "equipa", texto: "Avisou o Luís", auto: true, quem: "Olyvia", antes: [] },
    ] };
    expect(agentesVivos([], e, agora).find((a) => a.id === "equipa")!.fez?.texto).toBe("Avisou o Luís");
  });
  it("frases e horas curtas", () => {
    expect(fraseDoGrupo({ tipo: "Tarefas atrasadas", n: 2, propostas: [] })).toBe("2 tarefas atrasadas");
    expect(quandoCurto(new Date(2026, 11, 15, 18, 0), agora)).toBe("amanhã às 18:00");
    expect(haQuanto(new Date(2026, 11, 14, 8, 0).toISOString(), agora)).toBe("há 2 h");
    expect(haQuanto(new Date(2026, 11, 14, 10, 4, 30).toISOString(), agora)).toBe("agora");
  });
});

describe("a próxima volta do robô (pg_cron aos 20 e aos 50)", () => {
  it("é aos 20 ou aos 50 minutos", () => {
    expect(proximaVoltaServidor(new Date(2026, 11, 14, 10, 5)).getMinutes()).toBe(20);
    expect(proximaVoltaServidor(new Date(2026, 11, 14, 10, 20)).getMinutes()).toBe(50);
    const d = proximaVoltaServidor(new Date(2026, 11, 14, 10, 55));
    expect([d.getHours(), d.getMinutes()]).toEqual([11, 20]);
  });
});

describe("textos que não se contradizem", () => {
  it("quem deu a tarefa por feita, com e sem técnico", () => {
    expect(textoPorValidar(null, 0)).toBe("Dada por feita, sem técnico e sem fotografias");
    expect(textoPorValidar(undefined, 2)).toBe("Dada por feita, sem técnico, com 2 fotografias");
    expect(textoPorValidar("Luís", 1)).toBe("Luís deu-a por feita, com 1 fotografia");
    expect(textoPorValidar("Luís", 0)).toBe("Luís deu-a por feita, sem fotografias");
  });
  it("o anel: todas terminadas e por validar dá 100% terminado e 0% validado", () => {
    const { d } = obraDeExemplo();
    const p = d.obra.plano!;
    const q = { ...p, tasks: p.tasks.map((t) => ({ ...t, exec: { ...(t.exec ?? { fotos: [], horas: 0 }), estado: "feita" as const, fotos: [] } })) } as typeof p;
    expect(partesDoFeito(q)).toEqual({ terminado: 1, validado: 0 });
  });
});

function montar(prep?: (d: ReturnType<typeof obraDeExemplo>["d"]) => void) {
  const { S, d } = obraDeExemplo();
  prep?.(d);
  const A = acoes(S, () => {}, (fn) => fn());
  let r: ReturnType<typeof render> | null = null;
  const ctx = { S, A, run: (fn: () => void) => { fn(); r?.rerender(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />); }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
  r = render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
  return { S, d };
}

describe("«Precisa de ti» com as validações juntas", () => {
  it("várias tarefas feitas: uma linha «Validar N tarefas», rever uma a uma, e validar todas com confirmação", () => {
    const { d } = montar((d) => {
      const p = d.obra.plano!;
      for (const t of p.tasks.slice(0, 3)) t.exec = { ...(t.exec ?? { fotos: [], horas: 0 }), estado: "feita", fotos: [] } as NonNullable<typeof t.exec>;
    });
    const hoje = screen.getByRole("region", { name: "Hoje na obra" });
    const n = d.obra.plano!.tasks.filter((t) => t.exec?.estado === "feita").length;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(within(hoje).getByText(`Validar ${n} tarefas`)).toBeTruthy();
    expect(within(hoje).queryByText(/sem deu-a/)).toBeNull();
    fireEvent.click(within(hoje).getByRole("button", { name: "Rever uma a uma" }));
    expect(within(within(hoje).getByRole("list", { name: `Validar ${n} tarefas` })).getAllByRole("button", { name: "Validar" })).toHaveLength(n);
    fireEvent.click(within(hoje).getByRole("button", { name: "Validar todas" }));
    fireEvent.click(within(hoje).getByRole("button", { name: `Sim, validar ${n}` }));
    expect(d.obra.plano!.tasks.filter((t) => t.exec?.estado === "feita")).toHaveLength(0);
  });
});
