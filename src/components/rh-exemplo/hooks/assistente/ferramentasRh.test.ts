import { describe, expect, it, vi } from "vitest";
import type { LeiturasRh, Lido } from "@/lib/hr/assistenteRh/leituras";
import type { ContratoATerminar } from "@/lib/hr/fimContrato";
import { criarFerramentasRh, flagsDasPermissoes, mesAnterior, somarDias, type LeitoresSobPedido } from "./ferramentasRh";

const HOJE = "2026-12-15";
const ok = <T,>(dados: T): Promise<Lido<T>> => Promise.resolve({ ok: true, dados });

const PESSOAS = [
  { id: "p1", nome: "Ana Silva", cargo_id: "c1", local_id: "L1", data_saida: null, estado_registo: "activo" },
  { id: "p2", nome: "Bruno Faria", cargo_id: null, local_id: "L1", data_saida: null, estado_registo: "activo" },
  { id: "p3", nome: "Carla Mota", cargo_id: "c1", local_id: "L1", data_saida: null, estado_registo: "activo" },
  { id: "p4", nome: "Duarte Reis", cargo_id: null, local_id: "L2", data_saida: "2026-01-10", estado_registo: "activo" },
];
const TIPOS = [
  { id: "tF", nome: "Férias", categoria: "ferias" as const },
  { id: "tD", nome: "Baixa médica", categoria: "doenca" as const },
];

function leituras(extra: Partial<LeiturasRh> = {}): LeiturasRh {
  return {
    pessoas: vi.fn(() => ok(PESSOAS)),
    locais: vi.fn(() => ok([{ id: "L1", nome: "Sede" }])),
    tiposAusencia: vi.fn(() => ok(TIPOS)),
    diasDeAusencia: vi.fn(() =>
      ok([
        { pessoa_id: "p1", tipo_id: "tF", data: "2026-12-21", fraccao_dia: 1, estado: "aprovado" as const, e_fim_semana: false, e_feriado: false },
        { pessoa_id: "p1", tipo_id: "tF", data: "2026-12-22", fraccao_dia: 1, estado: "aprovado" as const, e_fim_semana: false, e_feriado: false },
        { pessoa_id: "p3", tipo_id: "tD", data: "2026-12-22", fraccao_dia: 1, estado: "aprovado" as const, e_fim_semana: false, e_feriado: false },
        { pessoa_id: "p2", tipo_id: "tF", data: "2026-12-22", fraccao_dia: 1, estado: "pendente" as const, e_fim_semana: false, e_feriado: false },
      ]),
    ),
    pedidosPendentes: vi.fn(() =>
      ok([{ id: "r1", pessoa_id: "p2", tipo_id: "tF", data_inicio: "2026-12-22", data_fim: "2026-12-22", dias_solicitados: 1, estado: "pendente_rh" as const, created_at: "2026-12-01T10:00:00Z", substitui_pedido_id: null }]),
    ),
    contratosATerminar: vi.fn(() =>
      ok([
        { vinculo_id: "v1", pessoa_id: "p1", pessoa_nome: "Ana Silva", responsavel_nome: null, tipo_contrato: "termo_certo", data_inicio: "2026-01-01", data_fim: "2026-12-31", dias_restantes: 16, renovacoes_realizadas: 1, max_renovacoes: 3, ativo: true, renovacao_automatica: true, dias_aviso: 15, ao_atingir_limite: "decisao_manual_rh", fonte: "organizacao", o_que_acontece: "renova_automaticamente", fim_decisao: null, resposta: null, resposta_em: null },
        { vinculo_id: "v3", pessoa_id: "p3", pessoa_nome: "Carla Mota", responsavel_nome: null, tipo_contrato: "termo_certo", data_inicio: "2026-01-01", data_fim: "2027-02-01", dias_restantes: 48, renovacoes_realizadas: 3, max_renovacoes: 3, ativo: true, renovacao_automatica: false, dias_aviso: 15, ao_atingir_limite: "decisao_manual_rh", fonte: "organizacao", o_que_acontece: "decisao_rh", fim_decisao: null, resposta: null, resposta_em: null },
      ] as unknown as ContratoATerminar[]),
    ),
    vinculosComPeriodoExperimental: vi.fn(() =>
      ok([
        { pessoa_id: "p2", tipo_contrato: "sem_termo", estado: "activo", data_inicio: "2026-10-01", data_fim: null, periodo_experimental_ate: "2026-12-30" },
        { pessoa_id: "p3", tipo_contrato: "sem_termo", estado: "terminado", data_inicio: "2026-10-01", data_fim: null, periodo_experimental_ate: "2026-12-20" },
        { pessoa_id: "p1", tipo_contrato: "sem_termo", estado: "activo", data_inicio: "2026-01-01", data_fim: null, periodo_experimental_ate: "2026-06-30" },
      ]),
    ),
    admissoes: vi.fn(() =>
      ok({
        itens: [{ conviteId: "c1", pessoaId: "p9", nome: "Eva Nova", cargo: null, estado: "submetida" as const, estadoPortal: "ativo" as const, validUntil: null, submetidoEm: "2026-12-10T09:00:00Z", devolvidaEm: null, atualizadoEm: null }],
        contadores: { submetida: 1 },
        temMais: false,
      }),
    ),
    pendenciasAdmissao: vi.fn(() => ok([{ codigo: "niss", origem: "pessoa" as const, posicao: "ficha" as const }])),
    horasEFaltas: vi.fn((_o: string, de: string) =>
      ok(de === HOJE ? { minutos: 480, pessoasComHoras: ["p1"], faltas: 0, pessoasComFaltas: [] } : de.startsWith("2026-12") ? { minutos: 6000, pessoasComHoras: ["p1"], faltas: 7, pessoasComFaltas: ["p2"] } : { minutos: 5000, pessoasComHoras: ["p1"], faltas: 4, pessoasComFaltas: ["p2"] }),
    ),
    desvios: vi.fn(() => ok([{ pessoa_id: "p3", data: HOJE, tipo: "planeado_sem_realizado" as const }])),
    saldos: vi.fn(() =>
      ok([
        { pessoa_id: "p1", tipo_id: "tF", periodo_inicio: "2026-01-01", adquiridos: 22, utilizados: 10, pendentes: 2, disponiveis: 10 },
        { pessoa_id: "p2", tipo_id: "tF", periodo_inicio: "2026-01-01", adquiridos: 0, utilizados: 0, pendentes: 0, disponiveis: 0 },
        { pessoa_id: "p1", tipo_id: "tF", periodo_inicio: "2025-01-01", adquiridos: 22, utilizados: 22, pendentes: 0, disponiveis: 0 },
      ]),
    ),
    ...extra,
  };
}

const sobPedido = (): LeitoresSobPedido & { custo: ReturnType<typeof vi.fn> } => ({
  fila: vi.fn(async () => ({ horas_extra_por_decidir: 5 })),
  custo: vi.fn(async () => ({ custo_total: 100 })),
  fecho: vi.fn(async () => ({ estado: "aberto" })),
});

const tudo = () => true;
const criar = (pode: (p: string) => boolean = tudo, l = leituras(), s = sobPedido()) => criarFerramentasRh({ org: "org-1", hoje: HOJE, pode, leituras: l, sobPedido: s });
const correr = async (nome: string, args: Record<string, unknown> = {}, pode?: (p: string) => boolean, l?: LeiturasRh, s?: LeitoresSobPedido) => {
  const f = criar(pode, l, s as never).find((x) => x.name === nome);
  if (!f) throw new Error(`sem ${nome}`);
  return (await f.executar(args, {})) as Record<string, any>;
};

describe("ferramentas do Assistente do RH", () => {
  it("com todas as permissões declara as 13 ferramentas, com JSON schema", () => {
    const f = criar();
    expect(f.map((x) => x.name)).toEqual([
      "resumo_do_dia", "fora_no_periodo", "pedidos_por_decidir", "fila_assiduidade", "presencas_hoje", "contratos_a_terminar",
      "periodos_experimentais", "admissoes", "fichas_sem_cargo", "estado_do_fecho", "variacao_horas_faltas", "saldos_ferias", "custo",
    ]);
    for (const x of f) expect(x.parameters).toMatchObject({ type: "object" });
  });

  it("sem permissões só fica o resumo (vazio); cada ferramenta pede a permissão da fonte", () => {
    expect(criar(() => false).map((x) => x.name)).toEqual(["resumo_do_dia"]);
    const so = (perm: string) => criar((p) => p === perm).map((x) => x.name).filter((n) => n !== "resumo_do_dia");
    expect(so("hr.pessoas.retribuicao.view")).toEqual(["custo"]);
    expect(so("hr.pessoas.vinculos.view")).toEqual(["contratos_a_terminar", "periodos_experimentais"]);
    expect(so("hr.ausencias.aprovar.chefia")).toEqual(["fora_no_periodo", "pedidos_por_decidir"]);
    expect(so("hr.ausencias.view")).toEqual(["fora_no_periodo", "pedidos_por_decidir", "saldos_ferias"]);
    expect(so("hr.assiduidade.view")).toEqual(["fila_assiduidade", "presencas_hoje", "variacao_horas_faltas"]);
    expect(so("hr.processamento.periodo.view")).toEqual(["estado_do_fecho"]);
    expect(so("hr.onboarding.approve")).toEqual(["admissoes"]);
    expect(so("hr.pessoas.view")).toEqual(["fichas_sem_cargo"]);
  });

  it("custo sem permissão: não é declarado e, chamado, devolve sem_permissao (nunca 0) sem correr o motor", async () => {
    expect(criar((p) => p !== "hr.pessoas.retribuicao.view").some((x) => x.name === "custo")).toBe(false);
    // Permissão retirada entre a declaração e a execução.
    let pode = true;
    const s = sobPedido();
    const f = criarFerramentasRh({ org: "o", hoje: HOJE, pode: () => pode, leituras: leituras(), sobPedido: s }).find((x) => x.name === "custo")!;
    pode = false;
    const r = (await f.executar({ mes: "2026-12" }, {})) as Record<string, unknown>;
    expect(r.sem_permissao).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/\b0\b/);
    expect(s.custo).not.toHaveBeenCalled();
  });

  it("custo com permissão passa mês, local e pessoa ao motor dos Custos", async () => {
    const s = sobPedido();
    await correr("custo", { mes: "2026-11", local: "Lisboa" }, tudo, leituras(), s);
    expect(s.custo).toHaveBeenCalledWith({ mes: "2026-11", local: "Lisboa" }, undefined);
  });

  it("fora_no_periodo: por pessoa, sem a categoria de saúde (só nas contagens)", async () => {
    const r = await correr("fora_no_periodo", { de: "2026-12-21", ate: "2026-12-27" });
    expect(r.pessoas_fora).toBe(3);
    // D2: a doença não tem contagem própria (deixava deduzir quem está de baixa): vai para «outras».
    expect(r.por_categoria).toEqual({ ferias: 2, outras: 1 });
    expect(r.por_categoria).not.toHaveProperty("doenca");
    expect(r.pessoas).toEqual([
      { pessoa: "Ana Silva", tipo: "ferias", de: "2026-12-21", ate: "2026-12-22", dias_uteis: 2, estado: "aprovado" },
      { pessoa: "Bruno Faria", tipo: "ferias", de: "2026-12-22", ate: "2026-12-22", dias_uteis: 1, estado: "por_decidir" },
      { pessoa: "Carla Mota", tipo: "ausencia", de: "2026-12-22", ate: "2026-12-22", dias_uteis: 1, estado: "aprovado" },
    ]);
    expect(JSON.stringify(r)).not.toMatch(/Baixa|doenca/);
  });

  it("resumo: o bloco fora_hoje também não separa a doença", async () => {
    const l = leituras({
      diasDeAusencia: vi.fn(() =>
        ok([{ pessoa_id: "p3", tipo_id: "tD", data: HOJE, fraccao_dia: 1, estado: "aprovado" as const, e_fim_semana: false, e_feriado: false }]),
      ),
    });
    const r = await correr("resumo_do_dia", {}, tudo, l);
    expect(r.fora_hoje.por_categoria).toEqual({ ferias: 0, outras: 1 });
    expect(r.fora_hoje.pessoas[0].tipo).toBe("ausencia");
    expect(JSON.stringify(r)).not.toMatch(/doenca|Baixa/);
  });

  it("S2: leitura que chega ao tecto dá erro com cortada:true, nunca uma lista parcial", async () => {
    const r = await correr("fora_no_periodo", {}, tudo, leituras({ diasDeAusencia: () => Promise.resolve({ ok: false, motivo: "tecto" }) }));
    expect(r).toMatchObject({ cortada: true });
    expect(r.erro).toMatch(/não li tudo/);
    expect(r.pessoas).toBeUndefined();
  });

  it("S3: fichas por ler → as listas dizem que vão sem nome (aviso_nomes)", async () => {
    const l = leituras({ pessoas: () => Promise.resolve({ ok: false, motivo: "erro" }) });
    const r = await correr("fora_no_periodo", { de: "2026-12-21", ate: "2026-12-27" }, tudo, l);
    expect(r.aviso_nomes).toMatch(/sem nome/);
    const pres = await correr("presencas_hoje", {}, tudo, l);
    expect(pres.sem_registo_hoje).toBeNull();
    expect(pres.nota_fichas).toMatch(/fichas/);
  });

  it("S4: «sem registo» só com hr.assiduidade.view (equipa.view não chega)", async () => {
    const r = await correr("presencas_hoje", {}, (p) => p === "hr.assiduidade.equipa.view");
    expect(r.sem_registo_hoje).toBeNull();
    expect(r.nota_sem_registo).toMatch(/equipa/);
    const com = await correr("presencas_hoje", {}, (p) => p === "hr.assiduidade.view");
    expect(com.sem_registo_hoje).toBe(1);
  });

  it("S5: o resumo lê cada janela uma só vez", async () => {
    const l = leituras();
    await correr("resumo_do_dia", {}, tudo, l);
    const diasDeHoje = (l.diasDeAusencia as ReturnType<typeof vi.fn>).mock.calls.filter((c) => c[1] === HOJE && c[2] === HOJE);
    expect(diasDeHoje).toHaveLength(1);
    expect(l.pessoas).toHaveBeenCalledTimes(1);
    expect(l.tiposAusencia).toHaveBeenCalledTimes(1);
  });

  it("fora_no_periodo: leitura recusada ou falhada dá { erro } honesto, nunca lista vazia", async () => {
    const recusada = await correr("fora_no_periodo", {}, tudo, leituras({ diasDeAusencia: () => Promise.resolve({ ok: false, motivo: "recusado" }) }));
    expect(recusada.erro).toMatch(/Sem permissão/);
    expect(recusada.pessoas).toBeUndefined();
    const falhada = await correr("fora_no_periodo", {}, tudo, leituras({ diasDeAusencia: () => Promise.resolve({ ok: false, motivo: "erro" }) }));
    expect(falhada.erro).toMatch(/Não consegui ler/);
  });

  it("pedidos_por_decidir: passo, sobreposição no mesmo centro e ligação às aprovações", async () => {
    const r = await correr("pedidos_por_decidir");
    expect(r).toMatchObject({ total: 1, na_chefia: 0, no_rh: 1, com_sobreposicao: 1 });
    expect(r.pedidos[0]).toMatchObject({ pessoa: "Bruno Faria", espera: "rh", sobreposicao_mesmo_centro: { dias: 1, max_pessoas_fora: 3 } });
    expect(r.links[0].href).toContain("tab=aprovacoes");
  });

  it("fila_assiduidade usa o leitor sob pedido (o hook da fila)", async () => {
    const s = sobPedido();
    const r = await correr("fila_assiduidade", {}, tudo, leituras(), s);
    expect(r).toEqual({ horas_extra_por_decidir: 5 });
    expect(s.fila).toHaveBeenCalled();
  });

  it("presencas_hoje: com horas, turnos sem horas e sem registo", async () => {
    const r = await correr("presencas_hoje");
    expect(r).toMatchObject({ data: HOJE, com_picagem_ou_horas: 1, turnos_sem_horas: { total: 1, pessoas: ["Carla Mota"] }, fichas_ativas: 3 });
  });

  it("contratos_a_terminar: separa até 30 e 31–60 dias, diz quem o RH decide e liga à ficha › Contratos", async () => {
    const r = await correr("contratos_a_terminar", { dias: 60 });
    expect(r).toMatchObject({ total: 2, ate_30_dias: 1, de_31_a_60_dias: 1, decide_o_rh: 1 });
    expect(r.contratos[1]).toMatchObject({ pessoa: "Carla Mota", o_que_acontece: "decisao_rh", renovacoes: "3 de 3", link: "/rh-exemplo/pessoas/p3?aba=contratos" });
  });

  it("periodos_experimentais: só contratos em vigor que acabam no horizonte", async () => {
    const r = await correr("periodos_experimentais", { dias: 30 });
    expect(r.total).toBe(1);
    expect(r.periodos[0]).toMatchObject({ pessoa: "Bruno Faria", termina_em: "2026-12-30", dias_restantes: 15 });
  });

  it("admissoes: contadores, pessoas e campos em falta (só códigos)", async () => {
    const r = await correr("admissoes");
    expect(r.por_aprovar).toBe(1);
    expect(r.admissoes[0]).toMatchObject({ pessoa: "Eva Nova", estado: "submetida", pendencias: { em_falta: 1, na_ficha: 1, campos: ["niss"] } });
  });

  it("fichas_sem_cargo: a conta de Pessoas › Cargos", async () => {
    const r = await correr("fichas_sem_cargo");
    expect(r.total).toBe(2);
    expect(r.fichas.map((f: { pessoa: string }) => f.pessoa)).toEqual(["Bruno Faria", "Duarte Reis"]);
  });

  it("variacao_horas_faltas: mês a meio compara com os mesmos dias do mês anterior", async () => {
    const l = leituras();
    const r = await correr("variacao_horas_faltas", {}, tudo, l);
    expect(r.janela).toEqual({ de: "2026-12-01", ate: "2026-12-15" });
    expect(r.janela_anterior).toEqual({ de: "2026-11-01", ate: "2026-11-15" });
    expect(r).toMatchObject({ horas_realizadas: 100, horas_realizadas_anterior: 83.3, variacao_horas_pct: 20, faltas: 7, faltas_anterior: 4, diferenca_faltas: 3 });
  });

  it("saldos_ferias: período em curso, quem tem dias por marcar e por pessoa", async () => {
    const l = leituras();
    const r = await correr("saldos_ferias", {}, tudo, l);
    // D4: só os tipos de férias e os períodos desde 1/jan do ano anterior.
    expect(l.saldos).toHaveBeenCalledWith("org-1", { desde: "2025-01-01", tipos: ["tF"] });
    expect(r).toMatchObject({ pessoas_com_saldo: 2, com_dias_por_marcar: 1 });
    expect(r.pessoas[0]).toMatchObject({ pessoa: "Ana Silva", disponiveis: 10, pendentes: 2 });
    const uma = await correr("saldos_ferias", { pessoa: "ana" });
    expect(uma.pessoas[0]).toMatchObject({ pessoa: "Ana Silva", adquiridos: 22 });
  });

  it("D3: os 4 valores a zero numa pessoa ficam saldo_por_confirmar (nunca «0 dias»)", async () => {
    const r = await correr("saldos_ferias");
    expect(r.saldo_por_confirmar).toEqual({ total: 1, pessoas: ["Bruno Faria"] });
    expect(r.regra).toMatch(/NÃO digas «0 dias»/);
    const bruno = await correr("saldos_ferias", { pessoa: "bruno" });
    expect(bruno.pessoas[0]).toMatchObject({ pessoa: "Bruno Faria", saldo_por_confirmar: true });
    expect(bruno.pessoas[0]).not.toHaveProperty("disponiveis");
    const f = criar().find((x) => x.name === "saldos_ferias")!;
    expect(f.description).toMatch(/saldo_por_confirmar/);
  });

  it("estado_do_fecho: o mês atual por omissão, pelo leitor sob pedido", async () => {
    const s = sobPedido();
    await correr("estado_do_fecho", {}, tudo, leituras(), s);
    expect(s.fecho).toHaveBeenCalledWith({ ano: 2026, mes: 12 }, undefined);
  });

  it("resumo_do_dia: só os blocos com permissão e nunca os custos", async () => {
    const r = await correr("resumo_do_dia", {}, (p) => p === "hr.ausencias.view");
    expect(Object.keys(r)).toEqual(expect.arrayContaining(["hoje", "fora_hoje", "ausencias_por_decidir"]));
    expect(r.fila_assiduidade).toBeUndefined();
    expect(r.contratos_a_terminar_60_dias).toBeUndefined();
    expect(r.custos).toMatch(/sem permissão/);
    expect(r.sem_permissao_para).toEqual(expect.arrayContaining(["assiduidade", "contratos", "admissões", "fichas sem cargo", "presenças", "fecho do mês (processamento)"]));
  });

  it("nenhum resultado leva NIF, IBAN, NISS ou dados de saúde", async () => {
    const r = await correr("resumo_do_dia");
    const s = JSON.stringify(r);
    expect(s).not.toMatch(/nif|iban|Baixa médica/i);
  });

  it("flags da Edge saem das permissões reais", () => {
    expect(flagsDasPermissoes((p) => p === "hr.pessoas.retribuicao.view")).toEqual({
      pode_custos: true, pode_ausencias: false, pode_assiduidade: false, pode_contratos: false, pode_processamento: false, pode_admissoes: false, pode_denuncias: false,
    });
  });

  it("datas", () => {
    expect(somarDias("2026-12-30", 3)).toBe("2027-01-02");
    expect(mesAnterior("2026-01")).toBe("2025-12");
  });
});
