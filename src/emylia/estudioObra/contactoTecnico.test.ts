// 10/12: o e-mail e o telefone da ficha do técnico (EditarFuncoesTecnico) usam as regras do RH (validacao.ts) e gravam o telefone
// como o RH o guarda (com o indicativo).
import { describe, expect, it } from "vitest";
import { emailValido, telefoneValido } from "@/components/hr/novaPessoa/validacao";
import { juntarTelefoneRh } from "@/lib/phone/indicativosRh";

describe("contacto do técnico", () => {
  it("vazio não é erro; e-mail malformado é", () => {
    expect(emailValido("")).toBe(true);
    expect(emailValido("rui@mudelar.pt")).toBe(true);
    expect(emailValido("rui@mudelar")).toBe(false);
    expect(emailValido("rui mudelar.pt")).toBe(false);
  });

  it("o telefone grava-se com +351 quando se escreve só o número; um número já internacional mantém o seu", () => {
    const t = juntarTelefoneRh("+351", "912 345 678");
    expect(t.replace(/\s/g, "")).toBe("+351912345678");
    expect(telefoneValido(t)).toBe(true);
    expect(juntarTelefoneRh("+351", "+34 612 345 678").replace(/\s/g, "")).toBe("+34612345678");
    expect(telefoneValido(juntarTelefoneRh("+351", "12"))).toBe(false);
    expect(telefoneValido("")).toBe(true);
  });
});
