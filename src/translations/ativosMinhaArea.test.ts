// Os textos de «Os meus equipamentos» e de reportar uma avaria (P9): pt e en têm as mesmas chaves, nenhum texto vazio, nenhuma chave repete as dos outros módulos dos Ativos, o menu
// tem a sua entrada, e os textos não prometem custos nem email. Estão juntos em `tabelaFundida`.
import { describe, expect, it } from "vitest";
import { ativosAlertasTranslations } from "./ativosAlertas";
import { ativosAnexosTranslations } from "./ativosAnexos";
import { ativosCamposTranslations } from "./ativosCampos";
import { ativosLicencasTranslations } from "./ativosLicencas";
import { ativosLinhasTranslations } from "./ativosLinhas";
import { ativosMinhaAreaTranslations } from "./ativosMinhaArea";
import { ativosPatrimonioTranslations } from "./ativosPatrimonio";
import { ativosTranslations } from "./ativos";
import { ativosViaturasTranslations } from "./ativosViaturas";
import { tabelaFundida } from "./tabelaFundida";

describe("traduções de «Os meus equipamentos»", () => {
  it("pt e en têm exatamente as mesmas chaves, nenhum texto vazio, e nenhuma chave repete as dos outros módulos dos Ativos", () => {
    expect(Object.keys(ativosMinhaAreaTranslations.en).sort()).toEqual(Object.keys(ativosMinhaAreaTranslations.pt).sort());
    const outros = [ativosTranslations, ativosPatrimonioTranslations, ativosLicencasTranslations, ativosLinhasTranslations, ativosAnexosTranslations, ativosCamposTranslations, ativosViaturasTranslations, ativosAlertasTranslations];
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosMinhaAreaTranslations[lingua])) {
        expect(v.trim(), `${lingua} ${k}`).not.toBe("");
        expect(/^(ativos\.meus\.|ativos\.avaria\.|sidebar\.rhExemploMeusEquipamentos$)/.test(k), `${k} fora dos prefixos desta parte`).toBe(true);
        for (const o of outros) expect(k in o[lingua], `${lingua} ${k} repetida`).toBe(false);
      }
    }
  });

  it("existem os textos de cada estado, de cada secção, do termo, do diálogo e dos resultados", () => {
    const chaves = [
      "ativos.meus.titulo", "ativos.meus.sub", "ativos.meus.carregar", "ativos.meus.semFicha", "ativos.meus.semAcesso", "ativos.meus.indisponivel", "ativos.meus.erro", "ativos.meus.tentarOutraVez",
      "ativos.meus.vazio.titulo", "ativos.meus.vazio.corpo",
      "ativos.meus.sec.equipamentos", "ativos.meus.sec.licencas", "ativos.meus.sec.linhas", "ativos.meus.sec.viaturas",
      "ativos.meus.desde", "ativos.meus.serie", "ativos.meus.termo.assinado", "ativos.meus.termo.porAssinar", "ativos.meus.reportar", "ativos.meus.reportarDe",
      "ativos.avaria.titulo", "ativos.avaria.ajuda", "ativos.avaria.campo", "ativos.avaria.contador", "ativos.avaria.valDescricao", "ativos.avaria.enviar", "ativos.avaria.aEnviar", "ativos.avaria.cancelar",
      "ativos.avaria.feito.um", "ativos.avaria.feito.varios", "ativos.avaria.feito.ninguem", "ativos.avaria.erro.demasiadas",
      "sidebar.rhExemploMeusEquipamentos",
    ];
    for (const lingua of ["pt", "en"] as const) for (const k of chaves) expect(ativosMinhaAreaTranslations[lingua][k], `${lingua} ${k}`).toBeTruthy();
  });

  it("o ecrã só tem de ter o que a pessoa pode ver: nenhum texto fala de custos, preços ou email", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosMinhaAreaTranslations[lingua])) {
        expect(v, `${lingua} ${k}`).not.toMatch(/e-?mail|€|custo|preço|price|cost|rent\b|renda/i);
      }
    }
  });

  it("o diálogo diz que a situação do equipamento não muda, e que quem gere os equipamentos é avisado", () => {
    expect(ativosMinhaAreaTranslations.pt["ativos.avaria.ajuda"]).toMatch(/não muda/);
    expect(ativosMinhaAreaTranslations.pt["ativos.avaria.ajuda"]).toMatch(/avis/);
    expect(ativosMinhaAreaTranslations.en["ativos.avaria.ajuda"]).toMatch(/does not change/);
  });

  it("o texto do ATV84 e o do menu estão na tabela fundida, nas duas línguas", () => {
    for (const lingua of ["pt", "en"] as const) {
      expect(tabelaFundida[lingua]["ativos.erro.ATV84"], `${lingua} ATV84`).toBeTruthy();
      expect(tabelaFundida[lingua]["sidebar.rhExemploMeusEquipamentos"], `${lingua} menu`).toBeTruthy();
      expect(tabelaFundida[lingua]["ativos.meus.titulo"], `${lingua} titulo`).toBeTruthy();
    }
    expect(tabelaFundida.pt["sidebar.rhExemploMeusEquipamentos"]).toBe("Equipamentos");
  });
});
