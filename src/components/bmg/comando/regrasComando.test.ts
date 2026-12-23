// As regras do Comando: quem pode, quem é melhor, o que se grava e como se desfaz.
import { describe, expect, it } from "vitest";
import type { BlocoAgendaF4 } from "@/hooks/bmg/tiposF4";
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";
import type { ServicoEquipa } from "@/hooks/bmg/tiposServicos";
import { candidatos, cargaPct, decisoes, melhorDia, gravacao, periodosDeFalta, planoSemana, pronto, reposicao, temOficio, oficioPedido, type DadosComando, type PessoaComando } from "./regrasComando";

const HOJE = "2026-12-22"; // terça
const SEMANA = [1, 2, 3, 4, 5].map((dia_semana) => ({ dia_semana, hora_inicio: "08:00", hora_fim: "17:00", nao_trabalha: false }));
const pes = (id: string, x: Partial<PessoaComando> = {}): PessoaComando => ({
  pessoa_id: id, nome: `${id} Silva`, primeiro_nome: null, cargo: null, telefone: null, email: null, horario: SEMANA as PessoaComando["horario"], horas_semanais: 40, oficios: ["Limpeza"],
  edificios: [], blocos_semana: 0, carga_pct: 0, certificacao: null, organization_id: "o1", empresa: "BMClean", ...x,
});
const srv = (x: Partial<ServicoEquipa> & Pick<ServicoEquipa, "tipo" | "ref_id" | "titulo">): ServicoEquipa => ({
  edificio_id: "e1", edificio_nome: "Sol", organization_id: "o1", empresa_nome: "BMClean", detalhe: null, pessoa_id: null, pessoa_nome: null, frequencia_dias: null, dia_semana: null,
  hora_inicio: null, hora_fim: null, proxima: null, atraso: false, pode_atribuir: true, ...x,
});
const blo = (x: Partial<BlocoAgendaF4> & Pick<BlocoAgendaF4, "tipo" | "ref_id" | "dia" | "pessoa_id">): BlocoAgendaF4 => ({
  edificio_id: "e1", edificio_nome: "Sol", titulo: x.ref_id, detalhe: null, atraso: false, ordem: "07", dia_original: x.dia, pode_dia: true, pode_pessoa: true, ...x,
});
const dados = (x: Partial<DadosComando> = {}): DadosComando => ({
  hoje: HOJE, pessoas: [pes("Ana"), pes("Bia"), pes("Caio")], servicos: [], blocos: [], afetacoes: [], ausencias: [], ocorrencias: [], operacao: [], prazos: [], porValidar: null,
  edificios: [{ id: "e1", nome: "Sol", lat: 38.72, lng: -9.14, gestor_pessoa_id: "Ana", organization_id: "o1" }, { id: "e2", nome: "Lua", lat: 38.73, lng: -9.15, gestor_pessoa_id: null, organization_id: "o1" }],
  pode: { criarIntervencao: true, verEdificio: true, verContratos: true, verAusencias: true }, ...x,
});
const oc = (x: Partial<OcorrenciaResumo>) => ({ id: "oc1", numero: "OC-1", titulo: "Fuga", edificio_id: "e1", edificio_nome: "Sol", estado: "aberta", prioridade: "alta", criada_em: "2026-12-20T10:00:00Z", equipamento_id: null, sla_limite: null, estimativa: null, ...x }) as OcorrenciaResumo;

describe("faltas", () => {
  const falta = dados({
    ausencias: [{ pessoa_id: "Ana", dia: "2026-12-23", fraccao: 1 }, { pessoa_id: "Ana", dia: "2026-12-24", fraccao: 1 }],
    blocos: [
      blo({ tipo: "limpeza", ref_id: "l1", dia: "2026-12-23", pessoa_id: "Ana" }),
      blo({ tipo: "turno", ref_id: "t1", dia: "2026-12-24", pessoa_id: "Ana", hora_inicio: "09:00", hora_fim: "13:00" }),
      blo({ tipo: "revisao", ref_id: "r1", dia: "2026-12-23", pessoa_id: "Ana" }),
      blo({ tipo: "limpeza", ref_id: "l2", dia: "2026-12-23", pessoa_id: "Ana", pode_pessoa: false }),
      blo({ tipo: "prazo_fm", ref_id: "z1", dia: "2026-12-23", pessoa_id: "Ana" }),
    ],
  });
  it("cobre turnos e limpezas só nesses dias, remarca a revisão para depois do regresso e ignora o que não se pode editar", () => {
    const x = decisoes(falta).find((k) => k.tipo === "falta")!;
    expect(x.itens.map((i) => [i.tipo, i.op])).toEqual([["limpeza", "dia"], ["revisao", "data"], ["turno", "dia"]]);
    expect(x.itens[0]!.pessoa).not.toBe("Ana");
    expect(x.itens[1]!.novoDia! > "2026-12-24").toBe(true);
    expect(x.itens[1]!.pessoa).toBe("Ana");
  });
  it("o turno sem ninguém com o ofício fica por resolver, com o motivo", () => {
    const t = decisoes(falta).find((k) => k.tipo === "falta")!.itens[2]!;
    expect(pronto(t)).toBe(false);
    expect(t.falha).toContain("sem o ofício de portaria");
  });
  it("a sexta e a segunda seguinte são a mesma falta; meio dia não é falta", () => {
    expect(periodosDeFalta({ hoje: HOJE, ausencias: [{ pessoa_id: "Ana", dia: "2026-12-25", fraccao: 1 }, { pessoa_id: "Ana", dia: "2026-12-28", fraccao: 1 }, { pessoa_id: "Bia", dia: "2026-12-23", fraccao: 0.5 }] }))
      .toEqual([{ pessoa_id: "Ana", de: "2026-12-25", ate: "2026-12-28" }]);
  });
});

describe("candidatos", () => {
  const alvo = { tipo: "limpeza" as const, ref: "l9", dia: "2026-12-23", ini: null, fim: null, org: "o1", edificio: "e1", texto: "Limpar hall" };
  it("só pessoas da empresa; ausentes, de folga e sem ofício vão no fim com o motivo; sem ofícios no RH é aviso", () => {
    const d = dados({
      pessoas: [pes("Ana"), pes("Bia", { oficios: ["Eletricista"] }), pes("Caio", { oficios: [] }), pes("Duda", { organization_id: "o2" }), pes("Eva", { horario: SEMANA.filter((h) => h.dia_semana !== 3) as PessoaComando["horario"] }), pes("Fábio")],
      ausencias: [{ pessoa_id: "Fábio", dia: "2026-12-23", fraccao: 1 }],
    });
    const r = candidatos(d, alvo, null);
    expect(r.map((c) => c.id)).not.toContain("Duda");
    expect(r.filter((c) => c.ok).map((c) => c.id)).toEqual(["Ana", "Caio"]);
    expect(r.find((c) => c.id === "Caio")!.aviso).toContain("por confirmar");
    expect(r.find((c) => c.id === "Eva")!.porque).toBe("folga à quarta");
    expect(r.find((c) => c.id === "Fábio")!.porque).toBe("também está ausente");
  });
  it("sem horário no RH avisa em vez de excluir; quem conhece o edifício passa à frente", () => {
    const d = dados({ pessoas: [pes("Ana", { horario: [] }), pes("Bia"), pes("Caio")], afetacoes: [{ edificio_id: "e1", organization_id: "o1", pessoa_id: "Caio", funcao: "substituta" }] });
    const r = candidatos(d, alvo, null);
    expect(r[0]!.id).toBe("Caio");
    expect(r.find((c) => c.id === "Ana")).toMatchObject({ ok: true, aviso: "horário por registar no RH" });
  });
  it("recusa turnos sobrepostos, também os que passam da meia-noite, e fora do horário", () => {
    const portaria = (id: string, h: PessoaComando["horario"] = []) => pes(id, { oficios: ["Receção e portaria"], horario: h });
    const d = dados({ pessoas: [portaria("Ana"), portaria("Bia", SEMANA as PessoaComando["horario"])], blocos: [blo({ tipo: "turno", ref_id: "t1", dia: "2026-12-23", pessoa_id: "Ana", hora_inicio: "22:00", hora_fim: "06:00" })] });
    const r = candidatos(d, { ...alvo, tipo: "turno", ini: "23:00", fim: "07:00" }, null);
    expect(r.find((c) => c.id === "Ana")!.porque).toContain("já tem turno");
    expect(r.find((c) => c.id === "Bia")!.porque).toBe("fora do horário no RH");
  });
  it("os ofícios comparam-se por família", () => {
    expect(temOficio({ oficios: ["Técnico de AVAC"], cargo: null }, oficioPedido("revisao", "Ar condicionado piso 1"))).toBe("sim");
    expect(temOficio({ oficios: ["técnico de manutenção segurança"], cargo: null }, oficioPedido("ocorrencia", "Elevador parado"))).toBe("confirmar");
    expect(temOficio({ oficios: ["Limpeza"], cargo: null }, oficioPedido("ocorrencia", "Elevador parado"))).toBe("nao");
    expect(temOficio({ oficios: [], cargo: "Porteiro" }, oficioPedido("turno", ""))).toBe("sim");
  });
});

describe("horas das tarefas (23/12)", () => {
  const alvo = { tipo: "limpeza" as const, ref: "l9", dia: "2026-12-23", ini: null, fim: null, org: "o1", edificio: "e1", texto: "Limpar hall" };
  const quem = (d: DadosComando, a: Parameters<typeof candidatos>[1], id: string) => candidatos(d, a, null).find((c) => c.id === id)!;
  it("o dia enche pelas horas do RH, não pelo número de tarefas", () => {
    const d = dados({ blocos: [blo({ tipo: "limpeza", ref_id: "a", dia: "2026-12-23", pessoa_id: "Ana", duracao_min: 480 }), blo({ tipo: "limpeza", ref_id: "b", dia: "2026-12-23", pessoa_id: "Bia", duracao_min: 60 })] });
    expect(quem(d, { ...alvo, dur: 120 }, "Ana")).toMatchObject({ ok: false, porque: "dia cheio (8h de 9h)" });
    expect(quem(d, { ...alvo, dur: 60 }, "Ana").ok).toBe(true);
    expect(quem(d, { ...alvo, dur: 120 }, "Bia").ok).toBe(true);
  });
  it("duas tarefas à mesma hora não; uma tarefa dentro do turno sim", () => {
    const a = { ...alvo, ini: "10:00", fim: "11:00", dur: 60 };
    const d = dados({ blocos: [blo({ tipo: "limpeza", ref_id: "x", titulo: "Garagem", dia: "2026-12-23", pessoa_id: "Ana", hora_inicio: "10:30", hora_fim: "12:00", duracao_min: 90 }),
      blo({ tipo: "turno", ref_id: "t", dia: "2026-12-23", pessoa_id: "Bia", hora_inicio: "09:00", hora_fim: "13:00" })] });
    expect(quem(d, a, "Ana")).toMatchObject({ ok: false, porque: "já tem «Garagem» às 10:30" });
    expect(quem(d, a, "Bia").ok).toBe(true);
  });
  it("a carga é em horas; sem durações continua a ser 5 % por tarefa", () => {
    const l = (n: number, dur: number | null) => Array.from({ length: n }, (_, i) => blo({ tipo: "limpeza", ref_id: `l${i}`, dia: "2026-12-23", pessoa_id: "Ana", duracao_min: dur }));
    expect(cargaPct(dados({ blocos: l(4, null) }), "Ana")).toBe(20);
    expect(cargaPct(dados({ blocos: l(4, 300) }), "Ana")).toBe(50);
  });
  it("o melhor dia olha às horas: um dia com uma tarefa longa pesa mais do que um com duas curtas", () => {
    const d = dados({ blocos: [blo({ tipo: "revisao", ref_id: "a", dia: "2026-12-22", pessoa_id: "Ana", duracao_min: 420 }), blo({ tipo: "revisao", ref_id: "b", dia: "2026-12-23", pessoa_id: "Ana", duracao_min: 30 }),
      ...["2026-12-24", "2026-12-25", "2026-12-28", "2026-12-29"].map((dia, i) => blo({ tipo: "revisao", ref_id: `c${i}`, dia, pessoa_id: "Ana", duracao_min: 420 }))] });
    expect(melhorDia(d, "Ana", "2026-12-22")).toBe("2026-12-23");
  });
  it("a ocorrência com dia marcado é proposta para esse dia", () => {
    const d = dados({ servicos: [srv({ tipo: "ocorrencia", ref_id: "oc1", titulo: "Fuga de água", marcada_para: "2026-12-24", duracao_min: 60 })], pessoas: [pes("Ana", { oficios: ["Canalizador"] })] });
    expect(decisoes(d).find((x) => x.tipo === "ocorrencias")!.itens[0]!.quando).toContain("marcada para");
  });
});

describe("decisões", () => {
  it("cada escolha conta para a seguinte: dois turnos à mesma hora ficam em pessoas diferentes", () => {
    const d = dados({ pessoas: [pes("Ana", { oficios: ["Portaria"] }), pes("Bia", { oficios: ["Portaria"] })],
      servicos: ["t1", "t2"].map((ref_id) => srv({ tipo: "turno", ref_id, titulo: "Portaria", dia_semana: 3, hora_inicio: "09:00", hora_fim: "13:00", proxima: "2026-12-23" })) });
    const i = decisoes(d).find((x) => x.tipo === "vagos")!.itens;
    expect(new Set(i.map((x) => x.pessoa)).size).toBe(2);
  });
  it("um turno que ficou vago só num dia resolve-se só nesse dia e volta a vago ao anular", () => {
    const d = dados({ pessoas: [pes("Ana", { oficios: ["Portaria"] })], servicos: [srv({ tipo: "turno", ref_id: "t1", titulo: "Portaria", pessoa_id: "Bia" })],
      blocos: [blo({ tipo: "turno", ref_id: "t1", dia: "2026-12-23", pessoa_id: null, hora_inicio: "09:00", hora_fim: "13:00" })] });
    const i = decisoes(d).find((x) => x.tipo === "vagos")!.itens[0]!;
    expect(gravacao(i)).toMatchObject({ rpc: "bmg_mover_bloco", params: { p_ambito: "dia", p_dia: "2026-12-23", p_nova_pessoa: "Ana" } });
    expect(reposicao(i, null)!.params).toMatchObject({ p_nova_pessoa: null, p_vagar: true });
  });
  it("o atraso remarca com a mesma pessoa e anula para a data original", () => {
    const d = dados({ servicos: [srv({ tipo: "revisao", ref_id: "r1", titulo: "Elevador A", pessoa_id: "Ana", proxima: "2026-12-10", atraso: true })] });
    const i = decisoes(d).find((x) => x.tipo === "atraso")!.itens[0]!;
    expect(i.novoDia! >= HOJE).toBe(true);
    expect(gravacao(i).params).toMatchObject({ p_dia: "2026-12-10", p_novo_dia: i.novoDia, p_nova_pessoa: null });
    expect(reposicao(i, null)!.params).toMatchObject({ p_novo_dia: "2026-12-10" });
  });
  it("sem permissão para atribuir ou para criar intervenções não há proposta", () => {
    const servicos = [srv({ tipo: "ocorrencia", ref_id: "oc1", titulo: "Fuga", pode_atribuir: false }), srv({ tipo: "inspecao", ref_id: "i1", titulo: "gas", pessoa_id: "Ana", proxima: "2026-12-01" })];
    const d = dados({ servicos });
    expect(decisoes(d).map((x) => x.tipo)).toEqual(["inspecao"]);
    expect(decisoes({ ...d, pode: { ...d.pode, criarIntervencao: false } })).toEqual([]);
  });
  it("a inspeção vencida propõe uma intervenção, não mexe na validade, e não repete se ela já existir", () => {
    const insp = srv({ tipo: "inspecao", ref_id: "i1", titulo: "gas", pessoa_id: "Ana", proxima: "2026-12-01" });
    const i = decisoes(dados({ servicos: [insp] }))[0]!.itens[0]!;
    expect(gravacao(i)).toMatchObject({ rpc: "bmg_guardar_backlog", params: { p_dados: { edificio_id: "e1", intervencao: "Marcar inspeção: gas", responsavel_pessoa_id: "Ana" } } });
    expect(reposicao(i, "b9")).toEqual({ rpc: "bmg_apagar_backlog", params: { p_id: "b9" } });
    expect(decisoes(dados({ servicos: [insp, srv({ tipo: "backlog", ref_id: "b9", titulo: "Marcar inspeção: gas", pessoa_id: "Ana", proxima: "2026-12-23" })] }))).toEqual([]);
  });
  it("três avarias em 90 dias no mesmo equipamento pedem uma avaliação de fundo", () => {
    const l = ["2026-12-20", "2026-11-20", "2026-10-20"].map((x, k) => oc({ id: `o${k}`, equipamento_id: "q1", equipamento_nome: "Bomba 1", criada_em: `${x}T10:00:00Z`, estado: "resolvida" }));
    expect(decisoes(dados({ ocorrencias: l })).map((x) => x.tipo)).toEqual(["avarias"]);
    expect(decisoes(dados({ ocorrencias: [...l.slice(0, 2), oc({ id: "velha", equipamento_id: "q1", criada_em: "2026-08-01T10:00:00Z", estado: "resolvida" })] }))).toEqual([]);
  });
  it("trocar a pessoa à mão respeita-se e mostra o motivo contra; tirar um item não o propõe", () => {
    const d = dados({ pessoas: [pes("Ana"), pes("Bia", { oficios: ["Eletricista"] })], servicos: [srv({ tipo: "limpeza", ref_id: "l1", titulo: "Hall", proxima: HOJE })] });
    const id = decisoes(d)[0]!.itens[0]!.id;
    expect(decisoes(d, { [id]: { pessoa: "Bia" } })[0]!.itens[0]).toMatchObject({ pessoa: "Bia", aviso: "sem o ofício de limpeza" });
    expect(pronto(decisoes(d, { [id]: { fora: true } })[0]!.itens[0]!)).toBe(false);
    expect(planoSemana(d, {}, new Set([id])).itens).toEqual([]);
  });
});

describe("num edifício", () => {
  it("só mostra e só mexe no que é dele, com a contagem certa", () => {
    const servicos = [srv({ tipo: "limpeza", ref_id: "l1", titulo: "Hall", proxima: HOJE }), srv({ tipo: "limpeza", ref_id: "l2", titulo: "Escadas", proxima: HOJE, edificio_id: "e2", edificio_nome: "Lua" })];
    const r = decisoes(dados({ servicos, porValidar: 2 }), {}, "e2");
    expect(r.map((x) => [x.titulo, x.itens.map((i) => i.ref)])).toEqual([["1 serviço por atribuir", ["l2"]]]);
  });
});

describe("ligações aos outros módulos", () => {
  const d = dados({
    porValidar: 3, ocorrencias: [oc({ id: "a", sla_limite: "2020-01-01T00:00:00Z" }), oc({ id: "b", estimativa: { id: "x", versao: 1, valor: 1, estado: "enviada", enviada_em: null, decidida_em: null } })],
    operacao: [{ edificio_id: "e1", nome: "Sol", concierge: true, gestor_nome: null, limpeza: null, consumiveis_abaixo: 2, encomendas_por_entregar: 1, backlog_aberto: null, prazos_alerta: 4 }],
    prazos: [{ id: "c1", numero: "CT-1", servico_nome: "Limpeza", edificio_id: "e1", edificio_nome: "Sol", dias_para_renovacao: 40, dias_para_denuncia: 10, denuncia_ate: "2027-01-01" } as DadosComando["prazos"][number]],
  });
  it("leva a cada módulo e ao próprio item", () => {
    const r = Object.fromEntries(decisoes(d).map((x) => [x.tipo, x.ligacoes[0]?.para]));
    expect(r).toEqual({
      sla: "/edificios/e1?separador=ocorrencias&ocorrencia=a", validar: "/edificios/por-validar", estimativas: "/edificios/e1?separador=ocorrencias&ocorrencia=b", contratos: "/edificios/contratos?contrato=c1",
      fm: "/edificios/e1?separador=fm", consumiveis: "/edificios/e1?separador=consumiveis", portaria: "/edificios/e1?separador=concierge",
    });
  });
  it("sem permissão para os Contratos leva ao separador do edifício", () => {
    expect(decisoes({ ...d, pode: { ...d.pode, verContratos: false } }).find((x) => x.tipo === "contratos")!.ligacoes[0]!.para).toBe("/edificios/e1?separador=contratos");
  });
  it("sem nada para tratar não há decisões", () => expect(decisoes(dados())).toEqual([]));
});
