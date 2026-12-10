// 12/11/2026 (Rúben: «melhorar muito a gestão da obra… go all in, deixa isto WOW»). O que o Estúdio da obra lê da obra viva, sem React:
//  · previsao: o fim provável pela velocidade real (o trabalho feito face ao que o plano previa até hoje), com a confiança e o intervalo;
//    as horas planeadas e as reais, dia a dia, para o gráfico;
//  · margemAoVivo: a margem do orçamento e para onde vai (a mão de obra real até hoje, a projeção do resto ao mesmo ritmo, os materiais
//    pedidos a mais);
//  · caminhoCritico: as tarefas sem folga (atrasar uma delas atrasa o fim);
//  · hojeNaObra: quem está na obra hoje e o que faz, o que acabou, o que está atrasado;
//  · diarioDaObra: o que se passou, do mais recente para o mais antigo, com as fotografias; antesEDepois: a primeira e a última fotografia;
//  · pontoDaSemana: o resumo da semana para o cliente.
import { custoDosNossos } from "./quemPaga";
import { comRelogioReal, diaReal, tot, type Estado, type Negocio, type Plano, type Tarefa } from "../motor";
import { custoObra } from "../custoObra";
import { assinadas, totaisAdenda } from "../adendas";
import { porEncomendarDe } from "../encomendasAjuste";
import { custosDosMateriais } from "../preparacaoObra";
import { enviosDe } from "../trabalhoObra";
import { fimDe } from "../ajustesPlano";
import { antecessoras, estadoVivo, nomeCurtoTarefa, feitoDe } from "./planoVivo";

const r2 = (x: number) => Math.round(x * 100) / 100;

/* ------------------------------------------------------------------ a previsão */
export interface Previsao {
  /** o fim do plano e o provável (índices de dia, exclusivos), e o intervalo do provável */
  fimPlano: number; fimProvavel: number; de: number; ate: number;
  /** a velocidade: o trabalho feito a dividir pelo que o plano previa até hoje (1 = no ritmo, também durante o dia de hoje) */
  ritmo: number;
  confianca: "baixa" | "média" | "alta";
  /** as horas acumuladas, dia a dia: as do plano (todos os dias) e as reais (até hoje) */
  planeadas: number[]; reais: number[];
  /** os dias úteis que já passaram do último dia do plano, com tarefas por acabar (0 se não passou) */
  alem: number;
  totalH: number; feitoH: number;
}
/** As horas que o plano previa até ao fim do dia k (cada tarefa reparte as horas pelos dias dela). */
const planeadoAte = (p: Plano, k: number) => p.tasks.reduce((a, t) => a + t.h * Math.max(0, Math.min(1, (k + 1 - t.dia) / Math.max(1, t.dur))), 0);
/** 29/11: os dias que o feito está atrás do plano: o plano tinha este trabalho feito no início do dia k (o último k até hoje em que o
 *  previsto até ontem cabe no feito); o atraso é hoje − k. Adiantado não conta (0). */
export function diasDeAtraso(p: Plano, hoje: number, feitoH: number): number {
  let k = 0;
  while (k < hoje && planeadoAte(p, k) <= feitoH + 0.01) k++;
  return Math.max(0, hoje - k);
}

/** 10/12 (Rúben: «todas estas obras têm durações de montagem longuíssimas e erradas»): com o relógio real, o dia de hoje no plano pára
 *  no último dia (diaReal). Uma obra que passou do fim com tarefas por acabar (pausada, ou ainda aberta no Infraspeak há meses) dizia
 *  «no prazo», ou tinha a última tarefa esticada até hoje. Os dias úteis para lá do fim contam aqui. */
export function diasAlemDoFim(p: Plano, hoje = new Date()): number {
  if (!comRelogioReal() || p.estado !== "em curso") return 0;
  if (p.tasks.every((t) => { const v = estadoVivo(t, p); return v === "feita" || v === "validada"; })) return 0;
  return diaReal(p, hoje)?.atraso ?? 0;
}

export function previsao(p: Plano): Previsao {
  const fimPlano = Math.max(1, fimDe(p.tasks));
  const hoje = p.estado === "em curso" ? p.dia : p.estado === "concluída" ? fimPlano - 1 : -1;
  const totalH = p.tasks.reduce((a, t) => a + t.h, 0) || 1;
  const feitoH = p.tasks.reduce((a, t) => a + t.h * feitoDe(t, p), 0);
  // 29/11 (1050 no dia 1, nada feito: «fim provável a 10 dez, 178 dias úteis depois do contrato»): o dia de hoje ainda não acabou, por
  // isso o feito está no ritmo entre o que o plano pedia até ontem e o que pede até ao fim de hoje; atrás do de ontem, mais devagar; à
  // frente do de hoje, adiantado (antes, as 7,8 h do dia 1 já contavam como devidas e o ritmo dava 0, cortado a 35%)
  const planOntem = hoje >= 0 ? planeadoAte(p, hoje - 1) : 0, planHoje = hoje >= 0 ? planeadoAte(p, hoje) : 0;
  const ritmo = hoje < 0 ? 1
    : planHoje >= 0.5 && feitoH > planHoje + 0.01 ? Math.min(1.8, feitoH / planHoje)
    : planOntem >= 0.5 && feitoH < planOntem - 0.01 ? Math.max(0.35, feitoH / planOntem)
    : 1;
  const resto = Math.max(0, fimPlano - (hoje + 1));
  const f = feitoH / totalH;
  const confianca: Previsao["confianca"] = f >= 0.6 ? "alta" : f >= 0.25 ? "média" : "baixa";
  // 25/11 (revisão do Estúdio da obra, 1048 no dia 1: duas tarefas feitas davam «ritmo 180%» e o fim a 10 fev, com o plano a 8 abr):
  // ir adiantado no início não encurta a obra (as tarefas seguintes estão presas às agendas e às datas); só com um quarto do trabalho
  // feito o ritmo adiantado puxa o fim. Atrasado conta sempre: é o risco que o gestor tem de ver.
  // 29/11: com pouco feito (confiança baixa) não se extrapola um ritmo (dividir o resto da obra por um ritmo de poucos dias esticava 90
  // dias para 258); o fim segue o plano, mais os dias de atraso reais: quantos dias o feito está atrás do que o plano previa
  const fimProvavel = p.estado === "concluída" || hoje < 0 ? fimPlano
    : confianca === "baixa" ? Math.max(hoje + 1, fimPlano + diasDeAtraso(p, hoje, feitoH))
    : hoje + 1 + Math.ceil(resto / ritmo - 1e-9);
  const folga = Math.ceil(Math.max(0, fimProvavel - (hoje + 1)) * (1 - f) * (confianca === "baixa" ? 0.35 : confianca === "média" ? 0.2 : 0.1));
  // as horas reais acumuladas: os registos de cada dia; o que não tem registo conta no último dia com trabalho (ou hoje)
  const porDia = new Array(Math.max(fimPlano, fimProvavel)).fill(0);
  for (const t of p.tasks) {
    let somadas = 0;
    for (const e of enviosDe(t)) if (e.horas && e.horas > 0 && e.dia < porDia.length) { porDia[Math.max(0, e.dia)] += e.horas; somadas += e.horas; }
    const resto = (t.exec?.horas ?? 0) - somadas;
    if (resto > 0.01) porDia[Math.max(0, Math.min(hoje >= 0 ? hoje : 0, t.dia + t.dur - 1))] += resto;
  }
  const n = porDia.length, planeadas: number[] = [], reais: number[] = [];
  let acc = 0;
  for (let k = 0; k < n; k++) {
    planeadas.push(r2(planeadoAte(p, k)));
    acc += porDia[k];
    if (k <= hoje) reais.push(r2(acc));
  }
  // 10/12: passou do fim do plano com tarefas por acabar: o fim provável é, pelo menos, hoje (o dia que já se vive para lá do plano);
  // não se sabe quando retoma, por isso a confiança é baixa e não há intervalo
  const alem = diasAlemDoFim(p);
  if (alem > 0) {
    const fimAlem = Math.max(fimProvavel, fimPlano + alem);
    return { fimPlano, fimProvavel: fimAlem, de: fimAlem, ate: fimAlem, ritmo: r2(ritmo), confianca: "baixa", planeadas, reais, totalH: r2(totalH), feitoH: r2(feitoH), alem };
  }
  return { fimPlano, fimProvavel, de: Math.max(hoje + 1, fimProvavel - folga), ate: fimProvavel + folga, ritmo: r2(ritmo), confianca, planeadas, reais, totalH: r2(totalH), feitoH: r2(feitoH), alem: 0 };
}

/* ------------------------------------------------------------------ a margem ao vivo */
export interface MargemViva {
  valor: number; custoOrc: number; margemOrc: number;
  /** o desvio da mão de obra até hoje (real − previsto das tarefas com horas), a projeção do resto ao mesmo ritmo e os materiais a mais */
  desvioMO: number; projecao: number; materiais: number;
  /** 12/11 (quem paga): os atrasos e erros nossos ainda por acabar (as horas a mais pagas pela empresa; as acabadas já estão no desvio) */
  nossos: number;
  custoVivo: number; margemViva: number;
}
export function margemAoVivo(d: Negocio, S: Estado): MargemViva | null {
  if (!d.orc || !d.obra.plano) return null;
  let T: ReturnType<typeof tot>;
  try { T = tot(d, S); } catch { return null; }
  const ads = assinadas(d);
  const valor = r2(T.pf + ads.reduce((a, x) => a + totaisAdenda(x).base, 0));
  const K = custoObra(d, S), p = d.obra.plano;
  // só as tarefas acabadas contam para o ritmo (uma a meio tem poucas horas contra o previsto inteiro e parecia uma poupança)
  const acabada = (ti: number) => { const v = estadoVivo(p.tasks[ti], p); return v === "feita" || v === "validada"; };
  const feitas = K.linhas.filter((l) => acabada(l.ti) && l.real != null);
  const prevFeitas = feitas.reduce((a, l) => a + l.prev, 0), desvioMO = r2(feitas.reduce((a, l) => a + (l.desvio ?? 0), 0));
  const ritmo = prevFeitas > 0 ? desvioMO / prevFeitas : 0;
  const prevResto = K.linhas.filter((l) => !acabada(l.ti)).reduce((a, l) => a + l.prev, 0);
  // 25/11 (revisão, 1048 no dia 1: duas tarefas davam «o resto, a este ritmo, +6.492 €» e a margem a 56%): o resto só se projeta ao
  // mesmo ritmo com pelo menos um quinto da mão de obra já feita; antes disso, conta só o que já se sabe
  const projecao = prevFeitas >= 0.2 * (prevFeitas + prevResto) ? r2(prevResto * ritmo) : 0;
  const pend = porEncomendarDe(d);
  const materiais = r2(pend.reduce((a, x) => a + x.q * (x.m.preco ?? custosDosMateriais(d, [{ n: x.m.n, q: x.q }])[0]?.custo ?? 0), 0));
  const custoOrc = r2(T.custo);
  const nossos = custoDosNossos(d, true).custo;
  const custoVivo = r2(custoOrc + desvioMO + projecao + materiais + nossos);
  return { valor, custoOrc, margemOrc: valor > 0 ? (valor - custoOrc) / valor : 0, desvioMO, projecao, materiais, nossos, custoVivo, margemViva: valor > 0 ? (valor - custoVivo) / valor : 0 };
}

/* ------------------------------------------------------------------ o caminho crítico */
/** As tarefas por fazer sem folga: as que, se atrasarem, atrasam o fim (pelas dependências do plano: uma tarefa espera pelas que acabam até ao
 *  dia em que ela começa, como no replanear). */
export function caminhoCritico(p: Plano): Set<number> {
  const T = p.tasks, N = T.length, fim = fimDe(T);
  const ef = T.map((t) => t.dia + t.dur);
  const succ: { s: number; lag: number }[][] = T.map(() => []);
  // 23/11: as ligações das datas (menos as tiradas) e as postas à mão (planoVivo.ts: antecessoras)
  T.forEach((t, i) => { const mao = new Set(t.deps ?? []); for (const j of antecessoras(T, i)) succ[j].push({ s: i, lag: mao.has(j) ? Math.max(0, t.dia - (T[j].dia + T[j].dur)) : t.dia - (T[j].dia + T[j].dur) }); });
  const lf = new Array(N).fill(fim);
  const ordem = T.map((_, i) => i).sort((a, b) => T[b].dia - T[a].dia);
  for (const j of ordem) {
    if (!succ[j].length) continue;
    // acaba o mais tarde possível: a seguinte começa o mais tarde possível (lf − dur); um intervalo entre as duas é folga, a sobreposição
    // de meio dia que o orçamento já tinha mantém-se
    lf[j] = Math.min(...succ[j].map(({ s, lag }) => lf[s] - T[s].dur - Math.min(0, lag)));
  }
  const out = new Set<number>();
  T.forEach((t, i) => { const v = estadoVivo(t, p); if (v !== "validada" && v !== "feita" && lf[i] - ef[i] <= 0) out.add(i); });
  return out;
}

/* ------------------------------------------------------------------ hoje na obra */
export interface HojeNaObra {
  /** quem está na obra hoje e o que faz */
  pessoas: { tec: string | null; tarefas: { ti: number; t: Tarefa }[] }[];
  acabaram: { ti: number; t: Tarefa }[];
  atrasadas: { ti: number; t: Tarefa }[];
}
export function hojeNaObra(p: Plano): HojeNaObra {
  const hoje = p.dia;
  // as de hoje e as atrasadas (os dias passaram, mas ainda se estão a fazer)
  const hojeT = p.tasks.map((t, ti) => ({ t, ti })).filter(({ t }) => { const v = estadoVivo(t, p); return t.dia <= hoje && (hoje < t.dia + Math.max(t.dur, 1) || v === "atrasada") && v !== "validada"; });
  const pessoas = [...new Set(hojeT.map((x) => x.t.tec))].map((tec) => ({ tec, tarefas: hojeT.filter((x) => x.t.tec === tec) }));
  const acabaram = p.tasks.map((t, ti) => ({ t, ti })).filter(({ t }) => enviosDe(t).some((e) => (e.k === "feita" || e.k === "validada") && e.dia >= hoje - 1));
  const atrasadas = p.tasks.map((t, ti) => ({ t, ti })).filter(({ t }) => estadoVivo(t, p) === "atrasada");
  return { pessoas, acabaram, atrasadas };
}

/* ------------------------------------------------------------------ o diário */
/** As linhas do anular e refazer do Estúdio da obra (motor.ts: reporPlanoObra). */
export const LINHA_DE_PASSO = /^(Anulado|Refeito): /;
/** 23/11 (revisão: «um par anular+refazer que se anula não deve encher o diário»): cada sequência seguida de «Anulado: …» e «Refeito: …»
 *  fica numa só linha («3 mudanças anuladas e refeitas»). Na leitura: o diário gravado não muda (a base só acrescenta). */
export function juntarPassos<T extends { t: string; k: string }>(L: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < L.length; i++) {
    if (!LINHA_DE_PASSO.test(L[i].t)) { out.push(L[i]); continue; }
    let j = i;
    while (j + 1 < L.length && LINHA_DE_PASSO.test(L[j + 1].t)) j++;
    const run = L.slice(i, j + 1), an = run.filter((e) => e.t.startsWith("Anulado: ")).map((e) => e.t.slice(9)), re = run.filter((e) => e.t.startsWith("Refeito: ")).map((e) => e.t.slice(9));
    const sobra = [...an];
    for (const x of re) { const k = sobra.indexOf(x); if (k >= 0) sobra.splice(k, 1); }
    const pares = an.length - sobra.length, m = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
    const partes = [
      ...(pares ? [m(pares, "mudança anulada e refeita", "mudanças anuladas e refeitas")] : []),
      ...(sobra.length ? [sobra.length === 1 && !pares ? `Anulado: ${sobra[0]}` : m(sobra.length, "anulada", "anuladas")] : []),
      ...(re.length > pares ? [m(re.length - pares, "refeita", "refeitas")] : []),
    ];
    const so1 = sobra.length === 1 && !pares && re.length === pares;
    out.push({ ...run[run.length - 1], t: so1 ? partes[0] : `No plano: ${partes.join("; ")}${!sobra.length && re.length === pares ? " (ficou igual)" : ""}` });
    i = j;
  }
  return out;
}
export interface EntradaFeed { q: string; quem: string; t: string; k: string; fotos: string[]; ordem: number }
/** O diário da obra, do mais recente para o mais antigo: o diário (registos, validações, imprevistos, ajustes) e, nas obras sem diário
 *  (as de exemplo), os registos das tarefas. */
export function diarioDaObra(d: Negocio): EntradaFeed[] {
  const p = d.obra.plano;
  const L: EntradaFeed[] = juntarPassos((d.obra.diario ?? []).map((e, i) => ({ q: e.q, quem: e.quem, t: e.t, k: e.k, fotos: e.fotos ?? [], ordem: i })));
  // os registos das tarefas que não estão no diário (pelo texto não se sabe; usa-se a data e a pessoa)
  if (p) for (const t of p.tasks) for (const e of enviosDe(t)) {
    if (L.some((x) => x.q === e.q && x.quem === e.quem)) continue;
    const txt = e.k === "validada" ? `Validou ${t.nome.toLowerCase()}` : e.k === "feita" ? `${t.nome}: feita${e.horas ? ` (${e.horas} h)` : ""}` : e.k === "correcao" ? `${t.nome}: ${e.nota ?? "correção"}` : `${t.nome}: registo do dia${e.horas ? ` (${e.horas} h)` : ""}`;
    L.push({ q: e.q, quem: e.quem, t: e.nota && e.k !== "correcao" ? `${txt}. ${e.nota}` : txt, k: e.k === "validada" ? "validacao" : e.k === "correcao" ? "correcao" : "horas", fotos: e.fotos ?? [], ordem: -1000 + e.dia * 10 });
  }
  return L.sort((a, b) => b.ordem - a.ordem);
}
/** Todas as fotografias da obra (dos registos), da mais antiga para a mais recente, com a tarefa. */
export function fotografiasDaObra(p: Plano | null | undefined): { foto: string; t: Tarefa; ti: number; dia: number }[] {
  if (!p) return [];
  const out: { foto: string; t: Tarefa; ti: number; dia: number }[] = [];
  p.tasks.forEach((t, ti) => {
    const vistas = new Set<string>();
    for (const e of enviosDe(t)) for (const f of e.fotos ?? []) if (!vistas.has(f)) { vistas.add(f); out.push({ foto: f, t, ti, dia: e.dia }); }
    for (const f of t.exec?.fotos ?? []) if (!vistas.has(f)) { vistas.add(f); out.push({ foto: f, t, ti, dia: t.dia }); }
  });
  return out.sort((a, b) => a.dia - b.dia);
}
/** O antes e o depois: a fotografia da visita (se houver) ou a primeira da obra, e a última. */
export function antesEDepois(d: Negocio): { antes: string; depois: string } | null {
  const F = fotografiasDaObra(d.obra.plano);
  const visita = d.visita.fotosImg?.interior?.[0] ?? d.visita.fotosImg?.area?.[0];
  const antes = visita ?? F[0]?.foto, depois = F[F.length - 1]?.foto;
  return antes && depois && antes !== depois ? { antes, depois } : null;
}

/* ------------------------------------------------------------------ o ponto da semana */
/** O resumo da semana para o cliente, em linguagem simples (sem técnicos nem horas): o que ficou feito, o que está a decorrer, o que vem a
 *  seguir e quando acaba. `dataDe` dá a data de um índice de dia. */
export function pontoDaSemana(p: Plano, dataDe: (k: number) => string): string {
  const hoje = p.estado === "em curso" ? p.dia : 0;
  const nomes = (L: Tarefa[]) => [...new Set(L.map((t) => nomeCurtoTarefa(t.nome).toLowerCase()))].join(", ").replace(/, ([^,]*)$/, " e $1");
  const feitas = p.tasks.filter((t) => { const v = estadoVivo(t, p); return (v === "validada" || v === "feita") && enviosDe(t).some((e) => e.dia >= hoje - 4); });
  const decorrer = p.tasks.filter((t) => { const v = estadoVivo(t, p); return v === "em curso" || v === "hoje" || v === "atrasada" || v === "corrigir"; });
  const seguir = p.tasks.filter((t) => t.dia > hoje && t.dia <= hoje + 5 && estadoVivo(t, p) === "por começar");
  const fim = fimDe(p.tasks);
  const partes = [
    feitas.length ? `Esta semana ficou feito: ${nomes(feitas)}.` : "",
    decorrer.length ? `Estamos a trabalhar em ${nomes(decorrer)}.` : "",
    seguir.length ? `Nos próximos dias: ${nomes(seguir)}.` : "",
    `A obra deve ficar pronta a ${dataDe(fim - 1)}.`,
    "As fotografias de cada trabalho estão no portal.",
  ];
  return partes.filter(Boolean).join(" ");
}
