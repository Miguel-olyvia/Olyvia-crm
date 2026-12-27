import { describe, expect, it } from "vitest";
import { GRUPOS_DOCUMENTO, NOME_TIPO_DOCUMENTO, anosDe, enderecoDropbox, porAnos, type Documento, type TipoDocumento } from "./arquivo";
const d = (id: string, x: Partial<Documento> = {}): Documento => ({ id, cliente_id: "c", empresa_id: null, tipo: "proposta", titulo: id, numero: null, data: null, valor: null, valor_por: null, servicos: [], situacao: null, inicio: null, fim: null, descricao: null, quantidade: 1, origem: "dropbox", caminho: null, ...x });

describe("arquivo", () => {
  it("cada tipo está num grupo e só num", () => {
    for (const t of Object.keys(NOME_TIPO_DOCUMENTO) as TipoDocumento[]) expect(GRUPOS_DOCUMENTO.filter((g) => g.tipos.includes(t)), t).toHaveLength(1);
  });
  it("a ligação abre a pasta com o ficheiro à vista; as fotografias abrem só a pasta", () => {
    expect(enderecoDropbox(d("a", { caminho: "R B/01. Clientes/Zé/P#1.pdf" }))).toBe("https://www.dropbox.com/work/R%20B/01.%20Clientes/Z%C3%A9?preview=P%231.pdf");
    expect(enderecoDropbox(d("a", { caminho: "R B/Zé/Fotos/", tipo: "fotos" }))).toBe("https://www.dropbox.com/work/R%20B/Z%C3%A9/Fotos");
    expect(enderecoDropbox(d("a"))).toBeNull(); expect(enderecoDropbox(d("a", { origem: "manual", caminho: "x/y" }))).toBeNull();
  });
  it("do ano mais recente para trás, contratos primeiro, e o que não tem data no fim", () => {
    const l = porAnos([d("velha", { data: "2021-05-01" }), d("sem"), d("p", { data: "2026-06-01" }), d("k", { data: "2026-01-01", tipo: "contrato" }), d("q", { data: "2026-08-01" })]);
    expect(l.map((x) => [x.ano, x.documentos.map((y) => y.id)])).toEqual([["2026", ["k", "q", "p"]], ["2021", ["velha"]], ["Sem data", ["sem"]]]);
  });
  it("diz os anos que cobre", () => { expect(anosDe({ de: 2021, ate: 2026 })).toBe("2021 a 2026"); expect(anosDe({ de: 2025, ate: 2025 })).toBe("2025"); expect(anosDe({ de: null, ate: null })).toBe(""); expect(anosDe(undefined)).toBe(""); });
});
