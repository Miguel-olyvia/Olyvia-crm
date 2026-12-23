import { describe, expect, it } from "vitest";
import { agendaDoParceiro, erroServico, erroTecnico, formServico, formTecnico, lerOficios, lerPreco, ligacaoDoParceiro, ordenarTecnicos, precoTexto, quemPodeIr, textoParaTecnico, type TarefaParceiro, type TecnicoFornecedor } from "./regrasFornecedores";
import { codigoDaLigacao } from "../percurso/regrasPercurso";

const tec = (x: Partial<TecnicoFornecedor>): TecnicoFornecedor => ({ id: "t", pessoa_id: "p", nome: "Ana Um", telefone: "910000000", email: null, servico: "manutencao", oficios: [], zona: null, estado: "aprovado", motivo: null, ...x });
const tar = (x: Partial<TarefaParceiro>): TarefaParceiro => ({ id: "a", titulo: "T", servico: "manutencao", inicio_previsto: "2026-12-23T10:00:00Z", duracao_min: 60, estado: "atribuida", pessoa_id: "p", tecnico_nome: null, checkin_em: null, checkout_em: null, notas_fecho: null, edificio: "E", morada: null, ...x });

describe("fornecedores", () => {
  it("lê os preços como se escrevem cá", () => {
    expect([lerPreco("25,5"), lerPreco("25.50"), lerPreco("1.250,50"), lerPreco("1.250"), lerPreco("€ 30"), lerPreco("")]).toEqual([25.5, 25.5, 1250.5, 1250, 30, null]);
    expect([lerPreco("abc"), lerPreco("-3"), lerPreco("1,234")]).toEqual([undefined, undefined, undefined]);
  });
  it("um preço por dizer não é zero", () => {
    expect(precoTexto({ preco: null, unidade: "hora" })).toBe("Preço a combinar");
    expect(precoTexto({ preco: 25, unidade: "m2" })).toMatch(/25.*por m²/);
  });
  it("diz o que falta nos formulários", () => {
    expect(erroServico(formServico())).toMatch(/nome/);
    expect(erroServico({ ...formServico(), nome: "AVAC", preco: "x" })).toMatch(/preço/);
    expect(erroServico({ ...formServico(), nome: "AVAC", preco: "25" })).toBeNull();
    expect(erroTecnico({ ...formTecnico(), nome: "Ana" })).toMatch(/apelido/);
    expect(erroTecnico({ ...formTecnico(), nome: "Ana Um", telefone: "12" })).toMatch(/telefone/);
    expect(erroTecnico({ ...formTecnico(), nome: "Ana Um", telefone: "910 000 000", email: "x" })).toMatch(/email/);
    expect(erroTecnico({ ...formTecnico(), nome: "Ana Um", telefone: "910 000 000" })).toBeNull();
  });
  it("separa os ofícios e tira os repetidos", () => expect(lerOficios("Eletricista,  avac ; AVAC,\n,Canalização")).toEqual(["Eletricista", "avac", "Canalização"]));
  it("a ligação leva o código depois do «#», e lê-se de volta", () => {
    const c = "a".repeat(64), u = ligacaoDoParceiro("https://x.pt", c);
    expect(codigoDaLigacao(new URL(u).hash)).toBe(c);
    expect(textoParaTecnico("Ana Um", u)).toContain("Olá Ana,");
  });
  it("quem espera uma resposta vem primeiro", () => expect(ordenarTecnicos([tec({ nome: "C", estado: "fora" }), tec({ nome: "B" }), tec({ nome: "A" }), tec({ nome: "Z", estado: "por_aprovar" })]).map((x) => x.nome)).toEqual(["Z", "A", "B", "C"]));
  it("o que ficou por fazer de ontem aparece hoje; o que está feito vai à parte, o mais recente primeiro", () => {
    const r = agendaDoParceiro([tar({ id: "amanha", inicio_previsto: "2026-12-24T09:00:00Z" }), tar({ id: "ontem", inicio_previsto: "2026-12-22T09:00:00Z" }), tar({ id: "hoje" }),
      tar({ id: "f1", estado: "concluida", inicio_previsto: "2026-12-01T09:00:00Z" }), tar({ id: "f2", estado: "concluida", inicio_previsto: "2026-12-10T09:00:00Z" })], new Date("2026-12-23T12:00:00Z"));
    expect(r.dias.map((d) => [d.dia, d.tarefas.map((t) => t.id)])).toEqual([["2026-12-23", ["ontem", "hoje"]], ["2026-12-24", ["amanha"]]]);
    expect(r.feitas.map((t) => t.id)).toEqual(["f2", "f1"]);
  });
  it("só passa a quem está aceite e faz esse serviço", () => {
    const l = [tec({ id: "eu" }), tec({ id: "outro", pessoa_id: "q" }), tec({ id: "limpa", pessoa_id: "r", servico: "limpeza" }), tec({ id: "novo", pessoa_id: null, estado: "por_aprovar" })];
    expect(quemPodeIr(tar({}), l).map((x) => x.id)).toEqual(["outro"]);
  });
});
