import { describe, expect, it } from "vitest";
import { entradaAberta, estaFora, horaCerta, instante, minutosDoDia, periodosDoDia, saidaIndicada, situacaoPonto, textoSitio, type PessoaPonto, type Picagem } from "./regrasPonto";

const D = "2026-12-23", iso = (h: string, dia = D) => new Date(`${dia}T${h}:00Z`).toISOString(); // Lisboa no inverno = UTC
let n = 0;
const pic = (sentido: "entrada" | "saida", h: string, x: Partial<Picagem> = {}, dia = D): Picagem => ({ id: `${n++}`, momento: iso(h, dia), sentido, depois: false, com_posicao: true, sitio: { nome: "Sede", distancia_m: 20 }, ...x });
const pes = (x: Partial<PessoaPonto> = {}) => ({ ausente: false, turnos: [{ inicio: "09:00", fim: "13:00" }, { inicio: "14:00", fim: "18:00" }], primeira_tarefa: null, picagens: [], ...x });
const as = (h: string, dia = D) => new Date(iso(h, dia));

describe("ponto: horas", () => {
  it("soma os períodos e conta o que está a correr", () => {
    const l = [pic("entrada", "09:00"), pic("saida", "13:00"), pic("entrada", "14:00")];
    expect(minutosDoDia(l, D, as("15:30"))).toBe(240 + 90);
    expect(entradaAberta(l, as("15:30"))?.momento).toBe(iso("14:00"));
  });
  it("um turno da noite reparte-se pelos dois dias", () => {
    const l = [pic("entrada", "22:00", {}, "2026-12-22"), pic("saida", "06:00")];
    expect(minutosDoDia(l, "2026-12-22", as("10:00"))).toBe(120);
    expect(minutosDoDia(l, D, as("10:00"))).toBe(360);
    expect(periodosDoDia(l, D, as("10:00"))).toHaveLength(1);
  });
  it("uma entrada esquecida não inventa horas", () => {
    const l = [pic("entrada", "08:00", {}, "2026-12-21")];
    expect(minutosDoDia(l, "2026-12-21", as("10:00"))).toBe(0);
    expect(periodosDoDia(l, D, as("10:00"))).toHaveLength(0);
  });
  it("no dia em que a hora muda, as 09:00 são as do relógio", () => {
    expect(new Date(instante("2026-03-29", "09:00")).toISOString()).toBe("2026-03-29T08:00:00.000Z");
    expect(new Date(instante("2026-10-25", "09:00")).toISOString()).toBe("2026-10-25T09:00:00.000Z");
    expect(new Date(instante("2026-07-01", "09:00")).toISOString()).toBe("2026-07-01T08:00:00.000Z");
  });
});

describe("ponto: relógio", () => {
  it("uma picagem acabada de aceitar já conta, mesmo que o ecrã ainda não tenha andado", () => {
    const p = pic("entrada", "09:00"), r = horaCerta(as("08:59"), iso("08:59"), as("08:59").getTime(), [p]);
    expect(entradaAberta([p], r)).toBe(p);
  });
  it("corrige um telemóvel com a hora trocada", () => {
    expect(horaCerta(as("12:05"), iso("09:00"), as("12:00").getTime()).toISOString()).toBe(iso("09:05"));
    expect(horaCerta(as("09:05"), undefined, 0).toISOString()).toBe(iso("09:05"));
  });
});

describe("ponto: situação", () => {
  const est = (x: Partial<PessoaPonto>, h: string, dia = D) => situacaoPonto(pes(x), dia, as(h)).estado;
  it("antes da hora, na folga e depois dela", () => {
    expect(est({}, "08:00")).toBe("por_entrar");
    expect(est({}, "09:09")).toBe("por_entrar");
    expect(est({}, "09:11")).toBe("atrasado");
    expect(est({}, "18:30")).toBe("sem_entrada");
  });
  it("sem horário, vale a primeira tarefa; sem nada, não há atraso", () => {
    expect(est({ turnos: [], primeira_tarefa: iso("10:00") }, "10:30")).toBe("atrasado");
    expect(est({ turnos: [] }, "10:30")).toBe("livre");
  });
  it("a trabalhar, na pausa, e sem saída uma hora depois do fim", () => {
    expect(est({ picagens: [pic("entrada", "09:00")] }, "12:00")).toBe("a_trabalhar");
    expect(est({ picagens: [pic("entrada", "09:00"), pic("saida", "13:00")] }, "13:30")).toBe("saiu");
    expect(est({ picagens: [pic("entrada", "09:00")] }, "18:50")).toBe("a_trabalhar");
    expect(est({ picagens: [pic("entrada", "09:00")] }, "19:01")).toBe("sem_saida");
  });
  it("quem entrou depois do fim do horário está a trabalhar", () => {
    expect(est({ picagens: [pic("entrada", "20:00")] }, "21:30")).toBe("a_trabalhar");
  });
  it("o turno da noite não acaba às 23:59", () => {
    expect(est({ turnos: [{ inicio: "00:00", fim: "06:00" }, { inicio: "22:00", fim: "23:59" }], picagens: [pic("entrada", "22:00", {}, "2026-12-22"), pic("saida", "06:00"), pic("entrada", "22:00")] }, "23:30")).toBe("a_trabalhar");
  });
  it("férias valem mais do que o atraso, mas não mais do que ter vindo", () => {
    expect(est({ ausente: true }, "10:00")).toBe("ausente");
    expect(est({ ausente: true, picagens: [pic("entrada", "09:00")] }, "10:00")).toBe("a_trabalhar");
  });
  it("num dia que passou", () => {
    const x = "2026-12-22";
    expect(est({}, "10:00", x)).toBe("sem_entrada");
    expect(est({ picagens: [pic("entrada", "09:00", {}, x)] }, "10:00", x)).toBe("sem_saida");
    expect(est({ picagens: [pic("entrada", "09:00", {}, x), pic("saida", "18:00", {}, x)] }, "10:00", x)).toBe("saiu");
  });
});

describe("ponto: sítio e saída indicada", () => {
  it("diz onde, sem mostrar coordenadas", () => {
    expect(textoSitio(pic("entrada", "09:00"))).toBe("Sede");
    expect(textoSitio(pic("entrada", "09:00", { sitio: { nome: "Sede", distancia_m: 1240 } }))).toBe("A 1,2 km de Sede");
    expect(textoSitio(pic("entrada", "09:00", { sitio: null }))).toBe("Longe dos sítios conhecidos");
    expect(textoSitio(pic("entrada", "09:00", { sitio: null, com_posicao: false }))).toBe("Sem localização");
    expect(textoSitio(pic("saida", "18:00", { sitio: null, com_posicao: false, depois: true }))).toBe("Hora indicada depois");
  });
  it("fora do sítio só interessa a quem está a trabalhar", () => {
    const s = (x: Partial<Picagem>) => situacaoPonto(pes({ picagens: [pic("entrada", "09:00", x)] }), D, as("10:00"));
    expect(estaFora(s({}))).toBe(false);
    expect(estaFora(s({ sitio: { nome: "Sede", distancia_m: 900 } }))).toBe(true);
    expect(estaFora(s({ sitio: null, com_posicao: false }))).toBe(true);
  });
  it("a hora da saída cai no mesmo dia ou no seguinte, nunca no futuro nem depois de 16 horas", () => {
    const manha = pic("entrada", "09:00", {}, "2026-12-22"), noite = pic("entrada", "22:00", {}, "2026-12-22");
    expect(saidaIndicada(manha, "18:15", as("10:00"))).toBe(iso("18:15", "2026-12-22"));
    expect(saidaIndicada(noite, "06:00", as("10:00"))).toBe(iso("06:00"));
    expect(saidaIndicada(noite, "11:00", as("10:00"))).toBeNull();
    expect(saidaIndicada(manha, "08:00", as("10:00"))).toBeNull();
    expect(saidaIndicada(manha, "", as("10:00"))).toBeNull();
  });
});
