import { afterEach, describe, expect, it, vi } from "vitest";
import { PortalDoTecnico, abre3DDeFora, caminhoDaFotoDeFora, tecnicoDeFora } from "./ligacaoParceiro";
import { Portal, dbBms, desligarPortal, ligarPortal } from "./ligacaoPortal";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => { throw new Error("falou com a base"); }, rpc: () => { throw new Error("falou com a base"); } } }));

const VISTA = { quem: "tecnico", org: "o", pessoa_id: "p", tecnicos: [{ pessoa_id: "p", nome: "Rui" }], tarefas: [{ id: "t", estado: "atribuida", organization_id: "o" }], edificios: [{ id: "e" }], ativos: [], clientes: [{ id: "c", nome: "Cliente" }, { id: "d", nome: "Outro" }] };
const abrir = (responder: (nome: string, a: Record<string, unknown>) => unknown = () => ({})) => {
  const pedidos: [string, Record<string, unknown>][] = [];
  const p = new PortalDoTecnico("cod", async (nome, a) => { pedidos.push([nome, a]); return nome === "bmg_beta_parceiro_ver" ? { data: VISTA, error: null } : { data: responder(nome, a), error: null }; });
  ligarPortal(p, "o");
  return { p, pedidos };
};
let aberta: Portal | null = null;
afterEach(() => { if (aberta) desligarPortal(aberta); aberta = null; });

describe("a agenda de um técnico de fora", () => {
  it("lê as tarefas pela ligação, e o que a base não manda lê-se vazio", async () => {
    const { p, pedidos } = abrir(); aberta = p;
    expect((await dbBms.from("bmg_beta_tarefas").select("*").eq("organization_id", "o").in("estado", ["atribuida"])).data).toHaveLength(1);
    expect((await dbBms.from("bmg_beta_avaliacoes").select("*")).data).toEqual([]);
    expect((await dbBms.rpc("bmg_beta_tecnicos", {})).data).toEqual(VISTA.tecnicos);
    expect((await dbBms.rpc("bmg_beta_clientes_nomes", { p_ids: ["c"] })).data).toEqual([{ id: "c", nome: "Cliente" }]);
    expect(pedidos).toEqual([["bmg_beta_parceiro_ver", { p_codigo: "cod" }]]);
  });
  it("a planta pede-se pela ligação do técnico, não pela do cliente", async () => {
    const { p, pedidos } = abrir(() => ({ dados: {}, versao: 1 })); aberta = p;
    await dbBms.from("bmg_beta_plantas").select("dados").eq("edificio_id", "e").maybeSingle();
    expect(pedidos).toEqual([["bmg_beta_parceiro_planta", { p_codigo: "cod", p_edificio: "e" }]]);
  });
  it("chegar, acabar e devolver passam todos pela mesma porta", async () => {
    const { p, pedidos } = abrir((_n, a) => (a.p_acao === "comecar" ? { distancia_m: 12 } : {})); aberta = p;
    expect((await dbBms.rpc("bmg_beta_tarefa_checkin", { p_tarefa: "t", p_lat: 1, p_lng: 2 })).data).toBe(12);
    await dbBms.rpc("bmg_beta_tarefa_fechar", { p_tarefa: "t", p_notas: "Feito", p_fotos: ["f"], p_resolvido: false });
    await dbBms.rpc("bmg_beta_tarefa_checkout", { p_tarefa: "t", p_notas: "Feito", p_fotos: ["f"] });
    expect(pedidos.map(([, a]) => [a.p_acao, a.p_dados])).toEqual([
      ["comecar", { tarefa_id: "t", lat: 1, lng: 2 }], ["terminar", { tarefa_id: "t", notas: "Feito", fotos: ["f"], resolvido: false }], ["terminar", { tarefa_id: "t", notas: "Feito", fotos: ["f"], resolvido: null }],
    ]);
  });
  it("os passos leem-se e marcam-se pela ligação dele", async () => {
    const { p, pedidos } = abrir((_n, a) => ({ passos: [{ id: "a", texto: "Abrir" }], feitos: a.p_passo ? { a: { em: "x" } } : {} })); aberta = p;
    expect((await dbBms.rpc("bmg_beta_tarefa_passos", { p_tarefa: "t" })).data.passos).toHaveLength(1);
    expect((await dbBms.rpc("bmg_beta_tarefa_passo", { p_tarefa: "t", p_passo: "a", p_feito: true })).data).toEqual({ a: { em: "x" } });
    expect(pedidos).toEqual([["bmg_beta_parceiro_passos", { p_codigo: "cod", p_tarefa: "t" }], ["bmg_beta_parceiro_passos", { p_codigo: "cod", p_tarefa: "t", p_passo: "a", p_feito: true }]]);
  });
  it("um erro da base chega ao ecrã, e o que ele não pode fazer também o diz", async () => {
    const p = new PortalDoTecnico("cod", async () => ({ data: null, error: { code: "23514", message: "BMS101: está a 400 m do edifício." } })); aberta = p; ligarPortal(p, "o");
    expect((await dbBms.rpc("bmg_beta_tarefa_checkin", { p_tarefa: "t" })).error.message).toContain("400 m");
    expect((await dbBms.rpc("bmg_beta_atribuir_tarefa", {})).error).toBeTruthy();
    await expect(caminhoDaFotoDeFora(p, "t")).rejects.toMatchObject({ code: "23514" });
  });
  it("a foto só segue com um lugar dado pela base", async () => {
    const { p } = abrir(() => ({ caminho: "externas/o/t/1.jpg" })); aberta = p;
    expect(await caminhoDaFotoDeFora(p, "t")).toBe("externas/o/t/1.jpg");
    await expect(caminhoDaFotoDeFora(new PortalDoTecnico("x", async () => ({ data: {}, error: null })), "t")).rejects.toThrow("lugar");
  });
  it("o 3D abre duas semanas antes, e o que ficou por fazer continua a abrir", () => {
    const agora = new Date("2026-12-23T10:00:00Z"), t = (estado: string, dia: string) => abre3DDeFora({ estado, inicio_previsto: `${dia}T10:00:00Z` }, agora);
    expect([t("atribuida", "2027-01-05"), t("atribuida", "2027-01-07"), t("atribuida", "2026-10-01"), t("em_curso", "2027-02-01")]).toEqual([true, false, true, true]);
  });
  it("só há técnico de fora quando a ligação aberta é a dele", () => {
    expect(tecnicoDeFora()).toBeNull();
    const c = new Portal("x", async () => ({ data: null, error: null })); ligarPortal(c, "o"); aberta = c;
    expect(tecnicoDeFora()).toBeNull();
    const { p } = abrir(); aberta = p;
    expect(tecnicoDeFora()).toBe(p);
  });
});
