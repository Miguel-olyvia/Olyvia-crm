// 30/11 (Rúben: «uma tarefa que já iniciou […] devemos ter a capacidade de alterar a duração, mesmo que a tarefa esteja ongoing, depois
// […] aquilo ajusta-se tudo automaticamente»): a duração de uma tarefa começada muda, o início não, e as seguintes andam com ela.
import { describe, expect, it } from "vitest";
import { acoes } from "../motor";
import { obraDeExemplo } from "./exemploObra";

function obra() {
  const { S, d } = obraDeExemplo();
  const avisos: string[] = [];
  const A = acoes(S, (a) => avisos.push(a.msg), (fn) => fn());
  return { d, A, p: d.obra.plano!, avisos };
}

describe("a duração de uma tarefa já começada", () => {
  it("encurta (não antes de hoje), mantém as horas e puxa as seguintes", () => {
    const { d, A, p } = obra();
    const ti = p.tasks.findIndex((t) => t.exec && t.exec.estado !== "validada" && t.exec.estado !== "feita" && t.dia <= p.dia);
    expect(ti).toBeGreaterThanOrEqual(0);
    const t = p.tasks[ti];
    t.dur = p.dia - t.dia + 6; // dá margem para encurtar
    const dia0 = t.dia, h0 = t.h, fim0 = t.dia + t.dur;
    const seg = p.tasks.findIndex((x, i) => i !== ti && !x.exec && x.dia >= fim0);
    p.tasks.push({ ...p.tasks[ti], nome: "Depois", exec: undefined, dia: fim0, dur: 1 });
    const depois = p.tasks.length - 1;
    A.ajustarTarefa(d.id, ti, { dur: t.dur - 3 });
    expect(t.dia).toBe(dia0);
    expect(t.dur).toBe(p.dia - dia0 + 3);
    expect(t.h).toBe(h0);
    expect(p.tasks[depois].dia).toBe(fim0 - 3);
    if (seg >= 0) expect(p.tasks[seg].dia).toBeLessThan(fim0 + 1);
    // não acaba antes de hoje
    A.ajustarTarefa(d.id, ti, { dur: 1 });
    expect(t.dur).toBe(Math.max(1, p.dia - dia0 + 1));
  });
  it("o início de uma tarefa começada continua sem mexer", () => {
    const { d, A, p, avisos } = obra();
    const ti = p.tasks.findIndex((t) => t.exec && t.exec.estado !== "validada" && t.dia <= p.dia);
    const dia0 = p.tasks[ti].dia;
    A.ajustarTarefa(d.id, ti, { dia: dia0 + 2 });
    expect(p.tasks[ti].dia).toBe(dia0);
    expect(avisos).toContain("Esta tarefa já começou");
  });
});
