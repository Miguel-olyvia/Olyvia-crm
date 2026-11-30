// P3: os códigos ATV60 a ATV65 (texto inválido, fornecedor, campo que não serve ao tipo, garantia, peça do kit, prazo). Cada um tem texto próprio
// em pt e en; os de um campo do formulário dizem qual (o ATV60 pelo nome da chave no DETAIL da base).
import { describe, expect, it } from "vitest";
import { ativosPatrimonioTranslations } from "@/translations/ativosPatrimonio";
import { ativosTranslations } from "@/translations/ativos";
import { campoDoErro, chaveDoErro, codigoAtv, CODIGOS_ATV, detalheDaBase, refazListaAposErro } from "./errosAtivo";

const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });
const textos = { pt: { ...ativosTranslations.pt, ...ativosPatrimonioTranslations.pt }, en: { ...ativosTranslations.en, ...ativosPatrimonioTranslations.en } };

describe("ATV60 a ATV65", () => {
  it("são códigos conhecidos; ATV99 (sentinela) não", () => {
    for (let n = 60; n <= 65; n += 1) {
      expect(CODIGOS_ATV as readonly string[]).toContain(`ATV${n}`);
      expect(codigoAtv(erro(`ATV${n}`))).toBe(`ATV${n}`);
    }
    expect(codigoAtv(erro("ATV99"))).toBeNull();
  });

  it("cada um tem texto próprio em pt e en", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (let n = 60; n <= 65; n += 1) expect(textos[lingua][chaveDoErro(erro(`ATV${n}`))], `${lingua} ATV${n}`).toBeTruthy();
    }
  });

  it("o ATV60 diz o campo pelo nome da chave no motivo da base", () => {
    expect(campoDoErro(erro("ATV60", "marca: no máximo 60 caracteres."))).toBe("marcaFicha");
    expect(campoDoErro(erro("ATV60", "modelo: no máximo 80 caracteres."))).toBe("modeloFicha");
    expect(campoDoErro(erro("ATV60", "codigo_antigo: no máximo 60 caracteres."))).toBe("codigoAntigo");
    expect(campoDoErro(erro("ATV60", "it_nome_pc: só letras, dígitos e hífen."))).toBe("itNomePc");
    expect(campoDoErro(erro("ATV60", "it_sistema: no máximo 60 caracteres."))).toBe("itSistema");
    expect(campoDoErro(erro("ATV60", "it_ram_gb: entre 1 e 4096."))).toBe("itRam");
    expect(campoDoErro(erro("ATV60", "it_disco_gb: entre 1 e 1000000."))).toBe("itDisco");
    expect(campoDoErro(erro("ATV60", "horimetro_horas: não negativo, uma casa decimal."))).toBe("horimetro");
    expect(campoDoErro(erro("ATV60", "horimetro_em: data inválida."))).toBe("horimetroEm");
    expect(campoDoErro(erro("ATV60", "horimetro_em: obrigatória com horas."))).toBe("horimetroEm");
    expect(campoDoErro(erro("ATV60", "garantia_ate: data inválida."))).toBe("garantia");
    expect(campoDoErro(erro("ATV60", "O IMEI de um telemóvel tem 15 dígitos."))).toBe("numSerie");
    expect(campoDoErro(erro("ATV60", "qualquer outra coisa"))).toBeNull();
  });

  it("ATV61 é do fornecedor, ATV63 da garantia; ATV62, ATV64 e ATV65 não são de um campo do formulário do ativo", () => {
    expect(campoDoErro(erro("ATV61"))).toBe("fornecedor");
    expect(campoDoErro(erro("ATV63"))).toBe("garantia");
    for (const c of ["ATV62", "ATV64", "ATV65"]) expect(campoDoErro(erro(c)), c).toBeNull();
  });

  it("os textos próprios mandam: a base não dita a frase (só o DETAIL genérico dos que já o faziam)", () => {
    for (let n = 60; n <= 65; n += 1) expect(detalheDaBase(erro(`ATV${n}`, "texto da base")), `ATV${n}`).toBeNull();
  });

  it("nenhum refaz a lista (não dizem que o ativo mudou entretanto)", () => {
    for (let n = 60; n <= 65; n += 1) expect(refazListaAposErro(erro(`ATV${n}`))).toBe(false);
  });
});

describe("textos da ficha", () => {
  const chaves = [
    "ativos.ficha.titulo", "ativos.ficha.marca", "ativos.ficha.modelo", "ativos.ficha.fornecedor", "ativos.ficha.fornecedorNenhum", "ativos.ficha.garantia",
    "ativos.ficha.codigoAntigo", "ativos.ficha.it", "ativos.ficha.itNomePc", "ativos.ficha.itSistema", "ativos.ficha.itRam", "ativos.ficha.itDisco",
    "ativos.ficha.horimetro", "ativos.ficha.horimetroEm", "ativos.ficha.imeiAjuda",
    "ativos.val.marca", "ativos.val.modeloFicha", "ativos.val.codigoAntigo", "ativos.val.itSistema", "ativos.val.itNomePc", "ativos.val.itRam", "ativos.val.itDisco",
    "ativos.val.horimetro", "ativos.val.horimetroEm", "ativos.val.horimetroEmFalta", "ativos.val.garantia", "ativos.val.garantiaAntesCompra", "ativos.val.imei",
    "ativos.kit.titulo", "ativos.kit.editar", "ativos.kit.guardar", "ativos.kit.adicionar", "ativos.kit.vazio",
    "ativos.val.pecaDescricao", "ativos.val.pecaQuantidade", "ativos.val.pecaValor", "ativos.val.pecaLigacao", "ativos.val.pecaRepetida",
    "ativos.prazos.titulo", "ativos.prazos.registar", "ativos.prazos.vazio", "ativos.prazo.revisao", "ativos.prazo.inspecao", "ativos.prazo.seguro", "ativos.prazo.calibracao",
    "ativos.val.prazoTipo", "ativos.val.prazoData", "ativos.val.prazoFeito", "ativos.val.prazoProximo", "ativos.val.prazoPeriodicidade", "ativos.val.prazoNota", "ativos.val.prazoHorimetroSoServico",
    "ativos.filtro.marca", "ativos.filtro.modelo", "ativos.filtro.fornecedor", "ativos.filtro.garantia",
    "ativos.ficha.fornecedoresACarregar", "ativos.ficha.fornecedoresErro", "ativos.ficha.fornecedoresSemPermissao", "ativos.ficha.aCarregar",
    "ativos.ficha.fornecedorNaoLido", "ativos.ficha.fornecedorSemPermissao",
  ];
  it("existem em pt e em en", () => {
    for (const lingua of ["pt", "en"] as const) for (const c of chaves) expect(textos[lingua][c], `${lingua} ${c}`).toBeTruthy();
  });
});
