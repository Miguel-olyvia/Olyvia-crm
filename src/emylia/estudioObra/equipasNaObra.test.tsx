// 27/11: as equipas no Estúdio da obra. «Trazer para esta obra» passa as tarefas por começar para os membros do ofício certo (o menos
// carregado), deixa as dos outros ofícios e as começadas; e o bloco mostra as equipas, cria e associa.
import { describe, expect, it } from "vitest";
import { obraDeExemplo } from "./exemploObra";
import { TECS, acoes } from "../motor";
import { tecnicosDoOficio } from "../preparacaoObra";
import { estadoVivo } from "./planoVivo";

describe("associar uma equipa à obra", () => {
  it("passa as tarefas por começar do ofício da equipa para os membros; as outras ficam", () => {
    const { S, d } = obraDeExemplo();
    const avisos: string[] = [];
    const A = acoes(S, (a) => avisos.push(a.msg), (fn) => fn());
    A.role("operacoes");
    const p = d.obra.plano!;
    const hoje = p.estado === "em curso" ? p.dia : 0;
    const porComecar = p.tasks.map((t, ti) => ({ t, ti })).filter(({ t }) => !t.exec && t.dia >= hoje && estadoVivo(t, p) !== "validada");
    const alvo = porComecar.find(({ t }) => tecnicosDoOficio(t).length > 0)!;
    expect(alvo).toBeTruthy();
    // uma equipa com um colega do ofício que ainda não está na tarefa (cópia de um técnico, só para o teste)
    const base = TECS.find((x) => x.id === alvo.t.tec) ?? tecnicosDoOficio(alvo.t)[0];
    TECS.push({ ...base, id: "t-equipa-teste", n: "Membro Teste", feriasDatas: [] } as typeof base);
    try {
      const antes = p.tasks.map((t) => t.tec);
      const n = A.associarEquipa(d.id, { nome: "Equipa Teste", membros: ["t-equipa-teste"] });
      expect(n).toBeGreaterThan(0);
      expect(p.tasks[alvo.ti].tec).toBe("t-equipa-teste");
      // as começadas e as de outros ofícios não mudam
      p.tasks.forEach((t, ti) => {
        const doOficio = tecnicosDoOficio(t).some((x) => x.id === "t-equipa-teste");
        if (t.exec || !doOficio) expect(t.tec).toBe(antes[ti]);
      });
      expect(avisos.at(-1)).toMatch(/Equipa Teste na obra|O plano mudou/);
      // outra vez: nada a mudar
      expect(A.associarEquipa(d.id, { nome: "Equipa Teste", membros: ["t-equipa-teste"] })).toBe(0);
    } finally { TECS.splice(TECS.findIndex((x) => x.id === "t-equipa-teste"), 1); }
  });
});

describe("a proposta de distribuição da equipa", () => {
  it("cada membro só recebe as tarefas do seu ofício; as outras ficam com quem as tinha (sem generalista na equipa)", async () => {
    const { propostaDeEquipa } = await import("../motor");
    const { S, d } = obraDeExemplo();
    void S;
    const p = d.obra.plano!;
    const hoje = p.estado === "em curso" ? p.dia : 0;
    const porComecar = p.tasks.filter((t) => !t.exec && t.dia >= hoje && estadoVivo(t, p) !== "validada" && estadoVivo(t, p) !== "feita").length;
    const membros = [...new Set(p.tasks.map((t) => t.tec).filter((x): x is string => !!x))].slice(0, 2);
    const L = propostaDeEquipa(p, membros);
    expect(L.length).toBeLessThanOrEqual(porComecar);
    expect(L.every((x) => membros.includes(x.para))).toBe(true);
    // os membros têm ofício: nenhuma tarefa fora do ofício deles
    expect(L.every((x) => x.doOficio && tecnicosDoOficio(p.tasks[x.ti]).some((y) => y.id === x.para))).toBe(true);
    // não muda o plano
    expect(p.tasks.map((t) => t.tec)).toEqual(obraDeExemplo().d.obra.plano!.tasks.map((t) => t.tec));
  });
});

describe("28/11: o técnico de um ofício (ex.: gás) não fica com o trabalho dos outros", () => {
  it("com um generalista na equipa, as tarefas sem ofício vão para ele; o especialista só recebe as do seu", async () => {
    const { propostaDeEquipa } = await import("../motor");
    const { d } = obraDeExemplo();
    const p = d.obra.plano!;
    TECS.push({ id: "t-geral", n: "Geral Teste", sk: "", ferias: [] } as never);
    try {
      const especialista = [...new Set(p.tasks.map((t) => t.tec).filter((x): x is string => !!x))][0];
      const L = propostaDeEquipa(p, [especialista, "t-geral"]);
      for (const x of L) {
        if (x.para === especialista) expect(tecnicosDoOficio(p.tasks[x.ti]).some((y) => y.id === especialista)).toBe(true);
        if (!x.doOficio) expect(x.para).toBe("t-geral");
      }
      // só o especialista: nada fora do ofício dele
      expect(propostaDeEquipa(p, [especialista]).every((x) => x.doOficio)).toBe(true);
    } finally { TECS.splice(TECS.findIndex((x) => x.id === "t-geral"), 1); }
  });
});

describe("29/11: uma equipa não substitui outra; pode entrar como reserva", () => {
  it("as tarefas que estão com alguém de outra equipa ficam com ela, a não ser que se peça", async () => {
    const { propostaDeEquipa } = await import("../motor");
    const { definirEquipasObra } = await import("../equipa/equipasObra");
    const { d } = obraDeExemplo();
    const p = d.obra.plano!;
    const hoje = p.estado === "em curso" ? p.dia : 0;
    const porComecar = (t: (typeof p.tasks)[number]) => !t.exec && t.dia >= hoje && estadoVivo(t, p) === "por começar";
    const dono = p.tasks.find((t) => t.tec && porComecar(t) && tecnicosDoOficio(t).some((x) => x.id === t.tec))!.tec!;
    const doDono = p.tasks.filter((t) => t.tec === dono && porComecar(t)).map((t) => p.tasks.indexOf(t));
    // outro técnico do mesmo ofício, numa equipa à parte
    TECS.push({ ...(TECS.find((x) => x.id === dono) as object), id: "t-outro", n: "Outro Teste" } as never);
    definirEquipasObra([{ id: "eq-dona", nome: "Dona", membros: [dono], ativa: true }, { id: "eq-nova", nome: "Nova", membros: ["t-outro"], ativa: true }], "local");
    try {
      const sem = propostaDeEquipa(p, ["t-outro"]);
      expect(sem.some((x) => doDono.includes(x.ti))).toBe(false);
      const com = propostaDeEquipa(p, ["t-outro"], { tirarDeOutras: true });
      expect(com.some((x) => doDono.includes(x.ti))).toBe(true);
    } finally {
      definirEquipasObra([], "local");
      TECS.splice(TECS.findIndex((x) => x.id === "t-outro"), 1);
    }
  });

  it("a equipa entra e sai da reserva sem mexer nas tarefas", () => {
    const { S, d } = obraDeExemplo();
    const A = acoes(S, () => {}, (fn) => fn());
    A.role("operacoes");
    const antes = d.obra.plano!.tasks.map((t) => t.tec);
    A.equipaReserva(d.id, { id: "eq-x", nome: "Equipa X" }, true);
    expect(d.obra.equipasReserva).toEqual(["eq-x"]);
    A.equipaReserva(d.id, { id: "eq-x", nome: "Equipa X" }, false);
    expect(d.obra.equipasReserva).toEqual([]);
    expect(d.obra.plano!.tasks.map((t) => t.tec)).toEqual(antes);
  });
});
