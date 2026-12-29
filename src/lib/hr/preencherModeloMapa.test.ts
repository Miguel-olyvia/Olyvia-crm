import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { COLUNAS_DO_MAPA, NOME_DO_SEPARADOR, type LinhaDoMapa } from "./mapaVariaveis";
import { ErroDoModelo, preencherModeloDoMapa } from "./preencherModeloMapa";

function modelo(linhas: unknown[][], nome: string = NOME_DO_SEPARADOR): Uint8Array {
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet([["Instruções"], ["Não alterar"]]), "Instruções");
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(linhas), nome);
  return new Uint8Array(XLSX.write(livro, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}
const linha = (nome: string, obs = ""): LinhaDoMapa => ({ pessoaId: nome, valores: [nome, 20, 0, 4, "Não", "Sim", 50, 0, 0, 1, 0.75, 0, 0, 0, 0, obs] });
const abrir = (f: Uint8Array): { separadores: string[]; linhas: unknown[][] } => {
  const livro = XLSX.read(f, { type: "array" });
  return { separadores: livro.SheetNames, linhas: XLSX.utils.sheet_to_json<unknown[]>(livro.Sheets[NOME_DO_SEPARADOR], { header: 1, defval: "" }) };
};

describe("preencher o modelo da contabilidade", () => {
  it("escreve por baixo do cabeçalho e deixa os outros separadores", async () => {
    const r = await preencherModeloDoMapa(modelo([["Mapa de dezembro"], [], [...COLUNAS_DO_MAPA]]), [linha("Ana", "Baixa & <férias>"), linha("Rui")]);
    const { separadores, linhas } = abrir(r.ficheiro);
    expect(separadores).toEqual(["Instruções", NOME_DO_SEPARADOR]);
    expect(linhas[2]).toEqual([...COLUNAS_DO_MAPA]);
    expect(linhas[3]).toEqual(["Ana", 20, 0, 4, "Não", "Sim", 50, 0, 0, 1, 0.75, 0, 0, 0, 0, "Baixa & <férias>"]);
    expect(linhas[4][0]).toBe("Rui");
    expect(r.colunasEmFalta).toEqual([]);
  });

  it("quem já tem o nome no modelo fica na sua linha", async () => {
    const r = await preencherModeloDoMapa(modelo([[...COLUNAS_DO_MAPA], ["Rui"], ["Ana"]]), [linha("Ana", "a"), linha("Eva", "e")]);
    const { linhas } = abrir(r.ficheiro);
    expect(linhas.slice(1).map((l) => [l[0], l[15]])).toEqual([["Rui", ""], ["Ana", "a"], ["Eva", "e"]]);
  });

  it("aceita as colunas por outra ordem e diz as que faltam", async () => {
    const semKm = COLUNAS_DO_MAPA.filter((c) => !c.startsWith("Quil")).reverse();
    const r = await preencherModeloDoMapa(modelo([semKm]), [linha("Ana", "nota")]);
    const { linhas } = abrir(r.ficheiro);
    expect(linhas[1][0]).toBe("nota");
    expect(linhas[1][semKm.length - 1]).toBe("Ana");
    expect(r.colunasEmFalta).toEqual(["Quilómetros (N.º Km)"]);
  });

  it("recusa um ficheiro que não é o modelo", async () => {
    await expect(preencherModeloDoMapa(new Uint8Array([1, 2, 3]), [])).rejects.toThrow(ErroDoModelo);
    await expect(preencherModeloDoMapa(modelo([[...COLUNAS_DO_MAPA]], "Outro"), [])).rejects.toMatchObject({ motivo: "sem_separador" });
    await expect(preencherModeloDoMapa(modelo([["Nome", "Valor"]]), [])).rejects.toMatchObject({ motivo: "sem_cabecalho" });
  });
});
