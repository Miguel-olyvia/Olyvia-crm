// As traduções das requisições de máquinas: as famílias de chaves novas existem em pt e em en, nas duas com as mesmas chaves, cada item da
// checklist tem rótulo e cada código ATV38 a ATV54 tem texto.
import { describe, expect, it } from "vitest";
import { ativosTranslations } from "@/translations/ativos";
import { ITENS_CHECKLIST } from "./requisicao";

const FAMILIAS = ["ativos.maquina.", "ativos.requisicao.", "ativos.regresso.", "ativos.checklist.", "ativos.faixaMaquinas."];
const chaves = (lingua: "pt" | "en", familia: string) => Object.keys(ativosTranslations[lingua]).filter((k) => k.startsWith(familia)).sort();

describe("traduções das requisições", () => {
  it.each(FAMILIAS)("a família %s tem chaves e são as mesmas em pt e en", (familia) => {
    expect(chaves("pt", familia).length).toBeGreaterThan(0);
    expect(chaves("en", familia)).toEqual(chaves("pt", familia));
  });

  it("cada item da checklist tem rótulo (e OK, NC e «marcar todos»)", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (const item of [...ITENS_CHECKLIST, "ok", "nc", "marcarTodos"]) expect(ativosTranslations[lingua][`ativos.checklist.${item}`], `${lingua} ${item}`).toBeTruthy();
    }
  });

  it("o motivo do armazém que vem do catálogo existe em pt e en", () => {
    expect(ativosTranslations.pt["ativos.maquina.doCatalogo"]).toBe("Vem do equipamento do catálogo; muda-se no catálogo.");
    expect(ativosTranslations.en["ativos.maquina.doCatalogo"]).toBeTruthy();
  });

  it("ATV38 a ATV54 têm texto em pt e en, e nenhum é igual à chave", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (let n = 38; n <= 54; n++) {
        const chave = `ativos.erro.ATV${n}`;
        expect(ativosTranslations[lingua][chave], `${lingua} ${chave}`).toBeTruthy();
        expect(ativosTranslations[lingua][chave]).not.toBe(chave);
      }
    }
  });
});
