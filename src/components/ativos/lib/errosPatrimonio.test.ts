// P2: os códigos ATV55 a ATV59 (modalidade, custo zero, chave de detalhes, situação inválida e em armazém com atribuição).
import { describe, expect, it } from "vitest";
import { ativosPatrimonioTranslations } from "@/translations/ativosPatrimonio";
import { ativosTranslations } from "@/translations/ativos";
import { campoDoErro, chaveDoErro, codigoAtv, CODIGOS_ATV, detalheDaBase, refazListaAposErro } from "./errosAtivo";

const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });
const textos = { pt: { ...ativosTranslations.pt, ...ativosPatrimonioTranslations.pt }, en: { ...ativosTranslations.en, ...ativosPatrimonioTranslations.en } };

describe("ATV55 a ATV59", () => {
  it("são códigos conhecidos e a base responde-os como mensagem", () => {
    for (let n = 55; n <= 59; n += 1) {
      expect(CODIGOS_ATV as readonly string[]).toContain(`ATV${n}`);
      expect(codigoAtv(erro(`ATV${n}`))).toBe(`ATV${n}`);
    }
    expect(codigoAtv(erro("ATV74"))).toBeNull();
  });

  it("cada um tem texto próprio em pt e en", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (let n = 55; n <= 59; n += 1) expect(textos[lingua][chaveDoErro(erro(`ATV${n}`))], `${lingua} ATV${n}`).toBeTruthy();
    }
  });

  it("ATV55 é da modalidade; ATV56 é da renda se o motivo fala de comodato ou renda, senão do valor de compra", () => {
    expect(campoDoErro(erro("ATV55"))).toBe("modalidade");
    expect(campoDoErro(erro("ATV56", "Um comodato tem sempre renda zero."))).toBe("renda");
    expect(campoDoErro(erro("ATV56", "O valor de compra zero só numa oferta."))).toBe("valorCompra");
  });

  it("o ATV56 usa o texto próprio (pt e en), não o DETAIL da base; só os genéricos mostram o motivo da base", () => {
    expect(detalheDaBase(erro("ATV56", "Um comodato tem sempre renda zero."))).toBeNull();
    expect(detalheDaBase(erro("ATV55", "qualquer coisa"))).toBeNull();
    expect(detalheDaBase(erro("ATV03", "O nome é obrigatório."))).toBe("O nome é obrigatório.");
    expect(textos.pt["ativos.erro.ATV56"]).toMatch(/oferta/);
    expect(textos.en["ativos.erro.ATV56"]).toMatch(/gift/);
  });

  it("ATV59 (atribuído) refaz a lista, porque a ficha mudou entretanto; ATV58 não", () => {
    expect(refazListaAposErro(erro("ATV59"))).toBe(true);
    expect(refazListaAposErro(erro("ATV58"))).toBe(false);
  });
});

describe("textos novos do estado de uso e da situação", () => {
  const chaves = [
    "ativos.uso.emUso", "ativos.uso.emArmazem", "ativos.uso.emReparacao", "ativos.uso.aDevolver", "ativos.uso.emprestado", "ativos.uso.perdido", "ativos.uso.abatido",
    "ativos.situacao.titulo", "ativos.situacao.confirmar", "ativos.situacao.nota", "ativos.situacao.em_uso", "ativos.situacao.em_armazem", "ativos.situacao.em_reparacao", "ativos.situacao.a_devolver",
    "ativos.situacao.em_uso.desc", "ativos.situacao.em_armazem.desc", "ativos.situacao.em_reparacao.desc", "ativos.situacao.a_devolver.desc",
    "ativos.modalidade.pergunta", "ativos.modalidade.compra", "ativos.modalidade.permuta", "ativos.modalidade.oferta", "ativos.modalidade.renting", "ativos.modalidade.leasing", "ativos.modalidade.comodato",
    "ativos.val.rendaComodato", "ativos.val.modalidade", "ativos.preview.semCusto.oferta", "ativos.preview.semCusto.comodato",
  ];
  it("existem em pt e em en", () => {
    for (const lingua of ["pt", "en"] as const) for (const c of chaves) expect(textos[lingua][c], `${lingua} ${c}`).toBeTruthy();
  });
});
