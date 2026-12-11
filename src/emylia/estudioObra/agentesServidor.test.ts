// 25/11 (Obra Viva, etapa 3b): a volta dos agentes no servidor. As leituras da base são simuladas: o que importa aqui é que só se grava a
// obra que um agente mudou, e só se a base ainda tem o que se leu (senão fica para a volta seguinte).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Negocio } from "../motor";
import { obraDeExemplo } from "./exemploObra";

const estado = vi.hoisted(() => ({ deals: [] as unknown[], obrasNaBase: null as Map<string, unknown> | null, gravadas: [] as string[] }));

vi.mock("../real/carregarCatalogo", async (orig) => ({ ...(await orig<typeof import("../real/carregarCatalogo")>()), carregarCatalogo: vi.fn(async () => ({ erro: null, M: { ids: { servico: new Map() } }, produtos: [] })) }));
vi.mock("../real/camposConfig", async (orig) => ({ ...(await orig<typeof import("../real/camposConfig")>()), carregarCamposConfig: vi.fn(async () => undefined) }));
vi.mock("../real/agendaReal", async (orig) => ({ ...(await orig<typeof import("../real/agendaReal")>()), carregarAgendaReal: vi.fn(async () => ({ pessoas: [], erro: null })), carregarVisitasCrm: vi.fn(async () => ({ n: 0, erro: null })), aplicarCompromissos: vi.fn(() => 0) }));
vi.mock("../real/encomendaReal", async (orig) => ({ ...(await orig<typeof import("../real/encomendaReal")>()), lerEncomendasReais: vi.fn(async () => ({ mapa: new Map(), erros: [] })) }));
vi.mock("../equipa/equipasObra", async (orig) => ({ ...(await orig<typeof import("../equipa/equipasObra")>()), carregarEquipasObra: vi.fn(async () => undefined) }));
vi.mock("../real/negocioBase", async (orig) => ({
  ...(await orig<typeof import("../real/negocioBase")>()),
  lerNegocios: vi.fn(async () => (estado.deals as Negocio[]).map((d) => ({ id: `uuid-${d.id}`, entityId: "e", estadoCrm: "", fluxoEmylia: true, docsCrm: false, ec: null, linhas: { negocio: { numero: d.id } }, obra: d.obra }))),
  negocioParaOEcra: vi.fn((n: { linhas: { negocio: { numero: number } } }) => (estado.deals as Negocio[]).find((d) => d.id === n.linhas.negocio.numero)),
  lerObras: vi.fn(async () => estado.obrasNaBase),
  gravarObra: vi.fn(async (_sb: unknown, _org: string, id: string) => { estado.gravadas.push(id); return []; }),
}));

import { correrAgentesServidor, gestoresDaObra } from "./agentesServidor";
import { AGENTES } from "./agentes";

/** A obra de exemplo com um buraco de 2 dias, com as propostas vistas há dois dias (o prazo do degrau 2 já passou). */
function preparar() {
  const { S, d } = obraDeExemplo();
  const p = d.obra.plano!;
  for (const t of p.tasks) if (!t.exec && t.dia > p.dia) t.dia += 2;
  estado.deals = S.deals;
  estado.gravadas = [];
  return { S, d };
}

beforeEach(() => { estado.obrasNaBase = null; });
// 26/11: a volta também grava a base de conhecimento (olyvia_conhecimento_gravar)
const sbFalso = { rpc: async () => ({ data: 1, error: null }) };

describe("os agentes no servidor", () => {
  it("uma volta marca as propostas vistas e grava as obras que mudaram", async () => {
    const { d } = preparar();
    const r = await correrAgentesServidor(sbFalso as never, "org");
    expect(r.erros).toEqual([]);
    expect(r.obras).toBeGreaterThan(0);
    expect(Object.keys(d.obra.agentes?.vistos ?? {}).length).toBeGreaterThan(0);
    expect(estado.gravadas).toContain(`uuid-${d.id}`);
    expect(r.conhecimento).toBe(1);
  });
  it("se a obra mudou na base entretanto (o técnico registou), não grava: fica para a volta seguinte", async () => {
    const { d } = preparar();
    estado.obrasNaBase = new Map([[`uuid-${d.id}`, { ...JSON.parse(JSON.stringify(d.obra)), chat: [{ de: "cliente", quem: "x", t: "nova", q: "agora" }] }]]);
    const r = await correrAgentesServidor(sbFalso as never, "org");
    expect(r.adiadas).toBeGreaterThan(0);
    expect(estado.gravadas).not.toContain(`uuid-${d.id}`);
  });
});

// 11/12: a conta robô não tem permissão para avisar os gestores; pedia-o para cada obra da volta e falhava em todas
describe("sem permissão para avisar os gestores", () => {
  it("pede uma vez e não volta a pedir nas outras obras da volta", async () => {
    const a = obraDeExemplo(), b = obraDeExemplo();
    b.d.id = a.d.id + 1;
    for (const { d } of [a, b]) {
      const p = d.obra.plano!;
      for (const t of p.tasks) if (!t.exec && t.dia > p.dia) t.dia += 2;
      d.f = { ...d.f, responsavel: "Marco Rodrigues" };
      // todos os agentes a pedir decisão (degrau 1): nada se aplica sozinho
      d.obra.agentes = { ...d.obra.agentes, degraus: Object.fromEntries(AGENTES.map((x) => [x.id, 1])) };
    }
    estado.deals = [a.d, b.d];
    estado.gravadas = [];
    // a primeira volta marca as propostas vistas; dois dias depois, ao meio-dia, estão à espera há mais de meio dia
    const antes = new Date("2026-12-09T12:00:00Z"), agora = new Date("2026-12-11T12:00:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(antes);
    await correrAgentesServidor(sbFalso as never, "org", antes);
    vi.setSystemTime(agora);
    const pedidos: string[] = [];
    const sb = { rpc: async (n: string) => {
      pedidos.push(n);
      if (n === "olyvia_avisar_gestores") return { data: null, error: { code: "42501", message: "Sem permissão para avisar os gestores" } };
      return { data: 1, error: null };
    } };
    const r = await correrAgentesServidor(sb as never, "org", agora).finally(() => vi.useRealTimers());
    expect(pedidos.filter((n) => n === "olyvia_avisar_gestores")).toHaveLength(1);
    expect(r.erros).toContain("Aviso ao gestor: mais 1 obra por avisar, sem permissão");
  });
});

// 26/11 (teste ao vivo: o aviso ia para as 12 pessoas que planeiam obras): só o gestor desta obra
describe("quem é avisado das decisões à espera", () => {
  it("o «Responsável de obra» e quem mede; sem eles, ninguém", () => {
    expect(gestoresDaObra({ f: { responsavel: " Marco Rodrigues " } } as never)).toEqual(["Marco Rodrigues"]);
    expect(gestoresDaObra({ f: {} } as never)).toEqual([]);
  });
});
