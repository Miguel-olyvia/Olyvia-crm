import { describe, expect, it } from "vitest";
import type { Negocio } from "@/lib/bms/tipos";
import { avisoDoNegocio, seguinteDoNegocio } from "../regrasFluxo";
import { horaDeVoltar, linhasDoHistorico, numerosDoPipeline, procurarNegocios, renovacaoDo, validarPerdido, voltas, type Evento } from "./regrasHistorico";
import { inicioDaMudanca, inicioDaRenovacao } from "./regrasPercurso";

const HOJE = "2026-12-23";
const n = (id: string, x: Partial<Negocio> = {}) => ({ id, titulo: id, fase: "lead", cliente_id: null, contacto_nome: null, contacto_email: null, contacto_telefone: null, valor_mensal: null, created_at: "2026-11-01T10:00:00Z", ...x }) as Negocio;
const dia = (d: string) => d;

describe("perder um negócio", () => {
  it("pede o motivo, e a data só a quem disse mais tarde", () => {
    expect(validarPerdido(null, "", HOJE)).toMatch("motivo");
    expect(validarPerdido("preco", "", HOJE)).toBeNull();
    expect(validarPerdido("mais_tarde", "", HOJE)).toMatch("quando");
    expect(validarPerdido("mais_tarde", HOJE, HOJE)).toMatch("depois de hoje");
    expect(voltas(HOJE).map((v) => v.id)).toEqual(["", "2027-03-23", "2027-06-23", "2027-12-23"]);
  });
  it("volta a aparecer no dia combinado, e só se foi perdido com motivo", () => {
    const x = { fase: "perdido", perdido_motivo: "mais_tarde", proximo_contacto: HOJE } as const;
    expect(horaDeVoltar(n("a", x), HOJE)).toBe(true);
    expect(seguinteDoNegocio(n("a", x), undefined, HOJE)).toEqual({ tipo: "ligar", rotulo: "Voltar a falar" });
    expect(avisoDoNegocio(n("a", x), undefined, HOJE, dia)?.urgente).toBe(true);
    // um perdido antigo com a data de uma chamada por fazer não ressuscita
    expect(seguinteDoNegocio(n("a", { ...x, perdido_motivo: undefined }), undefined, HOJE)).toBeNull();
    expect(seguinteDoNegocio(n("a", { ...x, proximo_contacto: "2027-01-10" }), undefined, HOJE)).toBeNull();
    expect(avisoDoNegocio(n("a", { ...x, perdido_motivo: "preco", proximo_contacto: null }), undefined, HOJE, dia)).toMatchObject({ texto: "Preço", urgente: false });
  });
});

describe("o histórico", () => {
  const e = (id: string, tipo: Evento["tipo"], created_at: string, dados: Evento["dados"] = {}): Evento => ({ id, tipo, dados, created_at, quem_nome: "Equipa" });
  it("junta os eventos às datas da proposta, do contrato e do pagamento, do mais recente para o mais antigo", () => {
    const l = linhasDoHistorico({
      criado: "2026-11-01T10:00:00Z", eventos: [e("1", "chamada", "2026-11-02T10:00:00Z", { resultado: "nao_atendeu", volta: "2026-11-05" }), e("2", "passo", "2026-11-05T10:00:00Z", { de: "lead", para: "orcamento" }), e("3", "passo", "2026-11-06T10:00:00Z", { de: "orcamento", para: "proposta" })],
      propostas: [{ id: "p", created_at: "2026-11-06T10:00:00Z", respondida_em: "2026-11-08T10:00:00Z", estado: "aceite", motivo_recusa: null }],
      contratos: [{ id: "k", assinado_em: "2026-11-09T10:00:00Z", bmg_assinado_em: null }], pagamentos: [{ id: "f2", paga_em: "2026-12-10T10:00:00Z", descricao: "" }, { id: "f1", paga_em: "2026-11-10T10:00:00Z", descricao: "" }],
    });
    expect(l.map((x) => x.texto)).toEqual(["Primeiro pagamento. O serviço começou", "O cliente assinou o contrato", "O cliente aceitou a proposta", "Proposta enviada", "Passou a orçamento", "Ligou-se e não atendeu", "Entrou no Pipeline"]);
    expect(l[0]!.quando).toBe("2026-11-10T10:00:00Z");
    expect(l[5]!.nota).toBe("Voltar a falar a 5 nov · Equipa");
  });
  it("um perdido diz porquê e quando se volta", () => {
    expect(linhasDoHistorico({ criado: "2026-11-01T10:00:00Z", eventos: [e("1", "perdido", "2026-11-02T10:00:00Z", { motivo: "preco", volta: "2027-02-01" })], propostas: [], contratos: [], pagamentos: [] })[0]).toMatchObject({ texto: "Perdido", nota: "Preço · Voltar a falar a 1 fev · Equipa", tom: "alerta" });
  });
});

describe("os números do Pipeline", () => {
  it("só dá uma taxa quando há negócios que cheguem, e as renovações não contam", () => {
    const g = (i: number, x: Partial<Negocio> = {}) => n(`g${i}`, { fase: "em_servico", ...x }), p = (i: number, m: Negocio["perdido_motivo"]) => n(`p${i}`, { fase: "perdido", perdido_motivo: m });
    expect(numerosDoPipeline([g(1), p(1, "preco")], HOJE).fecho).toBeNull();
    const r = numerosDoPipeline([g(1), g(2), g(3, { renova_contrato_id: "k" }), g(4, { created_at: "2025-01-01T10:00:00Z" }), p(1, "preco"), p(2, "preco"), p(3, "outro"), n("x", { valor_mensal: 500 }), n("y")], HOJE);
    expect(r).toMatchObject({ abertos: 2, valorAberto: 500, semValor: 1, ganhos: 2, perdidos: 3, fecho: 40 });
    expect(r.motivos).toEqual([{ nome: "Preço", n: 2 }, { nome: "Outro", n: 1 }]);
  });
  it("um cliente ganho este ano e já renovado conta uma vez", () => {
    const l = [n("o", { fase: "em_servico", renovado_por: "r" }), n("r", { fase: "em_servico", renova_contrato_id: "k" }), ...[1, 2, 3, 4].map((i) => n(`p${i}`, { fase: "perdido" }))];
    expect(numerosDoPipeline(l, HOJE)).toMatchObject({ ganhos: 1, perdidos: 4, fecho: 20 });
  });
  it("procura pelo nome sem acentos, pelo cliente e pelo telefone com espaços", () => {
    const l = [n("a", { titulo: "Colégio das Amoreiras", contacto_telefone: "912 345 678" }), n("b", { titulo: "Loja", cliente_id: "c" })];
    expect(procurarNegocios(l, "colegio", () => undefined).map((x) => x.id)).toEqual(["a"]);
    expect(procurarNegocios(l, "91234", () => undefined).map((x) => x.id)).toEqual(["a"]);
    expect(procurarNegocios(l, "hotel", () => "Hotel do Mar").map((x) => x.id)).toEqual(["b"]);
  });
});

describe("renovar", () => {
  const c = { id: "k", estado: "ativo", data_fim: "2027-02-01" };
  it("oferece-se nos últimos três meses, uma só vez", () => {
    expect(renovacaoDo(c, [], HOJE)).toEqual({ que: "renovar" });
    expect(renovacaoDo({ ...c, data_fim: "2027-06-01" }, [], HOJE)).toBeNull();
    expect(renovacaoDo({ ...c, data_fim: null }, [], HOJE)).toBeNull();
    expect(renovacaoDo(c, [n("r", { fase: "proposta", renova_contrato_id: "k" })], HOJE)).toEqual({ que: "a_decorrer", negocioId: "r" });
    expect(renovacaoDo(c, [n("r", { fase: "em_servico", renova_contrato_id: "k" })], HOJE)).toEqual({ que: "renovado" });
    expect(renovacaoDo(c, [n("r", { fase: "perdido", renova_contrato_id: "k" })], HOJE)).toEqual({ que: "renovar" });
  });
  it("o contrato novo começa no dia a seguir ao que acaba", () => {
    expect(inicioDaRenovacao("2026-12-31", HOJE).data_inicio).toBe("2027-01-01");
    expect(inicioDaRenovacao("2026-12-01", HOJE).data_inicio > HOJE).toBe(true);
    // a meio do contrato (ou sem fim marcado) é um ajuste: entra no dia 1 do mês que vem. Perto do fim, é uma renovação
    expect(inicioDaMudanca({ data_fim: null, estado: "ativo" }, "2026-12-30").data_inicio).toBe("2027-01-01");
    expect(inicioDaMudanca({ data_fim: "2027-11-30", estado: "ativo" }, "2026-12-30").data_inicio).toBe("2027-01-01");
    expect(inicioDaMudanca({ data_fim: "2027-01-31", estado: "ativo" }, "2026-12-30").data_inicio).toBe("2027-02-01");
    expect(inicioDaMudanca({ data_fim: null, estado: "terminado" }, "2026-12-30").data_inicio).not.toBe("2027-01-01");
  });
});
describe("o que ficou combinado sem portal", () => {
  it("diz quem disse que sim, e não que a proposta seguiu", () => {
    const l = linhasDoHistorico({ criado: "2026-12-30T09:00:00Z", eventos: [], pagamentos: [], propostas: [{ id: "p", created_at: "2026-12-30T10:00:00Z", respondida_em: "2026-12-30T10:00:00Z", estado: "aceite", motivo_recusa: null }], contratos: [{ id: "k", proposta_id: "p", assinado_em: null, combinado_em: "2026-12-30T10:00:00Z", combinado_nome: "Rita" }] });
    expect(l.map((x) => x.texto)).toEqual(["Ficou combinado com o cliente", "Entrou no Pipeline"]); expect(l[0]!.nota).toBe("Disse que sim: Rita");
  });
});
