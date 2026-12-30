import { describe, expect, it } from "vitest";
import { ESCALA, aQuemLigar, comItem, descreverFaixa, estadoDoEspaco, faixaDeAgora, guiaDePartida, guiaVazio, instante, lerGuia, linhas, momentoDoDia, notaDaEscala, novoId, paraMarcar, semItem, temGuia, type EscalaGuia, type Guia } from "./regrasGuia";

const em = (iso: string) => instante(new Date(iso));
const escala: EscalaGuia = { nome: "Assistência técnica", faixas: [
  { dias: "uteis", das: "08:00", ate: "12:00", ligar: ["tec"] }, { dias: "uteis", das: "12:00", ate: "17:00", ligar: ["gestor"] },
  { dias: "uteis", das: "17:00", ate: "07:00", ligar: ["piquete"], nota: "Só casos graves." }, { dias: "uteis", das: "07:00", ate: "08:00", ligar: [], nota: "Ninguém atende. Conter até às 8h." },
  { dias: "descanso", das: "00:00", ate: "24:00", ligar: ["piquete"] },
] };
const c = (id: string, nome = id) => ({ id, nome, papel: "", telefones: ["900 000 000"] });
const guia: Guia = { ...guiaVazio(), escala, contactos: [c("tec"), c("gestor"), c("piquete"), c("chefe")], situacoes: [{ id: "s1", tipo: "emergencia", titulo: "Água", passos: [{ id: "p1", texto: "Fechar" }], ligar: [ESCALA, "chefe"] }] };

describe("quem atende agora", () => {
  const quem = (iso: string) => faixaDeAgora(escala, em(iso));
  it("muda com a hora, em dia útil", () => {
    expect(quem("2026-12-29T09:00:00Z")?.ligar).toEqual(["tec"]);
    expect(quem("2026-12-29T12:00:00Z")?.ligar).toEqual(["gestor"]);
    expect(quem("2026-12-29T17:00:00Z")?.ligar).toEqual(["piquete"]);
    expect(quem("2026-12-29T07:30:00Z")?.nota).toMatch(/Ninguém/);
  });
  it("a noite passa a meia-noite e pertence ao dia em que começou", () => {
    expect(quem("2026-12-30T03:00:00Z")?.nota).toBe("Só casos graves.");
    // segunda de madrugada: a véspera foi domingo e a faixa dos dias úteis não começou lá
    expect(quem("2026-12-28T03:00:00Z")).toBeNull();
  });
  it("fim de semana e feriado", () => {
    expect(quem("2027-01-02T10:00:00Z")?.dias).toBe("descanso");
    expect(quem("2027-01-01T10:00:00Z")?.dias).toBe("descanso");
    expect(quem("2027-01-02T03:00:00Z")?.dias).toBe("descanso");
  });
  it("a hora é a de Lisboa, também no verão", () => {
    expect(em("2026-07-01T07:30:00Z")).toEqual({ dia: "2026-07-01", hora: "08:30", diaSemana: 3 });
  });
  it("sem escala não há ninguém", () => expect(faixaDeAgora(null, em("2026-12-29T09:00:00Z"))).toBeNull());
});

describe("a quem ligar", () => {
  it("põe quem está de serviço no lugar da escala, sem repetir", () => {
    const l = aQuemLigar(guia, [ESCALA, "chefe", "tec"], em("2026-12-29T09:00:00Z"));
    expect(l.map((x) => [x.contacto.id, x.deServico])).toEqual([["tec", true], ["chefe", false]]);
  });
  it("a nota só aparece quando a situação depende da escala", () => {
    const t = em("2026-12-29T07:30:00Z");
    expect(notaDaEscala(guia, [ESCALA], t)).toMatch(/Conter/); expect(notaDaEscala(guia, ["chefe"], t)).toBeNull();
  });
});

describe("ler o guia", () => {
  it("recusa o que não é um guia", () => { expect(lerGuia(null)).toBeNull(); expect(lerGuia({ v: 2 })).toBeNull(); expect(lerGuia([])).toBeNull(); });
  it("limpa o que não se sabe mostrar e guarda o resto", () => {
    const g = lerGuia({ v: 1, contactos: [{ nome: " Ana ", telefones: ["900 000 000", 3] }, { nome: "" }], situacoes: [{ titulo: "X", passos: ["a", ""], ligar: ["c1", "ninguem"] }], dia: [{ hora: "25:00", titulo: "mau" }, { hora: "20:00", titulo: "b" }, { hora: "08:00", titulo: "a" }], espacos: [{ nome: "Piscina", das: "08:00" }] })!;
    expect(g.contactos).toEqual([{ id: "c1", nome: "Ana", papel: "", telefones: ["900 000 000"] }]);
    expect(g.situacoes[0]).toEqual({ id: "s1", tipo: "emergencia", titulo: "X", passos: [{ id: "p1", texto: "a" }], ligar: ["c1"] });
    expect(g.dia.map((x) => x.titulo)).toEqual(["a", "b"]); expect(g.espacos[0]).toEqual({ id: "e1", nome: "Piscina" }); expect(g.escala).toBeNull();
  });
  it("ler o que se gravou dá o mesmo", () => { expect(lerGuia(JSON.parse(JSON.stringify(guia)))).toEqual(guia); const p = guiaDePartida(); expect(lerGuia(p)).toEqual(p); });
  it("temGuia", () => { expect(temGuia(guiaVazio())).toBe(false); expect(temGuia(guiaDePartida())).toBe(true); expect(temGuia(null)).toBe(false); });
});

describe("mudar o guia", () => {
  it("junta, troca e tira sem mexer no resto", () => {
    const a = comItem(guia, "espacos", { id: novoId(guia, "espacos"), nome: "Padel" }); expect(a.espacos).toEqual([{ id: "e1", nome: "Padel" }]);
    const b = comItem(a, "espacos", { id: "e1", nome: "Padel", texto: "Com reserva." }); expect(b.espacos).toHaveLength(1); expect(b.espacos[0]!.texto).toBe("Com reserva."); expect(b.contactos).toEqual(guia.contactos);
  });
  it("um contacto que sai deixa de se chamar", () => { const g = semItem(guia, "contactos", "chefe"); expect(g.situacoes[0]!.ligar).toEqual([ESCALA]); expect(semItem(guia, "contactos", "gestor").escala!.faixas[1]!.ligar).toEqual([]); });
  it("o número novo nunca é o de outro", () => expect(novoId({ ...guia, contactos: [c("c2"), c("c3")] }, "contactos")).toBe("c4"));
  it("os passos escrevem-se como numa lista", () => expect(linhas("1. Fechar\n- Ligar\n\n  Registar ")).toEqual(["Fechar", "Ligar", "Registar"]));
});

describe("o dia e os espaços", () => {
  const dia = [{ id: "a", hora: "08:00", titulo: "Entrada" }, { id: "b", hora: "09:00", ate: "10:00", titulo: "Lixo" }, { id: "c", hora: "20:00", titulo: "Saída" }];
  it("o que está a decorrer e o que vem a seguir", () => {
    const m = momentoDoDia(dia, em("2026-12-29T09:30:00Z")); expect(m.agora.map((x) => x.id)).toEqual(["b"]); expect(m.aSeguir?.id).toBe("c");
    expect(momentoDoDia(dia, em("2026-12-29T22:00:00Z")).aSeguir?.id).toBe("a"); expect(momentoDoDia([], em("2026-12-29T22:00:00Z")).aSeguir).toBeNull();
  });
  it("aberto ou fechado", () => {
    const e = { id: "e", nome: "Piscina", das: "08:00", ate: "22:00" };
    expect(estadoDoEspaco(e, em("2026-12-29T09:00:00Z"))).toEqual({ aberto: true, texto: "Aberto até às 22h00" }); expect(estadoDoEspaco(e, em("2026-12-29T22:00:00Z"))).toEqual({ aberto: false, texto: "Abre às 08h00" });
    expect(estadoDoEspaco({ id: "s", nome: "Sauna" }, em("2026-12-29T09:00:00Z"))).toBeNull();
  });
  it("textos", () => { expect(descreverFaixa(escala.faixas[0]!)).toBe("Dias úteis, 08h00 às 12h00"); expect(paraMarcar("+351 220 000 000")).toBe("tel:+351220000000"); });
});
