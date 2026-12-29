import { describe, expect, it } from "vitest";
import { contagens, contratoPorOmissao, filtrar, opcoesContrato, porContrato, procurar } from "./filtros";

const pessoa = (nome: string, estadoAcesso: "ativo" | "inativo" | "convidado" | "semConta", extra: Partial<{ cargo: string | null; email: string | null; id: string | null }> = {}) => ({
  nome_completo: nome,
  cargo: extra.cargo ?? null,
  numero_interno: extra.id ?? null,
  email_trabalho: extra.email ?? null,
  estadoAcesso,
});

const GENTE = [
  pessoa("Marta Figueiredo", "ativo", { cargo: "Diretora de RH", id: "RH-0001" }),
  pessoa("João Álvaro", "convidado", { email: "joao.alvaro@x.pt" }),
  pessoa("Rui Amaral", "semConta", { cargo: "Operador" }),
  pessoa("Beatriz Lopes", "semConta"),
  pessoa("Armando Correia", "inativo"),
];

describe("procurar", () => {
  it("sem termo, ou só com espaços, devolve todas (e uma cópia)", () => {
    expect(procurar(GENTE, "")).toEqual(GENTE);
    expect(procurar(GENTE, "   ")).toHaveLength(5);
    expect(procurar(GENTE, "")).not.toBe(GENTE);
  });
  it("não distingue maiúsculas nem acentos", () => {
    expect(procurar(GENTE, "joao").map((p) => p.nome_completo)).toEqual(["João Álvaro"]);
    expect(procurar(GENTE, "ALVARO")).toHaveLength(1);
  });
  it("procura no cargo, no número interno e no e-mail, e ignora campos vazios", () => {
    expect(procurar(GENTE, "diretora")).toHaveLength(1);
    expect(procurar(GENTE, "rh-0001")).toHaveLength(1);
    expect(procurar(GENTE, "alvaro@x")).toHaveLength(1);
    expect(procurar(GENTE, "zzz")).toEqual([]);
  });
});

describe("filtrar e contagens", () => {
  it("o chip junta-se à pesquisa", () => {
    expect(filtrar(GENTE, "", "semConta")).toHaveLength(2);
    expect(filtrar(GENTE, "rui", "semConta")).toHaveLength(1);
    expect(filtrar(GENTE, "rui", "ativo")).toHaveLength(0);
    expect(filtrar(GENTE, "", "todas")).toHaveLength(5);
    expect(filtrar(GENTE, "", "inativo").map((p) => p.nome_completo)).toEqual(["Armando Correia"]);
    expect(filtrar(GENTE, "armando", "ativo")).toHaveLength(0);
  });
  it("os números dos chips respeitam a pesquisa e a soma dos estados é o total", () => {
    expect(contagens(GENTE, "")).toEqual({ todas: 5, ativo: 1, inativo: 1, convidado: 1, semConta: 2 });
    expect(contagens(GENTE, "r")).toMatchObject({ todas: 5 });
    expect(contagens(GENTE, "rui")).toEqual({ todas: 1, ativo: 0, inativo: 0, convidado: 0, semConta: 1 });
  });
});

describe("o estado do contrato", () => {
  const c = (estado: "em_curso" | "sem_contrato" | "suspenso" | null) => ({ estado_contrato_derivado: estado });
  const LISTA = [c("em_curso"), c("sem_contrato"), c("em_curso"), c("suspenso")];
  it("abre nos contratos em curso; sem nenhum em curso, mostra todas as pessoas", () => {
    expect(contratoPorOmissao(LISTA)).toBe("em_curso");
    expect(contratoPorOmissao([c("sem_contrato")])).toBe("todos");
    expect(contratoPorOmissao([])).toBe("todos");
  });
  it("filtra pelo estado e só oferece os estados que existem", () => {
    expect(porContrato(LISTA, "em_curso")).toHaveLength(2);
    expect(porContrato(LISTA, "todos")).toHaveLength(4);
    expect(opcoesContrato(LISTA, "em_curso")).toEqual([
      { valor: "em_curso", n: 2 }, { valor: "suspenso", n: 1 }, { valor: "sem_contrato", n: 1 }, { valor: "todos", n: 4 },
    ]);
    expect(opcoesContrato([], "em_curso")).toEqual([{ valor: "em_curso", n: 0 }, { valor: "todos", n: 0 }]);
  });
});
