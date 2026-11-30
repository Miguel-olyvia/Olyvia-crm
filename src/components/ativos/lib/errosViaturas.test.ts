// P7: os códigos ATV81 a ATV83 (viatura não encontrada, dados do contrato inválidos, cedência inválida). Cada um tem texto próprio em pt e en, e a chave que o ecrã mostra
// quando a base não manda motivo.
import { describe, expect, it } from "vitest";
import { ativosViaturasTranslations } from "@/translations/ativosViaturas";
import { chaveDoErro, codigoAtv, CODIGOS_ATV } from "./errosAtivo";

const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });

describe("ATV81 a ATV83", () => {
  it("são códigos conhecidos e a base responde-os como mensagem; o ATV99 (sentinela, fora do intervalo planeado) não", () => {
    for (let n = 81; n <= 83; n += 1) {
      expect(CODIGOS_ATV as readonly string[]).toContain(`ATV${n}`);
      expect(codigoAtv(erro(`ATV${n}`))).toBe(`ATV${n}`);
      expect(chaveDoErro(erro(`ATV${n}`))).toBe(`ativos.erro.ATV${n}`);
    }
    expect(codigoAtv(erro("ATV99"))).toBeNull();
  });

  it("a P7 define os ATV81 a ATV83, cada um uma só vez (o que vem depois, como o ATV84, não é assunto deste teste)", () => {
    for (let n = 81; n <= 83; n += 1) expect((CODIGOS_ATV as readonly string[]).filter((c) => c === `ATV${n}`)).toHaveLength(1);
  });

  it("cada um tem texto próprio em pt e en", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (let n = 81; n <= 83; n += 1) expect(ativosViaturasTranslations[lingua][`ativos.erro.ATV${n}`], `${lingua} ATV${n}`).toBeTruthy();
    }
  });
});
