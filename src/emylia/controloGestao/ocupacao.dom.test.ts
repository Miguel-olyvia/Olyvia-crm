import { afterEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

const base = (): BaseCG => ({
  versao: 1, gerado_em: "2026-12-02T10:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [], oficios: [], cargos: [],
    pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: [], tecnica: true, custo_hora: 15, custo_hora_origem: "retribuicao", estado: "ativo" }],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 2, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: ["ob1"], orcamentos: [
    { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000, calc: { preco_linhas: 1000, custo_linhas: 600 } }] }],
  sC: [{ id: "ob1", codigo: "OB-0001", estado: "em_curso", titulo: "WC", negocio_id: "n2", negocio_numero: 2, fases: [] }],
  gantt: [{ id: "ob1", plano: { inicio: "2026-12-02", estado: "aprovado", dia: 0, tasks: [
    { nome: "Demolir azulejo", fase: 1, dia: 0, dur: 3, h: 24, tec: "p1" },
    { nome: "Canalização", fase: 2, dia: 3, dur: 2, h: 10, tec: "p1" },
    { nome: "Já feita", fase: 1, dia: 0, dur: 1, h: 8, tec: "p1", ex: { e: "validada", h: 8, env: [] } },
  ] } }],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

let parar: (() => void) | null = null;
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("Pessoas · ocupação: carregar numa célula mostra as obras e tarefas", () => {
  it("abre a gaveta com a obra, as tarefas da semana e as horas", async () => {
    const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
    location.hash = "#/pessoas";
    const r = arrancarMaquete(montarD(base(), {}, null), raiz, { semAnimacao: true }) as unknown;
    parar = typeof r === "function" ? (r as () => void) : (r && typeof (r as { parar?: () => void }).parar === "function" ? (r as { parar: () => void }).parar : null);
    const abrir = async (k: number) => {
      const cel = raiz.querySelector<HTMLButtonElement>(`button.c[data-go="ocup:p1~${k}"]`);
      expect(cel).not.toBeNull();
      expect(cel!.dataset.tip).toContain("carrega para ver as obras e tarefas");
      cel!.click();
      await new Promise((ok) => setTimeout(ok, 50));
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      await new Promise((ok) => setTimeout(ok, 50));
      return raiz.querySelector("#dB")!.textContent || "";
    };
    // semana de 30/11: a demolição (qua–sex, 24 h); a canalização só começa na segunda seguinte; a validada não conta
    let dB = await abrir(0);
    expect(raiz.querySelector("#dT")!.textContent).toBe("Lucas Andrade");
    expect(dB).toContain("OB-0001 · Nº 2 · Bruno Costa");
    expect(dB).toContain("Demolir azulejo");
    expect(dB).toContain("qua 02/12, qui 03/12, sex 04/12");
    expect(dB).toContain("24,0 h");
    expect(dB).not.toContain("Canalização");
    expect(dB).not.toContain("Já feita");
    // semana de 07/12: a canalização (2 dias úteis; 08/12 é feriado e o plano salta-o, como o Gantt)
    dB = await abrir(1);
    expect(dB).toContain("Canalização");
    expect(dB).toContain("seg 07/12, qua 09/12");
    expect(dB).toContain("10,0 h");
    expect(dB).not.toContain("Demolir azulejo");
  });
});
