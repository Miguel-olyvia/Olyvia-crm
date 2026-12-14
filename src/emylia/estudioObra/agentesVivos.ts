// 14/12 (Rúben: «precisamos de dar mais vida a esta secção, não parecem agentes»). A parte pura dos agentes vivos no Estúdio da obra:
// o estado de cada agente (a vigiar, encontrou, pede decisão, aplica sozinho, em pausa, só observa), a frase do que encontrou (as
// propostas parecidas juntas: «14 tarefas por validar»), o que fez por último e o que espera do gestor. Usa só o que já está na página
// (as propostas que a página calcula e o obra.agentes que o robô grava): nenhuma leitura nova à base.
import { tipoDaProposta } from "../cerebro/painelCerebro";
import { AGENTES, degrauDe, modoDa, pausaDe, prazoDoDegrau2, type AgenteId, type EstadoAgentes, type FeitoAgente, type Proposta } from "./agentes";

export type EstadoAgente = "pede" | "prazo" | "encontrou" | "vigia" | "pausa" | "observa";

export interface GrupoAgente { tipo: string; n: number; propostas: Proposta[] }

export interface AgenteVivo {
  id: AgenteId; nome: string; cor: string; vigia: string;
  estado: EstadoAgente;
  /** o estado em poucas palavras («A vigiar», «Pede 2 decisões», «Aplica sozinho hoje às 18:00») */
  rotulo: string;
  /** o que encontrou, numa frase (ou o que está a vigiar) */
  frase: string;
  /** o que fez por último (aplicou sozinho ou aceite pelo gestor), sem os desfeitos */
  fez: FeitoAgente | null;
  propostas: Proposta[];
  /** as que pedem decisão ou se aplicam sozinhas, pela ordem a tratar */
  aTratar: Proposta[];
  grupos: GrupoAgente[];
}

const hora = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** «hoje às 18:00», «amanhã às 18:00» ou «seg às 18:00». */
export function quandoCurto(d: Date, agora: Date): string {
  const amanha = new Date(agora); amanha.setDate(amanha.getDate() + 1);
  if (d.toDateString() === agora.toDateString()) return `hoje às ${hora(d)}`;
  if (d.toDateString() === amanha.toDateString()) return `amanhã às ${hora(d)}`;
  return `${SEM[d.getDay()]} às ${hora(d)}`;
}
/** Há quanto tempo, em palavras curtas («agora», «há 5 min», «há 2 h», «ontem», «há 3 dias»). */
export function haQuanto(iso: string, agora: Date): string {
  const ms = agora.getTime() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 60_000) return "agora";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const dias = Math.floor(h / 24);
  return dias === 1 ? "ontem" : `há ${dias} dias`;
}

/** O robô do servidor (pg_cron, função agentes-obra) corre aos 20 e aos 50 minutos de cada hora: a próxima volta depois de `agora`. */
export function proximaVoltaServidor(agora: Date): Date {
  const d = new Date(agora);
  d.setSeconds(0, 0);
  const m = d.getMinutes();
  if (m < 20) d.setMinutes(20);
  else if (m < 50) d.setMinutes(50);
  else { d.setHours(d.getHours() + 1); d.setMinutes(20); }
  return d;
}

/** O nome de um grupo de propostas com a contagem, como se lê («14 tarefas por validar», «1 tarefa atrasada»). */
export function fraseDoGrupo(g: GrupoAgente): string {
  if (g.n === 1) return g.propostas[0].titulo;
  const t = g.tipo.charAt(0).toLowerCase() + g.tipo.slice(1);
  return `${g.n} ${t}`;
}

const PESO = { pede: 0, prazo: 1, ja: 2, ver: 3 } as const;

/** O estado de cada um dos seis agentes nesta obra, agora. */
export function agentesVivos(propostas: Proposta[], e: EstadoAgentes | undefined, agora = new Date()): AgenteVivo[] {
  return AGENTES.map((a) => {
    const P = propostas.filter((x) => x.agente === a.id)
      .sort((x, y) => PESO[modoDa(x, e, agora)] - PESO[modoDa(y, e, agora)]);
    const modos = P.map((x) => modoDa(x, e, agora));
    const pede = P.filter((_, i) => modos[i] === "pede"), prazo = P.filter((_, i) => modos[i] === "prazo" || modos[i] === "ja");
    const aTratar = [...pede, ...prazo];
    const m = new Map<string, GrupoAgente>();
    for (const x of P) { const t = tipoDaProposta(x.titulo), g = m.get(t); if (g) { g.n++; g.propostas.push(x); } else m.set(t, { tipo: t, n: 1, propostas: [x] }); }
    const grupos = [...m.values()];
    const fez = (e?.feitos ?? []).find((f) => f.agente === a.id && !f.desfeito) ?? null;
    const pausa = pausaDe(e, a.id, agora);
    const g = degrauDe(e, a.id);
    const frase = grupos.length ? grupos.slice(0, 2).map(fraseDoGrupo).join(" · ") + (grupos.length > 2 ? ` · mais ${grupos.length - 2}` : "") : `Tudo em ordem: ${a.vigia}.`;
    let estado: EstadoAgente, rotulo: string;
    if (pede.length) {
      estado = pausa && pede.some((x) => x.auto) ? "pausa" : "pede";
      rotulo = estado === "pausa" ? `Em pausa até ${quandoCurto(pausa!, agora)}` : `Pede ${pede.length} ${pede.length === 1 ? "decisão" : "decisões"}`;
    } else if (prazo.length) {
      estado = "prazo";
      const v = e?.vistos?.[prazo[0].id];
      rotulo = modos.includes("ja") ? "A aplicar" : v ? `Aplica sozinho ${quandoCurto(prazoDoDegrau2(v), agora)}` : "Aplica sozinho às 18:00";
    } else if (P.length) { estado = "encontrou"; rotulo = `Encontrou ${P.length} ${P.length === 1 ? "coisa" : "coisas"}`; }
    else if (g === 0) { estado = "observa"; rotulo = "A observar"; }
    else { estado = "vigia"; rotulo = "A vigiar"; }
    return { id: a.id, nome: a.nome, cor: a.cor, vigia: a.vigia, estado, rotulo, frase, fez, propostas: P, aTratar, grupos };
  });
}

/** As propostas de validar tarefas (uma por tarefa feita): no resumo juntam-se num só pedido («Validar 14 tarefas»). */
export const eValidacao = (x: Proposta) => /^validar-\d+$/.test(x.id);
