// P5: os códigos ATV74 a ATV78 (linha não encontrada, dados inválidos, número repetido, o aparelho não serve, atribuição inválida). Cada um tem texto próprio em pt e en,
// e a chave que o ecrã mostra quando a base não manda motivo.
import { describe, expect, it } from "vitest";
import { ativosLinhasTranslations } from "@/translations/ativosLinhas";
import { chaveDoErro, codigoAtv, CODIGOS_ATV } from "./errosAtivo";

const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });

describe("ATV74 a ATV78", () => {
  it("são códigos conhecidos e a base responde-os como mensagem; o ATV99 (sentinela, fora do intervalo planeado) não", () => {
    for (let n = 74; n <= 78; n += 1) {
      expect(CODIGOS_ATV as readonly string[]).toContain(`ATV${n}`);
      expect(codigoAtv(erro(`ATV${n}`))).toBe(`ATV${n}`);
      expect(chaveDoErro(erro(`ATV${n}`))).toBe(`ativos.erro.ATV${n}`);
    }
    expect(codigoAtv(erro("ATV99"))).toBeNull();
  });

  it("cada um tem texto próprio em pt e en", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (let n = 74; n <= 78; n += 1) expect(ativosLinhasTranslations[lingua][`ativos.erro.ATV${n}`], `${lingua} ATV${n}`).toBeTruthy();
    }
  });
});
