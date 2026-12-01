// P9: a leitura tolerante da resposta de rpc_patrimonio_meus, a descrição de uma avaria (a mesma regra da base: 5 a 500 caracteres, controlo vira espaço) e o código ATV84.
import { describe, expect, it } from "vitest";
import { ativosPatrimonioTranslations } from "@/translations/ativosPatrimonio";
import { chaveDoErro, codigoAtv, CODIGOS_ATV } from "./errosAtivo";
import { DESCRICAO_MAX, DESCRICAO_MIN, descricaoValida, meusDaResposta, normalizarDescricao, totalDeItens } from "./meusEquipamentos";

const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });

describe("meusDaResposta", () => {
  it("lê as quatro listas, com o termo como estado e sem inventar nada", () => {
    const r = meusDaResposta({
      tem_ficha: true,
      ativos: [
        { id: "a1", codigo: "PES-0001", nome: "Portátil Dell", tipo: "portatil", num_serie: "SN1", desde: "2026-03-01", termo: "assinado" },
        { id: "a2", codigo: null, nome: "Telemóvel", tipo: "telemovel", num_serie: null, desde: "2026-04-01", termo: "por_assinar" },
        { id: "a3", codigo: "PES-0003", nome: "Capacete", tipo: "outro", num_serie: null, desde: null, termo: null },
      ],
      licencas: [{ id: "l1", produto: "Microsoft 365", desde: "2026-01-02" }],
      linhas: [{ id: "n1", numero: "+351912345678", operador: "MEO", desde: "2026-02-01" }],
      viaturas: [{ id: "v1", matricula: "AA-00-BB", descricao: "Renault Clio", codigo: "VIA-0001", desde: "2026-05-01" }],
    });
    expect(r.temFicha).toBe(true);
    expect(r.ativos.map((a) => [a.id, a.codigo, a.termo])).toEqual([["a1", "PES-0001", "assinado"], ["a2", null, "por_assinar"], ["a3", "PES-0003", null]]);
    expect(r.ativos[0]).toMatchObject({ nome: "Portátil Dell", tipo: "portatil", numSerie: "SN1", desde: "2026-03-01" });
    expect(r.licencas).toEqual([{ id: "l1", produto: "Microsoft 365", desde: "2026-01-02" }]);
    expect(r.linhas).toEqual([{ id: "n1", numero: "+351912345678", operador: "MEO", desde: "2026-02-01" }]);
    expect(r.viaturas).toEqual([{ id: "v1", matricula: "AA-00-BB", descricao: "Renault Clio", codigo: "VIA-0001", desde: "2026-05-01" }]);
    expect(totalDeItens(r)).toBe(6);
  });

  it("sem ficha: temFicha falso e tudo vazio", () => {
    const r = meusDaResposta({ tem_ficha: false, ativos: [], licencas: [], linhas: [], viaturas: [] });
    expect(r).toEqual({ temFicha: false, ativos: [], licencas: [], linhas: [], viaturas: [] });
    expect(totalDeItens(r)).toBe(0);
  });

  it("uma resposta estranha dá vazio com ficha falsa; linhas sem id ou sem nome são ignoradas; um termo desconhecido vira nulo", () => {
    for (const mau of [null, undefined, "x", 3, [], {}]) expect(meusDaResposta(mau)).toEqual({ temFicha: false, ativos: [], licencas: [], linhas: [], viaturas: [] });
    const r = meusDaResposta({
      tem_ficha: true,
      ativos: [{ nome: "sem id" }, { id: "a1" }, { id: "a2", nome: "Bom", termo: "inventado" }, "lixo", null],
      licencas: [{ id: "l1" }, { produto: "sem id" }],
      linhas: [{ id: "n1" }, { numero: "sem id" }],
      viaturas: [{ id: "v1" }, { matricula: "sem id" }],
    });
    expect(r.ativos).toHaveLength(1);
    expect(r.ativos[0]).toMatchObject({ id: "a2", nome: "Bom", termo: null, codigo: null });
    expect(r.licencas).toEqual([]);
    expect(r.linhas).toEqual([]);
    expect(r.viaturas).toEqual([]);
  });

  it("o que a base não devia mandar (custos) nunca chega ao ecrã, mesmo que venha na resposta", () => {
    const r = meusDaResposta({
      tem_ficha: true,
      ativos: [{ id: "a1", nome: "Portátil", valor_compra: 1500, renda_mensal: 40 }],
      linhas: [{ id: "n1", numero: "+351912345678", mensalidade: 12 }],
      licencas: [{ id: "l1", produto: "X", custo: 9 }],
    });
    expect(JSON.stringify(r)).not.toMatch(/1500|valor|renda|mensalidade|custo|"40"|12\b/);
  });
});

describe("a descrição de uma avaria", () => {
  it("normaliza como a base: controlo (quebras de linha, tabulações) vira espaço, apara", () => {
    expect(normalizarDescricao("  não liga\n\tao ligar  ")).toBe("não liga ao ligar");
    expect(normalizarDescricao("\u0000\u0007x")).toBe("x");
  });

  it("serve de 5 a 500 caracteres depois de normalizada", () => {
    expect(DESCRICAO_MIN).toBe(5);
    expect(DESCRICAO_MAX).toBe(500);
    expect(descricaoValida("")).toBe(false);
    expect(descricaoValida("    ")).toBe(false);
    expect(descricaoValida("abcd")).toBe(false);
    expect(descricaoValida("abcde")).toBe(true);
    expect(descricaoValida("a".repeat(500))).toBe(true);
    expect(descricaoValida("a".repeat(501))).toBe(false);
    expect(descricaoValida("  a\nb  ")).toBe(false);
    expect(descricaoValida("  abc \n de  ")).toBe(true);
  });
});

describe("ATV84 (avaria: descrição inválida ou o equipamento não é seu)", () => {
  it("é um código conhecido, uma só vez, a base responde-o como mensagem e a chave do ecrã é a dele; o ATV99 continua desconhecido", () => {
    expect((CODIGOS_ATV as readonly string[]).filter((c) => c === "ATV84")).toHaveLength(1);
    expect(codigoAtv(erro("ATV84"))).toBe("ATV84");
    expect(chaveDoErro(erro("ATV84"))).toBe("ativos.erro.ATV84");
    expect(codigoAtv(erro("ATV99"))).toBeNull();
  });

  it("tem texto próprio em pt e en", () => {
    for (const lingua of ["pt", "en"] as const) expect(ativosPatrimonioTranslations[lingua]["ativos.erro.ATV84"], lingua).toBeTruthy();
  });
});
