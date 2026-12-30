import { describe, expect, it } from "vitest";
import { casarFotos, colarPassos, erroPassos, lerPassos, moverPasso, novoPasso, progresso, textoFaltam } from "./regrasPassos";

describe("os passos de um serviço", () => {
  it("lê frases antigas e passos completos, sem vazios nem ids repetidos", () => {
    expect(lerPassos(["Abrir", "  ", { id: "p1", texto: "Fechar", aviso: "Cuidado", material: "", fotos: [{ caminho: "a/b.jpg", legenda: " Porta " }, { legenda: "sem ficheiro" }] }, 7, null]))
      .toEqual([{ id: "p1", texto: "Abrir" }, { id: "p2", texto: "Fechar", aviso: "Cuidado", fotos: [{ caminho: "a/b.jpg", legenda: "Porta" }] }]);
    expect(lerPassos("nada")).toEqual([]);
  });
  it("muda a ordem sem sair da lista", () => {
    const l = lerPassos(["a", "b", "c"]);
    expect(moverPasso(l, "p2", -1).map((p) => p.texto)).toEqual(["b", "a", "c"]);
    expect(moverPasso(l, "p3", 1).map((p) => p.texto)).toEqual(["a", "b", "c"]);
  });
  it("uma lista colada vira vários passos", () => {
    const l = lerPassos(["a", "z"]), n = colarPassos([...l.slice(0, 1), novoPasso(l), l[1]!], "p3", "1. Abrir a porta\r\n2) Ver\n- Fechar\n\n")!;
    expect(n.map((p) => p.texto)).toEqual(["a", "Abrir a porta", "Ver", "Fechar", "z"]);
    expect(new Set(n.map((p) => p.id)).size).toBe(5);
    expect(colarPassos(l, "p1", "uma só linha")).toBeNull();
  });
  it("só se queixa de um passo com aviso ou foto e sem texto", () => {
    expect(erroPassos([{ id: "p1", texto: "a" }, { id: "p2", texto: "" }])).toBeNull();
    expect(erroPassos([{ id: "p1", texto: "a" }, { id: "p2", texto: " ", aviso: "Cuidado" }])).toBe("Falta escrever o que se faz no passo 2.");
  });
  it("conta o que falta, e um passo que já não existe não conta", () => {
    const p = progresso(lerPassos(["a", "b", "c"]), { p1: { em: "x" }, outro: { em: "x" } });
    expect(p).toEqual({ feitos: 1, total: 3, faltam: 2 });
    expect([textoFaltam(0), textoFaltam(1), textoFaltam(2)]).toEqual([null, "Falta marcar 1 passo.", "Faltam marcar 2 passos."]);
  });
  it("liga cada ficheiro da pasta à foto que falta", () => {
    const f = [{ name: "Edificio-UPS.JPG" }, { name: "outra.jpg" }];
    expect(casarFotos(f, ["o/edificios/e/levantamento/edificio-ups.jpg", "o/edificios/e/levantamento/edificio-ups.jpg", "o/x/falta.jpg"])).toEqual([{ caminho: "o/edificios/e/levantamento/edificio-ups.jpg", ficheiro: f[0] }]);
  });
});
