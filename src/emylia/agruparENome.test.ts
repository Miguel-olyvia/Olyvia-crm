// 30/11 (Ricardo: «vamos ter sempre de agrupar: canalização é igual seja para casa de banho ou cozinha; eletricidade igual»; «não consigo
// mudar o nome das tarefas»): os planos novos nascem com as tarefas do mesmo ofício seguidas, e o nome muda-se só nessa obra.
import { describe, expect, it } from "vitest";
import { acoes, type Plano, type Tarefa } from "./motor";
import { agruparPorOficio } from "./preparacaoObra";
import { ordemDasTarefas } from "./ordemPlano";
import { nomeDaTarefa, nomeNoPlano } from "./estudioObra/planoVivo";
import { obraDeExemplo } from "./estudioObra/exemploObra";

const tarefa = (nome: string, sk: string, dia: number, fase = 2): Tarefa => ({ nome, svcs: [], dia, dur: 1, sk, h: 8, tec: null, fase });
const nomes = (p: Pick<Plano, "tasks">) => ordemDasTarefas(p).map((i) => p.tasks[i].nome);

describe("agrupar por ofício nos planos novos", () => {
  it("as tarefas do mesmo ofício ficam seguidas na fase, sem mudar as datas", () => {
    const p = { tasks: [
      tarefa("Canalização · wc", "Canalizador", 0), tarefa("Eletricidade · wc", "Eletricista", 0), tarefa("Eletricidade · cozinha", "Eletricista", 1),
      tarefa("Canalização e gás · cozinha", "Canalizador", 1), tarefa("Quadro elétrico", "Eletricista", 2), tarefa("Deslocação", "Canalizador", 2),
      tarefa("Demolição", "Servente", 0, 1),
    ] };
    const dias = p.tasks.map((t) => t.dia);
    agruparPorOficio(p);
    expect(nomes(p)).toEqual(["Demolição", "Canalização · wc", "Canalização e gás · cozinha", "Deslocação", "Eletricidade · wc", "Eletricidade · cozinha", "Quadro elétrico"]);
    expect(p.tasks.map((t) => t.dia)).toEqual(dias);
    expect(p.tasks[6].ordem).toBeUndefined(); // a fase 1 não mudou: fica sem ordem marcada
  });

  it("uma fase já agrupada fica como está", () => {
    const p = { tasks: [tarefa("A", "Eletricista", 0), tarefa("B", "Eletricista", 1), tarefa("C", "Canalizador", 2)] };
    agruparPorOficio(p);
    expect(p.tasks.every((t) => t.ordem === undefined)).toBe(true);
  });
});

describe("o nome da tarefa só nesta obra", () => {
  it("muda o nome que se mostra, guarda o do serviço e repõe-se", () => {
    const { S, d } = obraDeExemplo();
    const A = acoes(S, () => {}, (fn) => fn());
    A.role("operacoes");
    const p = d.obra.plano!, t = p.tasks[1], servico = t.nome;
    expect(A.renomearTarefa(d.id, 1, "  Canalização   (wc e cozinha) ")).toBe(true);
    expect(t.nome).toBe(servico);
    expect(t.nomeObra).toBe("Canalização (wc e cozinha)");
    expect(nomeNoPlano(p, t)).toBe("Canalização (wc e cozinha)");
    expect(nomeDaTarefa(t)).toBe("Canalização (wc e cozinha)");
    expect(A.renomearTarefa(d.id, 1, "Canalização (wc e cozinha)")).toBe(false);
    expect(A.renomearTarefa(d.id, 1, "")).toBe(true);
    expect(t.nomeObra).toBeUndefined();
    expect(A.renomearTarefa(d.id, 1, servico)).toBe(false); // igual ao do serviço: nada a guardar
  });
});
