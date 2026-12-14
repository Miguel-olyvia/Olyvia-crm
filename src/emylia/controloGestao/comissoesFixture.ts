/* Fixture partilhada dos testes das comissões (comissoesPainel.dom.test.ts, comissoesMes.dom.test.ts). Não é um teste. */
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import { criarApiComissoes, type CustoRh, type Rpc } from "./comissoes/apiComissoes";

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = (pf: number, custo: number) => ({ preco_linhas: pf, custo_linhas: custo, mao_obra: 300, custo_materiais: 200, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 10, n_linhas: 4, n_congeladas: 4 });
const orc = (id: string, aceite: string) => ({ id, versao: 1, estado: "aceite", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite, preco_final: 1000, total_com_iva: 1230, calc: calc(1000, 600) });

export const baseCG = (): J => ({
  versao: 1, gerado_em: "2026-12-09T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [], oficios: [],
    pessoas: [], equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [
    { id: "n1", numero: 101, titulo: "Casa de banho Carla", cliente: "Carla Nunes", cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", comercial_id: "u1", obra_ids: [],
      estado: "ganho", fase: 5, criado: "2026-10-20", ganho_em: "2026-11-04T10:00:00Z", orcamentos: [orc("q1", "2026-11-03T10:00:00Z")], contratos: [], faturas: [] },
  ],
  sC: [], gantt: [],
  q3: { neg: [{ numero: 101, assigned_to: "u1" }], users: [], comerciais_org: [{ anew_user: "u1", pessoa: "p1", nome: "Ana Silva", cargo: "Comercial", custo_visivel: true, custo_mes: 1000 }] },
});

export const pad = (n: number) => String(n).padStart(2, "0");
export const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const mesMais = (k: number) => { const d = new Date(); const x = new Date(d.getFullYear(), d.getMonth() + k, 1); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`; };

export const versao = (o: J = {}) => ({
  id: "v1", em_vigor_desde: `${mesAtual()}-01`, base: "margem", margem: "proposta", modo: "unica", vencimento: "fecho", estorno: true,
  escaloes: [{ de: 0, ate: 20, taxa: 2 }, { de: 20, ate: null, taxa: 4 }], codigo_processamento_id: "c1", nota: null, criado_em: "2026-12-01T10:00:00Z", criado_por: null,
  excecoes: [], ...o,
});
export const regras = (o: J = {}) => ({
  pode_gerir: true, em_vigor_id: "v1", versoes: [versao()],
  codigos: [{ id: "c1", codigo: "COM", nome: "Comissões", activo: true }, { id: "c2", codigo: "CMV", nome: "Comissões antigas", activo: false }],
  pessoas: [{ pessoa_id: "p1", nome: "Ana Silva", perfil_comercial: true }, { pessoa_id: "p2", nome: "Bruno Lopes", perfil_comercial: true }, { pessoa_id: "p3", nome: "Carlos Técnico", perfil_comercial: false }],
  ...o,
});

export type Chamada = [string, Record<string, unknown>];
/** Um rpc falso: `respostas[fn]` é o valor ou uma função (args) → { data, error }. */
export function rpcFalso(respostas: Record<string, unknown>) {
  const chamadas: Chamada[] = [];
  const rpc: Rpc = (fn, args) => {
    chamadas.push([fn, args]);
    const r = respostas[fn];
    const v = typeof r === "function" ? (r as (a: unknown) => unknown)(args) : { data: r ?? null, error: null };
    return Promise.resolve(v as { data: unknown; error: null });
  };
  return { rpc, chamadas };
}

if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
export const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export const txt = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

let parar: (() => void) | null = null;
export function desmontar() { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; }
export async function montar(hash: string, o: { respostas?: Record<string, unknown>; podeGerir?: boolean; custoRh?: (mes: string, cb: (c: CustoRh) => void) => () => void; semComissoes?: boolean; b?: J; opts?: J } = {}) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const { rpc, chamadas } = rpcFalso(o.respostas ?? { cg_comissao_regras_ler: regras() });
  const api = criarApiComissoes({ org: "o1", podeGerir: o.podeGerir ?? true, rpc });
  if (o.custoRh) api.custoRh = o.custoRh;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD((o.b ?? baseCG()) as BaseCG, {}, null), raiz, { semAnimacao: true, ...(o.semComissoes ? {} : { comissoes: api }), ...(o.opts ?? {}) }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return { raiz, chamadas, api };
}
