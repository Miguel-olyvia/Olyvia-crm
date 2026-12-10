/**
 * @vitest-environment node
 *
 * hr-ler-contrato: as listas que a Edge aceita do Gemini têm de ser EXATAMENTE as opções dos selects do cartão «Novo contrato»
 * (src/components/rh-exemplo/tipos.ts). Se alguém mudar uma das duas, este teste falha antes de a Edge passar a deixar cair (ou a
 * aceitar) um valor que o formulário não conhece.
 */
import { describe, expect, it } from "vitest";
import * as leitura from "./leitura.ts";
import {
  CATEGORIAS_FUNCAO,
  DIAS_SEMANA,
  HORAS_FREQUENCIAS,
  POLITICAS_FERIADOS,
  REGIMES_CONTRATUAIS,
  REGIMES_TRABALHO,
  TIPOS_CONTRATO,
  TIPOS_TRABALHO,
} from "@/components/rh-exemplo/tipos";
import { MESES_MAXIMOS_CONTRATO } from "@/components/rh-exemplo/lib/novaPessoaDatas";
import { rascunhoDe } from "@/components/rh-exemplo/contrato/rascunhoVinculo";

describe("hr-ler-contrato: as listas batem com o formulário", () => {
  it("cada lista é igual à do formulário", () => {
    expect([...leitura.TIPOS_CONTRATO]).toEqual([...TIPOS_CONTRATO]);
    expect([...leitura.REGIMES_TRABALHO]).toEqual([...REGIMES_TRABALHO]);
    expect([...leitura.REGIMES_CONTRATUAIS]).toEqual([...REGIMES_CONTRATUAIS]);
    expect([...leitura.CATEGORIAS_FUNCAO]).toEqual([...CATEGORIAS_FUNCAO]);
    expect([...leitura.TIPOS_TRABALHO]).toEqual([...TIPOS_TRABALHO]);
    expect([...leitura.HORAS_FREQUENCIAS]).toEqual([...HORAS_FREQUENCIAS]);
    expect([...leitura.POLITICAS_FERIADOS]).toEqual([...POLITICAS_FERIADOS]);
    expect([...leitura.DIAS_SEMANA]).toEqual([...DIAS_SEMANA]);
    expect(leitura.MESES_MAXIMOS).toBe(MESES_MAXIMOS_CONTRATO);
  });

  it("todos os campos devolvidos existem no rascunho do formulário", () => {
    const doFormulario = Object.keys(rascunhoDe(null));
    for (const campo of leitura.CAMPOS) expect(doFormulario).toContain(campo);
    // o estado do contrato não vem do PDF
    expect(leitura.CAMPOS).not.toContain("estado");
  });
});
