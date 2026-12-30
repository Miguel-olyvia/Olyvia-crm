// O guia do posto (30/12/2026): o que quem está na portaria precisa de saber sem procurar. A quem ligar agora, o que fazer em cada
// situação, o dia do posto e as regras dos espaços. Vive num JSON por edifício (bmg_beta_guias). Puro, com testes.
import { eFeriado } from "@/lib/bms/feriados";
import { lerFotos, lerPassos, type FotoBms, type Passo } from "../../passos/regrasPassos";

export interface ContactoGuia { id: string; nome: string; papel: string; telefones: string[]; nota?: string }
export type DiasFaixa = "todos" | "uteis" | "descanso";
/** Um pedaço do dia em que atende alguém. `das` maior do que `ate` passa a meia-noite. Sem `ligar`: ninguém atende, e a nota diz o que fazer. */
export interface FaixaGuia { dias: DiasFaixa; das: string; ate: string; ligar: string[]; nota?: string }
export interface EscalaGuia { nome: string; faixas: FaixaGuia[] }
export type TipoSituacao = "emergencia" | "tarefa";
export interface SituacaoGuia { id: string; tipo: TipoSituacao; titulo: string; aviso?: string; passos: Passo[]; nunca?: string; ligar: string[]; porConfirmar?: string }
export interface MomentoGuia { id: string; hora: string; ate?: string; titulo: string; texto?: string }
export interface EspacoGuia { id: string; nome: string; das?: string; ate?: string; texto?: string }
export interface Guia { v: 1; contactos: ContactoGuia[]; escala: EscalaGuia | null; situacoes: SituacaoGuia[]; dia: MomentoGuia[]; espacos: EspacoGuia[]; /** Plantas, pontos-chave e painéis: o que se procura com os olhos. */ plantas: FotoBms[]; fonte?: string }

/** Em «quem ligar», quer dizer «quem estiver de serviço nesta hora». */
export const ESCALA = "escala";
export const DIAS_FAIXA: readonly { id: DiasFaixa; nome: string }[] = [{ id: "todos", nome: "Todos os dias" }, { id: "uteis", nome: "Dias úteis" }, { id: "descanso", nome: "Fins de semana e feriados" }];
export const MAX_LISTA = 60;

export const guiaVazio = (): Guia => ({ v: 1, contactos: [], escala: null, situacoes: [], dia: [], espacos: [], plantas: [] });
export const temGuia = (g: Guia | null | undefined): g is Guia => !!g && g.contactos.length + g.situacoes.length + g.dia.length + g.espacos.length + g.plantas.length + (g.escala?.faixas.length ?? 0) > 0;

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const horaValida = (h: string | null | undefined): h is string => HORA.test(h ?? "") || h === "24:00";
const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const texto = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[^\S\n]+/g, " ").trim().slice(0, max) : "");
const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object").slice(0, MAX_LISTA) : []);
const textos = (v: unknown, max: number, n = 30): string[] => (Array.isArray(v) ? v.map((x) => texto(x, max)).filter(Boolean).slice(0, n) : []);
const talvez = <K extends string>(k: K, v: string): Partial<Record<K, string>> => (v ? ({ [k]: v } as Partial<Record<K, string>>) : {});

/** O guia lido da base, sem nada que não se saiba mostrar. null: não é um guia. */
export function lerGuia(json: unknown): Guia | null {
  if (!json || typeof json !== "object" || (json as { v?: unknown }).v !== 1) return null;
  const j = json as Record<string, unknown>, id = (x: Record<string, unknown>, p: string, i: number) => texto(x.id, 40) || `${p}${i + 1}`;
  const contactos = lista(j.contactos).flatMap((x, i) => { const nome = texto(x.nome, 80); return nome ? [{ id: id(x, "c", i), nome, papel: texto(x.papel, 120), telefones: textos(x.telefones, 30, 4), ...talvez("nota", texto(x.nota, 300)) }] : []; });
  const existe = new Set([...contactos.map((c) => c.id), ESCALA]), ligar = (v: unknown) => [...new Set(textos(v, 40, 8))].filter((c) => existe.has(c));
  const e = j.escala && typeof j.escala === "object" ? (j.escala as Record<string, unknown>) : null;
  const faixas = lista(e?.faixas).flatMap((x) => (horaValida(x.das as string) && horaValida(x.ate as string) ? [{ dias: DIAS_FAIXA.find((d) => d.id === x.dias)?.id ?? "todos", das: x.das as string, ate: x.ate as string, ligar: ligar(x.ligar).filter((c) => c !== ESCALA), ...talvez("nota", texto(x.nota, 300)) }] : []));
  return {
    v: 1, contactos, escala: faixas.length ? { nome: texto(e?.nome, 60) || "Assistência", faixas } : null,
    situacoes: lista(j.situacoes).flatMap((x, i) => { const titulo = texto(x.titulo, 80); return titulo ? [{ id: id(x, "s", i), tipo: x.tipo === "tarefa" ? "tarefa" as const : "emergencia" as const, titulo, passos: lerPassos(x.passos), ligar: ligar(x.ligar), ...talvez("aviso", texto(x.aviso, 400)), ...talvez("nunca", texto(x.nunca, 400)), ...talvez("porConfirmar", texto(x.porConfirmar, 300)) }] : []; }),
    dia: lista(j.dia).flatMap((x, i) => { const titulo = texto(x.titulo, 100); return titulo && horaValida(x.hora as string) ? [{ id: id(x, "d", i), hora: x.hora as string, titulo, ...(horaValida(x.ate as string) ? { ate: x.ate as string } : {}), ...talvez("texto", texto(x.texto, 600)) }] : []; }).sort((a, b) => a.hora.localeCompare(b.hora)),
    espacos: lista(j.espacos).flatMap((x, i) => { const nome = texto(x.nome, 80); return nome ? [{ id: id(x, "e", i), nome, ...(horaValida(x.das as string) && horaValida(x.ate as string) ? { das: x.das as string, ate: x.ate as string } : {}), ...talvez("texto", texto(x.texto, 600)) }] : []; }),
    plantas: lerFotos(j.plantas),
    ...talvez("fonte", texto(j.fonte, 200)),
  };
}

export interface Instante { dia: string; hora: string; /** 1 é segunda-feira. */ diaSemana: number }
/** O dia e a hora em Lisboa, seja qual for o relógio do telemóvel. */
export function instante(d: Date): Instante {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  const dia = `${p.year}-${p.month}-${p.day}`;
  return { dia, hora: `${p.hour}:${p.minute}`, diaSemana: new Date(`${dia}T12:00:00Z`).getUTCDay() || 7 };
}
const vespera = (dia: string) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
const descanso = (dia: string) => { const s = new Date(`${dia}T12:00:00Z`).getUTCDay(); return s === 0 || s === 6 || eFeriado(dia); };
const servePara = (f: FaixaGuia, dia: string) => f.dias === "todos" || (f.dias === "descanso") === descanso(dia);
export const dentroDe = (das: string, ate: string, hora: string): boolean => { const a = minutos(das), b = minutos(ate), h = minutos(hora); return a < b ? h >= a && h < b : h >= a || h < b; };

/** Quem está de serviço agora. A madrugada pertence ao dia em que a faixa começou: na de sábado ainda vale o que começou na sexta. */
export function faixaDeAgora(e: EscalaGuia | null, t: Instante): FaixaGuia | null {
  if (!e) return null;
  const h = minutos(t.hora);
  // o próprio dia manda: num sábado às 03h00 vale a faixa do fim de semana, se a houver
  return e.faixas.find((f) => servePara(f, t.dia) && dentroDe(f.das, f.ate, t.hora) && (minutos(f.das) < minutos(f.ate) || h >= minutos(f.das)))
    ?? e.faixas.find((f) => minutos(f.das) >= minutos(f.ate) && h < minutos(f.ate) && servePara(f, vespera(t.dia))) ?? null;
}

export interface ALigar { contacto: ContactoGuia; /** Está cá por causa da hora. */ deServico: boolean }
/** A quem ligar, por ordem, já com quem está de serviço no lugar da escala. Cada pessoa aparece uma vez. */
export function aQuemLigar(g: Guia, ids: readonly string[], t: Instante): ALigar[] {
  const por = new Map(g.contactos.map((c) => [c.id, c])), f = faixaDeAgora(g.escala, t), vistos = new Set<string>();
  return ids.flatMap((id): { id: string; deServico: boolean }[] => (id === ESCALA ? (f?.ligar ?? []).map((x) => ({ id: x, deServico: true })) : [{ id, deServico: false }])).flatMap(({ id, deServico }) => {
    const contacto = por.get(id); if (!contacto || vistos.has(id)) return []; vistos.add(id); return [{ contacto, deServico }];
  });
}
/** O que diz a faixa de agora, quando a situação depende da escala. */
export const notaDaEscala = (g: Guia, ids: readonly string[], t: Instante): string | null => (ids.includes(ESCALA) ? faixaDeAgora(g.escala, t)?.nota ?? null : null);

/** Onde vai o dia: o que está a decorrer agora e o que vem a seguir (depois do último, o primeiro de amanhã). */
export function momentoDoDia(dia: readonly MomentoGuia[], t: Instante): { agora: MomentoGuia[]; aSeguir: MomentoGuia | null } {
  const agora = dia.filter((m) => m.ate && dentroDe(m.hora, m.ate, t.hora)), depois = dia.filter((m) => m.hora > t.hora);
  return { agora, aSeguir: depois[0] ?? dia.find((m) => !agora.includes(m)) ?? null };
}

export type EstadoEspaco = { aberto: boolean; texto: string } | null;
export function estadoDoEspaco(e: EspacoGuia, t: Instante): EstadoEspaco {
  if (!e.das || !e.ate) return null;
  const aberto = dentroDe(e.das, e.ate, t.hora);
  return { aberto, texto: aberto ? `Aberto até às ${horaCurta(e.ate)}` : `Abre às ${horaCurta(e.das)}` };
}
export const horaCurta = (h: string) => h.replace(":", "h");
export const descreverFaixa = (f: Pick<FaixaGuia, "dias" | "das" | "ate">) => `${DIAS_FAIXA.find((d) => d.id === f.dias)?.nome ?? ""}, ${horaCurta(f.das)} às ${horaCurta(f.ate)}`;
/** «tel:» só com o que se marca. */
export const paraMarcar = (t: string) => `tel:${t.replace(/[^\d+]/g, "")}`;

export type SeccaoGuia = "contactos" | "situacoes" | "dia" | "espacos";
/** Põe ou troca um item. Um contacto que sai deixa de estar em «quem ligar». */
export function comItem<S extends SeccaoGuia>(g: Guia, s: S, item: Guia[S][number]): Guia {
  const l = g[s] as { id: string }[], x = item as { id: string }, ha = l.some((y) => y.id === x.id);
  return lerGuia({ ...g, [s]: ha ? l.map((y) => (y.id === x.id ? x : y)) : [...l, x] })!;
}
export const semItem = (g: Guia, s: SeccaoGuia, id: string): Guia => lerGuia({ ...g, [s]: (g[s] as { id: string }[]).filter((x) => x.id !== id) })!;
export function novoId(g: Guia, s: SeccaoGuia): string { const ha = new Set((g[s] as { id: string }[]).map((x) => x.id)); let n = ha.size + 1; while (ha.has(`${s[0]}${n}`)) n++; return `${s[0]}${n}`; }
export const linhas = (t: string) => t.split("\n").map((x) => x.replace(/^\s*(?:[-•]|\d+[.)])\s*/, "").trim()).filter(Boolean);

/** Um ponto de partida para qualquer portaria: o que é igual em todo o lado. Os telefones e os horários são de cada casa. */
export function guiaDePartida(): Guia {
  const s = (id: string, titulo: string, passos: string[], x: Partial<SituacaoGuia> = {}): SituacaoGuia => ({ id, tipo: "emergencia", titulo, passos: lerPassos(passos), ligar: ["c112"], ...x });
  return {
    v: 1, escala: null, espacos: [], plantas: [],
    contactos: [{ id: "c112", nome: "112", papel: "Emergência médica, incêndio ou polícia", telefones: ["112"] }, { id: "csns", nome: "SNS 24", papel: "Quando alguém se sente mal e não é emergência", telefones: ["808 24 24 24"] }],
    situacoes: [
      s("incendio", "Alarme de incêndio", ["Ler na central a zona em alarme.", "Ver as câmaras antes de sair da portaria.", "Ir ao local confirmar se há fumo ou fogo.", "Fogo confirmado: ligar 112 e encaminhar as pessoas para as saídas.", "Falso alarme: repor a central e registar."], { nunca: "Usar os elevadores." }),
      s("elevador", "Pessoa presa no elevador", ["Falar com a pessoa e tranquilizá-la.", "Ligar para a assistência dos elevadores: morada, elevador e o que se passa.", "Se a pessoa estiver mal, ligar também 112.", "Ficar em contacto até a pessoa sair."], { nunca: "Abrir as portas ou forçar a saída." }),
      s("medica", "Emergência médica", ["Ver se o local é seguro.", "Ligar 112 e dizer a morada, o sítio exato e se a pessoa respira.", "Ficar com a pessoa e não a mover.", "Abrir o portão e deixar o caminho livre."], { nunca: "Dar medicamentos, comida ou bebida." }),
      s("agua", "Rotura ou inundação", ["Afastar as pessoas da água e da eletricidade.", "Fechar a água no passador mais próximo.", "Avisar a assistência técnica.", "Fotografar e registar."], { ligar: [] }),
      s("luz", "Falha de energia", ["Ver se há pessoas presas nos elevadores.", "Ir ao quadro e procurar o disparo. Rearmar uma só vez.", "Se voltar a disparar, chamar a assistência técnica."], { ligar: [] }),
      s("intrusao", "Pessoa suspeita", ["Observar pelas câmaras.", "Com sinais de risco, ligar 112 sem sair da portaria.", "Sem risco, perguntar com cordialidade a quem se dirige.", "Registar a hora, o local e a descrição."], { nunca: "Perseguir, reter ou tocar na pessoa." }),
      s("encomendas", "Encomendas", ["Confirmar que o residente autorizou a receção.", "Registar a data, a hora, a transportadora e o destinatário.", "Guardar e avisar o destinatário.", "No levantamento, registar quem levou, a hora e a assinatura."], { tipo: "tarefa", ligar: [] }),
      s("ronda", "Ronda", ["Ver portas, acessos, luzes e zonas comuns, de cima para baixo.", "Fotografar e registar o que estiver mal.", "Avisar quem resolve e voltar a ver na ronda seguinte."], { tipo: "tarefa", ligar: [] }),
      s("espacos", "Abrir e fechar os espaços", ["Antes de fechar, confirmar que não fica ninguém lá dentro.", "Trancar, testar a porta e devolver a chave ao sítio.", "Registar a hora."], { tipo: "tarefa", ligar: [] }),
      s("reservas", "Reservas", ["Ver se o espaço está livre.", "Registar quem, o dia, a hora e a duração.", "Pedir confirmação no próprio dia."], { tipo: "tarefa", ligar: [] }),
      s("relatorio", "Relatório do dia", ["Juntar ocorrências, avarias novas e quem veio trabalhar, com as horas.", "Anexar fotografias.", "Enviar mesmo quando não houve nada, a dizer isso."], { tipo: "tarefa", ligar: [] }),
      s("chaves", "Chaves", ["Registar a chave, quem a leva e a hora.", "Confirmar a devolução no próprio dia.", "Na passagem de turno, contar as chaves."], { tipo: "tarefa", ligar: [] }),
    ],
    dia: [
      { id: "d1", hora: "08:00", titulo: "Passagem de turno", texto: "Recados, chaves, encomendas e trabalhos a decorrer." }, { id: "d2", hora: "10:00", titulo: "Ronda de conservação", texto: "De cima para baixo. O que estiver mal regista-se logo." },
      { id: "d3", hora: "19:30", titulo: "Relatório do dia", texto: "Envia-se mesmo quando não houve nada." }, { id: "d4", hora: "20:00", titulo: "Passagem de turno" },
    ],
  };
}
