import { describe, expect, it } from "vitest";
import {
  contratoParaBase, dataPorExtenso, descreverAvenca, descreverDias, descreverDuracao, especialidadeUtil, descreverFrequencia, descreverPeriodo, rotinaMudouAgenda, rotinaParaBase,
  validarContrato, validarRotina, type FormContrato, type FormRotina,
} from "./regrasContratos";

const contrato: FormContrato = { titulo: "Avença 2027", estado: "rascunho", data_inicio: "2027-01-01", data_fim: "", tem_avenca: false, valor_avenca: "", periodicidade_pagamento: "", notas: "" };
const rotina: FormRotina = {
  servico: "limpeza", edificio_id: "e1", ativo_id: "", nome: "Limpeza", descricao: "", frequencia: "semanal", dias_semana: [4, 1], hora_inicio: "08:00",
  duracao_min: "90", especialidade: "", empresa_responsavel_id: "", data_inicio: "2027-01-04", data_fim: "",
};

describe("datas e avença", () => {
  it("escreve a data por extenso", () => {
    expect(dataPorExtenso("2026-12-18")).toBe("18 de dezembro de 2026");
    expect(dataPorExtenso(null)).toBe("");
  });
  it("descreve o período", () => {
    expect(descreverPeriodo({ data_inicio: "2027-01-01", data_fim: null })).toBe("Desde 1 de janeiro de 2027");
    expect(descreverPeriodo({ data_inicio: "2027-01-01", data_fim: "2027-12-31" })).toBe("De 1 de janeiro de 2027 a 31 de dezembro de 2027");
  });
  it("descreve a avença", () => {
    expect(descreverAvenca({ tem_avenca: false, valor_avenca: null, periodicidade_pagamento: null })).toBe("Sem avença");
    const t = descreverAvenca({ tem_avenca: true, valor_avenca: 4200, periodicidade_pagamento: "Trimestral" });
    expect(t).toMatch(/^Avença de 4\s?200,00\s€ · Trimestral$/);
    expect(descreverAvenca({ tem_avenca: true, valor_avenca: 100, periodicidade_pagamento: "De 2 em 2 meses" })).toContain("De 2 em 2 meses");
  });
});

describe("frequência", () => {
  it("junta os dias", () => {
    expect(descreverDias([4, 1])).toBe("seg e qui");
    expect(descreverDias([1, 3, 5])).toBe("seg, qua e sex");
    expect(descreverDias([2])).toBe("ter");
  });
  it("descreve a rotina", () => {
    expect(descreverFrequencia({ frequencia: "semanal", dias_semana: [1, 4], hora_inicio: "08:00:00", duracao_min: 90 })).toBe("Todas as semanas, seg e qui, às 08:00, 1 h 30 min");
    expect(descreverFrequencia({ frequencia: "semanal", dias_semana: [1, 2, 3, 4, 5], hora_inicio: "06:00:00", duracao_min: 60 })).toBe("Todos os dias úteis, às 06:00, 1 h");
    expect(descreverFrequencia({ frequencia: "semanal", dias_semana: [1, 2, 3, 4, 5, 6, 7], hora_inicio: "08:00:00", duracao_min: 720 })).toBe("Todos os dias, às 08:00, 12 h");
    expect(descreverFrequencia({ frequencia: "quinzenal", dias_semana: [1, 2, 3, 4, 5], hora_inicio: null, duracao_min: 60 })).toBe("De 15 em 15 dias, seg, ter, qua, qui e sex, 1 h");
    expect(descreverFrequencia({ frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5], hora_inicio: "07:30:00", duracao_min: 60 })).toBe("Todos os dias úteis, às 07:30, 1 h");
    expect(descreverFrequencia({ frequencia: "mensal", dias_semana: [], hora_inicio: "09:00:00", duracao_min: 120 })).toBe("Todos os meses, às 09:00, 2 h");
  });
  it("deteta mudanças que refazem as tarefas", () => {
    const base = {
      frequencia: "semanal" as const, dias_semana: [1, 4], hora_inicio: "08:00:00", duracao_min: 90, data_inicio: "2027-01-04", data_fim: null, ativa: true,
      edificio_id: "e1", ativo_id: null, servico: "limpeza" as const, nome: "Limpeza", descricao: null, especialidade: null, empresa_responsavel_id: "o1",
    };
    expect(rotinaMudouAgenda(base, { ...base, dias_semana: [4, 1], hora_inicio: "08:00" })).toBe(false);
    expect(rotinaMudouAgenda(base, { ...base, duracao_min: 60 })).toBe(true);
    expect(rotinaMudouAgenda(base, { ...base, ativa: false })).toBe(true);
  });
});

describe("validação", () => {
  it("contrato", () => {
    expect(validarContrato(contrato)).toBeNull();
    expect(validarContrato({ ...contrato, titulo: " " })).toMatch(/título/);
    expect(validarContrato({ ...contrato, data_fim: "2026-01-01" })).toMatch(/fim/);
    expect(validarContrato({ ...contrato, tem_avenca: true })).toMatch(/valor/);
    expect(validarContrato({ ...contrato, tem_avenca: true, valor_avenca: "4200", periodicidade_pagamento: "" })).toMatch(/periodicidade/);
    expect(validarContrato({ ...contrato, tem_avenca: true, valor_avenca: "4 200", periodicidade_pagamento: "x" })).toMatch(/valor/);
    expect(validarContrato({ ...contrato, tem_avenca: true, valor_avenca: "4200,50", periodicidade_pagamento: "De 2 em 2 meses" })).toBeNull();
  });
  it("contrato para a base", () => {
    expect(contratoParaBase({ ...contrato, valor_avenca: "99", periodicidade_pagamento: "Mensal" })).toMatchObject({ valor_avenca: null, periodicidade_pagamento: null });
    expect(contratoParaBase({ ...contrato, tem_avenca: true, valor_avenca: "4200,5", periodicidade_pagamento: " Anual " })).toMatchObject({ valor_avenca: 4200.5, periodicidade_pagamento: "Anual" });
  });
  it("rotina", () => {
    expect(validarRotina(rotina)).toBeNull();
    expect(validarRotina({ ...rotina, edificio_id: "" })).toMatch(/edifício/);
    expect(validarRotina({ ...rotina, dias_semana: [] })).toMatch(/dia/);
    expect(validarRotina({ ...rotina, frequencia: "mensal", dias_semana: [] })).toBeNull();
    expect(validarRotina({ ...rotina, duracao_min: "2" })).toMatch(/duração/);
    expect(validarRotina({ ...rotina, hora_inicio: "" })).toMatch(/hora/);
  });
  it("rotina para a base", () => {
    expect(rotinaParaBase(rotina)).toMatchObject({ dias_semana: [1, 4], hora_inicio: "08:00:00", duracao_min: 90, ativo_id: null });
    expect(rotinaParaBase({ ...rotina, frequencia: "mensal" }).dias_semana).toEqual([]);
  });
});

import { avisoTarefas, contratoMudouDatas, hoje, textoConfirmarAtribuidas } from "./regrasContratos";

describe("avisos e confirmações", () => {
  it("aviso das tarefas", () => {
    expect(avisoTarefas(null)).toBeNull();
    expect(avisoTarefas("Sem permissão.")).toBe("Ficou gravado, mas as tarefas não foram geradas: Sem permissão. Volta a gravar a rotina ou usa Gerar as tarefas.");
  });
  it("confirmação", () => {
    expect(textoConfirmarAtribuidas(0)).toBeNull();
    expect(textoConfirmarAtribuidas(1)).toBe("1 tarefa já tem técnico e volta a Por atribuir.");
    expect(textoConfirmarAtribuidas(3)).toBe("3 tarefas já têm técnico e voltam a Por atribuir.");
  });
  it("datas do contrato ativo e hoje", () => {
    const a = { estado: "ativo" as const, data_inicio: "2027-01-01", data_fim: null };
    expect(contratoMudouDatas(a, { ...a, data_fim: "2027-12-31" })).toBe(true);
    expect(contratoMudouDatas(a, a)).toBe(false);
    expect(contratoMudouDatas({ ...a, estado: "rascunho" }, { ...a, data_fim: "2027-12-31" })).toBe(false);
    expect(hoje()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("duração em horas e minutos", () => {
    expect(descreverDuracao(720)).toBe("12 h");
    expect(descreverDuracao(120)).toBe("2 h");
    expect(descreverDuracao(90)).toBe("1 h 30 min");
    expect(descreverDuracao(45)).toBe("45 min");
    expect(descreverDuracao(60)).toBe("1 h");
    expect(descreverDuracao(0)).toBe("");
  });
  it("especialidade igual ao serviço não se repete", () => {
    expect(especialidadeUtil("Limpeza", "Limpeza")).toBe("");
    expect(especialidadeUtil(" manutenção ", "Manutenção")).toBe("");
    expect(especialidadeUtil("Eletricidade", "Manutenção")).toBe("Eletricidade");
    expect(especialidadeUtil(null, "Limpeza")).toBe("");
  });
  it("a rotina refaz quando muda o edifício, o nome ou a empresa", () => {
    const base = { frequencia: "semanal" as const, dias_semana: [1], hora_inicio: "08:00:00", duracao_min: 60, data_inicio: "2027-01-04", data_fim: null, ativa: true, edificio_id: "e1", ativo_id: null, servico: "limpeza" as const, nome: "A", descricao: null, especialidade: null, empresa_responsavel_id: null };
    expect(rotinaMudouAgenda(base, { ...base })).toBe(false);
    expect(rotinaMudouAgenda(base, { ...base, edificio_id: "e2" })).toBe(true);
    expect(rotinaMudouAgenda(base, { ...base, nome: "B" })).toBe(true);
    expect(rotinaMudouAgenda(base, { ...base, empresa_responsavel_id: "x" })).toBe(true);
  });
});
