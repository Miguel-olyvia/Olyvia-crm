import { describe, expect, it } from "vitest";
import { contarPorSecao, dataDaObservacao, limparTexto, observacoesDaObra, secoesDaLinha } from "./observacoesDados";
import type { EntradaDiario } from "../obraOps";

const hoje = new Date(2026, 11, 9, 12, 0);
const obra = (diario: EntradaDiario[]) => ({ obra: { diario } }) as never;

describe("observações da obra por secções (9/12)", () => {
  it("as etiquetas do Infraspeak dão as secções; o texto fica limpo e o pedido à parte", () => {
    const e: EntradaDiario = { q: "26 fev 2026", quem: "Infraspeak · Supervisor Mudelar", k: "ocorrencia", t: "Infraspeak: [retificação, material / fornecedor] Falta o rodapé. Pedido 16230860" };
    expect(secoesDaLinha(e)).toEqual(["retificacoes", "material"]);
    expect(limparTexto(e.t)).toEqual({ t: "Falta o rodapé", pedido: "16230860" });
  });
  it("sem etiqueta: marco → calendarização, nota → notas, ocorrência → problemas; horas e validações ficam de fora", () => {
    expect(secoesDaLinha({ q: "", quem: "", k: "marco", t: "Arrancou" })).toEqual(["calendario"]);
    expect(secoesDaLinha({ q: "", quem: "", k: "nota", t: "Ligar antes" })).toEqual(["notas"]);
    expect(secoesDaLinha({ q: "", quem: "", k: "ocorrencia", t: "Fuga de água" })).toEqual(["problemas"]);
    expect(secoesDaLinha({ q: "", quem: "", k: "horas", t: "8 h" })).toBeNull();
    expect(secoesDaLinha({ q: "", quem: "", k: "validacao", t: "Validou" })).toBeNull();
  });
  it("a secção escolhida na Olyvia manda", () => {
    expect(secoesDaLinha({ q: "", quem: "", k: "ocorrencia", t: "x", sec: ["atrasos"] })).toEqual(["atrasos"]);
  });
  it("datas por extenso, com hora, «hoje» e «sem data»", () => {
    expect(dataDaObservacao("12 mar 2026", hoje)).toEqual(new Date(2026, 2, 12));
    expect(dataDaObservacao("9 nov 2026, 10:30", hoje)).toEqual(new Date(2026, 10, 9, 10, 30));
    expect(dataDaObservacao("hoje 18:41", hoje)).toEqual(new Date(2026, 11, 9, 18, 41));
    expect(dataDaObservacao("sem data", hoje)).toBeNull();
  });
  it("da mais recente para a mais antiga, as sem data no fim; contagem por secção", () => {
    const L = observacoesDaObra(obra([
      { q: "sem data", quem: "Infraspeak · SM", k: "nota", t: "Infraspeak: Nota antiga. Pedido 12345678" },
      { q: "1 mar 2026", quem: "Ana", k: "ocorrencia", t: "Partiu um azulejo" },
      { q: "5 mar 2026", quem: "Ana", k: "horas", t: "8 h" },
      { q: "9 nov 2026", quem: "Infraspeak · SM", k: "marco", t: "Infraspeak: Pausada. Pedido 12345678" },
    ]), hoje);
    expect(L.map((o) => o.t)).toEqual(["Pausada", "Partiu um azulejo", "Nota antiga"]);
    expect(L[0]).toMatchObject({ fonte: "infraspeak", quem: "SM", pedido: "12345678", sec: "calendario" });
    expect(L[1].fonte).toBe("olyvia");
    expect(contarPorSecao(L)).toMatchObject({ problemas: 1, calendario: 1, notas: 1, material: 0 });
  });
});
