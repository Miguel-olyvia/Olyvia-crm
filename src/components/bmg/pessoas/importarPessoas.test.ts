// CRM → Pessoas BMG (fatia D): as contas puras de «Importar contactos» — colunas adivinhadas, papel em PT, CSV com «;» ou «,»,
// UTF-8 ou Windows-1252, números do Excel sem notação científica, o número da linha no ficheiro, e os CSV do modelo e das linhas
// com erro (sem fórmulas).
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  adivinharMapa, csvErros, csvModelo, decodificarCsv, lerCsv, linhasDaMatriz, matrizDeFolha, papelDoTexto, planoDe, separadorCsv,
  type ResultadoImport,
} from "./importarPessoas";

describe("Importar contactos: colunas e papel", () => {
  it("adivinha as colunas pelos cabeçalhos em PT (acentos, maiúsculas, sinónimos)", () => {
    const m = adivinharMapa(["NOME", "E-mail", "Telemóvel", "Empresa", "Função", "Observações", "Edifício", "Papel", "Outra"]);
    expect(m).toEqual({ nome: 0, email: 1, telefone: 2, entidade: 3, cargo: 4, notas: 5, edificio: 6, papel: 7 });
    expect(adivinharMapa(["Coisa", "Email"])).toMatchObject({ nome: -1, email: 1 });
  });

  it("«Nome do condomínio» não é o nome da pessoa: exato primeiro, prefixo só sem ambiguidade e nunca «Nome do/da…»", () => {
    expect(adivinharMapa(["Nome do condomínio", "Email"])).toMatchObject({ nome: -1, email: 1 });
    expect(adivinharMapa(["Nome do condomínio", "Nome"])).toMatchObject({ nome: 1 });
    expect(adivinharMapa(["Nome da administradora", "Nome completo"])).toMatchObject({ nome: 1 });
    // dois candidatos por prefixo: não adivinha
    expect(adivinharMapa(["Telefone casa", "Telefone trabalho"])).toMatchObject({ telefone: -1 });
    expect(adivinharMapa(["Telefone casa", "Nome"])).toMatchObject({ telefone: 0, nome: 1 });
  });

  it("papel escrito em PT → a chave da base; desconhecido segue (o servidor dá erro)", () => {
    expect(papelDoTexto("Condómina")).toBe("condomino");
    expect(papelDoTexto("Administradora")).toBe("administrador");
    expect(papelDoTexto("Gestor de contrato")).toBe("gestor");
    expect(papelDoTexto("Concierge")).toBe("porteiro");
    expect(papelDoTexto("Decisor")).toBe("decisor");
    expect(papelDoTexto("Arquiteto")).toBe("arquiteto");
    expect(papelDoTexto(" ")).toBe("");
  });
});

describe("Importar contactos: ler e montar", () => {
  it("CSV com «;» (Excel PT) ou «,»; aspas com o separador lá dentro; telefones como texto; linhas vazias fora", () => {
    expect(separadorCsv("a;b;c\n1,2;3")).toBe(";");
    expect(separadorCsv("a,b,c\n")).toBe(",");
    const m = lerCsv("\uFEFFNome;Telefone;Notas\nAna;0912 345;\"Liga; depois\"\n;;\n");
    expect(m.cabecalhos).toEqual(["Nome", "Telefone", "Notas"]);
    expect(m.linhas).toEqual([["Ana", "0912 345", "Liga; depois"]]);
    expect(lerCsv("Nome,Email\nRui,r@x.pt\n").linhas).toEqual([["Rui", "r@x.pt"]]);
  });

  it("CSV em Windows-1252 (Excel PT «CSV») lê-se com os acentos; UTF-8 continua UTF-8", () => {
    // «Nome;Edifício\r\nJoão;Edifício Sol\r\n» em 1252: í = 0xED, ã = 0xE3
    const ansi = new Uint8Array([
      ..."Nome;Edif".split("").map((c) => c.charCodeAt(0)), 0xed, ..."cio\r\nJo".split("").map((c) => c.charCodeAt(0)), 0xe3,
      ..."o;Edif".split("").map((c) => c.charCodeAt(0)), 0xed, ..."cio Sol\r\n".split("").map((c) => c.charCodeAt(0)),
    ]);
    const m = lerCsv(decodificarCsv(ansi));
    expect(m.cabecalhos).toEqual(["Nome", "Edifício"]);
    expect(m.linhas).toEqual([["João", "Edifício Sol"]]);
    expect(decodificarCsv(new TextEncoder().encode("João"))).toBe("João");
  });

  it("CSV: o número é o da linha física onde o registo começa (linhas vazias e quebras dentro de aspas contam)", () => {
    const m = lerCsv('Nome;Notas\r\nAna;"linha 1\nlinha 2"\r\n\r\nRui;\r\n');
    expect(m.linhas).toEqual([["Ana", "linha 1\nlinha 2"], ["Rui", ""]]);
    expect(linhasDaMatriz(m, adivinharMapa(m.cabecalhos)).map((l) => l.noFicheiro)).toEqual([2, 5]);
  });

  it("Excel: telefones de 12+ dígitos chegam inteiros (não «3,51912E+11») e o número é a linha da folha", () => {
    const ws = XLSX.utils.aoa_to_sheet([["Nome", "Telefone"], ["Ana", 351912345678], [], ["Rui", 351912399999]], { origin: "A3" } as XLSX.AOA2SheetOpts);
    // o Excel formata números grandes em notação científica no texto da célula
    for (const k of ["B4", "B6"]) (ws[k] as XLSX.CellObject).w = "3,51912E+11";
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Folha1");
    const m = matrizDeFolha(XLSX.read(XLSX.write(wb, { type: "array", bookType: "xlsx" }), { type: "array" }));
    expect(m.cabecalhos).toEqual(["Nome", "Telefone"]);
    expect(m.linhas).toEqual([["Ana", "351912345678"], ["Rui", "351912399999"]]);
    expect(m.numeros).toEqual([4, 6]);
  });

  it("monta as linhas só com os campos preenchidos e o número da linha no ficheiro", () => {
    const m = lerCsv("Nome;Email;Papel\nAna;;Condómino\nRui;r@x.pt;\n");
    expect(linhasDaMatriz(m, adivinharMapa(m.cabecalhos))).toEqual([
      { noFicheiro: 2, dados: { nome: "Ana", papel: "condomino" } },
      { noFicheiro: 3, dados: { nome: "Rui", email: "r@x.pt" } },
    ]);
  });

  it("o resultado volta à linha certa do ficheiro (sem o código BMG no motivo)", () => {
    const linhas = Array.from({ length: 1000 }, (_, i) => ({ noFicheiro: i + 3, dados: { nome: `P${i}` } }));
    const r: ResultadoImport = {
      simulado: true, total: 1000, criar: 999, juntar: 0, ignorar: 0, erros: 1, avisos: 0,
      linhas: [{ linha: 501, acao: "erro", motivo: "BMG005: nome é obrigatório." }],
    };
    const p = planoDe(linhas, r);
    expect(p.total).toBe(1000);
    expect(p.linhas).toEqual([{ linha: 501, acao: "erro", motivo: "nome é obrigatório.", noFicheiro: 503, dados: { nome: "P500" } }]);
    expect(csvErros(p.linhas)).toBe("\uFEFFLinha;Nome;Email;Telefone;Entidade;Cargo;Notas;Edifício;Papel;Motivo\r\n503;P500;;;;;;;;nome é obrigatório.\r\n");
  });

  it("CSV de erros sem injeção de fórmulas: = + - @ tabulação e CR à frente levam «'»", () => {
    const l = (dados: Record<string, string>) => ({ linha: 1, acao: "erro" as const, motivo: "-x", noFicheiro: 2, dados });
    const out = csvErros([l({ nome: "=HYPERLINK(\"http://x\")", email: "+351", telefone: "-1", entidade: "@SUM(A1)", cargo: "\tx", notas: "\rY" })]);
    const linha = out.split("\r\n")[1]!;
    expect(linha).toBe(`2;"'=HYPERLINK(""http://x"")";'+351;'-1;'@SUM(A1);'\tx;"'\rY";;;'-x`);
    expect(csvErros([l({ nome: "Ana" })]).split("\r\n")[1]).toBe("2;Ana;;;;;;;;'-x");
  });

  it("o modelo tem os cabeçalhos que o importador reconhece", () => {
    const m = lerCsv(csvModelo());
    expect(adivinharMapa(m.cabecalhos)).toEqual({ nome: 0, email: 1, telefone: 2, entidade: 3, cargo: 4, notas: 5, edificio: 6, papel: 7 });
    expect(linhasDaMatriz(m, adivinharMapa(m.cabecalhos))[0]!.dados.papel).toBe("administrador");
  });
});
