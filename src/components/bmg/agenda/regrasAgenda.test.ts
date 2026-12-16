// BMG-Services (16/12): as regras da Agenda operacional (semana à segunda, blocos das ocorrências atribuídas, linhas de pessoas).
import { describe, expect, it } from "vitest";
import { blocosDaSemana, cabecalhoDia, diasDaSemana, pessoasDaAgenda } from "./regrasAgenda";

const quarta = new Date(2026, 11, 16, 10, 0); // quarta-feira, 16/12/2026
const oc = (o: Partial<Parameters<typeof blocosDaSemana>[0][number]>) => ({
  id: "o", titulo: "T", estado: "aberta" as const, responsavel_pessoa_id: "p1", criada_em: new Date(2026, 11, 15, 9).toISOString(),
  sla_limite: null, edificio_nome: "Ed. A", empresa: "BM24", ...o,
});

describe("diasDaSemana", () => {
  it("começa à segunda e anda de 7 em 7 dias", () => {
    expect(diasDaSemana(0, quarta)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(diasDaSemana(-1, quarta)[0]).toBe("2026-12-07");
    expect(diasDaSemana(1, quarta)[6]).toBe("2026-12-27");
    expect(diasDaSemana(0, new Date(2026, 11, 20))[0]).toBe("2026-12-14"); // domingo é o fim da semana
    expect(cabecalhoDia("2026-12-14")).toBe("seg. 14");
  });
});

describe("blocosDaSemana", () => {
  const semana = diasDaSemana(0, quarta);
  it("no dia do registo; as resolvidas e as sem responsável ficam fora", () => {
    const b = blocosDaSemana([oc({ id: "a" }), oc({ id: "b", estado: "resolvida" }), oc({ id: "c", responsavel_pessoa_id: null })], semana, quarta);
    expect(b.map((x) => [x.id, x.dia])).toEqual([["a", "2026-12-15"]]);
    expect(b[0]!.subtitulo).toBe("Ed. A · ocorrência");
  });
  it("registada antes desta semana: vai para hoje (ainda por fazer); noutra semana não aparece", () => {
    const antiga = oc({ id: "v", criada_em: new Date(2026, 10, 2).toISOString() });
    expect(blocosDaSemana([antiga], semana, quarta).map((x) => x.dia)).toEqual(["2026-12-16"]);
    expect(blocosDaSemana([antiga], diasDaSemana(-1, quarta), quarta)).toEqual([]);
  });
  it("em atraso quando o prazo de resposta já passou", () => {
    const [b] = blocosDaSemana([oc({ sla_limite: new Date(2026, 11, 16, 8).toISOString() })], semana, quarta);
    expect(b!.atraso).toBe(true);
    const [c] = blocosDaSemana([oc({ sla_limite: new Date(2026, 11, 17).toISOString() })], semana, quarta);
    expect(c!.atraso).toBe(false);
  });
});

describe("pessoasDaAgenda", () => {
  it("junta as pessoas da empresa e os responsáveis das ocorrências, sem repetir, por nome", () => {
    const l = pessoasDaAgenda(
      [{ id: "p2", nome: "Rui", cargo: "Técnico" }, { id: "p1", nome: "Ana", cargo: null }],
      "BM24",
      [
        { responsavel_pessoa_id: "p1", responsavel_nome: "Ana", empresa: "BM24", estado: "aberta" },
        { responsavel_pessoa_id: "p9", responsavel_nome: "Bruno", empresa: "BMClean", estado: "em_curso" },
        { responsavel_pessoa_id: "p8", responsavel_nome: "Zé", empresa: "BMClean", estado: "resolvida" },
      ],
    );
    expect(l.map((p) => [p.nome, p.empresa])).toEqual([["Ana", "BM24"], ["Bruno", "BMClean"], ["Rui", "BM24"]]);
  });
});
