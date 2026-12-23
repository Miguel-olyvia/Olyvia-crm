// BMG-Services (18/12): as regras puras da «Área do técnico» (o servidor volta a verificar tudo; aqui só se ordena, agrupa e explica):
//  - ordem: os atrasos em cima; depois os turnos pela hora; depois o resto (em curso primeiro, depois pela hora e pelo tipo);
//  - as feitas vão para «Terminadas hoje»;
//  - marcar só em dias de hoje até 30 dias atrás; o futuro é só leitura;
//  - o que cada tipo permite: limpeza/revisão/inspeção «Feita», ocorrência «Iniciar» → «Concluir», turno «Entrar/Sair» (ponto do RH).
import type { PermissoesAreaTecnico, TarefaTecnico, TipoTarefaTecnico } from "@/hooks/bmg/tiposAreaTecnico";

/** Até quantos dias atrás ainda se marca uma tarefa. */
export const DIAS_PARA_TRAS = 30;
/** Até quantos dias à frente se pode ver (só leitura). */
export const DIAS_PARA_A_FRENTE = 30;

export const ROTULO_TIPO_TAREFA: Record<TipoTarefaTecnico, string> = {
  turno: "Turno", limpeza: "Limpeza", ocorrencia: "Ocorrência", revisao: "Revisão", inspecao: "Inspeção",
};

/** A cor de cada tipo (faixa e ícone do cartão), no espírito das cores dos serviços (BMConcierge, BMClean, BM24). */
export const COR_TIPO_TAREFA: Record<TipoTarefaTecnico, { faixa: string; suave: string; texto: string }> = {
  turno: { faixa: "#7c5ce0", suave: "bg-[#7c5ce0]/10", texto: "text-[#5b3fc4] dark:text-[#b9a8ff]" },
  limpeza: { faixa: "#0ea5a4", suave: "bg-[#0ea5a4]/10", texto: "text-[#0b7f7e] dark:text-[#6ee7e6]" },
  ocorrencia: { faixa: "#e0483e", suave: "bg-[#e0483e]/10", texto: "text-[#b8322a] dark:text-[#ff9c94]" },
  revisao: { faixa: "#4462ff", suave: "bg-[#4462ff]/10", texto: "text-[#2f4be0] dark:text-[#b3beff]" },
  inspecao: { faixa: "#d97706", suave: "bg-[#d97706]/10", texto: "text-[#a65b05] dark:text-[#fcc66b]" },
};

const ORDEM_TIPO: Record<TipoTarefaTecnico, number> = { turno: 0, ocorrencia: 1, revisao: 2, inspecao: 3, limpeza: 4 };

/** «08:00» de «08:00:00» (ou null). */
/** O título com o número da ocorrência à frente, sem o repetir (o servidor já o põe em «OC-7 · Título»). */
export function tituloComNumero(t: Pick<TarefaTecnico, "titulo" | "ocorrencia">): { numero: string | null; titulo: string } {
  const n = t.ocorrencia?.numero ?? null;
  if (!n) return { numero: null, titulo: t.titulo };
  const resto = t.titulo.startsWith(n) ? t.titulo.slice(n.length).replace(/^\s*·\s*/, "") : t.titulo;
  return { numero: n, titulo: resto || t.titulo };
}

export const hhmm = (h: string | null | undefined): string | null => (h ? h.slice(0, 5) : null);

/** «08:00–16:00», «desde 08:00» ou null. */
export function horasDaTarefa(t: Pick<TarefaTecnico, "hora_inicio" | "hora_fim">): string | null {
  const a = hhmm(t.hora_inicio), b = hhmm(t.hora_fim);
  if (a && b) return `${a}–${b}`;
  if (a) return `desde ${a}`;
  if (b) return `até ${b}`;
  return null;
}

const chaveHora = (t: Pick<TarefaTecnico, "hora_inicio">) => hhmm(t.hora_inicio) ?? "99:99";

/** A ordem dos cartões: turnos pela hora; depois o resto, com as em curso primeiro, pela hora, pelo tipo e pelo título. */
export function compararTarefas(a: TarefaTecnico, b: TarefaTecnico): number {
  const ta = a.tipo === "turno" ? 0 : 1, tb = b.tipo === "turno" ? 0 : 1;
  if (ta !== tb) return ta - tb;
  if (ta === 0) return chaveHora(a).localeCompare(chaveHora(b)) || a.titulo.localeCompare(b.titulo, "pt");
  // 18/12: as devolvidas para correção à cabeça, depois as em curso
  const rank = (t: TarefaTecnico) => (t.estado === "corrigir" ? -1 : t.estado === "em_curso" ? 0 : 1);
  const ca = rank(a), cb = rank(b);
  return ca - cb
    || chaveHora(a).localeCompare(chaveHora(b))
    || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo]
    || (a.edificio_nome ?? "").localeCompare(b.edificio_nome ?? "", "pt")
    || a.titulo.localeCompare(b.titulo, "pt");
}

export interface GruposTarefas {
  /** 18/12: devolvidas por quem valida, com o motivo (vermelho, à cabeça). */
  corrigir: TarefaTecnico[];
  /** Por fazer ou em curso, em atraso (âmbar, em cima). */
  atrasadas: TarefaTecnico[];
  /** Por fazer ou em curso, do dia. */
  doDia: TarefaTecnico[];
  /** Feitas («Terminadas hoje»), a mais recente primeiro. */
  feitas: TarefaTecnico[];
}

export function agruparTarefas(tarefas: readonly TarefaTecnico[]): GruposTarefas {
  const abertas = tarefas.filter((t) => t.estado !== "feita").sort(compararTarefas);
  const feitas = tarefas.filter((t) => t.estado === "feita")
    .sort((a, b) => (b.feita_em ?? "").localeCompare(a.feita_em ?? "") || compararTarefas(a, b));
  const corrigir = abertas.filter((t) => t.estado === "corrigir");
  const resto = abertas.filter((t) => t.estado !== "corrigir");
  return { corrigir, atrasadas: resto.filter((t) => t.atraso), doDia: resto.filter((t) => !t.atraso), feitas };
}

/** A tarefa da barra «Agora»: a primeira a corrigir, senão a primeira em atraso, senão a que está em curso, senão a próxima por fazer. */
export function tarefaAgora(g: GruposTarefas): { t: TarefaTecnico; depois: number } | null {
  const fila = [...(g.corrigir ?? []), ...g.atrasadas, ...g.doDia];
  if (!fila.length) return null;
  // 23/12: a que está a contar é sempre a de agora
  const t = fila.find((x) => x.tempo?.a_contar_desde) ?? g.corrigir?.[0] ?? g.atrasadas[0] ?? fila.find((x) => x.estado === "em_curso") ?? fila[0]!;
  return { t, depois: fila.length - 1 };
}

/** «Hoje tem 5 tarefas em 3 edifícios» (por fazer e em curso). */
export function resumoDoDia(tarefas: readonly TarefaTecnico[], ehHoje: boolean): string {
  const abertas = tarefas.filter((t) => t.estado !== "feita");
  const quando = ehHoje ? "Hoje tem" : "Neste dia tem";
  if (!abertas.length) return tarefas.length ? `${ehHoje ? "Hoje" : "Neste dia"} já não tem tarefas por fazer.` : `${ehHoje ? "Hoje" : "Neste dia"} não tem tarefas.`;
  const ed = new Set(abertas.map((t) => t.edificio_id ?? t.edificio_nome ?? "")).size;
  return `${quando} ${abertas.length} ${abertas.length === 1 ? "tarefa" : "tarefas"} em ${ed} ${ed === 1 ? "edifício" : "edifícios"}.`;
}

export const saudacao = (h: number) => (h < 12 ? "Bom dia" : h < 20 ? "Boa tarde" : "Boa noite");

/* ------------------------------------------------------------------ datas ------------------------------------------------------------------ */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const utc = (iso: string) => { const [a, m, d] = iso.split("-").map(Number); return Date.UTC(a!, (m ?? 1) - 1, d ?? 1); };

/** Dias de `de` até `ate` (positivo se `ate` é depois). */
export const diasEntre = (de: string, ate: string): number => Math.round((utc(ate) - utc(de)) / 86_400_000);

export function somarDias(iso: string, n: number): string {
  const d = new Date(utc(iso) + n * 86_400_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** O dia de hoje no fuso local (YYYY-MM-DD). */
export function hojeLocal(agora: Date = new Date()): string {
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
}

export type PortaDia = { marcar: true; porque: "" } | { marcar: false; porque: string };

/** Pode marcar tarefas neste dia? Hoje e até 30 dias atrás; o futuro e o que é mais antigo são só leitura. */
export function podeMarcarNoDia(dia: string, hoje: string): PortaDia {
  if (!ISO.test(dia) || !ISO.test(hoje)) return { marcar: false, porque: "Dia inválido." };
  const d = diasEntre(hoje, dia);
  if (d > 0) return { marcar: false, porque: "Este dia ainda não chegou: só para ver o que vem aí." };
  if (d < -DIAS_PARA_TRAS) return { marcar: false, porque: `Só se marcam tarefas até ${DIAS_PARA_TRAS} dias atrás.` };
  return { marcar: true, porque: "" };
}

/** Os limites da navegação ontem/amanhã. */
export function navegacaoDia(dia: string, hoje: string): { anterior: string | null; seguinte: string | null } {
  const d = diasEntre(hoje, dia);
  return {
    anterior: d - 1 >= -DIAS_PARA_TRAS ? somarDias(dia, -1) : null,
    seguinte: d + 1 <= DIAS_PARA_A_FRENTE ? somarDias(dia, 1) : null,
  };
}

/** «Hoje», «Ontem», «Amanhã» ou «terça, 15 de dezembro». */
export function rotuloDia(dia: string, hoje: string): string {
  const d = diasEntre(hoje, dia);
  if (d === 0) return "Hoje";
  if (d === -1) return "Ontem";
  if (d === 1) return "Amanhã";
  const [a, m, x] = dia.split("-").map(Number);
  return new Date(a!, (m ?? 1) - 1, x ?? 1).toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" });
}

/** A letra e o número do dia para a mini-semana («S», 15). */
export function diaCurto(dia: string): { letra: string; n: number } {
  const [a, m, x] = dia.split("-").map(Number);
  const dt = new Date(a!, (m ?? 1) - 1, x ?? 1);
  return { letra: "DSTQQSS"[dt.getDay()]!, n: dt.getDate() };
}

/* ------------------------------------------------------------------ ações ------------------------------------------------------------------ */

export type AcaoPrincipal = "feita" | "iniciar" | "concluir" | "ponto" | "comecar" | "retomar" | "pausar";

export interface AcoesTarefa {
  /** O botão principal do cartão (null = nenhum). */
  principal: AcaoPrincipal | null;
  /** 23/12: o segundo botão (o tempo: pausar, retomar; ou marcar logo como feita). */
  segunda?: AcaoPrincipal;
  /** Porque não há (ou está desativado) o principal. */
  porque: string;
  /** Mostrar «Anular» (só nas feitas com pode_anular e no dia que ainda se marca). */
  anular: boolean;
  /** Atalhos da portaria (encomendas e visitas) no turno. */
  portaria: boolean;
}

const ROTULO_ACAO: Record<AcaoPrincipal, string> = { feita: "Feita", iniciar: "Iniciar", concluir: "Concluir", ponto: "Entrar / Sair", comecar: "Comecei", retomar: "Retomar", pausar: "Pausar" };
export const rotuloAcao = (a: AcaoPrincipal) => ROTULO_ACAO[a];

/** O que cada tipo de tarefa permite a quem a vê, no dia `porta`. */
export function acoesDaTarefa(t: Pick<TarefaTecnico, "tipo" | "estado" | "pode_anular" | "registo_id" | "ocorrencia" | "tempo">, perm: PermissoesAreaTecnico, porta: PortaDia, ehHoje: boolean): AcoesTarefa {
  const nada = (porque: string): AcoesTarefa => ({ principal: null, porque, anular: false, portaria: false });
  if (t.tipo === "turno") {
    // o ponto e a portaria são de agora: só no próprio dia
    if (!ehHoje) return nada(porta.marcar ? "O ponto regista-se no próprio dia." : porta.porque);
    return { principal: "ponto", porque: "", anular: false, portaria: perm.concierge_registar };
  }
  if (t.estado === "feita") {
    const anular = porta.marcar && t.pode_anular && !!t.registo_id && t.tipo !== "ocorrencia";
    return { principal: null, porque: "", anular, portaria: false };
  }
  if (!porta.marcar) return nada(porta.porque);
  // 23/12: o tempo conta-se só no próprio dia; começar é opcional (um servidor sem `tempo` fica como antes)
  const comTempo = (feita: "feita" | "concluir"): AcoesTarefa => {
    const a = { principal: feita as AcaoPrincipal, porque: "", anular: false, portaria: false };
    if (!ehHoje || t.tempo === undefined) return a;
    if (t.tempo?.a_contar_desde) return { ...a, segunda: "pausar" };
    const outra: AcaoPrincipal = t.tempo ? "retomar" : "comecar";
    return feita === "concluir" ? { ...a, segunda: outra } : { ...a, principal: outra, segunda: feita };
  };
  if (t.tipo === "limpeza") return perm.limpeza_registar ? comTempo("feita") : nada("Sem permissão para registar limpezas.");
  if (t.tipo === "revisao" || t.tipo === "inspecao") {
    return perm.manutencao_registar ? comTempo("feita") : nada("Sem permissão para registar revisões e inspeções.");
  }
  // ocorrência
  if (!perm.ocorrencias_executar) return nada("Sem permissão para executar ocorrências.");
  const e = t.ocorrencia?.estado ?? (t.estado === "em_curso" ? "em_curso" : "aberta");
  // 18/12: a ocorrência devolvida para correção volta a poder ser concluída
  if (t.estado === "corrigir") return comTempo("concluir");
  if (e === "resolvida") return nada("A ocorrência já está resolvida.");
  return e === "em_curso" ? comTempo("concluir") : { principal: "iniciar", porque: "", anular: false, portaria: false };
}

/* ------------------------------------------------------------------ ligações ------------------------------------------------------------------ */

export const urlMapa = (morada: string): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(morada)}`;
export const urlTelefone = (tel: string): string => `tel:${tel.replace(/[^\d+]/g, "")}`;

/** O tempo até ao SLA («faltam 3 h», «ultrapassado há 2 h») e o tom. */
export function textoSla(limite: string | null | undefined, agora: number = Date.now()): { texto: string; tom: "bom" | "medio" | "mau" } | null {
  if (!limite) return null;
  const ms = new Date(limite).getTime() - agora;
  if (!Number.isFinite(ms)) return null;
  const h = Math.abs(ms) / 3_600_000;
  const t = h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} dias`;
  if (ms < 0) return { texto: `SLA ultrapassado há ${t}`, tom: "mau" };
  return { texto: `SLA: faltam ${t}`, tom: h < 4 ? "medio" : "bom" };
}
