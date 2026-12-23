import { describe, expect, it } from "vitest";
import type { ConteudoContrato } from "../regrasPercurso";
import { MINUTA_BASE, bocados, clausulasQueEntram, conferirProposta, escrever, espacosPorResolver, nifValido, oQueFaltaNoContrato, paraEscrever, paraGuardar, preencher, valoresDasVariaveis, type Partes } from "./minuta";

const c: ConteudoContrato = {
  empresa: "BMG Services", cliente: { nome: "Escola", nif: null, morada: null }, titulo: "Escola", valor_mes: 300, valor_periodo: 900, iva_taxa: 23, periodicidade: "Trimestral", duracao_meses: 12, data_inicio: "2027-01-04", condicoes: "Pagamento a 8 dias. [ver anexo]",
  linhas: [{ servico: "limpeza", descricao: "", valor: 300, itens: [{ nome: "Sala", detalhe: "RC", qtd: 1, m2: 40, valor: 100, freq: "semanal", dias: [1, 3], hora: "07:00", min: 30, ativos: [] }, { nome: "Copa", detalhe: "", qtd: 1, m2: 10, valor: 200, freq: null, dias: [], hora: null, min: null, ativos: [] }] }],
};
const partes = (m: Partial<Partes> = {}): Partes => ({ empresa: { nome: "BMG Services", nif: "123456789", morada: "Rua A", representante: "" }, cliente: { nome: "Escola", nif: "500000000", morada: "Rua B", representante: "" }, edificio: "Sede", ...m });

describe("a minuta", () => {
  const v = valoresDasVariaveis(c, partes()), cl = clausulasQueEntram(MINUTA_BASE, c.linhas);
  it("só entram as cláusulas dos serviços que o contrato tem", () => {
    expect(cl.map((x) => x.id)).toContain("limpeza");
    expect(cl.map((x) => x.id)).not.toContain("manutencao");
  });
  it("as condições que o cliente aceitou entram sempre, tal como estão", () => {
    expect(clausulasQueEntram({ id: "x", nome: "x", clausulas: [{ id: "a", titulo: "A", texto: "B" }] }, c.linhas)).toHaveLength(2);
    expect(escrever(cl, v).pop()!.texto).toBe(c.condicoes);
  });
  it("fica tudo preenchido e nada por resolver", () => {
    const t = escrever(cl, v).map((x) => x.texto).join("\n");
    expect(t).not.toMatch(/\{\{/);
    expect(t).toContain("no edifício Sede");
    expect(t).toContain("com IVA a 23% incluído");
    expect(oQueFaltaNoContrato(partes(), cl, v)).toBeNull();
  });
  it("o que se preenche não volta a ser lido", () => expect(preencher("{{cliente}}", { cliente: "{{nif}}", nif: "1" })).toBe("{{nif}}"));
  it("quem escreve vê nomes, e guarda-se o espaço", () => {
    const t = "A {{empresa}} e {{cliente}}{{no_edificio}}.";
    expect(paraEscrever(t)).toBe("A [A nossa empresa] e [Cliente][No edifício].");
    expect(paraGuardar(paraEscrever(t))).toBe(t);
    for (const x of MINUTA_BASE.clausulas) expect(paraGuardar(paraEscrever(x.texto))).toBe(x.texto);
  });
  it("um espaço vazio ou desconhecido trava o envio", () => {
    expect(espacosPorResolver("{{morada}} e [data da reunião] e {{no_edificio}}", { morada: " ", no_edificio: "" })).toEqual(["Morada do cliente", "data da reunião"]);
    expect(oQueFaltaNoContrato(partes(), [...cl, { id: "z", titulo: "Z", texto: "[por decidir]" }], v)).toMatchObject({ onde: "clausulas", clausula: "z" });
    expect(oQueFaltaNoContrato(partes(), [{ id: "z", titulo: "Z", texto: "" }], v)).toMatchObject({ clausula: "z" });
  });
  it("mostra a cor o que se preencheu", () => {
    expect(bocados("De {{cliente}} a {{nif}}{{no_edificio}}!", { cliente: "Escola", nif: "", no_edificio: "" })).toEqual([{ texto: "De " }, { texto: "Escola", espaco: "cliente" }, { texto: " a " }, { texto: "[NIF do cliente]", espaco: "nif", falta: true }, { texto: "!" }]);
  });
});
describe("antes de enviar", () => {
  it("pede os dados das duas partes, um de cada vez", () => {
    const v = valoresDasVariaveis(c, partes()), p = partes();
    expect(oQueFaltaNoContrato({ ...p, empresa: { ...p.empresa, nif: "" } }, [], v)).toMatchObject({ onde: "empresa", campo: "empresa-nif" });
    expect(oQueFaltaNoContrato({ ...p, cliente: { ...p.cliente, nif: "500000001" } }, [], v)).toMatchObject({ onde: "cliente", texto: "Confirma o NIF do cliente." });
    expect(oQueFaltaNoContrato({ ...p, cliente: { ...p.cliente, morada: " " } }, [], v)).toMatchObject({ campo: "cliente-morada" });
  });
  it("confere o último algarismo do NIF", () => {
    expect([nifValido("123456789"), nifValido("123 456 789"), nifValido("PT123456789"), nifValido("123456780"), nifValido("12345678")]).toEqual([true, true, true, false, false]);
  });
  it("confere as contas do que o cliente aceitou", () => {
    expect(conferirProposta(c).every((x) => x.ok)).toBe(true);
    expect(conferirProposta({ ...c, valor_mes: 310 }).find((x) => x.id === "soma")!.ok).toBe(false);
    expect(conferirProposta({ ...c, linhas: [{ ...c.linhas[0]!, itens: [{ ...c.linhas[0]!.itens![0]! }] }] }).find((x) => x.id === "soma")!.ok).toBe(false);
    expect(conferirProposta({ ...c, linhas: [{ ...c.linhas[0]!, itens: c.linhas[0]!.itens!.map((i) => ({ ...i, valor: null })) }] }).find((x) => x.id === "soma")!.ok).toBe(true);
  });
});
