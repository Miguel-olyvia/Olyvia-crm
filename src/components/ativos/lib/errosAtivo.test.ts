// Os erros da base dos Ativos: os códigos novos da fase A1 (ATV19 a ATV33), os da fase 1 (ATV34 prefixo, ATV35 horizonte, ATV36 e ATV37 do
// termo) e as várias causas do ATV26 (entrega recusada).
import { describe, expect, it } from "vitest";
import { CAMPO_DA_REQUISICAO, campoDaRequisicao, chaveDoErro, codigoAtv, CODIGOS_ATV, detalheDaBase, refazListaAposErro, subcodigoAtv } from "./errosAtivo";
import { ativosTranslations } from "@/translations/ativos";
import { ativosAnexosTranslations } from "@/translations/ativosAnexos";
import { ativosCamposTranslations } from "@/translations/ativosCampos";
import { ativosLicencasTranslations } from "@/translations/ativosLicencas";
import { ativosLinhasTranslations } from "@/translations/ativosLinhas";
import { ativosPatrimonioTranslations } from "@/translations/ativosPatrimonio";
import { ativosViaturasTranslations } from "@/translations/ativosViaturas";

// Os textos de Ativos vivem em sete módulos juntados em `tabelaFundida.ts`: os de sempre, os do património, os das licenças, os das linhas, os dos documentos, os dos campos por tipo e os das viaturas.
const textos = {
  pt: { ...ativosTranslations.pt, ...ativosPatrimonioTranslations.pt, ...ativosLicencasTranslations.pt, ...ativosLinhasTranslations.pt, ...ativosAnexosTranslations.pt, ...ativosCamposTranslations.pt, ...ativosViaturasTranslations.pt },
  en: { ...ativosTranslations.en, ...ativosPatrimonioTranslations.en, ...ativosLicencasTranslations.en, ...ativosLinhasTranslations.en, ...ativosAnexosTranslations.en, ...ativosCamposTranslations.en, ...ativosViaturasTranslations.en },
};

const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });

describe("códigos ATV da A1", () => {
  it("reconhece ATV19 a ATV37 (e continua a reconhecer os de antes)", () => {
    for (let n = 19; n <= 37; n += 1) {
      const codigo = `ATV${n}`;
      expect(CODIGOS_ATV as readonly string[]).toContain(codigo);
      expect(codigoAtv(erro(codigo))).toBe(codigo);
    }
    expect(codigoAtv(erro("ATV07"))).toBe("ATV07");
    expect(codigoAtv(erro("ATV99"))).toBeNull();
  });

  it("todos os códigos têm texto em pt e en, e nenhum chega ao ecrã em bruto", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (const codigo of CODIGOS_ATV) {
        const chave = chaveDoErro(erro(codigo));
        expect(textos[lingua][chave], `${lingua} ${chave}`).toBeTruthy();
      }
    }
  });
});

describe("ATV26 (entrega recusada): cada causa tem o seu texto", () => {
  const causas: [string, string][] = [
    ["Só os ativos do grupo Pessoas se entregam a uma pessoa.", "grupo"],
    ["Este ativo está desativado. Reative-o em Ativos antes de o entregar.", "desativado"],
    ["Este ativo já está entregue a outra pessoa.", "ocupado"],
    ["A data de entrega é anterior à compra ou ao início do aluguer.", "antesDoInicio"],
    ["A data de entrega é depois do fim do aluguer.", "depoisDoFim"],
    ["O contrato de aluguer já terminou: não se entrega.", "contratoTerminado"],
    ["Esta entrega cruza outra ocupação do mesmo ativo. Corrija as datas.", "cruza"],
    ["O equipamento mudou entretanto. Volte a abrir a lista.", "mudou"],
  ];

  it.each(causas)("%s -> %s", (detalhe, sub) => {
    expect(subcodigoAtv(erro("ATV26", detalhe))).toBe(`ATV26.${sub}`);
    const chave = chaveDoErro(erro("ATV26", detalhe));
    expect(chave).toBe(`ativos.erro.ATV26.${sub}`);
    expect(ativosTranslations.pt[chave]).toBeTruthy();
    expect(ativosTranslations.en[chave]).toBeTruthy();
  });

  it("sem detalhe legível cai no texto geral do ATV26", () => {
    expect(subcodigoAtv(erro("ATV26"))).toBeNull();
    expect(chaveDoErro(erro("ATV26"))).toBe("ativos.erro.ATV26");
  });

  it("as três recusas novas do RH têm texto claro: entrega daqui a mais de 7 dias sem data de compra, contrato terminado e início depois da entrega", () => {
    expect(ativosTranslations.pt["ativos.erro.ATV07"]).toMatch(/7 dias/);
    expect(ativosTranslations.pt["ativos.erro.ATV07"]).toMatch(/data de compra/);
    expect(ativosTranslations.pt["ativos.erro.ATV26.contratoTerminado"]).toMatch(/terminou/);
    expect(ativosTranslations.pt["ativos.erro.ATV26.antesDoInicio"]).toMatch(/início do aluguer/);
    expect(ativosTranslations.en["ativos.erro.ATV07"]).toMatch(/7 days/);
  });
});

describe("a lista refaz-se quando a base diz que o ativo mudou", () => {
  it("ATV26 por mudança entretanto refaz; as outras causas do ATV26 não", () => {
    expect(refazListaAposErro(erro("ATV26", "O equipamento mudou entretanto. Volte a abrir a lista."))).toBe(true);
    expect(refazListaAposErro(erro("ATV26", "Esta entrega cruza outra ocupação do mesmo ativo. Corrija as datas."))).toBe(false);
    expect(refazListaAposErro(erro("ATV14"))).toBe(true);
  });
});

describe("requisições do armazém (ATV38 a ATV54)", () => {
  it("reconhece ATV38 a ATV54 na mensagem e nos detalhes, e a chave do texto é ativos.erro.ATVnn", () => {
    for (let n = 38; n <= 54; n += 1) {
      const codigo = `ATV${n}`;
      expect(CODIGOS_ATV as readonly string[]).toContain(codigo);
      expect(codigoAtv(erro(codigo))).toBe(codigo);
      expect(codigoAtv({ code: "P0001", message: "outra coisa", details: `${codigo}: motivo` })).toBe(codigo);
      expect(chaveDoErro(erro(codigo))).toBe(`ativos.erro.${codigo}`);
    }
    // O primeiro código que o desenho ainda não define (ATV55 a ATV59: estado de uso e modalidade, P2; ATV60 a ATV65: campos da ficha, P3; ATV66 a ATV73: licenças, P4).
    expect(codigoAtv(erro("ATV99"))).toBeNull();
  });

  it("o campo do formulário de cada erro", () => {
    const esperado = { ATV39: "armazemCasa", ATV54: "armazemCasa", ATV43: "pessoa", ATV44: "destino", ATV45: "datas", ATV46: "regressoEm", ATV47: "horimetro", ATV48: "checklist", ATV49: "estadoRegresso", ATV52: "notas" };
    for (const [codigo, campo] of Object.entries(esperado)) {
      expect(CAMPO_DA_REQUISICAO[codigo as keyof typeof CAMPO_DA_REQUISICAO], codigo).toBe(campo);
      expect(campoDaRequisicao(erro(codigo))).toBe(campo);
    }
    expect(campoDaRequisicao(erro("ATV42"))).toBeNull();
    expect(campoDaRequisicao({ code: "42501", message: "permission denied" })).toBeNull();
  });

  it("a lista refaz-se com ATV42 e ATV50 (a requisição mudou entretanto)", () => {
    expect(refazListaAposErro(erro("ATV42"))).toBe(true);
    expect(refazListaAposErro(erro("ATV50"))).toBe(true);
    expect(refazListaAposErro(erro("ATV43"))).toBe(false);
  });

  it("ATV45, ATV46, ATV47, ATV51 e ATV54 mostram o DETAIL da base; os outros não", () => {
    for (const codigo of ["ATV45", "ATV46", "ATV47", "ATV51", "ATV54"]) expect(detalheDaBase(erro(codigo, "O motivo exacto."))).toBe("O motivo exacto.");
    expect(detalheDaBase(erro("ATV42", "O motivo exacto."))).toBeNull();
  });

  it("todos os códigos novos têm texto em pt e em en", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (let n = 38; n <= 54; n += 1) expect(ativosTranslations[lingua][`ativos.erro.ATV${n}`], `${lingua} ATV${n}`).toBeTruthy();
    }
  });
});
