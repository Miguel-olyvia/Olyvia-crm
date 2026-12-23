// O que o Comando percebe do que se escreve, as faltas ditas e os números do ensaio.
import { describe, expect, it } from "vitest";
import { comFaltas, numeros, perceber, sugestoes } from "./ensaio";
import { aplicar, decisoes, type DadosComando, type PessoaComando } from "./regrasComando";

const HOJE = "2026-12-22"; // terça
const pes = (nome: string, id = nome): PessoaComando => ({ pessoa_id: id, nome, primeiro_nome: null, cargo: null, telefone: null, email: null, horario: [], horas_semanais: null, oficios: ["Limpeza"], edificios: [], blocos_semana: 0, carga_pct: 0, certificacao: null, organization_id: "o1", empresa: null });
const ed = (id: string, nome: string, lat = 38.7) => ({ id, nome, lat, lng: -9.1, gestor_pessoa_id: null, organization_id: "o1" });
const bloco = (dia: string, pessoa_id: string, edificio_id: string, ref_id: string) => ({ dia, dia_original: dia, pessoa_id, tipo: "limpeza" as const, ref_id, edificio_id, edificio_nome: edificio_id, titulo: ref_id, detalhe: null, atraso: false, ordem: "1", pode_pessoa: true });
const d: DadosComando = {
  hoje: HOJE, pessoas: [pes("Ana Dias [DEMO]", "ana"), pes("Rui Costa", "rui1"), pes("Rui Melo", "rui2"), pes("Luz Pinto", "luz")], servicos: [], afetacoes: [], ausencias: [], ocorrencias: [], operacao: [], prazos: [], porValidar: null,
  blocos: [bloco("2026-12-23", "ana", "e1", "l1"), bloco("2026-12-23", "ana", "e2", "l2")],
  edificios: [ed("e1", "Edifício Castilho 39"), ed("e2", "Edifício Roma 80", 38.8), ed("e3", "Torre Roma Norte")],
  pode: { criarIntervencao: true, verEdificio: true, verContratos: true, verAusencias: true },
};
const falta = (t: string) => { const r = perceber(d, t); return r.tipo === "falta" ? [r.pessoa_id, r.de, r.ate] : r; };

describe("perceber", () => {
  it.each([
    ["a Ana faltou", "2026-12-22", "2026-12-22"], ["Ana não vem amanhã", "2026-12-23", "2026-12-23"], ["a ana está doente 3 dias", "2026-12-22", "2026-12-24"], ["Ana de férias a partir de amanhã, dois dias", "2026-12-23", "2026-12-24"],
    ["a Ana falta na quinta", "2026-12-24", "2026-12-24"], ["a Ana falta até sexta", "2026-12-22", "2026-12-25"], ["Ana falta de amanhã até segunda", "2026-12-23", "2026-12-28"], ["Ana de baixa esta semana", "2026-12-22", "2026-12-27"],
    ["Ana de férias na próxima semana", "2026-12-28", "2027-01-03"], ["E se Ana faltar depois de amanhã?", "2026-12-24", "2026-12-24"],
  ])("%s", (t, de, ate) => expect(falta(t)).toEqual(["ana", de, ate]));
  it("com dois nomes iguais pede o apelido, e com ele acerta", () => {
    expect(perceber(d, "o Rui faltou")).toMatchObject({ tipo: "erro", texto: expect.stringContaining("Rui Costa, Rui Melo") });
    expect(falta("o Rui Melo faltou")).toEqual(["rui2", HOJE, HOJE]);
  });
  it("«falta água no Castilho» é uma ocorrência, não uma pessoa que falta", () => {
    expect(perceber(d, "falta água no castilho")).toMatchObject({ tipo: "ocorrencia", edificio_id: "e1", titulo: "Falta água no castilho", categoria: "canalizacao" });
  });
  it("percebe a prioridade e a categoria; em dois edifícios possíveis pergunta", () => {
    expect(perceber(d, "Elevador parado no Castilho")).toMatchObject({ categoria: "elevador", prioridade: "alta" });
    expect(perceber(d, "lâmpada fundida no Roma 80")).toMatchObject({ edificio_id: "e2", categoria: "eletrica", prioridade: "media" });
    expect(perceber(d, "lixo em Roma")).toMatchObject({ tipo: "erro", texto: expect.stringContaining("Em qual destes") });
  });
  it("planear, não perceber e o ensaio só com faltas", () => {
    expect(perceber(d, "Planeia a semana")).toEqual({ tipo: "semana" });
    expect(perceber(d, "olá")).toMatchObject({ tipo: "erro" });
    expect(perceber(d, "o Zé faltou")).toMatchObject({ tipo: "erro", texto: expect.stringContaining("Quem falta?") });
    expect(perceber(d, "fuga de água no Castilho", true)).toMatchObject({ tipo: "erro", texto: expect.stringContaining("No ensaio") });
  });
  it("as sugestões são frases que ele percebe", () => {
    for (const s of sugestoes(d, false, true)) expect(perceber(d, s).tipo).not.toBe("erro");
    for (const s of sugestoes(d, true, true)) expect(perceber(d, s, true).tipo).toBe("falta");
  });
});

describe("faltas ditas e ensaio", () => {
  const f = { pessoa_id: "ana", de: "2026-12-23", ate: "2026-12-23" };
  it("dão a proposta e dizem que falta o RH; quando o RH a tem, deixa de estar por registar", () => {
    const x = decisoes(comFaltas(d, [f])).find((k) => k.tipo === "falta")!;
    expect(x.itens).toHaveLength(2);
    expect(x.porque[0]).toContain("falta registá-la no RH");
    const rh = comFaltas({ ...d, ausencias: [{ pessoa_id: "ana", dia: "2026-12-23", fraccao: 1 }] }, [f]);
    expect(rh.ditas).toEqual([]);
    expect(rh.ausencias).toHaveLength(1);
  });
  it("os números pioram com a falta e voltam ao aprovar", () => {
    const com = comFaltas(d, [f]);
    expect([numeros(d).semNinguem, numeros(com).semNinguem]).toEqual([0, 2]);
    expect(numeros(d).km).toBe(11);
    const itens = decisoes(com).find((k) => k.tipo === "falta")!.itens;
    expect(numeros(itens.reduce<DadosComando>((a, i) => aplicar(a, i), com)).semNinguem).toBe(0);
  });
  it("uma intervenção criada no ensaio não se volta a propor", () => {
    const v = { ...d, servicos: [{ tipo: "inspecao", ref_id: "i1", titulo: "gas", edificio_id: "e1", edificio_nome: "Castilho", organization_id: "o1", pessoa_id: "ana", proxima: "2026-12-01", pode_atribuir: false } as DadosComando["servicos"][number]] };
    const x = decisoes(v);
    expect(x.map((k) => k.tipo)).toEqual(["inspecao"]);
    expect(decisoes(aplicar(v, x[0]!.itens[0]!))).toEqual([]);
  });
});
