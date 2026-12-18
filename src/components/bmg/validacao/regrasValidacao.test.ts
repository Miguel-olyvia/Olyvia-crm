// BMG-Services (18/12): as regras puras da validação das tarefas dos técnicos: chave e id, horas de espera (servidor ou feita_em),
// âmbar a partir de 48 h, filtros, opções dos filtros, agrupar por técnico/edifício (o mais antigo primeiro), lote sem repetidos,
// navegação com as setas e a mudança otimista das leituras (contagens incluídas).
import { describe, expect, it } from "vitest";
import type { ItemPorValidar, LeituraPorValidar } from "@/hooks/bmg/tiposValidacao";
import { normalizarValidacao } from "@/hooks/bmg/tiposValidacao";
import {
  FILTROS_VAZIOS, agruparItens, chaveItem, esperaLonga, filtrarItens, horasEspera, idParaValidar, loteDe, opcoesFiltros, ordemVisivel,
  proximoIndice, temFiltros, textoEspera, tirarDaLeitura,
} from "./regrasValidacao";

const AGORA = Date.UTC(2026, 11, 18, 12, 0, 0);
const horasAtras = (h: number) => new Date(AGORA - h * 3_600_000).toISOString();

const item = (o: Partial<ItemPorValidar>): ItemPorValidar => ({
  tipo: "limpeza", registo_id: "g1", ref_id: "t1", edificio_id: "e1", edificio_nome: "República 50", organization_id: "o1", empresa_nome: "BMClean",
  titulo: "Limpeza do hall", espaco: "Hall", pessoa_id: "p1", pessoa_nome: "Ana Sá", feita_em: horasAtras(3), dia: "2026-12-18", nota: null, fotos: [],
  resultado: null, ocorrencia_criada_id: null, validacao: "por_validar", motivo_correcao: null, validado_por_nome: null, validado_em: null,
  horas_espera: null, supervisor_nome: null, sou_supervisor: false, ...o,
});

describe("validação: chave, id e lote", () => {
  it("a chave junta o tipo ao registo (o mesmo id noutra tabela é outro registo)", () => {
    expect(chaveItem(item({ tipo: "limpeza", registo_id: "x" }))).toBe("limpeza:x");
    expect(chaveItem(item({ tipo: "revisao", registo_id: "x" }))).toBe("revisao:x");
    // ocorrência sem registo próprio: a própria ocorrência
    expect(idParaValidar(item({ tipo: "ocorrencia", registo_id: "", ref_id: "oc1" }))).toBe("oc1");
  });

  it("o lote leva {tipo,id} sem repetidos", () => {
    const a = item({ registo_id: "a" }), b = item({ tipo: "inspecao", registo_id: "b" });
    expect(loteDe([a, b, a])).toEqual([{ tipo: "limpeza", id: "a" }, { tipo: "inspecao", id: "b" }]);
    expect(loteDe([])).toEqual([]);
  });
});

describe("validação: tempo à espera", () => {
  it("usa horas_espera do servidor; sem ela, conta desde feita_em; sem nada, null", () => {
    expect(horasEspera(item({ horas_espera: 50, feita_em: horasAtras(1) }), AGORA)).toBe(50);
    expect(horasEspera(item({ horas_espera: null, feita_em: horasAtras(5) }), AGORA)).toBeCloseTo(5);
    expect(horasEspera(item({ horas_espera: null, feita_em: null }), AGORA)).toBeNull();
    expect(horasEspera(item({ horas_espera: -3 }), AGORA)).toBe(0);
  });

  it("âmbar só acima de 48 h; o texto em min, h ou dias", () => {
    expect(esperaLonga(48)).toBe(false);
    expect(esperaLonga(48.5)).toBe(true);
    expect(esperaLonga(null)).toBe(false);
    expect(textoEspera(0.2)).toBe("há 12 min");
    expect(textoEspera(5.4)).toBe("há 5 h");
    expect(textoEspera(49)).toBe("há 2 dias");
    expect(textoEspera(24 * 7 + 3)).toBe("há 7 dias");
    expect(textoEspera(null)).toBe("—");
  });

  it("«corrigir» do dia do técnico vale «correcao»", () => {
    expect(normalizarValidacao("corrigir")).toBe("correcao");
    expect(normalizarValidacao("validada")).toBe("validada");
    expect(normalizarValidacao("xpto")).toBeNull();
    expect(normalizarValidacao(null)).toBeNull();
  });
});

describe("validação: filtros e grupos", () => {
  const L = [
    item({ registo_id: "1", pessoa_id: "p1", pessoa_nome: "Ana Sá", edificio_id: "e1", edificio_nome: "República 50", horas_espera: 2 }),
    item({ registo_id: "2", tipo: "revisao", pessoa_id: "p2", pessoa_nome: "Bruno Lopes", edificio_id: "e2", edificio_nome: "Alvalade 12", organization_id: "o2", empresa_nome: "BM24", horas_espera: 60 }),
    item({ registo_id: "3", pessoa_id: "p1", pessoa_nome: "Ana Sá", edificio_id: "e2", edificio_nome: "Alvalade 12", horas_espera: 30 }),
    item({ registo_id: "4", tipo: "ocorrencia", pessoa_id: "p2", pessoa_nome: "Bruno Lopes", edificio_id: "e1", edificio_nome: "República 50", organization_id: "o2", empresa_nome: "BM24", horas_espera: 1 }),
  ];

  it("filtra por empresa, edifício, técnico e tipo (vazio = todos)", () => {
    expect(filtrarItens(L, FILTROS_VAZIOS)).toHaveLength(4);
    expect(filtrarItens(L, { ...FILTROS_VAZIOS, empresa: "o2" }).map((i) => i.registo_id)).toEqual(["2", "4"]);
    expect(filtrarItens(L, { ...FILTROS_VAZIOS, edificio: "e2", tecnico: "p1" }).map((i) => i.registo_id)).toEqual(["3"]);
    expect(filtrarItens(L, { ...FILTROS_VAZIOS, tipo: "ocorrencia" }).map((i) => i.registo_id)).toEqual(["4"]);
    expect(temFiltros(FILTROS_VAZIOS)).toBe(false);
    expect(temFiltros({ ...FILTROS_VAZIOS, tipo: "limpeza" })).toBe(true);
  });

  it("as opções dos filtros só têm o que existe, com a contagem, por ordem alfabética", () => {
    const o = opcoesFiltros(L);
    expect(o.tecnicos).toEqual([{ valor: "p1", rotulo: "Ana Sá", n: 2 }, { valor: "p2", rotulo: "Bruno Lopes", n: 2 }]);
    expect(o.edificios.map((x) => x.rotulo)).toEqual(["Alvalade 12", "República 50"]);
    expect(o.empresas.map((x) => [x.rotulo, x.n])).toEqual([["BM24", 2], ["BMClean", 2]]);
  });

  it("por técnico: o grupo com a espera mais longa primeiro; dentro, o mais antigo primeiro", () => {
    const g = agruparItens(L, "tecnico", AGORA);
    expect(g.map((x) => x.nome)).toEqual(["Bruno Lopes", "Ana Sá"]);
    expect(g[0]!.itens.map((i) => i.registo_id)).toEqual(["2", "4"]);
    expect(g[0]!.longos).toBe(1);
    expect(g[0]!.esperaMax).toBe(60);
    expect(g[1]!.itens.map((i) => i.registo_id)).toEqual(["3", "1"]);
    expect(ordemVisivel(g).map((i) => i.registo_id)).toEqual(["2", "4", "3", "1"]);
  });

  it("por edifício", () => {
    const g = agruparItens(L, "edificio", AGORA);
    expect(g.map((x) => [x.nome, x.itens.length])).toEqual([["Alvalade 12", 2], ["República 50", 2]]);
  });

  it("a navegação com as setas fica nos limites", () => {
    expect(proximoIndice(-1, 1, 3)).toBe(0);
    expect(proximoIndice(-1, -1, 3)).toBe(2);
    expect(proximoIndice(2, 1, 3)).toBe(2);
    expect(proximoIndice(0, -1, 3)).toBe(0);
    expect(proximoIndice(1, 1, 3)).toBe(2);
    expect(proximoIndice(0, 1, 0)).toBe(-1);
  });
});

describe("validação: mudança otimista da leitura", () => {
  const l: LeituraPorValidar = {
    itens: [item({ registo_id: "a" }), item({ registo_id: "b" }), item({ registo_id: "c", validacao: "correcao" })],
    contagens: { por_validar: 2, correcao: 1, validadas_hoje: 4 },
  };

  it("validar: os registos saem e passam a contar em «validadas hoje»", () => {
    const r = tirarDaLeitura(l, new Set(["limpeza:a", "limpeza:b"]), "validada")!;
    expect(r.itens.map((i) => i.registo_id)).toEqual(["c"]);
    expect(r.contagens).toEqual({ por_validar: 0, correcao: 1, validadas_hoje: 6 });
  });

  it("pedir correção: sai de «por validar» e entra em «a corrigir»", () => {
    const r = tirarDaLeitura(l, new Set(["limpeza:a"]), "correcao")!;
    expect(r.itens).toHaveLength(2);
    expect(r.contagens).toEqual({ por_validar: 1, correcao: 2, validadas_hoje: 4 });
  });

  it("validar um que estava a corrigir baixa «a corrigir»; chaves desconhecidas não mexem", () => {
    expect(tirarDaLeitura(l, new Set(["limpeza:c"]), "validada")!.contagens).toEqual({ por_validar: 2, correcao: 0, validadas_hoje: 5 });
    expect(tirarDaLeitura(l, new Set(["limpeza:zzz"]), "validada")).toBe(l);
    expect(tirarDaLeitura(undefined, new Set(["x"]), "validada")).toBeUndefined();
  });
});
