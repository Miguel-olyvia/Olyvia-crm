// A Agenda à mão (30/12/2026): filtrar por várias empresas e vários clientes, ver num só cartão os técnicos da mesma tarefa, saber para onde
// se pode arrastar, e trocar um técnico por outro. Regras puras, testadas em regrasTrabalhos.test.ts. A base confirma sempre.
import type { Tarefa, TecnicoBeta } from "@/lib/bms/tiposOperacao";
import { conflitosDoTecnico, diaLisboa, horaLisboa, inicioDiaLisboa, minutosLisboa, podeMudarTecnico, textoIntervalo } from "../tarefas/regrasTarefas";
import { LINHA_POR_ATRIBUIR, linhaDaTarefa } from "./regrasAgendaBms";

/* ------------------------------------------------ vários técnicos na mesma tarefa ------------------------------------------------ */

const DE_QUANTOS = /\s*\((\d{1,2}) de (\d{1,2})\)\s*$/;
/** «Limpeza (1 de 2)» → «Limpeza». */
export const tituloSemNumero = (titulo: string): string => titulo.replace(DE_QUANTOS, "") || titulo;

type DaEquipa = Pick<Tarefa, "edificio_id" | "ativo_id" | "servico" | "titulo" | "inicio_previsto" | "duracao_min">;
/** Cada técnico tem a sua linha na base. As que são o mesmo trabalho, no mesmo sítio e à mesma hora, mostram-se juntas. */
export const chaveTrabalho = (t: DaEquipa): string =>
  [t.edificio_id, t.ativo_id ?? "", t.servico, new Date(t.inicio_previsto).getTime(), t.duracao_min, tituloSemNumero(t.titulo).toLowerCase()].join("|");

export function equipas<T extends DaEquipa & Pick<Tarefa, "estado">>(tarefas: readonly T[]): Map<string, T[]> {
  const mapa = new Map<string, T[]>();
  for (const t of tarefas) {
    if (t.estado === "cancelada") continue;
    const k = chaveTrabalho(t), l = mapa.get(k);
    if (l) l.push(t); else mapa.set(k, [t]);
  }
  return mapa;
}

export interface Cartao { chave: string; /** As desta casa da agenda (na linha «Por atribuir» podem ser várias). */ tarefas: Tarefa[]; lugares: number; ocupados: number; /** Quem mais vai. */ outros: string[] }
export function emCartoes(lista: readonly Tarefa[], porEquipa: ReadonlyMap<string, readonly Tarefa[]>): Cartao[] {
  const mapa = new Map<string, Cartao>();
  for (const t of lista) {
    const k = chaveTrabalho(t), junto = `${k}|${linhaDaTarefa(t)}|${t.estado}`, ja = mapa.get(junto);
    if (ja) { ja.tarefas.push(t); continue; }
    const todos = porEquipa.get(k) ?? [t];
    mapa.set(junto, {
      chave: junto, tarefas: [t], lugares: Math.max(1, todos.length), ocupados: todos.filter((x) => x.tecnico_pessoa_id).length,
      outros: todos.filter((x) => x.tecnico_pessoa_id && x.tecnico_pessoa_id !== t.tecnico_pessoa_id).map((x) => x.tecnico_nome ?? "Técnico"),
    });
  }
  return [...mapa.values()];
}

/* ------------------------------------------------ filtros ------------------------------------------------ */

export type Quem = "todas" | "sem" | "com";
export interface FiltroAgenda { empresas: readonly string[]; clientes: readonly string[]; quem: Quem }

/** Do endereço: «a,b,c» sem repetidos nem vazios. */
export const lerLista = (v: string | null): string[] => [...new Set((v ?? "").split(",").map((x) => x.trim()).filter(Boolean))];

/** A empresa de uma tarefa é a do técnico; sem técnico, a que o serviço sugere. */
export const empresaDaTarefa = (t: Pick<Tarefa, "tecnico_pessoa_id" | "empresa_responsavel_id">, doTecnico: ReadonlyMap<string, string>): string | null =>
  (t.tecnico_pessoa_id ? doTecnico.get(t.tecnico_pessoa_id) : undefined) ?? t.empresa_responsavel_id;

export function passaNoFiltro(t: Pick<Tarefa, "cliente_id" | "tecnico_pessoa_id" | "empresa_responsavel_id">, f: FiltroAgenda, doTecnico: ReadonlyMap<string, string>): boolean {
  if (f.quem !== "todas" && (f.quem === "com") !== !!t.tecnico_pessoa_id) return false;
  if (f.clientes.length && !f.clientes.includes(t.cliente_id)) return false;
  if (!f.empresas.length) return true;
  const e = empresaDaTarefa(t, doTecnico);
  return !!e && f.empresas.includes(e);
}

export interface Opcao { id: string; nome: string; n?: number }
/** Os clientes com trabalho à vista (e os já escolhidos, mesmo sem trabalho), por nome. */
export function opcoesClientes(tarefas: readonly Pick<Tarefa, "cliente_id">[], nomes: ReadonlyMap<string, string>, escolhidos: readonly string[]): Opcao[] {
  const n = new Map<string, number>(escolhidos.map((id) => [id, 0]));
  for (const t of tarefas) n.set(t.cliente_id, (n.get(t.cliente_id) ?? 0) + 1);
  return [...n].map(([id, q]) => ({ id, nome: nomes.get(id) ?? "Cliente", n: q })).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
}

/** Uma escolha: «Clientes». Com algumas: «BMClean», «BMClean e BM24», «3 clientes». */
export function resumoEscolha(escolhidos: readonly string[], opcoes: readonly Opcao[], todos: string, muitos: string): string {
  if (!escolhidos.length) return todos;
  const nomes = escolhidos.map((id) => opcoes.find((o) => o.id === id)?.nome).filter((x): x is string => !!x);
  if (escolhidos.length === 1) return nomes[0] ?? `1 ${muitos.replace(/s$/, "")}`;
  return escolhidos.length === 2 && nomes.length === 2 && nomes.join("").length < 24 ? `${nomes[0]} e ${nomes[1]}` : `${escolhidos.length} ${muitos}`;
}

/* ------------------------------------------------ arrastar ------------------------------------------------ */

/** O instante de um dia de Lisboa a tantos minutos da meia-noite. Acerta também nos dias em que muda a hora. */
export function instante(dia: string, minutos: number): string {
  const base = inicioDiaLisboa(dia).getTime() + minutos * 60_000, desvio = minutos - minutosLisboa(new Date(base));
  return new Date(base + (Math.abs(desvio) <= 60 ? desvio * 60_000 : 0)).toISOString();
}

export interface Alvo { linha: string; dia: string; /** Só na vista do dia. */ minutos?: number }
export interface Mudanca { ids: string[]; /** Mudou o dia ou a hora: o início novo de cada uma. */ dia: string | null; hora: string | null; trocar: boolean; pessoa: string | null }

/**
 * O que muda ao largar um cartão. Para um técnico vai uma só tarefa (cada técnico ocupa um lugar); na linha «Por atribuir» vão todas as do cartão.
 * Null: ficou onde estava.
 */
export function mudancaAoLargar(tarefas: readonly Tarefa[], alvo: Alvo): Mudanca | null {
  const t = tarefas[0];
  if (!t) return null;
  const trocar = linhaDaTarefa(t) !== alvo.linha, dia = diaLisboa(t.inicio_previsto) !== alvo.dia ? alvo.dia : null;
  const hora = alvo.minutos != null && alvo.minutos !== minutosLisboa(t.inicio_previsto) ? `${String(Math.floor(alvo.minutos / 60)).padStart(2, "0")}:${String(alvo.minutos % 60).padStart(2, "0")}` : null;
  if (!trocar && !dia && !hora) return null;
  const pessoa = alvo.linha === LINHA_POR_ATRIBUIR ? null : alvo.linha;
  return { ids: (pessoa ? [t] : tarefas).map((x) => x.id), dia, hora, trocar, pessoa: trocar ? pessoa : t.tecnico_pessoa_id };
}

export const emMinutos = (hora: string): number => { const [h, m] = hora.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };

/** A tarefa como fica depois da mudança, para o ecrã não esperar pela base. */
export function comMudanca<T extends Tarefa>(t: T, m: Mudanca, nome: string | null): T {
  if (!m.ids.includes(t.id)) return t;
  const inicio_previsto = m.dia || m.hora ? instante(m.dia ?? diaLisboa(t.inicio_previsto), m.hora ? emMinutos(m.hora) : minutosLisboa(t.inicio_previsto)) : t.inicio_previsto;
  if (!m.trocar) return { ...t, inicio_previsto };
  return { ...t, inicio_previsto, tecnico_pessoa_id: m.pessoa, tecnico_nome: m.pessoa ? nome : null, estado: m.pessoa ? "atribuida" : "por_atribuir" };
}

/** Desfazer: a mesma tarefa como estava antes. */
export function aoContrario(t: Tarefa, m: Mudanca): Mudanca {
  return { ids: [...m.ids], dia: m.dia ? diaLisboa(t.inicio_previsto) : null, hora: m.hora ? horaLisboa(t.inicio_previsto) : null, trocar: m.trocar, pessoa: t.tecnico_pessoa_id };
}

export interface Sabe { tarefas: readonly Tarefa[]; /** `pessoa|dia` → ausência. */ ausencias: ReadonlyMap<string, "dia" | "parcial">; tecnicos: ReadonlyMap<string, TecnicoBeta>; hoje: string; /** Uma base antiga só troca de técnico. */ soTecnico?: boolean }
/** Porque é que o cartão não pode ficar ali. Null: pode. */
export function porqueNao(tarefas: readonly Tarefa[], alvo: Alvo, s: Sabe): string | null {
  const m = mudancaAoLargar(tarefas, alvo), t = tarefas[0];
  if (!m || !t) return null;
  if (s.soTecnico && (m.dia || m.hora)) return "Para mudar o dia ou a hora falta correr o «BMG 60».";
  if (m.dia && m.dia < s.hoje) return "Esse dia já passou.";
  if (alvo.linha === LINHA_POR_ATRIBUIR) return null;
  if (!s.tecnicos.has(alvo.linha)) return "Já não está na lista de técnicos.";
  if (s.ausencias.get(`${alvo.linha}|${alvo.dia}`) === "dia") return "Está ausente nesse dia.";
  const c = conflitosDoTecnico({ id: t.id, inicio_previsto: comMudanca(t, m, null).inicio_previsto, duracao_min: t.duracao_min }, alvo.linha, s.tarefas)[0];
  return c ? `Ocupado ${textoIntervalo(c)}.` : null;
}

/** Na vista do dia, arrastar para o lado muda a hora, de meia em meia hora. Um desvio pequeno da mão não conta. */
export function minutosAoArrastar(t: Pick<Tarefa, "inicio_previsto">, deltaX: number, pxPorMinuto: number): number {
  const agora = minutosLisboa(t.inicio_previsto);
  if (pxPorMinuto <= 0 || Math.abs(deltaX) < Math.max(28, 22 * pxPorMinuto)) return agora;
  return Math.min(Math.max(Math.round((agora + deltaX / pxPorMinuto) / 30) * 30, 0), 23 * 60 + 30);
}

/* ------------------------------------------------ substituir ------------------------------------------------ */

export interface Substituicao { passam: Tarefa[]; ficam: { tarefa: Tarefa; motivo: string }[] }
/** As tarefas por começar de quem sai que quem entra pode fazer; as outras ficam como estão, com o motivo. */
export function planoSubstituir(sai: string, entra: string, tarefas: readonly Tarefa[], s: Omit<Sabe, "tarefas">): Substituicao {
  const r: Substituicao = { passam: [], ficam: [] };
  let conta: Tarefa[] = [...tarefas];
  for (const t of [...tarefas].filter((x) => x.tecnico_pessoa_id === sai && podeMudarTecnico(x)).sort((a, b) => a.inicio_previsto.localeCompare(b.inicio_previsto))) {
    const alvo = { linha: entra, dia: diaLisboa(t.inicio_previsto) }, motivo = porqueNao([t], alvo, { ...s, tarefas: conta });
    if (motivo) { r.ficam.push({ tarefa: t, motivo }); continue; }
    r.passam.push(t);
    conta = conta.map((x) => (x.id === t.id ? { ...x, tecnico_pessoa_id: entra, estado: "atribuida" } : x));
  }
  return r;
}

/** Quem tem trabalho à vista primeiro; depois os livres. Dentro de cada grupo fica a ordem que já vinha. */
export const comTrabalhoPrimeiro = <T extends { id: string }>(linhas: readonly T[], ocupadas: ReadonlySet<string>): T[] => [...linhas.filter((l) => ocupadas.has(l.id)), ...linhas.filter((l) => !ocupadas.has(l.id))];
