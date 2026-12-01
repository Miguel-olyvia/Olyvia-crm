// Os textos dos alertas do património (P8): pt e en têm as mesmas chaves, nenhum vazio, nenhuma repete as dos outros módulos dos Ativos, cada marco do ecrã tem o seu rótulo e o
// texto dos dias existe para todos os casos. Estão juntos em `tabelaFundida`.
import { describe, expect, it } from "vitest";
import { MARCOS_DO_ECRA } from "@/components/ativos/lib/alertasPatrimonio";
import { ativosAlertasTranslations } from "./ativosAlertas";
import { ativosAnexosTranslations } from "./ativosAnexos";
import { ativosCamposTranslations } from "./ativosCampos";
import { ativosLicencasTranslations } from "./ativosLicencas";
import { ativosLinhasTranslations } from "./ativosLinhas";
import { ativosPatrimonioTranslations } from "./ativosPatrimonio";
import { ativosTranslations } from "./ativos";
import { ativosViaturasTranslations } from "./ativosViaturas";
import { tabelaFundida } from "./tabelaFundida";

describe("traduções dos alertas do património", () => {
  it("pt e en têm exatamente as mesmas chaves, nenhum texto vazio, e nenhuma chave repete as dos outros módulos dos Ativos", () => {
    expect(Object.keys(ativosAlertasTranslations.en).sort()).toEqual(Object.keys(ativosAlertasTranslations.pt).sort());
    const outros = [ativosTranslations, ativosPatrimonioTranslations, ativosLicencasTranslations, ativosLinhasTranslations, ativosAnexosTranslations, ativosCamposTranslations, ativosViaturasTranslations];
    for (const lingua of ["pt", "en"] as const) {
      for (const [k, v] of Object.entries(ativosAlertasTranslations[lingua])) {
        expect(v.trim(), `${lingua} ${k}`).not.toBe("");
        expect(k.startsWith("ativos.alerta"), `${k} tem de começar por ativos.alerta`).toBe(true);
        for (const o of outros) expect(k in o[lingua], `${lingua} ${k} repetida`).toBe(false);
      }
    }
  });

  it("cada marco do ecrã tem o rótulo, e os dias têm o texto de cada caso (atraso, hoje, amanhã, daqui a N dias)", () => {
    for (const lingua of ["pt", "en"] as const) {
      const t = ativosAlertasTranslations[lingua];
      for (const marco of MARCOS_DO_ECRA) expect(t[`ativos.alerta.${marco}`], `${lingua} ${marco}`).toBeTruthy();
      for (const k of ["atraso", "hoje", "amanha", "varios"]) expect(t[`ativos.alerta.dias.${k}`], `${lingua} dias.${k}`).toBeTruthy();
      for (const k of ["ativos.alerta.faixa.um", "ativos.alerta.faixa.varios", "ativos.alerta.maisN", "ativos.alerta.lugares.um", "ativos.alerta.lugares.varios", "ativos.alerta.nome"]) {
        expect(t[k], `${lingua} ${k}`).toBeTruthy();
      }
    }
  });

  it("os textos do ecrã não prometem email (os alertas só vão para o sino e para o ecrã dos Ativos)", () => {
    for (const lingua of ["pt", "en"] as const) for (const v of Object.values(ativosAlertasTranslations[lingua])) expect(v).not.toMatch(/e-?mail/i);
  });

  it("estão fundidas na tabela geral, em pt e em en", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (const k of Object.keys(ativosAlertasTranslations[lingua])) expect(tabelaFundida[lingua][k], `${lingua} ${k}`).toBe(ativosAlertasTranslations[lingua][k]);
    }
  });
});
