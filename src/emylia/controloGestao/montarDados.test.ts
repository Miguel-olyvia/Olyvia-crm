import { describe, expect, it } from "vitest";
import { aplicarSaude, montarD, montarEqObras, montarPrazos, montarQual, montarSnapshot, type BaseCG, type EquipObrasCG, type LinhagemCG } from "./montarDados";
import { MARKUP } from "./maquete/maquete.js";
import fonteMaquete from "./maquete/maquete.js?raw";
import linhagem from "./linhagem.app.json";

const base = (): BaseCG => ({
  versao: 1,
  gerado_em: "2026-11-30T15:05:00Z",
  org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [{ nome: "Renda", categoria: "x", mensal: 1000, ativo: true }, { nome: "Velha", categoria: "x", mensal: 500, ativo: false }],
    oficios: [], cargos: [], pessoas: [], equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [
    { id: "n1", numero: 1, titulo: "Cozinha", cliente: "Ana", cliente_colaborador: false, orcamentos: [
      { id: "q1", versao: 1, estado: "substituido", adenda: false, calc: null },
      { id: "q2", versao: 2, estado: "enviado", adenda: false, calc: null },
    ] },
    { id: "n2", numero: 2, titulo: "WC", cliente: "Bruno", cliente_colaborador: true, orcamentos: [
      { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000, calc: { preco_linhas: 1000, custo_linhas: 600 } },
    ] },
  ],
  sC: [], gantt: [],
  q3: { neg: [{ numero: 2, assigned_to: "u1" }], users: [], comerciais_org: [{ pessoa: "p1", nome: "Carla", cargo: "Comercial", anew_user: "u1" }] },
});

describe("montarDados (porte de _montar.cjs, comerciais/build.py e build.cjs)", () => {
  it("orçamento principal: o aceite; senão a versão mais alta não substituída", () => {
    const s = montarSnapshot(base());
    expect(s.negocios.map((n: { orcamento_principal_id: string }) => n.orcamento_principal_id)).toEqual(["q2", "q3"]);
  });

  it("estrutura: só as linhas ativas; taxa = total ÷ horas/mês com 4 casas", () => {
    const s = montarSnapshot(base());
    expect(s.estrutura.total_mensal_ativo).toBe(1000);
    expect(s.estrutura.taxa_estrutura_eur_h).toBe(Math.round((1000 / 133.33) * 1e4) / 1e4);
  });

  it("estrutura dos módulos (02/12): cada linha leva a origem para o separador Estrutura", () => {
    const b = base();
    b.sA.estrutura = [
      { id: "ativos:instalacoes", nome: "Armazéns e instalações", categoria: "Renda", mensal: 800, ativo: true, origem: "ativos" },
      { id: "frota:viaturas", nome: "Viaturas", categoria: "Viaturas", mensal: 400, ativo: true, origem: "frota" },
    ];
    const D = montarD(b, {}, null);
    expect(D.est.linhas.map((l: { origem: string }) => l.origem)).toEqual(["ativos", "frota"]);
    expect(D.est.total).toBe(1200);
  });

  it("sem custos fixos registados: total 0, taxa 0 e nenhuma linha (nada de valores de exemplo)", () => {
    const b = base();
    b.sA.estrutura = null; // a base devolve null quando a função não tem linhas
    const D = montarD(b, {}, null);
    expect(D.est).toEqual({ linhas: [], total: 0, taxa: 0 });
  });

  it("cliente da equipa interna vem de cliente_colaborador (sem lista de nomes) e fica fora da carteira do comercial", () => {
    const D = montarD(base(), {}, null);
    expect(D.negocios.find((n: { numero: number }) => n.numero === 2).cliente_colaborador).toBe(true);
    expect(D.comerciais[0]).toMatchObject({ nome: "Carla", tem: true, n: 0, carteira: 0 });
  });

  it("meta: organização aberta e hora de Lisboa da leitura", () => {
    const D = montarD(base(), {}, null);
    expect(D.meta).toMatchObject({ gerado_em: "2026-11-30", hora: "15h05", org: "Empresa X" });
    expect(D.extra).toBeUndefined();
  });
});

describe("equipamentos nas obras (cg_ler_equipamentos_obras, 02/12)", () => {
  const eq = (): EquipObrasCG => ({
    versao: 1,
    gerado_em: "2026-12-02T10:00:00Z",
    obras: [{ id: "ob1", codigo: "OB-1", numero: 7, estado: "em_curso", inicio: "2026-11-27", tarefas: [{ i: 0, nome: "Demolição", fase: 1, dia: 0, dur: 2 }, { i: 3, nome: "Pintura", fase: 4, dia: 5, dur: null }] }],
    equip: [{ id: "e1", obras: [{ id: "ob1", t: [0, 3] }] }, { id: "e2", obras: [] }, { id: "e3", obras: null }],
  });

  it("com a leitura: D.eqob leva as obras (com as tarefas do plano) e, por equipamento, as obras e tarefas; sem obra = lista vazia", () => {
    const D = montarD(base(), {}, null, null, null, eq());
    expect(D.eqob.obras).toEqual([{ id: "ob1", codigo: "OB-1", numero: 7, estado: "em_curso", inicio: "2026-11-27",
      tarefas: [{ i: 0, nome: "Demolição", fase: 1, dia: 0, dur: 2, estado: null, horas: null, quem: null }, { i: 3, nome: "Pintura", fase: 4, dia: 5, dur: null, estado: null, horas: null, quem: null }] }]);
    // leitura da versão 1 (sem uso real): horas_reais/n_reais ficam null → o ecrã mostra «—» no uso real
    const R = { horas_reais: null, n_reais: null };
    expect(D.eqob.equip).toEqual([{ id: "e1", obras: [{ id: "ob1", t: [0, 3] }], ...R }, { id: "e2", obras: [], ...R }, { id: "e3", obras: [], ...R }]);
  });

  it("uso real (versão 2): estado/horas/quem por tarefa e horas_reais/n_reais por equipamento (numeric em texto → número)", () => {
    const v2: EquipObrasCG = {
      versao: 2,
      obras: [{ id: "ob1", codigo: "OB-1004", numero: 7, estado: "em_curso", inicio: "2026-11-27", tarefas: [
        { i: 0, nome: "Canalização", fase: 1, dia: 0, dur: 2, estado: "validada", horas: 5, quem: "Gustavo Silva" },
        { i: 1, nome: "Pontos elétricos", fase: 1, dia: 2, dur: 1, estado: "em curso", horas: 0, quem: null },
        { i: 2, nome: "Pintura", fase: 4, dia: 5, dur: 1 },
      ] }],
      equip: [{ id: "e1", obras: [{ id: "ob1", t: [0, 1] }], horas_reais: "5.0", n_reais: 1 }, { id: "e2", obras: [{ id: "ob1", t: [2] }], horas_reais: 0, n_reais: 0 }],
    };
    const D = montarD(base(), {}, null, null, null, v2);
    expect(D.eqob.obras[0].tarefas).toEqual([
      { i: 0, nome: "Canalização", fase: 1, dia: 0, dur: 2, estado: "validada", horas: 5, quem: "Gustavo Silva" },
      { i: 1, nome: "Pontos elétricos", fase: 1, dia: 2, dur: 1, estado: "em curso", horas: 0, quem: null },
      { i: 2, nome: "Pintura", fase: 4, dia: 5, dur: 1, estado: null, horas: null, quem: null },
    ]);
    expect(D.eqob.equip).toEqual([
      { id: "e1", obras: [{ id: "ob1", t: [0, 1] }], horas_reais: 5, n_reais: 1 },
      { id: "e2", obras: [{ id: "ob1", t: [2] }], horas_reais: 0, n_reais: 0 },
    ]);
    // o resto do painel monta igual com ou sem o uso real
    const { eqob: _a, ...comV2 } = D;
    const { eqob: _b, ...semNada } = montarD(base(), {}, null);
    expect(comV2).toEqual(semNada);
  });

  it("sem a leitura (null, por instalar ou falhou) ou com forma inesperada: D.eqob não existe e o resto monta igual", () => {
    const sem = montarD(base(), {}, null, null, null, null);
    expect(sem.eqob).toBeUndefined();
    expect(montarD(base(), {}, null).eqob).toBeUndefined();
    expect(montarEqObras({ obras: null, equip: [] } as unknown as EquipObrasCG)).toBeNull();
    const com = montarD(base(), {}, null, null, null, eq());
    const { eqob: _x, ...resto } = com;
    expect(resto).toEqual(sem);
  });

  it("a maquete mostra a coluna, as gavetas, «sem obra» e «—» sem a leitura", () => {
    expect(fonteMaquete).toContain("<th>Equipamentos</th>");
    expect(fonteMaquete).toContain("<th>Obras</th>");
    expect(fonteMaquete).toContain("Equipamentos no plano");
    expect(fonteMaquete).toContain("Obras onde está (plano)");
    expect(fonteMaquete).toContain("sem obra");
    expect(fonteMaquete).toMatch(/const X = eqob\(\); if \(!X\) return "—";/);
    // as datas usam a mesma conta do Gantt (dias úteis desde plano.inicio)
    expect(fonteMaquete).toContain("diasDaObra(deIso(o.inicio), fim + 1, ob && ob.pl ? ob.pl.trabalho : null)");
  });

  it("a maquete mostra o uso real: só tarefas feitas/validadas, custo = horas × €/h do painel, e os textos sem registo", () => {
    expect(fonteMaquete).toContain('const REAL_EQ = new Set(["feita", "validada"]);');
    expect(fonteMaquete).toContain("custo: h * (eq.eh || 0)");
    expect(fonteMaquete).toContain("nenhuma tarefa que a use foi dada como feita");
    expect(fonteMaquete).toContain("Máquinas com uso real");
    expect(fonteMaquete).toContain('<th class="r">Horas reais</th>');
    expect(fonteMaquete).toContain("h += secRealEquip(e);");
    // os textos antigos de «sem registo» das máquinas saíram
    expect(fonteMaquete).not.toContain("a app ainda não regista as horas de cada máquina em cada obra");
    expect(fonteMaquete).not.toContain("não há horas de equipamento por obra");
  });
});

describe("Pessoas · ocupação nas próximas 8 semanas (04/12)", () => {
  it("vem do plano da obra do Estúdio: técnico da tarefa, horas do plano, dias do Gantt com o atraso; feitas/validadas fora", () => {
    expect(fonteMaquete).toContain("function ocupacaoPlano()");
    expect(fonteMaquete).toContain("(t.tec && PESS_ID.get(t.tec)) || (t.tecN && PESS_N.get(t.tecN))");
    expect(fonteMaquete).toContain("diasDaObra(deIso(P.p.inicio), P.fimV + 1, P.p.trabalho)");
    expect(fonteMaquete).toContain("datas.slice(x.dia, x.dia + x.dur + Math.max(0, x.atraso))");
    expect(fonteMaquete).toContain('if (x.v === "feita" || x.v === "validada" || !(t.h > 0)) return;');
    // a leitura antiga (ops_obra_tarefa · inicio/fim_planeado) saiu
    expect(fonteMaquete).not.toContain("function workdays(");
    expect(fonteMaquete).not.toContain("ops_obra_tarefa.minutos_previstos ÷ nº de pessoas");
  });
});

describe("maquete gerada para a app", () => {
  it("não traz nomes de pessoas fixos nem o nome de uma organização", () => {
    expect(fonteMaquete).not.toMatch(/Rafael Gromicho|Rúben Macho|da Mudelar/);
    expect(MARKUP).toContain('id="drawer"');
  });

  it("Estrutura (02/12): coluna Origem, estado vazio claro e nada de valores de exemplo fixos", () => {
    expect(fonteMaquete).toContain("<th>Origem</th>");
    expect(fonteMaquete).toContain("Sem custos fixos registados");
    expect(fonteMaquete).toContain("registe rendas, bens e seguros em Ativos → Estrutura");
    expect(fonteMaquete).not.toContain("Os custos fixos mensais da empresa (Catálogo)");
    expect(fonteMaquete).not.toContain("a app ainda não regista os custos fixos reais");
    expect(fonteMaquete).not.toMatch(/3[.\s]?400|5,06/);
  });

  it("a linhagem da app aponta para as RPCs, não para o retrato de 27/11", () => {
    const txt = JSON.stringify(linhagem);
    expect(txt).not.toMatch(/snapshot|Mudelar/);
    expect(linhagem.nos.filter((n) => n.camada === "extracao").every((n) => /cg_ler_/.test(String((n as { tecnico?: string }).tecnico)))).toBe(true);
    expect(linhagem.nos.every((n) => n.valor_painel === null && n.valor_hoje === null)).toBe(true);
  });
});

describe("Saúde em direto (aplicarSaude)", () => {
  const lig = () => ({ ...linhagem, nos: linhagem.nos.map((n) => ({ ...n })) }) as unknown as LinhagemCG;
  const no = (L: LinhagemCG) => L.nos.find((n) => n.id === "t.client_contracts.signature_method")!;

  it("contratos com a prova do SMS mas sem a forma gravada: aviso, não incoerência", () => {
    const L = aplicarSaude(lig(), { "t.client_contracts.signature_method": { n: 0, total: 39, exemplos: [], aviso: 39, exemplos_aviso: ["CC-2026-0040"] } });
    expect(no(L).estado).toBe("suspeito");
    expect(no(L).nota).toMatch(/39 de 39 contratos assinados sem a forma de assinatura gravada.*CC-2026-0040/);
  });

  it("sem forma nem prova: continua incoerência", () => {
    const L = aplicarSaude(lig(), { "t.client_contracts.signature_method": { n: 1, total: 12, exemplos: ["CC-1"], aviso: 11, exemplos_aviso: [] } });
    expect(no(L).estado).toBe("incoerencia_bd");
    expect(no(L).nota).toMatch(/1 de 12 .*e mais 11 sem a forma gravada/);
  });

  it("tudo gravado: OK", () => {
    const L = aplicarSaude(lig(), { "t.client_contracts.signature_method": { n: 0, total: 39, exemplos: [], aviso: 0, exemplos_aviso: [] } });
    expect(no(L).estado).toBe("ok");
  });
});

// 11/12 · cartão «Qualidade dos dados»: a saúde em bruto e as contagens de cg_ler_qualidade ficam em D, sem mudar o resto
describe("qualidade dos dados (D.saude e D.qual, 11/12)", () => {
  const SAUDE = { "t.stocks": { n: 2, total: 9, exemplos: ["SKU-1"] }, "i.com.custo": { n: 1, total: 3, exemplos: [], processamento_salarial: false } };
  const QUAL = { pessoas_sem_retribuicao: { n: 5, tecnicas: 2, escritorio: 3, total: 12 }, meses_processados: 0, gerado_em: "2026-12-11T10:00:00Z" };

  it("com as leituras: D.saude é o objeto em bruto e D.qual só leva contagens", () => {
    const D = montarD(base(), {}, null, SAUDE, null, null, QUAL);
    expect(D.saude).toEqual(SAUDE);
    expect(D.qual).toEqual({ sem_ret: { n: 5, tecnicas: 2, escritorio: 3, total: 12 }, meses: 0, gerado_em: "2026-12-11T10:00:00Z" });
  });

  it("sem as leituras: D.saude e D.qual não existem e o resto monta igual (nada do que já se montava muda)", () => {
    const sem = montarD(base(), {}, null);
    expect(sem.saude).toBeUndefined();
    expect(sem.qual).toBeUndefined();
    const { saude: _s, qual: _q, ...resto } = montarD(base(), {}, null, SAUDE, null, null, QUAL);
    expect(resto).toEqual(sem);
  });

  it("forma inesperada: números em texto viram número, o resto fica null; nada que não seja objeto → null", () => {
    expect(montarQual({ pessoas_sem_retribuicao: { n: "4" as unknown as number, tecnicas: null, escritorio: undefined, total: "x" as unknown as number }, meses_processados: "2" as unknown as number }))
      .toEqual({ sem_ret: { n: 4, tecnicas: null, escritorio: null, total: null }, meses: 2, gerado_em: null });
    expect(montarQual({})).toEqual({ sem_ret: null, meses: null, gerado_em: null });
    expect(montarQual(null)).toBeNull();
    expect(montarQual("x" as never)).toBeNull();
  });
});

// 11/12 · cartão «Prazos das obras»: o prometido ao cliente (cg_ler_prazos) fica em D.prazos, sem mudar o resto
describe("prazos das obras (D.prazos, 11/12)", () => {
  const PRAZOS = [{ negocio_id: "n1", proposta: "P-1", prazo_execucao_dias: 20, inicio_previsto: "2027-01-11", aceite_em: "2026-11-03T10:00:00Z" }];
  it("com a leitura: D.prazos por negócio; sem ela: não existe e o resto monta igual", () => {
    const com = montarD(base(), {}, null, null, null, null, null, PRAZOS);
    expect(com.prazos).toEqual({ n1: { proposta: "P-1", prazo: 20, inicio: "2027-01-11", aceite: "2026-11-03T10:00:00Z" } });
    const sem = montarD(base(), {}, null);
    expect(sem.prazos).toBeUndefined();
    const { prazos: _p, ...resto } = com;
    expect(resto).toEqual(sem);
    expect(montarPrazos(null)).toBeNull();
  });
});
