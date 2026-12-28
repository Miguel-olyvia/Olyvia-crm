import { describe, expect, it } from "vitest";
import type { Documento } from "@/lib/bms/arquivo";
import type { Contrato, Rotina } from "@/lib/bms/tiposOperacao";
import { diasPorExtenso, documentosDoEdificio, horario, notaDosPapeis, porConfirmar, quando, servicoDoTitulo, trabalhoDoEdificio } from "./regrasServicoEdificio";

const rot = (x: Partial<Rotina>) => ({ id: "r", contrato_id: "k", servico: "limpeza", nome: "Limpeza", descricao: null, frequencia: "semanal", dias_semana: [1, 2, 3, 4, 5], hora_inicio: "19:00:00", duracao_min: 120, empresa_responsavel_id: "e", tecnico_nome: null, data_inicio: "2026-01-01", data_fim: null, ativa: true, ...x }) as unknown as Rotina;
const con = (x: Partial<Contrato>) => ({ id: "k", titulo: "Limpeza", estado: "ativo", data_inicio: "2026-01-01", data_fim: null, notas: null, ...x }) as unknown as Contrato;
const doc = (titulo: string, x: Partial<Documento> = {}) => ({ id: titulo, titulo, descricao: null, caminho: "", data: null, tipo: "proposta", situacao: null, ...x }) as unknown as Documento;
const hoje = "2026-12-28";

describe("quando", () => {
  it("diz os dias e as horas como se fala", () => {
    expect(quando(rot({}))).toBe("Dias úteis, das 19:00 às 21:00");
    expect(quando(rot({ dias_semana: [1, 2, 3, 4, 5, 6, 7], hora_inicio: "20:00", duracao_min: 720 }))).toBe("Todos os dias, das 20:00 às 08:00");
    expect(quando(rot({ frequencia: "mensal", dias_semana: [], hora_inicio: "09:00", duracao_min: 60 }))).toBe("Todos os meses, das 09:00 às 10:00");
    expect(diasPorExtenso([6, 1, 2, 3, 4, 5])).toBe("De segunda a sábado");
    expect(horario("08:00", 1440)).toBe("24 horas");
  });
});

describe("trabalhoDoEdificio", () => {
  it("junta numa linha as pessoas que fazem o mesmo", () => {
    const t = trabalhoDoEdificio({ rotinas: [rot({ id: "a", nome: "Limpeza (1 de 2)" }), rot({ id: "b", nome: "Limpeza (2 de 2)" })], contratos: [con({})], unico: false, hoje });
    expect(t.servicos).toHaveLength(1);
    expect(t.servicos[0]!.turnos).toMatchObject([{ nome: "Limpeza", pessoas: 2 }]);
    expect(t.semEdificio).toBe(0);
  });
  it("mostra o contrato sem rotinas quando o cliente só tem este edifício, e com vários só avisa", () => {
    const contratos = [con({ id: "x", titulo: "Portaria (contrato 1/2025)" }), con({ id: "y", titulo: "Avença anual" })];
    const um = trabalhoDoEdificio({ rotinas: [], contratos, unico: true, hoje });
    expect(um.servicos.map((s) => s.servico)).toEqual(["concierge"]);
    expect(um.outros.map((c) => c.id)).toEqual(["y"]);
    expect(trabalhoDoEdificio({ rotinas: [], contratos, unico: false, hoje })).toMatchObject({ servicos: [], semEdificio: 2 });
  });
  it("deixa de fora o que acabou ou está parado", () => {
    const t = trabalhoDoEdificio({ rotinas: [rot({ ativa: false }), rot({ id: "z", data_fim: "2026-12-27" })], contratos: [con({ estado: "terminado" })], unico: true, hoje });
    expect(t.servicos).toEqual([]);
  });
});

it("o serviço vem do título, sem adivinhar", () => {
  expect(servicoDoTitulo("Manutenção do edifício")).toBe("manutencao");
  expect(servicoDoTitulo("Avença anual")).toBeNull();
});
it("lê a nota dos papéis e o que falta confirmar", () => {
  expect(notaDosPapeis({ notas: "Contrato de 2025.\nNos documentos: segunda a sexta. Faltam as horas." })).toBe("Segunda a sexta. Faltam as horas.");
  expect(notaDosPapeis({ notas: null })).toBeNull();
  expect(porConfirmar({ notas: "Por confirmar no local. Lido na Dropbox." })).toBe(true);
  expect(porConfirmar({ notas: null })).toBe(false);
});
it("com vários edifícios só mostra os documentos que dizem o nome inteiro deste", () => {
  const l = [doc("Proposta MetLife Parque das Nações"), doc("Proposta Parque de Moscavide"), doc("MetLife Sede", { situacao: "assinado" })];
  expect(documentosDoEdificio(l, { nome: "MetLife Parque das Nações" }, "MetLife", false)).toMatchObject({ daqui: [{ id: "Proposta MetLife Parque das Nações" }], deTodos: 3 });
  expect(documentosDoEdificio(l, { nome: "MetLife Sede" }, "MetLife", false).daqui).toHaveLength(0);
  expect(documentosDoEdificio(l, { nome: "Qualquer" }, "MetLife", true).daqui[0]!.id).toBe("MetLife Sede");
});
