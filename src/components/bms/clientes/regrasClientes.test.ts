import { expect, it } from "vitest";
import { casaCom } from "./regrasClientes";
it("procura sem ligar a acentos, maiúsculas nem à ordem das palavras", () => {
  const c = ["CONDOMÍNIO Rua Eugénio Salvador", "080", null];
  expect([casaCom("", c), casaCom("eugenio condominio", c), casaCom("080", c), casaCom("passadiço", c)]).toEqual([true, true, true, false]);
});
