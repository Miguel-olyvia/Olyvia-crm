import { describe, expect, it } from "vitest";
import { semCodigos } from "./posthog";

describe("as ligações secretas nunca saem para as estatísticas", () => {
  it.each(["proposta", "meu", "parceiro"])("tira o código de /bmg/%s", (p) => {
    expect(semCodigos(`https://app.exemplo/bmg/${p}?x=1#${"ab".repeat(32)}`)).toBe(`https://app.exemplo/bmg/${p}?x=1`);
  });
  it("deixa as outras âncoras em paz", () => expect(semCodigos("https://app.exemplo/bmg/pipeline#topo")).toBe("https://app.exemplo/bmg/pipeline#topo"));
});
