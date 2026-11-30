// 30/11 (Rúben): o supervisor de obra. O gestor (negocios.obra.planear) escolhe-o; quem entra com a conta dessa pessoa, nessa obra e só
// nela, valida as tarefas, pede correção (sem mexer no plano), regista imprevistos e avisa o cliente. Mais nada.
import { afterEach, describe, expect, it } from "vitest";
import { obraDeExemplo } from "./exemploObra";
import { acoes, definirPessoaLigada, permDoCampo } from "../motor";
import { podeNaObra, souSupervisorDe } from "../supervisorObra";
import { candidatosSupervisor, telDe } from "./SupervisorDaObra";

afterEach(() => definirPessoaLigada(null));

/** A obra em curso do exemplo, com uma tarefa dada por feita, e as ações sem permissões de gestor (o papel do técnico). */
function comTarefaFeita() {
  const r = obraDeExemplo();
  const avisos: string[] = [];
  const A = acoes(r.S, (a) => avisos.push(a.msg), (fn) => fn());
  const p = r.d.obra.plano!;
  expect(p.estado).toBe("em curso");
  const ti = p.tasks.findIndex((t) => !t.exec && t.tec);
  p.tasks[ti].exec = { estado: "feita", horas: 2, fotos: [] } as never;
  return { ...r, A, avisos, p, ti };
}

describe("o supervisor de obra", () => {
  it("o gestor escolhe-o (com o nome e o telefone) e tira-o; sem negocios.obra.planear não", () => {
    const { d, A, S } = comTarefaFeita();
    A.role("tecnico");
    A.supervisorObra(d.id, { id: "p-sup", nome: "Ana Supervisora", tel: "912 345 678" });
    expect(d.f.supervisor_obra).toBeFalsy();
    A.role("operacoes");
    A.supervisorObra(d.id, { id: "p-sup", nome: "Ana Supervisora", tel: "912 345 678" });
    expect(d.f.supervisor_obra).toBe("p-sup");
    expect(d.f.supervisor_obra_nome).toBe("Ana Supervisora");
    expect(d.f.supervisor_obra_tel).toBe("912 345 678");
    expect(d.hist[0].t).toMatch(/Ana Supervisora é o supervisor de obra/);
    A.supervisorObra(d.id, null);
    expect(d.f.supervisor_obra).toBeFalsy();
    expect(d.f.supervisor_obra_nome).toBeFalsy();
    expect(S.role).toBe("operacoes");
    // as três respostas pedem a permissão de quem planeia (como no servidor)
    expect(permDoCampo("supervisor_obra")).toBe("obra.planear");
    expect(permDoCampo("supervisor_obra_tel")).toBe("obra.planear");
  });

  it("valida a tarefa feita na obra dele, com o nome dele no registo", () => {
    const { d, A, p, ti } = comTarefaFeita();
    d.f.supervisor_obra = "p-sup";
    A.role("tecnico");
    // sem ser a pessoa da conta: não valida
    A.validarTarefa(d.id, ti);
    expect(p.tasks[ti].exec!.estado).toBe("feita");
    definirPessoaLigada({ id: "p-sup", nome: "Ana Supervisora" });
    expect(souSupervisorDe(d)).toBe(true);
    A.validarTarefa(d.id, ti);
    expect(p.tasks[ti].exec!.estado).toBe("validada");
    expect(p.tasks[ti].exec!.envios!.at(-1)!.quem).toBe("Ana Supervisora");
    expect(d.obra.diario!.at(-1)!.quem).toBe("Ana Supervisora");
  });

  it("noutra obra não é supervisor: não valida", () => {
    const { d, A, p, ti } = comTarefaFeita();
    d.f.supervisor_obra = "outra-pessoa";
    definirPessoaLigada({ id: "p-sup", nome: "Ana Supervisora" });
    A.role("tecnico");
    A.validarTarefa(d.id, ti);
    expect(p.tasks[ti].exec!.estado).toBe("feita");
  });

  it("pede correção sem a tarefa nova (o plano não muda)", () => {
    const { d, A, p, ti } = comTarefaFeita();
    d.f.supervisor_obra = "p-sup";
    definirPessoaLigada({ id: "p-sup", nome: "Ana Supervisora" });
    A.role("tecnico");
    const n = p.tasks.length;
    A.pedirCorrecao(d.id, ti, "Junta torta", { horas: 4 });
    expect(p.tasks.length).toBe(n);
    expect(p.tasks[ti].exec!.estado).toBe("corrigir");
    expect(p.tasks[ti].exec!.motivo).toBe("Junta torta");
  });

  it("regista um imprevisto e avisa o cliente; o atraso fica um pedido ao gestor", () => {
    const { d, A, p, ti } = comTarefaFeita();
    d.f.supervisor_obra = "p-sup";
    definirPessoaLigada({ id: "p-sup", nome: "Ana Supervisora" });
    A.role("comercial"); // um papel sem as permissões da obra
    const fim = JSON.stringify(p.tasks.map((t) => [t.dia, t.dur]));
    const id = A.registarImprevisto(d.id, { texto: "Cano roto", onde: "Cozinha", grav: "atrasa", tarefas: [ti], dias: 2 });
    expect(id).toBeTruthy();
    const im = d.obra.imprevistos!.find((x) => x.id === id)!;
    expect(im.pedido).toBe("pendente");
    expect(im.quem).toBe("Ana Supervisora");
    expect(JSON.stringify(p.tasks.map((t) => [t.dia, t.dur]))).toBe(fim);
    A.avisarClienteObra(d.id, "Amanhã a equipa chega às 9h.");
    expect(d.obra.alteracoes![0].avisoCliente).toBe("Amanhã a equipa chega às 9h.");
    expect(d.obra.alteracoes![0].quem).toBe("Ana Supervisora");
  });

  it("as permissões do ecrã: o papel de sempre ou o supervisor da obra", () => {
    const d = { f: { supervisor_obra: "p-sup" } as Record<string, string | undefined> };
    expect(podeNaObra("comercial", d, "validar", null)).toBe(false);
    expect(podeNaObra("comercial", d, "validar", "p-sup")).toBe(true);
    expect(podeNaObra("comercial", d, "imprevistos", "p-sup")).toBe(true);
    expect(podeNaObra("operacoes", d, "cliente", null)).toBe(true);
  });
});

describe("o cartão do supervisor", () => {
  it("os cargos de supervisão primeiro; procura pelo nome ou cargo, sem acentos", () => {
    const L = [
      { id: "1", nome: "Zé Pedreiro", cargo: "Técnico de obra", tel: null },
      { id: "2", nome: "Otaniel Sá", cargo: "Supervisor de obra", tel: "912345678" },
      { id: "3", nome: "Ana Encarregada", cargo: "Encarregada geral", tel: null },
    ];
    const c = candidatosSupervisor(L, "");
    expect(c.supervisao.map((x) => x.id)).toEqual(["3", "2"]);
    expect(c.outras.map((x) => x.id)).toEqual(["1"]);
    expect(candidatosSupervisor(L, "otaniel sa").supervisao.map((x) => x.id)).toEqual(["2"]);
    expect(candidatosSupervisor(L, "tecnico").outras.map((x) => x.id)).toEqual(["1"]);
  });
  it("o telefone para ligar: só com 9 dígitos ou mais", () => {
    expect(telDe("912 345 678")).toBe("912345678");
    expect(telDe("+351 912 345 678")).toBe("+351912345678");
    expect(telDe("12 34")).toBeNull();
    expect(telDe(null)).toBeNull();
  });
});
