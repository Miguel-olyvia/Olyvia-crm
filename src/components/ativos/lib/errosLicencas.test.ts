// P4: os códigos ATV66 a ATV73 (licença não encontrada, dados inválidos, sem lugares livres, o lugar não serve ao modelo, pessoa ou dispositivo inválido,
// fecho inválido, empresa fora do grupo, cancelar com lugares abertos). Cada um tem texto próprio em pt e en; o ATV74 em diante é das linhas (P5) e o ATV99 (sentinela, fora do intervalo planeado) não existe.
import { describe, expect, it } from "vitest";
import { ativosLicencasTranslations } from "@/translations/ativosLicencas";
import { chaveDoErro, codigoAtv, CODIGOS_ATV } from "./errosAtivo";

const erro = (message: string, details: string | null = null) => ({ code: "P0001", message, details, hint: null });

describe("ATV66 a ATV73", () => {
  it("são códigos conhecidos e a base responde-os como mensagem; o ATV99 (sentinela, fora do intervalo planeado) não", () => {
    for (let n = 66; n <= 73; n += 1) {
      expect(CODIGOS_ATV as readonly string[]).toContain(`ATV${n}`);
      expect(codigoAtv(erro(`ATV${n}`))).toBe(`ATV${n}`);
      expect(chaveDoErro(erro(`ATV${n}`))).toBe(`ativos.erro.ATV${n}`);
    }
    expect(codigoAtv(erro("ATV99"))).toBeNull();
  });

  it("cada um tem texto próprio em pt e en", () => {
    for (const lingua of ["pt", "en"] as const) {
      for (let n = 66; n <= 73; n += 1) expect(ativosLicencasTranslations[lingua][`ativos.erro.ATV${n}`], `${lingua} ATV${n}`).toBeTruthy();
    }
  });
});
