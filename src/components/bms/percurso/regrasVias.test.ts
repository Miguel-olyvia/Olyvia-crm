import { describe, expect, it } from "vitest";
import { avisoDaEtapa, escolherParaDesenho, etapaDoLevantamento, instanteEmLisboa, passoDoNegocio, seguinteDaEtapa, visitaAoMesmoTempo } from "./regrasVias";
import type { Negocio } from "@/lib/bms/tipos";

const HOJE = "2026-12-22", AGORA = Date.parse("2026-12-22T10:00:00Z");
const n = (x: Partial<Negocio> = {}) => ({ fase: "orcamento", edificio_id: null, ...x }) as Negocio;
const dia = (d: string) => d.slice(8);

it("quem já tem outra visita a menos de uma hora não está livre", () => {
  const v = (id: string, visita_em: string, x: Partial<Negocio> = {}) => n({ id, levantamento_via: "visita", visita_quem: "Ana Silva", visita_em, ...x });
  const ver = (l: Negocio[]) => visitaAoMesmoTempo(l, "eu", "Ana Silva", "2026-12-23T10:00:00Z")?.id;
  expect(ver([v("a", "2026-12-23T10:30:00Z")])).toBe("a");
  expect(ver([v("a", "2026-12-23T11:00:00Z"), v("eu", "2026-12-23T10:00:00Z"), v("b", "2026-12-23T10:00:00Z", { visita_quem: "Rui" }), v("c", "2026-12-23T10:00:00Z", { fase: "perdido" })])).toBeUndefined();
});

describe("em que ponto está o levantamento", () => {
  it("só existe entre a chamada e o orçamento", () => {
    expect(etapaDoLevantamento(n({ fase: "lead" }), true, AGORA)).toBeNull();
    expect(etapaDoLevantamento(n({ fase: "proposta" }), true, AGORA)).toBeNull();
    expect(etapaDoLevantamento(n(), true, AGORA)).toBe("por_escolher");
    expect(etapaDoLevantamento(n({ edificio_id: "b" }), true, AGORA)).toBe("por_fazer");
    expect(etapaDoLevantamento(n({ edificio_id: "b" }), false, AGORA)).toBeNull();
  });
  it("a visita marcada espera-se, mesmo com dados antigos; depois dela, com dados, segue", () => {
    const v = { levantamento_via: "visita" as const, visita_em: "2026-12-23T10:00:00Z" };
    expect(etapaDoLevantamento(n(v), false, AGORA)).toBe("visita");
    expect(etapaDoLevantamento(n({ ...v, visita_em: "2026-12-22T09:00:00Z" }), false, AGORA)).toBeNull();
    expect(etapaDoLevantamento(n({ ...v, visita_em: "2026-12-22T09:00:00Z" }), true, AGORA)).toBe("visita");
    expect(etapaDoLevantamento(n({ ...v, levantamento_validado_em: "2026-12-22T09:00:00Z" }), false, AGORA)).toBeNull();
  });
  it("o que o cliente mostra nunca segue sem a BMG Services confirmar", () => {
    const c = { levantamento_via: "cliente" as const, edificio_id: "b" };
    expect(etapaDoLevantamento(n(c), false, AGORA)).toBe("com_cliente");
    expect(etapaDoLevantamento(n({ ...c, levantamento_enviado_em: "x" }), false, AGORA)).toBe("enviado");
    expect(etapaDoLevantamento(n({ ...c, levantamento_enviado_em: "x", levantamento_validado_em: "y" }), false, AGORA)).toBeNull();
    expect(etapaDoLevantamento(n({ ...c, levantamento_enviado_em: "x", levantamento_validado_em: "y" }), true, AGORA)).toBe("por_fazer");
  });
  it("tem coluna própria", () => {
    expect(passoDoNegocio(n(), "visita")).toBe("levantamento");
    expect(passoDoNegocio(n(), null)).toBe("orcamento");
    expect(passoDoNegocio(n({ fase: "perdido" }), null)).toBeNull();
  });
});

describe("o que se vê no cartão", () => {
  it("diz quando é a visita e muda o botão no próprio dia", () => {
    const a = n({ visita_em: "2026-12-23T10:30:00Z" }), h = n({ visita_em: "2026-12-22T10:30:00Z" }), o = n({ visita_em: "2026-12-20T10:30:00Z" });
    expect(avisoDaEtapa("visita", a, HOJE, dia)).toMatchObject({ texto: "Visita a 23 às 10:30", urgente: false });
    expect(avisoDaEtapa("visita", h, HOJE, dia)).toMatchObject({ texto: "Visita hoje às 10:30", urgente: true });
    expect(avisoDaEtapa("visita", o, HOJE, dia)).toMatchObject({ texto: "A visita era a 20", urgente: true });
    expect(seguinteDaEtapa("visita", a, HOJE).rotulo).toBe("Ver visita");
    expect(seguinteDaEtapa("visita", h, HOJE).rotulo).toBe("Começar visita");
  });
  it("ao fim de três dias sem resposta do cliente, pede ação", () => {
    expect(avisoDaEtapa("com_cliente", n({ levantamento_pedido_em: "2026-12-21T10:00:00Z" }), HOJE, dia)?.urgente).toBe(false);
    expect(avisoDaEtapa("com_cliente", n({ levantamento_pedido_em: "2026-12-18T10:00:00Z" }), HOJE, dia)).toMatchObject({ texto: "À espera do cliente há 4 dias", urgente: true });
    expect(avisoDaEtapa("enviado", n(), HOJE, dia)?.urgente).toBe(true);
  });
});

describe("a hora da visita é a de Lisboa", () => {
  it("no inverno e no verão", () => {
    expect(instanteEmLisboa("2026-12-23", "10:30")).toBe("2026-12-23T10:30:00.000Z");
    expect(instanteEmLisboa("2027-07-01", "10:30")).toBe("2027-07-01T09:30:00.000Z");
    expect(instanteEmLisboa("2027-07-01", "00:15")).toBe("2027-06-30T23:15:00.000Z");
    expect(instanteEmLisboa("2027-07-01", "")).toBeNull();
  });
});

describe("as imagens que vão para o desenho", () => {
  const i = (origem: string, k: number) => ({ origem, k });
  it("cabendo todas, vão todas; senão, as plantas primeiro e as outras espalhadas", () => {
    expect(escolherParaDesenho([i("foto", 1), i("planta", 2)], 5)).toHaveLength(2);
    const muitas = [...Array.from({ length: 40 }, (_, k) => i("video", k)), i("planta", 99)], r = escolherParaDesenho(muitas, 20);
    expect(r).toHaveLength(20);
    expect(r[0]).toEqual(i("planta", 99));
    expect(new Set(r.map((x) => x.k)).size).toBe(20);
    expect(Math.max(...r.slice(1).map((x) => x.k))).toBeGreaterThan(35);
  });
});
