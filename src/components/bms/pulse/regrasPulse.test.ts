// BMLar Beta: as regras puras do Pulse e do Overview (especificação, secção 11 e critérios de aceitação).
import { describe, expect, it } from "vitest";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import {
  TEXTO_SEM_COORDENADAS,
  agruparPorDia,
  avaliarCheckin,
  caminhoFotoTarefa,
  chaveDia,
  dimensoesReduzidas,
  duracaoTexto,
  TEXTO_DESATUALIZADA,
  atrasada,
  textoAtraso,
  cedoParaCheckin,
  noIntervalo,
  erroDoCodigo,
  faltaParaCheckout,
  horaLisboa,
  horasPrevistas,
  intervaloDias,
  ligacaoMapa,
  localizacaoLigada,
  oQueEstaAFazer,
  ordenarHoje,
  resumoDoDia,
  textoDistancia,
  textoDistanciaCheckin,
  ultimoCheckin,
} from "./regrasPulse";

function tarefa(p: Partial<Tarefa> & { id: string }): Tarefa {
  return {
    organization_id: "mae", cliente_id: "c1", edificio_id: "e1", ativo_id: null, origem: "rotina", rotina_id: null, pedido_id: null,
    servico: "limpeza" as Tarefa["servico"], titulo: `Tarefa ${p.id}`, descricao: null, especialidade: null, empresa_responsavel_id: "clean",
    inicio_previsto: "2026-12-18T10:00:00.000Z", duracao_min: 60, estado: "atribuida", tecnico_pessoa_id: "p1", tecnico_nome: "Ana",
    atribuida_em: null, checkin_em: null, checkin_distancia_m: null, checkout_em: null,
    notas_fecho: null, fotos_fecho: [], motivo_cancelamento: null, created_at: "2026-12-01T00:00:00.000Z",
    ...p,
  };
}

// Edifício em Lisboa (Praça do Comércio) e pontos a ~30 m e ~600 m.
const EDIF = { latitude: 38.7075, longitude: -9.1364 };
const AGORA_MS = Date.UTC(2026, 11, 18, 10, 0, 0);
const PERTO = { lat: 38.70775, lng: -9.1364, precisao: 10, em: AGORA_MS - 5_000 };
const LONGE = { lat: 38.7129, lng: -9.1364, precisao: 10, em: AGORA_MS - 5_000 };

describe("dias e horas em Lisboa", () => {
  it("hoje no inverno: meia-noite de Lisboa = UTC", () => {
    expect(intervaloDias(new Date("2026-12-18T15:00:00Z"))).toEqual({ de: "2026-12-18T00:00:00.000Z", ate: "2026-12-19T00:00:00.000Z" });
  });
  it("hoje no verão: meia-noite de Lisboa = 23:00 UTC do dia anterior", () => {
    expect(intervaloDias(new Date("2026-07-10T23:30:00Z"))).toEqual({ de: "2026-07-10T23:00:00.000Z", ate: "2026-07-11T23:00:00.000Z" });
  });
  it("os 7 dias a seguir, atravessando o fim do mês e do ano", () => {
    expect(intervaloDias(new Date("2026-12-28T09:00:00Z"), 1, 7)).toEqual({ de: "2026-12-29T00:00:00.000Z", ate: "2027-01-05T00:00:00.000Z" });
  });
  it("dia da mudança da hora (29 de março de 2026 tem 23 horas)", () => {
    expect(intervaloDias(new Date("2026-03-29T12:00:00Z"))).toEqual({ de: "2026-03-29T00:00:00.000Z", ate: "2026-03-29T23:00:00.000Z" });
  });
  it("horas e dia de Lisboa", () => {
    expect(horaLisboa("2026-07-10T09:12:00Z")).toBe("10:12");
    expect(horaLisboa("2026-12-18T09:12:00Z")).toBe("09:12");
    expect(chaveDia("2026-07-10T23:30:00Z")).toBe("2026-07-11");
    expect(horasPrevistas({ inicio_previsto: "2026-12-18T10:00:00Z", duracao_min: 90 })).toBe("10:00 às 11:30");
    expect(duracaoTexto(90)).toBe("1 h 30 min");
    expect(duracaoTexto(45)).toBe("45 min");
    expect(duracaoTexto(120)).toBe("2 h");
  });
  it("check-in a partir de 3 horas antes da hora marcada, sem limite depois", () => {
    const agora = new Date("2026-12-18T08:00:00Z");
    expect(cedoParaCheckin({ inicio_previsto: "2026-12-18T11:00:00+00:00" }, agora)).toBeNull();
    expect(cedoParaCheckin({ inicio_previsto: "2026-12-18T15:00:00+00:00" }, agora)).toBe("Pode fazer o check-in a partir das 12:00.");
    expect(cedoParaCheckin({ inicio_previsto: "2026-12-20T09:00:00Z" }, agora)).toBe("Pode fazer o check-in a partir das 06:00 de domingo, 20 de dezembro.");
    expect(cedoParaCheckin({ inicio_previsto: "2026-12-10T09:00:00Z" }, agora)).toBeNull();
  });
  it("atrasada: atribuída com início há mais de 15 minutos (hoje ou dia anterior)", () => {
    const agora = new Date("2026-12-18T08:00:00Z");
    expect(atrasada({ estado: "atribuida", checkin_em: null, inicio_previsto: "2026-12-17T09:00:00+00:00" }, agora)).toBe(true);
    expect(atrasada({ estado: "atribuida", checkin_em: null, inicio_previsto: "2026-12-18T07:00:00+00:00" }, agora)).toBe(true);
    expect(atrasada({ estado: "atribuida", checkin_em: null, inicio_previsto: "2026-12-18T07:50:00+00:00" }, agora)).toBe(false);
    expect(atrasada({ estado: "em_curso", checkin_em: "2026-12-17T09:01:00+00:00", inicio_previsto: "2026-12-17T09:00:00+00:00" }, agora)).toBe(false);
  });
  it("as datas comparam-se por instante, não como texto (a base dá «+00:00»)", () => {
    expect(noIntervalo({ inicio_previsto: "2026-12-18T00:00:00+00:00" }, "2026-12-18T00:00:00.000Z", "2026-12-19T00:00:00.000Z")).toBe(true);
    expect(noIntervalo({ inicio_previsto: "2026-12-19T00:00:00+00:00" }, "2026-12-18T00:00:00.000Z", "2026-12-19T00:00:00.000Z")).toBe(false);
    expect(noIntervalo({ inicio_previsto: "2026-12-18T01:30:00+01:00" }, "2026-12-18T00:00:00.000Z", "2026-12-19T00:00:00.000Z")).toBe(true);
  });
});

describe("listas do técnico", () => {
  it("hoje: em curso primeiro, depois pela hora, sem repetidas", () => {
    const a = tarefa({ id: "a", inicio_previsto: "2026-12-18T08:00:00Z", estado: "concluida" });
    const b = tarefa({ id: "b", inicio_previsto: "2026-12-18T11:00:00Z" });
    const c = tarefa({ id: "c", inicio_previsto: "2026-12-18T09:00:00Z" });
    const d = tarefa({ id: "d", inicio_previsto: "2026-12-17T09:00:00Z", estado: "em_curso" });
    const e = tarefa({ id: "e", inicio_previsto: "2026-12-18T09:30:00+01:00" }); // 08:30 UTC: antes da c
    expect(ordenarHoje([a, b, c, d, d, e]).map((t) => t.id)).toEqual(["d", "e", "c", "b", "a"]);
  });
  it("a seguir: agrupadas por dia", () => {
    const g = agruparPorDia([
      tarefa({ id: "x", inicio_previsto: "2026-12-20T10:00:00Z" }),
      tarefa({ id: "y", inicio_previsto: "2026-12-19T10:00:00Z" }),
      tarefa({ id: "z", inicio_previsto: "2026-12-19T08:00:00Z" }),
    ]);
    expect(g.map((x) => x.dia)).toEqual(["2026-12-19", "2026-12-20"]);
    expect(g[0].tarefas.map((t) => t.id)).toEqual(["z", "y"]);
    expect(g[0].titulo).toMatch(/19 de dezembro/);
  });
});

describe("a localização só está ligada entre o pedido e o check-in (critério de aceitação)", () => {
  it("ligada só na tarefa pedida e atribuída", () => {
    expect(localizacaoLigada({ id: "t1", estado: "atribuida" }, "t1")).toBe(true);
  });
  it("desligada sem pedido (ao abrir o ecrã ou a tarefa nunca se pede)", () => {
    expect(localizacaoLigada({ id: "t1", estado: "atribuida" }, null)).toBe(false);
    expect(localizacaoLigada(null, "t1")).toBe(false);
  });
  it("desligada ao mudar de tarefa", () => {
    expect(localizacaoLigada({ id: "t2", estado: "atribuida" }, "t1")).toBe(false);
  });
  it("desligada depois do check-in e depois do check-out", () => {
    expect(localizacaoLigada({ id: "t1", estado: "em_curso" }, "t1")).toBe(false);
    expect(localizacaoLigada({ id: "t1", estado: "concluida" }, "t1")).toBe(false);
    expect(localizacaoLigada({ id: "t1", estado: "cancelada" }, "t1")).toBe(false);
  });
});

describe("check-in", () => {
  it("sem localização não há check-in (critério de aceitação)", () => {
    expect(avaliarCheckin("desligada", null, EDIF)).toMatchObject({ pode: false, motivo: "sem_localizacao" });
    expect(avaliarCheckin("erro", null, EDIF)).toMatchObject({ pode: false, motivo: "sem_localizacao" });
    expect(avaliarCheckin("erro", null, { latitude: null, longitude: null })).toMatchObject({ pode: false });
    expect(avaliarCheckin("a_procurar", null, EDIF)).toMatchObject({ pode: false, motivo: "a_procurar" });
  });
  it("perto: pode, com a distância", () => {
    const a = avaliarCheckin("ok", PERTO, EDIF, AGORA_MS);
    expect(a.pode).toBe(true);
    expect(a.motivo).toBe("perto");
    expect(a.distancia).toBeLessThanOrEqual(50);
    expect(a.texto).toMatch(/^Está a \d+ m do edifício\.$/);
  });
  it("longe: não pode", () => {
    const a = avaliarCheckin("ok", LONGE, EDIF, AGORA_MS);
    expect(a).toMatchObject({ pode: false, motivo: "longe" });
    expect(a.distancia).toBeGreaterThan(500);
  });
  it("posição com mais de 60 s: conta como sem localização", () => {
    const velha = { ...PERTO, em: AGORA_MS - 61_000 };
    expect(avaliarCheckin("ok", velha, EDIF, AGORA_MS)).toMatchObject({ pode: false, motivo: "desatualizada", texto: TEXTO_DESATUALIZADA });
    expect(avaliarCheckin("ok", velha, { latitude: null, longitude: null }, AGORA_MS)).toMatchObject({ pode: false, motivo: "desatualizada" });
    expect(avaliarCheckin("ok", { ...PERTO, em: AGORA_MS - 59_000 }, EDIF, AGORA_MS)).toMatchObject({ pode: true });
  });
  it("edifício sem coordenadas: pode, com a explicação", () => {
    expect(avaliarCheckin("ok", PERTO, { latitude: null, longitude: null }, AGORA_MS)).toMatchObject({ pode: true, motivo: "sem_coordenadas", texto: TEXTO_SEM_COORDENADAS });
  });
  it("edifício que não se leu: deixa tentar (a base decide)", () => {
    expect(avaliarCheckin("ok", PERTO, undefined, AGORA_MS)).toMatchObject({ pode: true, motivo: "edificio_desconhecido" });
  });
  it("textos da distância", () => {
    expect(textoDistancia(120)).toBe("Está a 120 m do edifício.");
    expect(textoDistancia(1234)).toBe("Está a 1,2 km do edifício.");
    expect(textoDistancia(15400)).toBe("Está a 15 km do edifício.");
    expect(textoDistanciaCheckin(12)).toBe("a 12 m");
    expect(textoDistanciaCheckin(null)).toBeNull();
  });
  it("os três códigos de erro da localização", () => {
    expect(erroDoCodigo(1)).toBe("negada");
    expect(erroDoCodigo(2)).toBe("indisponivel");
    expect(erroDoCodigo(3)).toBe("tempo");
  });
  it("ligação ao mapa: coordenadas, senão a morada, senão nada", () => {
    expect(ligacaoMapa({ ...EDIF, morada: "x" })).toBe("https://www.google.com/maps/search/?api=1&query=38.7075%2C-9.1364");
    expect(ligacaoMapa({ latitude: null, longitude: null, morada: "Rua Augusta 1, Lisboa" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=Rua%20Augusta%201%2C%20Lisboa",
    );
    expect(ligacaoMapa({ latitude: null, longitude: null, morada: "  " })).toBeNull();
    expect(ligacaoMapa(undefined)).toBeNull();
  });
});

describe("check-out", () => {
  it("não se submete sem fotos e notas (critério de aceitação)", () => {
    expect(faltaParaCheckout(0, "")).toEqual(["Junte pelo menos uma foto.", "Escreva as notas do que fez."]);
    expect(faltaParaCheckout(2, "   ")).toEqual(["Escreva as notas do que fez."]);
    expect(faltaParaCheckout(0, "Feito")).toEqual(["Junte pelo menos uma foto."]);
    expect(faltaParaCheckout(1, "Feito")).toEqual([]);
    expect(faltaParaCheckout(21, "Feito")).toEqual(["No máximo 20 fotos. Tire 1."]);
    expect(faltaParaCheckout(20, "x".repeat(4001))).toEqual(["As notas têm no máximo 4000 letras."]);
    expect(faltaParaCheckout(20, "x".repeat(4000))).toEqual([]);
  });
  it("caminho das fotos no bucket", () => {
    expect(caminhoFotoTarefa("mae", "t1", "u1")).toBe("mae/tarefas/t1/u1.jpg");
  });
  it("reduzir: lado maior até 1600, sem aumentar", () => {
    expect(dimensoesReduzidas(4000, 3000)).toEqual({ largura: 1600, altura: 1200 });
    expect(dimensoesReduzidas(3000, 4000)).toEqual({ largura: 1200, altura: 1600 });
    expect(dimensoesReduzidas(800, 600)).toEqual({ largura: 800, altura: 600 });
  });
});

describe("Overview", () => {
  const agora = new Date("2026-12-18T10:30:00Z");
  it("em curso tem prioridade", () => {
    const r = oQueEstaAFazer([tarefa({ id: "a", inicio_previsto: "2026-12-18T11:00:00Z" }), tarefa({ id: "b", estado: "em_curso", checkin_em: "2026-12-18T10:12:00Z" })], agora);
    expect(r).toMatchObject({ tipo: "em_curso", tarefa: { id: "b" } });
  });
  it("senão a próxima de hoje (início daqui para a frente ou dentro da tolerância de 15 minutos)", () => {
    const r = oQueEstaAFazer([
      tarefa({ id: "depois", inicio_previsto: "2026-12-18T14:00:00Z" }),
      tarefa({ id: "tolerancia", inicio_previsto: "2026-12-18T10:20:00Z", duracao_min: 60 }),
      tarefa({ id: "amanha", inicio_previsto: "2026-12-19T08:00:00Z" }),
    ], agora);
    expect(r).toMatchObject({ tipo: "proxima", tarefa: { id: "tolerancia" } });
  });
  it("atrasada: atribuída, sem check-in, início há mais de 15 minutos, mesmo com a janela ainda aberta", () => {
    const r = oQueEstaAFazer([
      tarefa({ id: "depois", inicio_previsto: "2026-12-18T14:00:00Z" }),
      tarefa({ id: "atrasada", inicio_previsto: "2026-12-18T10:00:00Z", duracao_min: 240 }),
    ], agora);
    expect(r).toMatchObject({ tipo: "atrasada", tarefa: { id: "atrasada" } });
  });
  it("atrasada: a mais antiga primeiro, incluindo dias anteriores; a em curso tem prioridade", () => {
    const lista = [
      tarefa({ id: "hoje", inicio_previsto: "2026-12-18T08:00:00Z", duracao_min: 30 }),
      tarefa({ id: "ontem", inicio_previsto: "2026-12-17T08:00:00Z", duracao_min: 30 }),
    ];
    expect(oQueEstaAFazer(lista, agora)).toMatchObject({ tipo: "atrasada", tarefa: { id: "ontem" } });
    expect(oQueEstaAFazer([...lista, tarefa({ id: "c", estado: "em_curso", checkin_em: "2026-12-18T10:00:00Z" })], agora)).toMatchObject({ tipo: "em_curso" });
  });
  it("atrasada: 15 minutos exatos ainda não contam; com check-in ou de outro estado nunca", () => {
    const t = tarefa({ id: "x", inicio_previsto: "2026-12-18T10:15:00Z" });
    expect(atrasada(t, agora)).toBe(false);
    expect(atrasada(t, new Date("2026-12-18T10:30:01Z"))).toBe(true);
    expect(atrasada({ ...t, checkin_em: "2026-12-18T10:20:00Z" }, agora)).toBe(false);
    expect(atrasada({ ...t, estado: "concluida" }, agora)).toBe(false);
  });
  it("senão nada", () => {
    expect(oQueEstaAFazer([tarefa({ id: "f", estado: "concluida" })], agora)).toEqual({ tipo: "nada" });
    expect(oQueEstaAFazer([], agora)).toEqual({ tipo: "nada" });
  });
  it("último check-in", () => {
    expect(ultimoCheckin([
      tarefa({ id: "a", checkin_em: "2026-12-18T08:00:00Z" }),
      tarefa({ id: "b", checkin_em: "2026-12-18T10:00:00Z" }),
      tarefa({ id: "c" }),
    ])?.id).toBe("b");
    expect(ultimoCheckin([tarefa({ id: "c" })])).toBeNull();
  });
});

describe("textoAtraso", () => {
  const agora = new Date("2026-12-18T15:00:00Z");
  it("de hoje: diz a hora", () => {
    expect(textoAtraso("2026-12-18T07:00:00+00:00", agora)).toBe("Atrasada desde as 07:00");
  });
  it("de um dia anterior: diz o dia, sem o dia da semana", () => {
    expect(textoAtraso("2026-12-17T09:00:00+00:00", agora)).toBe("Atrasada desde 17 de dezembro");
  });
});

describe("resumoDoDia", () => {
  const agora = new Date("2026-12-22T10:00:00Z");
  const t = (estado: Tarefa["estado"], edificio_id: string, h: string, duracao_min = 60) => ({ estado, edificio_id, duracao_min, inicio_previsto: `2026-12-22T${h}:00Z` });
  it("diz o que falta, onde e quando é o próximo", () => {
    expect(resumoDoDia([t("concluida", "a", "08:00"), t("em_curso", "a", "09:30"), t("atribuida", "b", "14:00", 90), t("atribuida", "b", "11:00")], agora)).toBe("Faltam 3 trabalhos em 2 edifícios, 3 h 30 min. O próximo é às 11:00.");
    expect(resumoDoDia([t("em_curso", "a", "09:30")], agora)).toBe("Falta 1 trabalho, 1 h.");
  });
  it("com tudo feito, e sem nada", () => {
    expect(resumoDoDia([t("concluida", "a", "08:00")], agora)).toBe("Está tudo feito por hoje.");
    expect(resumoDoDia([], agora)).toBeNull();
  });
});
