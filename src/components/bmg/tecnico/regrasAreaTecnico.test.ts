// BMG-Services (18/12): as regras puras da área do técnico: ordenação, agrupamento, o que cada tipo permite, os dias em que se marca,
// a mudança otimista e a entrada dos técnicos.
import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import type { MeuDia, PermissoesAreaTecnico, TarefaTecnico } from "@/hooks/bmg/tiposAreaTecnico";
import { aplicarMudanca, prefixoAreaTecnico } from "@/hooks/bmg/useAreaTecnico";
import { vaiParaAreaTecnico } from "./EntradaEdificios";
import { textoDoPonto } from "./PontoDoTurno";
import {
  acoesDaTarefa, agruparTarefas, compararTarefas, diasEntre, horasDaTarefa, navegacaoDia, podeMarcarNoDia, resumoDoDia, rotuloDia, somarDias,
  tarefaAgora, textoSla, tituloComNumero,
} from "./regrasAreaTecnico";

const t = (o: Partial<TarefaTecnico>): TarefaTecnico => ({
  chave: o.chave ?? `${o.tipo ?? "limpeza"}:${o.ref_id ?? Math.random()}`, tipo: "limpeza", ref_id: "r", edificio_id: "e1", edificio_nome: "República 50",
  morada: "Av. da República 50, Lisboa", espaco: null, titulo: "Hall", detalhe: null, hora_inicio: null, hora_fim: null, atraso: false, estado: "por_fazer",
  registo_id: null, feita_em: null, pode_anular: false, fotos: [], contactos: [], ocorrencia: null, equipamento: null, ...o,
});
const TUDO: PermissoesAreaTecnico = { limpeza_registar: true, manutencao_registar: true, ocorrencias_executar: true, concierge_registar: true };
const NADA: PermissoesAreaTecnico = { limpeza_registar: false, manutencao_registar: false, ocorrencias_executar: false, concierge_registar: false };
const HOJE = "2026-12-18";
const marcar = podeMarcarNoDia(HOJE, HOJE);

describe("18/12: tarefas devolvidas para correção", () => {
  it("ficam à parte («A corrigir»), à cabeça da barra «Agora», e voltam a poder ser marcadas feitas", () => {
    const L = [
      t({ chave: "a", titulo: "A" }),
      t({ chave: "b", titulo: "B", atraso: true }),
      t({ chave: "c", titulo: "C", estado: "corrigir", motivo_correcao: "Falta a fotografia", validacao: "correcao" }),
      t({ chave: "d", titulo: "D", estado: "feita", validacao: "por_validar" }),
    ];
    const g = agruparTarefas(L);
    expect(g.corrigir.map((x) => x.chave)).toEqual(["c"]);
    expect(g.atrasadas.map((x) => x.chave)).toEqual(["b"]);
    expect(g.doDia.map((x) => x.chave)).toEqual(["a"]);
    expect(g.feitas.map((x) => x.chave)).toEqual(["d"]);
    expect(tarefaAgora(g)).toEqual({ t: g.corrigir[0], depois: 2 });
    expect(resumoDoDia(L, true)).toBe("Hoje tem 3 tarefas em 1 edifício.");
    expect(acoesDaTarefa(t({ estado: "corrigir" }), TUDO, marcar, true).principal).toBe("feita");
    expect(acoesDaTarefa(t({ tipo: "revisao", estado: "corrigir" }), TUDO, marcar, true).principal).toBe("feita");
    // a ocorrência devolvida volta a poder ser concluída, mesmo que o servidor ainda a dê como resolvida
    const oc = { numero: "OC-1", estado: "resolvida" as const, prioridade: null, tipo: null, sla_limite: null, descricao: null };
    expect(acoesDaTarefa(t({ tipo: "ocorrencia", estado: "corrigir", ocorrencia: oc }), TUDO, marcar, true).principal).toBe("concluir");
    expect(acoesDaTarefa(t({ tipo: "ocorrencia", estado: "feita", ocorrencia: oc }), TUDO, marcar, true).principal).toBeNull();
    // sem permissão de registar, continua sem botão
    expect(acoesDaTarefa(t({ estado: "corrigir" }), NADA, marcar, true).principal).toBeNull();
  });

  it("na ordem, as devolvidas vêm antes das em curso", () => {
    const L = [t({ chave: "x", estado: "em_curso" }), t({ chave: "y", estado: "corrigir" }), t({ chave: "z" })];
    expect([...L].sort(compararTarefas).map((x) => x.chave)).toEqual(["y", "x", "z"]);
  });
});

describe("ordenação e agrupamento", () => {
  it("turnos primeiro, pela hora; depois o resto com as em curso primeiro, pela hora e pelo tipo", () => {
    const L = [
      t({ chave: "l", tipo: "limpeza", titulo: "Escadas" }),
      t({ chave: "t2", tipo: "turno", hora_inicio: "14:00:00", titulo: "Tarde" }),
      t({ chave: "o", tipo: "ocorrencia", titulo: "Luz", hora_inicio: "10:00" }),
      t({ chave: "t1", tipo: "turno", hora_inicio: "08:00:00", titulo: "Manhã" }),
      t({ chave: "r", tipo: "revisao", titulo: "Elevador", estado: "em_curso" }),
      t({ chave: "i", tipo: "inspecao", titulo: "Gás" }),
    ];
    expect([...L].sort(compararTarefas).map((x) => x.chave)).toEqual(["t1", "t2", "r", "o", "i", "l"]);
  });

  it("atrasos em cima, feitas à parte (a mais recente primeiro), e a barra «Agora»", () => {
    const L = [
      t({ chave: "a", titulo: "A" }),
      t({ chave: "b", titulo: "B", atraso: true }),
      t({ chave: "c", titulo: "C", estado: "feita", feita_em: "2026-12-18T09:00:00Z" }),
      t({ chave: "d", titulo: "D", estado: "feita", feita_em: "2026-12-18T11:00:00Z" }),
      t({ chave: "e", titulo: "E", estado: "feita", atraso: true }),
    ];
    const g = agruparTarefas(L);
    expect(g.atrasadas.map((x) => x.chave)).toEqual(["b"]);
    expect(g.doDia.map((x) => x.chave)).toEqual(["a"]);
    expect(g.feitas.map((x) => x.chave)).toEqual(["d", "c", "e"]);
    expect(tarefaAgora(g)).toEqual({ t: g.atrasadas[0], depois: 1 });
    expect(tarefaAgora(agruparTarefas([t({ chave: "x" }), t({ chave: "y", estado: "em_curso", tipo: "ocorrencia" })]))?.t.chave).toBe("y");
    expect(tarefaAgora(agruparTarefas([t({ estado: "feita" })]))).toBeNull();
  });

  it("o resumo conta só as por fazer e em curso, por edifício", () => {
    expect(resumoDoDia([t({ edificio_id: "e1" }), t({ edificio_id: "e2" }), t({ edificio_id: "e1" }), t({ estado: "feita", edificio_id: "e3" })], true))
      .toBe("Hoje tem 3 tarefas em 2 edifícios.");
    expect(resumoDoDia([t({})], true)).toBe("Hoje tem 1 tarefa em 1 edifício.");
    expect(resumoDoDia([t({ estado: "feita" })], true)).toBe("Hoje já não tem tarefas por fazer.");
    expect(resumoDoDia([], false)).toBe("Neste dia não tem tarefas.");
  });

  it("o número da ocorrência à frente, sem o repetir", () => {
    const oc = { numero: "OC-7", estado: "aberta" as const, prioridade: null, tipo: null, sla_limite: null, descricao: null };
    expect(tituloComNumero({ titulo: "OC-7 · Luz", ocorrencia: oc })).toEqual({ numero: "OC-7", titulo: "Luz" });
    expect(tituloComNumero({ titulo: "Luz", ocorrencia: oc })).toEqual({ numero: "OC-7", titulo: "Luz" });
    expect(tituloComNumero({ titulo: "Hall", ocorrencia: null })).toEqual({ numero: null, titulo: "Hall" });
  });

  it("as horas do cartão", () => {
    expect(horasDaTarefa({ hora_inicio: "08:00:00", hora_fim: "16:00:00" })).toBe("08:00–16:00");
    expect(horasDaTarefa({ hora_inicio: "08:00", hora_fim: null })).toBe("desde 08:00");
    expect(horasDaTarefa({ hora_inicio: null, hora_fim: null })).toBeNull();
  });
});

describe("dias: marcar hoje e até 30 dias atrás; o futuro é só leitura", () => {
  it("podeMarcarNoDia", () => {
    expect(podeMarcarNoDia(HOJE, HOJE).marcar).toBe(true);
    expect(podeMarcarNoDia("2026-12-17", HOJE).marcar).toBe(true);
    expect(podeMarcarNoDia("2026-11-18", HOJE).marcar).toBe(true);
    const antigo = podeMarcarNoDia("2026-11-17", HOJE);
    expect(antigo.marcar).toBe(false);
    expect(antigo.porque).toMatch(/30 dias/);
    const futuro = podeMarcarNoDia("2026-12-19", HOJE);
    expect(futuro.marcar).toBe(false);
    expect(futuro.porque).toMatch(/ainda não chegou/);
    expect(podeMarcarNoDia("x", HOJE).marcar).toBe(false);
  });

  it("navegação ontem/amanhã com limites e datas entre meses e anos", () => {
    expect(navegacaoDia(HOJE, HOJE)).toEqual({ anterior: "2026-12-17", seguinte: "2026-12-19" });
    expect(navegacaoDia("2026-11-18", HOJE).anterior).toBeNull();
    expect(navegacaoDia("2027-01-17", HOJE).seguinte).toBeNull();
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDias("2027-03-01", -1)).toBe("2027-02-28");
    expect(diasEntre("2026-12-18", "2027-01-17")).toBe(30);
    expect(rotuloDia("2026-12-17", HOJE)).toBe("Ontem");
    expect(rotuloDia("2026-12-19", HOJE)).toBe("Amanhã");
    expect(rotuloDia(HOJE, HOJE)).toBe("Hoje");
  });
});

describe("o que cada tipo permite", () => {
  it("limpeza, revisão e inspeção: «Feita» com a permissão; sem ela, o porquê", () => {
    expect(acoesDaTarefa(t({ tipo: "limpeza" }), TUDO, marcar, true).principal).toBe("feita");
    expect(acoesDaTarefa(t({ tipo: "revisao" }), TUDO, marcar, true).principal).toBe("feita");
    expect(acoesDaTarefa(t({ tipo: "inspecao" }), TUDO, marcar, true).principal).toBe("feita");
    expect(acoesDaTarefa(t({ tipo: "limpeza" }), NADA, marcar, true)).toMatchObject({ principal: null, porque: expect.stringMatching(/limpezas/) });
    expect(acoesDaTarefa(t({ tipo: "inspecao" }), NADA, marcar, true)).toMatchObject({ principal: null, porque: expect.stringMatching(/inspeções/) });
  });

  it("ocorrência: Iniciar → Concluir; resolvida sem ação", () => {
    const oc = (estado: "aberta" | "em_curso" | "resolvida") => t({ tipo: "ocorrencia", ocorrencia: { numero: "OC-1", estado, prioridade: "alta", tipo: "corretiva", sla_limite: null, descricao: null } });
    expect(acoesDaTarefa(oc("aberta"), TUDO, marcar, true).principal).toBe("iniciar");
    expect(acoesDaTarefa(oc("em_curso"), TUDO, marcar, true).principal).toBe("concluir");
    expect(acoesDaTarefa(oc("resolvida"), TUDO, marcar, true).principal).toBeNull();
    expect(acoesDaTarefa(oc("aberta"), NADA, marcar, true).principal).toBeNull();
  });

  it("turno: ponto só no próprio dia; portaria com concierge_registar", () => {
    expect(acoesDaTarefa(t({ tipo: "turno" }), TUDO, marcar, true)).toMatchObject({ principal: "ponto", portaria: true });
    expect(acoesDaTarefa(t({ tipo: "turno" }), { ...TUDO, concierge_registar: false }, marcar, true).portaria).toBe(false);
    expect(acoesDaTarefa(t({ tipo: "turno" }), TUDO, podeMarcarNoDia("2026-12-17", HOJE), false).principal).toBeNull();
  });

  it("anular: só as feitas com pode_anular e registo, no dia que ainda se marca, e nunca a ocorrência", () => {
    const feita = t({ estado: "feita", pode_anular: true, registo_id: "g1" });
    expect(acoesDaTarefa(feita, TUDO, marcar, true).anular).toBe(true);
    expect(acoesDaTarefa({ ...feita, pode_anular: false }, TUDO, marcar, true).anular).toBe(false);
    expect(acoesDaTarefa({ ...feita, registo_id: null }, TUDO, marcar, true).anular).toBe(false);
    expect(acoesDaTarefa(feita, TUDO, podeMarcarNoDia("2026-10-01", HOJE), false).anular).toBe(false);
    expect(acoesDaTarefa({ ...feita, tipo: "ocorrencia" }, TUDO, marcar, true).anular).toBe(false);
  });

  it("no futuro (só leitura) nada se marca", () => {
    const a = acoesDaTarefa(t({ tipo: "limpeza" }), TUDO, podeMarcarNoDia("2026-12-20", HOJE), false);
    expect(a.principal).toBeNull();
    expect(a.porque).toMatch(/ainda não chegou/);
  });
});

describe("otimista, fotografias, ponto, SLA e entrada", () => {
  it("aplicarMudanca muda só a tarefa da chave (e o estado da ocorrência)", () => {
    const l: MeuDia = {
      dia: HOJE, hoje: HOJE, semana: [], permissoes: TUDO,
      pessoa: { pessoa_id: "p1", nome: "Ana Sá", primeiro_nome: "Ana", cargo: null, empresa: "BMClean", organization_id: "o1" },
      tarefas: [t({ chave: "a" }), t({ chave: "b", tipo: "ocorrencia", ocorrencia: { numero: "OC-1", estado: "aberta", prioridade: null, tipo: null, sla_limite: null, descricao: null } })],
    };
    const r = aplicarMudanca(l, "b", { estado: "em_curso", ocorrenciaEstado: "em_curso" }) as MeuDia;
    expect(r.tarefas[0]).toBe(l.tarefas[0]);
    expect(r.tarefas[1]).toMatchObject({ estado: "em_curso", ocorrencia: { estado: "em_curso" } });
    expect(aplicarMudanca({ sem_conta: true }, "a", { estado: "feita" })).toEqual({ sem_conta: true });
  });

  it("o caminho das fotografias", () => {
    expect(prefixoAreaTecnico({ organization_id: "o1", pessoa_id: "p1" })).toBe("area-tecnico/o1/p1/");
  });

  it("o estado do ponto", () => {
    expect(textoDoPonto([])).toEqual({ texto: "Ainda não picou hoje", dentro: false });
    expect(textoDoPonto([{ hora_local: "08:02:00", sentido: "entrada" }])).toEqual({ texto: "Entrou às 08:02", dentro: true });
    expect(textoDoPonto([{ hora_local: "16:05:00", sentido: "saida" }, { hora_local: "08:02:00", sentido: "entrada" }])).toEqual({ texto: "Saiu às 16:05", dentro: false });
  });

  it("o SLA", () => {
    const agora = Date.parse("2026-12-18T10:00:00Z");
    expect(textoSla("2026-12-18T12:00:00Z", agora)).toEqual({ texto: "SLA: faltam 2 h", tom: "medio" });
    expect(textoSla("2026-12-18T09:00:00Z", agora)).toEqual({ texto: "SLA ultrapassado há 1 h", tom: "mau" });
    expect(textoSla(null, agora)).toBeNull();
  });

  it("entrada: técnico (área sem carteira) vai para /edificios/hoje; quem vê a carteira não", () => {
    expect(vaiParaAreaTecnico((p) => p === "bmg.tecnico.area")).toBe(true);
    expect(vaiParaAreaTecnico((p) => p === "bmg.tecnico.area" || p === "bmg.edificios.ver")).toBe(false);
    expect(vaiParaAreaTecnico(() => false)).toBe(false);
  });
});
