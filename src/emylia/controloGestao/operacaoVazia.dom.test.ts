import { afterEach, describe, expect, it, vi } from "vitest";
import { montarD, type BaseCG, type ExtraCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 10/12 · o separador «Operação» não abria: a leitura devolve null num json_agg sem linhas (ex.: nenhum auto de receção) e a maquete
// fazia .filter sobre isso. montarExtra passa a dar a forma vazia; e um separador que rebente mostra um aviso em vez de deixar o
// conteúdo do separador anterior. Dados fictícios.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = { preco_linhas: 1000, custo_linhas: 700, mao_obra: 400, custo_materiais: 300, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 20, n_linhas: 4, n_congeladas: 4 };
const neg = (id: string, numero: number) => ({ id, numero, titulo: "Obra " + numero, cliente: "Cliente " + numero, cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", obra_ids: [],
  estado: "aberto", fase: 5, criado: "2026-10-20", ganho_em: null,
  orcamentos: [{ id: "q" + id, versao: 1, estado: "aceite", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite: "2026-11-03T10:00:00Z", preco_final: 1000, total_com_iva: 1230, calc }],
  contratos: [{ id: "c" + id, numero: "CT-" + id, estado: "signed", assinado: "2026-11-04", ec: null, ec_emitida_em: null, total: 1230, total_sem_iva: 1000, adenda: false, pos: [] }], faturas: [] });
const base = (): J => ({
  versao: 1, gerado_em: "2026-12-09T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
    oficios: [{ id: "of1", nome: "Pedreiro", fonte: "rh", n: 1, nomes: ["Lucas Andrade"], custo_hora: 15, ativo: true }],
    pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Pedreiro"], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" }],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [neg("n1", 101), neg("n2", 102)],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});
const G = "2026-12-09T08:00:00Z";
const extra = (): J => ({
  "01": { gerado_em: G, total: 2, datas: { de: "2026-10-01", ate: "2026-12-09" }, por_qualidade: { real: 2 }, motivos_perda: [],
    por_fase: [{ fase: 5, nome: "Obra", reais: 2, total: 2, estado: "aberto" }], por_origem: [{ origem: "Site", total: 2, reais: 2, aceites: 2 }],
    conversao_reais: { negocios: 2, com_contacto: 2, com_visita_marcada: 2, com_visita_feita: 2, com_orcamento_enviado: 2, com_orcamento_aceite: 2, com_contrato_assinado: 2, com_ec_emitida: 0, ganhos: 0, perdidos: 0 } },
  "02": { gerado_em: G, agenda_total: 2, agenda_confirmadas: 2, agenda_ligada_a_negocio: 2, agenda_por_semana: [{ semana: "2026-11-30", n: 2, passadas: 2 }],
    recursos_agenda: [{ resource_type: "user", n: 1, ativos: 1 }], visita_no_negocio: { estado: { Feita: 2 }, por_dia: { "2026-11-20": 2 }, fotos_visita: 3, negocios_com_medidas: 2, medidas_fechadas: 2 } },
  "03": { gerado_em: G, por_estado: [{ estado: "aceite", qual: "real", adenda: false, n: 2, preco_final_s_iva: 2000, total_c_iva: 2460 }],
    em_aberto_enviadas_nao_aceites: { n: 0, negocios: null, valor_s_iva: 0 }, taxa_aceitacao: { regra: "-", aceites: 2, enviadas: 2, recusadas: 0 },
    desconto: { max: 0, com_desconto: 0, media_fracao_todas: 0, media_fracao_quando_ha: 0, valor_descontado_s_iva: 0 }, aprovacao_margem: [{ aprovacao: "aprovada", n: 0, com_justificacao: 0 }],
    adendas: [], envios_proposta: [{ canal: "email", status: "sent", n: 2, abertas: 2, aberturas: 2 }], envios_contrato: [{ canal: "email", status: "sent", n: 2, abertas: 2 }],
    contratos: [{ status: "signed", adenda: false, metodo: "otp", n: 2, assinados: 2, ec_emitidas: 0, valor_s_iva: 2000 }], motivos_recusa: [] },
  "04": { gerado_em: G, contas_portal: [{ estado: "signed", n: 2, com_login: 2, primeiro_login: 2, mudou_pass: 1 }], documentos_publicados: [{ tipo: "contract", n: 2, visiveis: 2 }],
    aceitacao_otp: { propostas_otp: 2, propostas_aceites: 2, contratos_otp: 2, contratos_assinados: 2, contratos_por_metodo: { otp: 2 } },
    avisos_ao_cliente: [{ tipo: "fatura", estado: "enviado", n: 1, max_tentativas: 1 }], avisos_falhados: 0, mensagens: [{ autor_tipo: "cliente", n: 1, lidas: 1 }] },
  "05": { gerado_em: G, armazens: [{ code: "A1", name: "Armazém Central", ativo: true, viatura: false, serve_clientes: true, linhas_stock: 3, unidades: 10, valor_custo_medio: 0, linhas_sem_custo: 0 }],
    ruturas: { abaixo_do_minimo: 0, no_ponto_de_encomenda: 0, negativos: 0, com_minimo_definido: 0 }, movimentos: [{ tipo: "entrada", n: 3, qtd: 10, com_custo: 0, de: "2026-11-01", ate: "2026-11-02" }],
    transferencias: 0, reservas_ec: { linhas: 0, contratos: 0, produtos: 0, qtd_precisa: null, qtd_servida: null, qtd_encomendada: null, qtd_recebida: null, qtd_reservada: null, qtd_em_falta: null, linhas_com_falta: 0, contratos_com_falta: 0 } },
  "06": { gerado_em: G, pos_por_estado: [{ status: "received", origem: "manual", n: 1, valor: 500, valor_por_receber: 0 }],
    por_receber: { pos: 0, valor: 0, sem_data_prevista: 0, atrasadas_vs_data_prevista: 0, dias_atraso_medio: null },
    sla_contrato: { recebidas: 1, com_sla: 0, dentro: 0, fora: 0, prazo_medio_dias: null, atraso_medio_fora: null },
    portal_fornecedor: { publicacoes: [], contas_ligadas: [], contratos: [], eventos_contrato: {} }, fornecedores: { total: 1, ativos: 1, com_pos: 1, com_sla: 0, com_contrato: 0 },
    top_fornecedores_valor: [{ fornecedor: "Fornecedor A", pos: 1, valor: 500 }], guias_fornecedor: [], rececoes: { linhas: 1, revertidas: 0, para_stock: 1, por_tipo: {}, de: null, ate: null },
    alteracoes_preco: { n: 0, subidas: 0, descidas: 0, variacao_media_pct: null, de: null, ate: null } },
  "07": { gerado_em: G, pessoas_registo: 1, ativas: 1, com_vinculo_em_vigor: 1, por_tipo_contrato: [{ tipo_contrato: "sem_termo", regime: "-", n: 1 }], tecnicos_obra: 1, sem_data_admissao: 0,
    saidas_por_mes: [], contratos_a_terminar: { ate_30_dias: 0, ate_90_dias: 0, sem_data_fim: 1, termo_certo_sem_data_fim: 0 }, acessos_dados_sensiveis: { n: 0, por_campo: null },
    ausencias_pedidos_mudelar: 0, ausencias_tipos_configurados: 0, por_cargo: [{ cargo: "Oficial", tecnico_obra: true, n: 1 }] },
  "08": { gerado_em: G, obras_por_estado: [{ estado: "em_curso", qual: "real", n: 2 }], autos_rececao: [{ codigo: "OB-1", qual: "real", estado: "assinado", assinado_em: "2026-11-30", garantia: "2 anos" }],
    garantia_contratada: { "2 anos": 2 }, satisfacao: { respostas: 1, media: 5, distribuicao: { 5: 1 } },
    imprevistos: { total: 1, obras: 1, por_gravidade: { media: 1 }, por_estado: { aberto: 1 }, por_pedido: null, dias_atraso_total: 2 },
    problemas_cliente_assistencia: 0, alteracoes_plano_em_curso: 1, mudancas_plano: 1 },
  "09": { gerado_em: G, notificacoes: { total: 3, por_ler: 2, por_tratar: 2, de: "2026-11-01", ate: "2026-12-08" },
    notificacoes_por_tipo: [{ tipo: "client_signed_contract", entidade: "contract", prioridade: "urgent", n: 2, por_ler: 2 }], correio_enviado: [{ status: "sent", n: 4, de: "2026-11-01", ate: "2026-12-08" }],
    correio_agendado: [], historico_negocio_por_dia: [] },
  "10": { gerado_em: G, notas_por_tipo: [{ tipo: "obra", n: 2, de: G, ate: G }], ultima_escrita: G, resumo_do_dia: { obras: 2, volta: G, origem: "agentes", atualizado_em: G, decisoes_a_espera: 0, feitos_hoje_pelos_agentes: 0 },
    obras: [], propostas_por_agente: [], decisoes_a_espera_total: 0, decisoes_a_espera_obras_reais: 0,
    feitos_historico: { total: 0, desfeitos: 0, sozinhos: 0, aprovados_por_pessoa: 0, por_agente: {}, por_dia: [] }, recusadas: 0, propostas_vistas: 0, degraus_mudados_a_mao: [],
    degraus_de_origem: { plano: 2, equipa: 2, materiais: 1, cliente: 1, margem: 1, aprendizagem: 0 }, avisos_sino_agentes: { n: 0, por_ler: 0 } },
  "11": { gerado_em: G, resumo: { nos: 0, arestas: 0, grau_medio: 0, nos_isolados: 0, nos_por_tipo: {}, arestas_ativas: 0, arestas_por_tipo: {} }, nos: [], arestas: [] },
  "12": { gerado_em: G, modulos: [{ tabela: "fleet_vehicles", area: "Frota", mudelar: 0, outras_orgs_ref: null }], clientes: { entidades: 2, com_negocio: 2, com_portal: 2 } },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const txt = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
async function montar(hash: string, X: ExtraCG, mexer?: (D: J) => void) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const D = montarD(base() as BaseCG, X, linhagem as J);
  mexer?.(D);
  const r = arrancarMaquete(D, raiz, { semAnimacao: true }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
const DOC = document as J;
afterEach(() => { parar?.(); parar = null; delete DOC.startViewTransition; vi.restoreAllMocks(); document.body.innerHTML = ""; location.hash = ""; });

/** Abre o Comercial e depois a Operação; devolve a raiz e o texto do #view antes e depois. */
async function comercialDepoisOperacao(X: ExtraCG, mexer?: (D: J) => void) {
  const raiz = await montar("#/comercial", X, mexer);
  const antes = txt(raiz.querySelector("#view"));
  location.hash = "#/operacao"; await espera(60);
  return { raiz, antes, depois: txt(raiz.querySelector("#view")) };
}
const operacaoAberta = (raiz: Element) => {
  expect(raiz.querySelector("#tabs [aria-current]")!.getAttribute("href")).toBe("#/operacao");
  expect(raiz.querySelector("#view #opT")).not.toBeNull();
  expect(txt(raiz.querySelector("#view #opT"))).toBe("Contratos assinados pelo cliente, por ler");
  expect(raiz.querySelector('#view [role="alert"]')).toBeNull();
};

const NULOS_08 = ["obras_por_estado", "autos_rececao", "garantia_contratada", "satisfacao", "imprevistos"] as const;

describe("Operação com listas vazias da leitura (null)", () => {
  it("com os dados completos a Operação abre e mostra o auto, a garantia e os imprevistos", async () => {
    const err = vi.spyOn(console, "error");
    const { raiz, antes, depois } = await comercialDepoisOperacao(extra());
    expect(antes).not.toBe(depois);
    operacaoAberta(raiz);
    const ga = txt(raiz.querySelector("#gaT")!.closest("section"));
    expect(ga).toContain("2 × 2 anos");
    expect(ga).toMatch(/Obras em garantia \(auto assinado\)\s*1/);
    expect(ga).toContain("1 imprevisto em 1 obra (1 aberto)");
    expect(err).not.toHaveBeenCalled();
  });

  for (const k of NULOS_08) {
    it(`08.${k} a null: a Operação abre (sem erro)`, async () => {
      const X = extra(); X["08"][k] = null;
      const err = vi.spyOn(console, "error");
      const { raiz, antes, depois } = await comercialDepoisOperacao(X);
      expect(antes).not.toBe(depois);
      operacaoAberta(raiz);
      expect(err).not.toHaveBeenCalled();
    });
  }

  it("08 todos a null + 09.notificacoes null (e as outras listas a null): a Operação abre e os números ficam a zero", async () => {
    const X = extra();
    NULOS_08.forEach((k) => { X["08"][k] = null; });
    X["09"].notificacoes = null; X["09"].notificacoes_por_tipo = null; X["09"].correio_enviado = null;
    ["contas_portal", "documentos_publicados", "avisos_ao_cliente", "mensagens"].forEach((k) => { X["04"][k] = null; });
    X["05"].armazens = null; X["05"].movimentos = null;
    ["pos_por_estado", "top_fornecedores_valor", "guias_fornecedor"].forEach((k) => { X["06"][k] = null; });
    X["06"].portal_fornecedor = { publicacoes: null, contas_ligadas: null, contratos: null, eventos_contrato: null };
    X["07"].por_tipo_contrato = null; X["07"].por_cargo = null;
    const err = vi.spyOn(console, "error");
    const { raiz, antes, depois } = await comercialDepoisOperacao(X);
    expect(antes).not.toBe(depois);
    operacaoAberta(raiz);
    expect(txt(raiz.querySelector("#view .op-s"))).toMatch(/Por tratar\s*0/);
    expect(txt(raiz.querySelector("#gaT")!.closest("section"))).toMatch(/Obras em garantia \(auto assinado\)\s*0/);
    expect(raiz.querySelector('#tabs a[href="#/operacao"] .c')!.textContent).toBe("0");
    expect(err).not.toHaveBeenCalled();
  });

  it("montarD: null passa a forma vazia; com dados fica igual", () => {
    const X = extra(); X["08"].autos_rececao = null; X["08"].garantia_contratada = null; X["09"].notificacoes = null;
    const D: J = montarD(base() as BaseCG, X, null);
    expect(D.extra.pos.autos_rececao).toEqual([]);
    expect(D.extra.pos.garantia_contratada).toEqual({});
    expect(D.extra.notif.notificacoes).toEqual({ total: 0, por_ler: 0, por_tratar: 0, de: null, ate: null });
    const C: J = montarD(base() as BaseCG, extra(), null), E = extra();
    expect(C.extra.pos.autos_rececao).toEqual(E["08"].autos_rececao);
    expect(C.extra.pos.imprevistos).toEqual(E["08"].imprevistos);
    expect(C.extra.notif.notificacoes).toEqual(E["09"].notificacoes);
    expect(C.extra.cerebro.feitos_historico).toEqual(E["10"].feitos_historico);
    expect(C.extra.compras.portal_fornecedor).toEqual(E["06"].portal_fornecedor);
  });

  it("com startViewTransition (troca animada) a Operação também abre com 08.autos_rececao a null", async () => {
    DOC.startViewTransition = (fn: () => void) => { fn(); return { finished: Promise.resolve(), updateCallbackDone: Promise.resolve() }; };
    const X = extra(); X["08"].autos_rececao = null;
    const { raiz, antes, depois } = await comercialDepoisOperacao(X);
    expect(antes).not.toBe(depois);
    operacaoAberta(raiz);
  });
});

describe("um separador que rebenta", () => {
  it("o #view mostra o aviso e não o conteúdo do separador anterior; o erro vai para a consola", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { raiz, antes, depois } = await comercialDepoisOperacao(extra(), (D) => {
      Object.defineProperty(D.extra.pos, "autos_rececao", { get() { throw new Error("falha de teste <b>"); } });
    });
    expect(raiz.querySelector("#tabs [aria-current]")!.getAttribute("href")).toBe("#/operacao");
    expect(depois).not.toBe(antes);
    const al = raiz.querySelector('#view [role="alert"]');
    expect(al).not.toBeNull();
    expect(txt(al)).toContain("Não foi possível mostrar este separador.");
    expect(txt(al)).toContain("falha de teste <b>");
    expect(al!.querySelector("b b")).toBeNull();
    expect(raiz.querySelector("#view #opT")).toBeNull();
    expect(err).toHaveBeenCalledWith("controlo-gestao: falha ao desenhar o separador", "operacao", expect.any(Error));
    // voltar a outro separador continua a funcionar
    location.hash = "#/comercial"; await espera(60);
    expect(raiz.querySelector('#view [role="alert"]')).toBeNull();
    expect(txt(raiz.querySelector("#view"))).toBe(antes);
  });
});
