// 2/12 (Rúben: «quando ajustar um serviço que esteja associado a uma obra deve perguntar se quero manter na obra como estava ou alterar»).
import { afterEach, describe, expect, it } from "vitest";
import { porFixar, listaMicro } from "./microtarefas";
import { definirMicrotarefasServicos } from "./real/microtarefasServico";
import { obraDeExemplo } from "./estudioObra/exemploObra";
import { aplicarNaObra, tarefasComServico, type ObraComServico } from "./servicoNasObras";

afterEach(() => definirMicrotarefasServicos(null));

function obraCom() {
  const { S, d } = obraDeExemplo();
  const p = d.obra.plano!;
  // uma tarefa só com o seu serviço (sem outra tarefa do mesmo serviço) e sem marcas
  const ti = p.tasks.findIndex((t, i) => !t.exec && t.svcs[0] && p.tasks.filter((x) => x.svcs[0] === t.svcs[0]).length === 1 && i >= 0);
  const t = p.tasks[ti];
  delete t.micro; delete t.microMao;
  const sid = t.svcs[0];
  const o: ObraComServico = { negocioId: "n1", codigo: "OB-1", obra: d.obra, tarefas: tarefasComServico(p, sid) };
  return { S, d, p, t, ti, sid, o };
}

describe("o serviço mudou no Catálogo: manter ou atualizar nas obras", () => {
  it("encontra a tarefa com o serviço (não as de um MO Modelo)", () => {
    const { p, ti, sid } = obraCom();
    expect(tarefasComServico(p, sid)).toEqual([ti]);
    // duas tarefas do mesmo serviço (um «MO Modelo»): a lista do serviço não conta nelas
    p.tasks.push({ ...p.tasks[ti], nome: "Outra parte" });
    expect(tarefasComServico(p, sid)).toEqual([]);
  });

  it("manter: a obra fica com a lista que tinha, mesmo depois de o serviço mudar", () => {
    const { S, p, t, sid, o } = obraCom();
    definirMicrotarefasServicos({ [sid]: [{ nome: "Proteger", horas: 1, checklist: [] }, { nome: "Partir", horas: 3, checklist: [] }] });
    expect(listaMicro(t, S, p).map((m) => m.n)).toEqual(["Proteger", "Partir"]);
    expect(aplicarNaObra(o, "manter", "Serviço", S)).toBe(1);
    // o serviço muda depois
    definirMicrotarefasServicos({ [sid]: [{ nome: "Só uma", horas: 2, checklist: [] }] });
    expect(t.microFixa).toBe(true);
    expect(listaMicro(t, S, p).map((m) => m.n)).toEqual(["Proteger", "Partir"]);
    // o Catálogo (abrir o Estúdio, «Atualizar as microtarefas das obras») já não a muda
    expect(porFixar(t, S, p)).toBeNull();
    // fica no histórico do plano
    expect(o.obra.mudancasPlano?.[0]?.acao).toBe("servicoManter");
  });

  it("atualizar: a obra passa à lista nova e sai de «como estava»", () => {
    const { S, p, t, sid, o } = obraCom();
    t.micro = [{ id: 0, n: "Velha", h: 5 }]; t.microFixa = true;
    definirMicrotarefasServicos({ [sid]: [{ nome: "Nova A", horas: 1, checklist: [] }, { nome: "Nova B", horas: 2, checklist: ["Ver a base"] }] });
    expect(aplicarNaObra(o, "atualizar", "Serviço", S)).toBe(1);
    expect(t.microFixa).toBeUndefined();
    expect(listaMicro(t, S, p).map((m) => m.n)).toEqual(["Nova A", "Nova B"]);
    expect(o.obra.mudancasPlano?.[0]?.acao).toBe("servicoAtualizar");
  });

  it("atualizar com marcas do técnico: as marcadas ficam e as novas juntam-se", () => {
    const { S, p, t, sid, o } = obraCom();
    t.micro = [{ id: 0, n: "Partir", h: 3 }, { id: 1, n: "Limpar", h: 1 }];
    t.exec = { estado: "em curso", passos: [0] } as unknown as NonNullable<typeof t.exec>;
    definirMicrotarefasServicos({ [sid]: [{ nome: "Proteger", horas: 1, checklist: [] }, { nome: "Partir tudo", horas: 3, checklist: [] }, { nome: "Varrer", horas: 1, checklist: [] }] });
    aplicarNaObra(o, "atualizar", "Serviço", S);
    const L = listaMicro(t, S, p);
    expect(L.find((m) => m.id === 0)?.n).toBe("Partir"); // a marcada fica como está
    expect(L.map((m) => m.n)).toContain("Varrer");
  });

  it("sem mudanças, não regista nada", () => {
    const { S, o } = obraCom();
    expect(aplicarNaObra(o, "atualizar", "Serviço", S)).toBe(0);
    expect(o.obra.mudancasPlano ?? []).toHaveLength(0);
  });
});
