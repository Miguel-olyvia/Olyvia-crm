// 9/12/2026 (Rúben: «precisamos também de ter uma tab de observações das obras no Estúdio da gestão da obra, e nas observações em vez de ter
// tudo corrido temos secções com problemas etc, e transportar todo o histórico para a Olyvia»). As observações da obra são as linhas do
// diário que não são horas, fotografias nem validações: as ocorrências, as notas e os marcos, as da equipa na Olyvia e as que vieram do
// Infraspeak (quem «Infraspeak · <autor>», texto «Infraspeak: [etiquetas] … Pedido N», 9/12). Cada uma cai numa secção: a que a linha
// traz (`sec`), as etiquetas do Infraspeak, ou o tipo da linha. Sem React (o ecrã é ObservacoesObra.tsx).
import type { Negocio } from "../motor";
import type { EntradaDiario } from "../obraOps";
import { dataDoTexto } from "../obraCliente";

export type SecObs = "problemas" | "retificacoes" | "material" | "atrasos" | "cliente" | "calendario" | "notas";

/** As secções, pela ordem do ecrã (os problemas primeiro). */
export const SECOES_OBS: readonly { id: SecObs; nome: string; desc: string }[] = [
  { id: "problemas", nome: "Problemas e incidências", desc: "Reclamações, incidências e o que correu mal." },
  { id: "retificacoes", nome: "Retificações", desc: "O que ficou por acabar ou teve de ser refeito." },
  { id: "material", nome: "Material e fornecedores", desc: "Faltas, trocas e entregas." },
  { id: "atrasos", nome: "Atrasos e esperas", desc: "O que parou a obra e porquê." },
  { id: "cliente", nome: "Cliente", desc: "Pedidos e conversas com o cliente." },
  { id: "calendario", nome: "Calendarização e histórico", desc: "Início, pausas, reagendamentos e o que mudou no plano." },
  { id: "notas", nome: "Notas", desc: "Mensagens e notas da equipa." },
];
export const NOME_SEC: Record<SecObs, string> = Object.fromEntries(SECOES_OBS.map((s) => [s.id, s.nome])) as Record<SecObs, string>;
const E_SEC = new Set<string>(SECOES_OBS.map((s) => s.id));

/** As etiquetas do Infraspeak (a sessão das 44, 9/12) nas secções. */
const ETIQUETAS: readonly [RegExp, SecObs][] = [
  [/incid[êe]ncia|reclama|abandon/i, "problemas"],
  [/retifica/i, "retificacoes"],
  [/material|fornecedor/i, "material"],
  [/atraso|espera|pausa/i, "atrasos"],
  [/cliente/i, "cliente"],
];

export interface ObservacaoObra {
  /** a posição no diário (a chave estável no ecrã) */
  i: number;
  /** a secção principal e todas as secções onde a linha cabe */
  sec: SecObs; secs: SecObs[];
  /** o texto limpo (sem «Infraspeak:», sem as etiquetas e sem o pedido) */
  t: string;
  /** quem escreveu (sem «Infraspeak · ») */
  quem: string;
  q: string; data: Date | null;
  fonte: "infraspeak" | "olyvia";
  /** o número do pedido no Infraspeak */
  pedido: string | null;
  k: EntradaDiario["k"];
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** «12 mar 2026», «12 mar 2026, 10:30», «hoje 18:41», «12/03/2026 10:30»; «sem data» e o resto: null. */
export function dataDaObservacao(q: string, hoje = new Date()): Date | null {
  const m = /^(\d{1,2})\s+([a-zç]{3})[a-zç]*\.?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d{2}))?/i.exec(q.trim());
  if (m) {
    const mes = MESES.indexOf(m[2].toLowerCase().replace("ç", "c"));
    if (mes >= 0) return new Date(+m[3], mes, +m[1], +(m[4] ?? 0), +(m[5] ?? 0));
  }
  return dataDoTexto(q, hoje);
}

/** As secções de uma linha do diário, a principal primeiro; null se a linha não é uma observação (horas, fotografias, validações). */
export function secoesDaLinha(e: EntradaDiario): SecObs[] | null {
  const proprias = (e.sec ?? []).filter((s): s is SecObs => E_SEC.has(s));
  if (proprias.length) return proprias;
  if (e.pedido) return ["cliente"];
  if (e.k !== "ocorrencia" && e.k !== "nota" && e.k !== "marco") return null;
  const etq = /^Infraspeak:\s*\[([^\]]+)\]/.exec(e.t)?.[1];
  if (etq) {
    const s = [...new Set(etq.split(",").flatMap((x) => ETIQUETAS.filter(([re]) => re.test(x)).map(([, s]) => s)))];
    if (s.length) return s;
  }
  if (e.k === "marco") return ["calendario"];
  if (e.k === "nota") return ["notas"];
  // as ocorrências sem etiqueta: pelo texto, e na dúvida são problemas
  const s = ETIQUETAS.filter(([re]) => re.test(e.t)).map(([, s]) => s);
  return s.length ? s : ["problemas"];
}

/** O texto sem a origem, as etiquetas e o pedido; e o pedido. */
export function limparTexto(t: string): { t: string; pedido: string | null } {
  let x = t.replace(/^Infraspeak:\s*/, "").replace(/^\[[^\]]+\]\s*/, "");
  const m = /[\s.]*\(?Pedido\s+(\d{5,})\)?\.?\s*$/i.exec(x);
  const pedido = m ? m[1] : null;
  if (m) x = x.slice(0, m.index);
  return { t: x.trim(), pedido };
}

/** Todas as observações da obra, da mais recente para a mais antiga (as sem data no fim, pela ordem do diário). */
export function observacoesDaObra(d: Pick<Negocio, "obra">, hoje = new Date()): ObservacaoObra[] {
  const out: ObservacaoObra[] = [];
  (d.obra?.diario ?? []).forEach((e, i) => {
    const secs = secoesDaLinha(e);
    if (!secs) return;
    const fonte = /^Infraspeak\b/.test(e.quem) || /^Infraspeak:/.test(e.t) ? "infraspeak" : "olyvia";
    const { t, pedido } = limparTexto(e.t);
    out.push({ i, sec: secs[0], secs, t: t || e.t, quem: e.quem.replace(/^Infraspeak\s*·\s*/, ""), q: e.q, data: dataDaObservacao(e.q, hoje), fonte, pedido, k: e.k });
  });
  return out.sort((a, b) => {
    const x = a.data?.getTime(), y = b.data?.getTime();
    if (x == null && y == null) return b.i - a.i;
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x || b.i - a.i;
  });
}

/** Quantas observações há em cada secção (uma linha conta em todas as secções onde cabe). */
export function contarPorSecao(L: readonly ObservacaoObra[]): Record<SecObs, number> {
  const c = Object.fromEntries(SECOES_OBS.map((s) => [s.id, 0])) as Record<SecObs, number>;
  for (const o of L) for (const s of o.secs) c[s]++;
  return c;
}

/** O tipo da linha do diário para uma observação escrita na Olyvia, pela secção. */
export const tipoDaSecao = (s: SecObs): EntradaDiario["k"] => (s === "calendario" ? "marco" : s === "notas" ? "nota" : "ocorrencia");
