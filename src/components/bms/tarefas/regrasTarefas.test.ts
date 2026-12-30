import { describe, expect, it } from "vitest";
import type { Tarefa, TecnicoBeta } from "@/lib/bms/tiposOperacao";
import {
  agruparPorDia, avaliarTecnico, cargaDoDia, conflitosDoTecnico, diaLisboa, diasDoPeriodo, duracaoTexto, filtrarTarefas, horaLisboa, inicioDiaLisboa,
  intervaloTarefa, listaAtribuir, mostrarSubcontratados, naZona, numerosTarefas, segundaDaSemana, sobrepoe, somarDias, temEspecialidade, textoIntervalo,
  tituloDia, type ContextoAtribuir,
} from "./regrasTarefas";

const tarefa = (p: Partial<Tarefa> & { id: string; inicio_previsto: string }): Tarefa => ({
  organization_id: "mae",
  cliente_id: "c1",
  edificio_id: "e1",
  ativo_id: null,
  origem: "rotina",
  rotina_id: null,
  pedido_id: null,
  servico: "manutencao",
  titulo: `Tarefa ${p.id}`,
  descricao: null,
  especialidade: null,
  empresa_responsavel_id: null,
  duracao_min: 60,
  estado: "atribuida",
  tecnico_pessoa_id: null,
  tecnico_nome: null,
  atribuida_em: null,
  checkin_em: null,
  checkin_distancia_m: null,
  checkout_em: null,
  notas_fecho: null,
  fotos_fecho: [],
  motivo_cancelamento: null,
  created_at: "2026-12-01T00:00:00Z",
  ...p,
});

const tecnico = (p: Partial<TecnicoBeta> & { pessoa_id: string }): TecnicoBeta => ({
  nome: `Técnico ${p.pessoa_id}`,
  empresa_id: "bm24",
  empresa_nome: "BM24",
  cargo: "Técnico",
  oficios: [],
  zona: null,
  telefone: null,
  subcontratado: false,
  custo_hora: 15,
  sou_eu: false,
  ...p,
});

describe("datas no fuso de Lisboa", () => {
  it("dá o dia e a hora de Lisboa no inverno (UTC+0) e no verão (UTC+1)", () => {
    expect(diaLisboa("2026-12-18T23:30:00Z")).toBe("2026-12-18");
    expect(horaLisboa("2026-12-18T23:30:00Z")).toBe("23:30");
    // No verão, 23:30 UTC já é 00:30 do dia seguinte em Lisboa.
    expect(diaLisboa("2026-07-18T23:30:00Z")).toBe("2026-07-19");
    expect(horaLisboa("2026-07-18T23:30:00Z")).toBe("00:30");
  });

  it("a meia-noite de Lisboa é 00:00 UTC no inverno e 23:00 UTC da véspera no verão", () => {
    expect(inicioDiaLisboa("2026-12-18").toISOString()).toBe("2026-12-18T00:00:00.000Z");
    expect(inicioDiaLisboa("2026-07-19").toISOString()).toBe("2026-07-18T23:00:00.000Z");
    // Dias da mudança de hora (29 de março e 25 de outubro de 2026).
    expect(inicioDiaLisboa("2026-03-29").toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect(inicioDiaLisboa("2026-03-30").toISOString()).toBe("2026-03-29T23:00:00.000Z");
    expect(inicioDiaLisboa("2026-10-25").toISOString()).toBe("2026-10-24T23:00:00.000Z");
    expect(inicioDiaLisboa("2026-10-26").toISOString()).toBe("2026-10-26T00:00:00.000Z");
  });

  it("soma dias e acha a segunda-feira, também na passagem do ano", () => {
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDias("2027-03-01", -1)).toBe("2027-02-28");
    expect(segundaDaSemana("2026-12-18")).toBe("2026-12-14"); // sexta
    expect(segundaDaSemana("2026-12-20")).toBe("2026-12-14"); // domingo
    expect(segundaDaSemana("2026-12-14")).toBe("2026-12-14"); // segunda
    expect(segundaDaSemana("2027-01-01")).toBe("2026-12-28");
  });

  it("escreve os dias por extenso em português", () => {
    expect(tituloDia("2026-12-18", "2026-12-18")).toBe("Hoje, 18 de dezembro");
    expect(tituloDia("2026-12-19", "2026-12-18")).toBe("Amanhã, 19 de dezembro");
    expect(tituloDia("2026-12-17", "2026-12-18")).toBe("Ontem, 17 de dezembro");
    expect(tituloDia("2026-12-21", "2026-12-18")).toBe("Segunda-feira, 21 de dezembro");
  });

  it("escreve as durações", () => {
    expect(duracaoTexto(45)).toBe("45 min");
    expect(duracaoTexto(120)).toBe("2 h");
    expect(duracaoTexto(90)).toBe("1 h 30 min");
    expect(duracaoTexto(0)).toBe("0 min");
  });
});

describe("sobreposição de horas", () => {
  const a = tarefa({ id: "a", inicio_previsto: "2026-12-18T09:00:00Z", duracao_min: 60 });
  const b = tarefa({ id: "b", inicio_previsto: "2026-12-18T10:00:00Z", duracao_min: 30 });
  const c = tarefa({ id: "c", inicio_previsto: "2026-12-18T09:59:00Z", duracao_min: 30 });

  it("tarefas que se tocam não se sobrepõem", () => {
    expect(sobrepoe(intervaloTarefa(a), intervaloTarefa(b))).toBe(false);
    expect(sobrepoe(intervaloTarefa(b), intervaloTarefa(a))).toBe(false);
  });

  it("um minuto em comum já é sobreposição", () => {
    expect(sobrepoe(intervaloTarefa(a), intervaloTarefa(c))).toBe(true);
  });

  it("uma tarefa dentro de outra sobrepõe-se", () => {
    const dentro = tarefa({ id: "d", inicio_previsto: "2026-12-18T09:15:00Z", duracao_min: 10 });
    expect(sobrepoe(intervaloTarefa(a), intervaloTarefa(dentro))).toBe(true);
  });

  it("escreve o intervalo em Lisboa", () => {
    expect(textoIntervalo(tarefa({ id: "x", inicio_previsto: "2026-07-01T09:00:00Z", duracao_min: 90 }))).toBe("das 10:00 às 11:30");
  });

  it("os conflitos ignoram a própria tarefa, outros técnicos e as canceladas", () => {
    const alvo = tarefa({ id: "alvo", inicio_previsto: "2026-12-18T09:30:00Z", estado: "por_atribuir" });
    const lista = [
      tarefa({ id: "alvo", inicio_previsto: "2026-12-18T09:30:00Z", tecnico_pessoa_id: "p1" }),
      tarefa({ id: "1", inicio_previsto: "2026-12-18T09:00:00Z", tecnico_pessoa_id: "p1" }),
      tarefa({ id: "2", inicio_previsto: "2026-12-18T09:00:00Z", tecnico_pessoa_id: "p2" }),
      tarefa({ id: "3", inicio_previsto: "2026-12-18T09:00:00Z", tecnico_pessoa_id: "p1", estado: "cancelada" }),
      tarefa({ id: "4", inicio_previsto: "2026-12-18T10:30:00Z", tecnico_pessoa_id: "p1" }),
    ];
    expect(conflitosDoTecnico(alvo, "p1", lista).map((t) => t.id)).toEqual(["1"]);
  });
});

describe("carga do dia", () => {
  it("conta tarefas e minutos do técnico nesse dia de Lisboa, sem canceladas", () => {
    const lista = [
      tarefa({ id: "1", inicio_previsto: "2026-07-18T08:00:00Z", tecnico_pessoa_id: "p1", duracao_min: 60 }),
      tarefa({ id: "2", inicio_previsto: "2026-07-18T12:00:00Z", tecnico_pessoa_id: "p1", duracao_min: 90 }),
      tarefa({ id: "3", inicio_previsto: "2026-07-18T13:00:00Z", tecnico_pessoa_id: "p1", estado: "cancelada" }),
      // 23:30 UTC de 18 de julho é dia 19 em Lisboa.
      tarefa({ id: "4", inicio_previsto: "2026-07-18T23:30:00Z", tecnico_pessoa_id: "p1" }),
      tarefa({ id: "5", inicio_previsto: "2026-07-18T08:00:00Z", tecnico_pessoa_id: "p2" }),
    ];
    expect(cargaDoDia("p1", "2026-07-18", lista)).toEqual({ n: 2, minutos: 150 });
    expect(cargaDoDia("p1", "2026-07-19", lista)).toEqual({ n: 1, minutos: 60 });
  });
});

describe("especialidade e zona", () => {
  it("com especialidade na tarefa, conta os ofícios (sem ligar a maiúsculas nem acentos)", () => {
    expect(temEspecialidade(tecnico({ pessoa_id: "p", oficios: ["Manutenção AVAC"] }), "manutencao avac", null)).toBe(true);
    expect(temEspecialidade(tecnico({ pessoa_id: "p", oficios: ["Eletricidade"] }), "Manutenção AVAC", "bm24")).toBe(false);
  });

  it("um técnico sem ofícios não tem a especialidade", () => {
    expect(temEspecialidade(tecnico({ pessoa_id: "p", oficios: [] }), "Canalização", "bm24")).toBe(false);
    expect(temEspecialidade({ oficios: undefined as unknown as string[], empresa_id: "bm24" }, "Canalização", "bm24")).toBe(false);
  });

  it("sem especialidade na tarefa, conta a empresa do serviço", () => {
    expect(temEspecialidade(tecnico({ pessoa_id: "p", empresa_id: "bm24" }), null, "bm24")).toBe(true);
    expect(temEspecialidade(tecnico({ pessoa_id: "p", empresa_id: "bmclean" }), null, "bm24")).toBe(false);
    expect(temEspecialidade(tecnico({ pessoa_id: "p" }), null, null)).toBe(false);
  });

  it("a zona compara com o nome e a morada do edifício", () => {
    const ed = { nome: "Sede Avenida", morada: "Av. da Liberdade 10, 1250-001 Lisboa" };
    expect(naZona("Lisboa", ed)).toBe(true);
    expect(naZona("Grande Lisboa", ed)).toBe(true);
    expect(naZona("Porto", ed)).toBe(false);
    expect(naZona(null, ed)).toBe(false);
    expect(naZona("Lisboa", null)).toBe(false);
  });
});

describe("ecrã «Atribuir técnico»", () => {
  const alvo = tarefa({ id: "alvo", inicio_previsto: "2026-12-18T10:00:00Z", duracao_min: 60, especialidade: "AVAC", estado: "por_atribuir" });
  const base = (p: Partial<ContextoAtribuir> = {}): ContextoAtribuir => ({
    tarefa: alvo,
    tarefas: [],
    empresaDoServicoId: "bm24",
    edificio: { nome: "Sede", morada: "Lisboa" },
    ...p,
  });

  it("ordena: especialidade, depois livre, depois zona, depois menos carga", () => {
    const tecs = [
      tecnico({ pessoa_id: "sem-esp", oficios: [], zona: "Lisboa" }),
      tecnico({ pessoa_id: "esp-ocupado", oficios: ["AVAC"], zona: "Lisboa" }),
      tecnico({ pessoa_id: "esp-livre-fora", oficios: ["AVAC"], zona: "Porto" }),
      tecnico({ pessoa_id: "esp-livre-zona", oficios: ["AVAC"], zona: "Lisboa" }),
    ];
    const tarefas = [tarefa({ id: "o", inicio_previsto: "2026-12-18T10:30:00Z", tecnico_pessoa_id: "esp-ocupado" })];
    const r = listaAtribuir(tecs, base({ tarefas }));
    expect(r.internos.map((a) => a.tecnico.pessoa_id)).toEqual(["esp-livre-zona", "esp-livre-fora", "esp-ocupado", "sem-esp"]);
    const ocupado = r.internos.find((a) => a.tecnico.pessoa_id === "esp-ocupado")!;
    expect(ocupado.podeEscolher).toBe(false);
    expect(ocupado.motivo).toContain("Ocupado das 10:30 às 11:30");
  });

  it("um técnico com uma tarefa que só toca a hora está livre", () => {
    const tarefas = [tarefa({ id: "antes", inicio_previsto: "2026-12-18T09:00:00Z", duracao_min: 60, tecnico_pessoa_id: "p1" })];
    const a = avaliarTecnico(tecnico({ pessoa_id: "p1", oficios: ["AVAC"] }), base({ tarefas }));
    expect(a.livre).toBe(true);
    expect(a.podeEscolher).toBe(true);
    expect(a.carga).toEqual({ n: 1, minutos: 60 });
  });

  it("ausente o dia inteiro não se escolhe; ausência de parte do dia avisa mas deixa escolher", () => {
    const ausencias = new Map([["p1", "dia" as const], ["p2", "parcial" as const]]);
    const a1 = avaliarTecnico(tecnico({ pessoa_id: "p1", oficios: ["AVAC"] }), base({ ausencias }));
    const a2 = avaliarTecnico(tecnico({ pessoa_id: "p2", oficios: ["AVAC"] }), base({ ausencias }));
    expect(a1.podeEscolher).toBe(false);
    expect(a1.motivo).toBe("Está ausente nesse dia.");
    expect(a2.podeEscolher).toBe(true);
    expect(a2.ausencia).toBe("parcial");
  });

  it("o técnico atual aparece marcado e não se volta a escolher", () => {
    const a = avaliarTecnico(tecnico({ pessoa_id: "p1", oficios: ["AVAC"] }), base({ tarefa: { ...alvo, tecnico_pessoa_id: "p1" } }));
    expect(a.atual).toBe(true);
    expect(a.podeEscolher).toBe(false);
  });

  it("os subcontratados só aparecem quando nenhum interno com a especialidade está livre", () => {
    const sub = tecnico({ pessoa_id: "sub", oficios: ["AVAC"], subcontratado: true });
    const interno = tecnico({ pessoa_id: "int", oficios: ["AVAC"] });
    const semEsp = tecnico({ pessoa_id: "sem", oficios: [] });

    const livre = listaAtribuir([sub, interno, semEsp], base());
    expect(livre.subcontratados).toEqual([]);
    expect(livre.subcontratadosEscondidos).toBe(1);
    expect(livre.todosSubcontratados).toHaveLength(1);

    const ocupadoInterno = [tarefa({ id: "o", inicio_previsto: "2026-12-18T10:00:00Z", tecnico_pessoa_id: "int" })];
    const r = listaAtribuir([sub, interno, semEsp], base({ tarefas: ocupadoInterno }));
    expect(r.subcontratados.map((a) => a.tecnico.pessoa_id)).toEqual(["sub"]);
    expect(r.subcontratadosEscondidos).toBe(0);
    // Um interno livre SEM a especialidade não chega para esconder os subcontratados.
    expect(mostrarSubcontratados(r.internos)).toBe(true);
  });

  it("uma tarefa concluída não ocupa o técnico (como na base: só atribuída e em curso)", () => {
    const tarefas = [tarefa({ id: "feita", inicio_previsto: "2026-12-18T10:00:00Z", tecnico_pessoa_id: "p1", estado: "concluida" })];
    const a = avaliarTecnico(tecnico({ pessoa_id: "p1", oficios: ["AVAC"] }), base({ tarefas }));
    expect(a.livre).toBe(true);
    expect(a.carga).toEqual({ n: 0, minutos: 0 });
  });

  it("só entram técnicos das subempresas (filhas diretas)", () => {
    const tecs = [tecnico({ pessoa_id: "filha", empresa_id: "bm24" }), tecnico({ pessoa_id: "fora", empresa_id: "outra" })];
    const r = listaAtribuir(tecs, base({ empresasFilhas: new Set(["bm24", "bmclean", "bmconcierge"]) }));
    expect(r.internos.map((a) => a.tecnico.pessoa_id)).toEqual(["filha"]);
    // Sem o conjunto (ainda a carregar) não se filtra.
    expect(listaAtribuir(tecs, base()).internos).toHaveLength(2);
  });

  it("sem técnicos não há subcontratados a esconder", () => {
    const r = listaAtribuir([], base());
    expect(r).toEqual({ internos: [], subcontratados: [], subcontratadosEscondidos: 0, todosSubcontratados: [] });
  });
});

describe("lista: períodos, filtros, grupos e números", () => {
  const hoje = "2026-12-18"; // sexta
  const lista = [
    tarefa({ id: "seg", inicio_previsto: "2026-12-14T09:00:00Z", estado: "concluida" }),
    tarefa({ id: "hoje1", inicio_previsto: "2026-12-18T15:00:00Z", estado: "por_atribuir" }),
    tarefa({ id: "hoje0", inicio_previsto: "2026-12-18T08:00:00Z", estado: "em_curso", servico: "limpeza" }),
    tarefa({ id: "dom", inicio_previsto: "2026-12-20T23:30:00Z", estado: "por_atribuir" }),
    tarefa({ id: "prox", inicio_previsto: "2026-12-22T09:00:00Z", estado: "por_atribuir", edificio_id: "e2" }),
    tarefa({ id: "canc", inicio_previsto: "2026-12-18T11:00:00Z", estado: "cancelada" }),
  ];

  it("os períodos vão de hoje, da segunda desta semana, e 28 dias", () => {
    expect(diasDoPeriodo("hoje", hoje)).toEqual({ de: "2026-12-18", ate: "2026-12-19" });
    expect(diasDoPeriodo("semana", hoje)).toEqual({ de: "2026-12-14", ate: "2026-12-21" });
    expect(diasDoPeriodo("28dias", hoje)).toEqual({ de: "2026-12-18", ate: "2027-01-15" });
  });

  it("filtra por período, estado, serviço e edifício", () => {
    const ids = (f: Parameters<typeof filtrarTarefas>[1]) => filtrarTarefas(lista, f, hoje).map((t) => t.id).sort();
    expect(ids({ periodo: "semana", servico: "", edificioId: "", estado: "por_atribuir" })).toEqual(["dom", "hoje1"]);
    expect(ids({ periodo: "hoje", servico: "limpeza", edificioId: "", estado: "" })).toEqual(["hoje0"]);
    expect(ids({ periodo: "28dias", servico: "", edificioId: "e2", estado: "" })).toEqual(["prox"]);
  });

  it("agrupa por dia de Lisboa, por ordem de hora", () => {
    const g = agruparPorDia(lista.filter((t) => t.id.startsWith("hoje") || t.id === "canc"));
    expect(g).toHaveLength(1);
    expect(g[0]!.dia).toBe("2026-12-18");
    expect(g[0]!.tarefas.map((t) => t.id)).toEqual(["hoje0", "canc", "hoje1"]);
  });

  it("os números do topo", () => {
    expect(numerosTarefas(lista, hoje)).toEqual({ porAtribuir: 3, atribuidas: 0, hoje: 2, emCursoAgora: 1, concluidasSemana: 1 });
    const comTecnico = [tarefa({ id: "a", inicio_previsto: "2026-12-19T09:00:00Z" }), tarefa({ id: "ontem", inicio_previsto: "2026-12-17T09:00:00Z" })];
    expect(numerosTarefas([...lista, ...comTecnico], hoje)).toMatchObject({ porAtribuir: 3, atribuidas: 1 });
  });
});
