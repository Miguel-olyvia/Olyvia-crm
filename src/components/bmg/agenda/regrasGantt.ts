// BMG-Services (18/12): as regras puras do Gantt da Agenda operacional (testadas em regrasGantt.test.ts).
//  - Horas: só os turnos têm hora_inicio/hora_fim ('HH:MM'); hora_fim <= hora_inicio = o turno acaba no dia seguinte (a parte depois
//    da meia-noite aparece no dia seguinte). Os outros blocos vão para a faixa «Durante o dia».
//  - Arrastar: o servidor diz o que cada bloco deixa (pode_dia / pode_pessoa); por cima disso, as regras decididas: a ocorrência só
//    muda de pessoa (no mesmo dia), o prazo FM e o contrato são fixos. Campos ausentes (servidor antigo) = não editável.
//  - Turno e limpeza são séries (serie=true): ao largar pergunta-se «Só este dia» / «Toda a série».
//  - Snap de 15 minutos; sobreposições = dois turnos da mesma pessoa com horas que se cruzam (contando os que passam a meia-noite).
//  - Turnos vagos (pessoa_id null, 18/12): linha própria no topo; não contam na carga nem nas sobreposições. Só o turno pode ficar
//    vago (p_vagar de bmg_mover_bloco); atribuir um vago = p_nova_pessoa.
import type { BlocoAgendaF4, TipoBlocoAgenda } from "@/hooks/bmg/tiposF4";

export const MIN_DIA = 1440;
export const PASSO_MIN = 15;
/** O eixo da vista Dia por omissão: 06h–24h. */
export const EIXO_PADRAO = { ini: 6 * 60, fim: MIN_DIA } as const;

const dd = (n: number) => String(n).padStart(2, "0");

/** 'HH:MM' → minutos desde a meia-noite (null se inválido). '24:00' = 1440. */
export function hhmmParaMin(v: string | null | undefined): number | null {
  if (!v) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return null;
  return h * 60 + mi;
}

/** Minutos → 'HH:MM' (dá a volta às 24h: 1500 → '01:00'). */
export function minParaHhmm(min: number): string {
  const n = ((Math.round(min) % MIN_DIA) + MIN_DIA) % MIN_DIA;
  return `${dd(Math.floor(n / 60))}:${dd(n % 60)}`;
}

/** Arredonda ao passo (15 min por omissão). */
export const snap = (min: number, passo = PASSO_MIN): number => Math.round(min / passo) * passo;

/** A posição (0–100 %) de um minuto num eixo [ini, fim]. Fora do eixo fica nas pontas. */
export function minParaPct(min: number, ini: number, fim: number): number {
  if (fim <= ini) return 0;
  return Math.min(100, Math.max(0, ((min - ini) / (fim - ini)) * 100));
}

/** Uma distância em píxeis → minutos, sabendo a largura (px) do eixo [ini, fim]. */
export const pxParaMin = (px: number, largura: number, ini: number, fim: number): number => (largura > 0 ? (px / largura) * (fim - ini) : 0);

/* ------------------------------------------------------------------ dias ------------------------------------------------------------------ */

const diaUtc = (dia: string): number => {
  const [a, m, d] = dia.split("-").map(Number);
  return Date.UTC(a ?? 1970, (m ?? 1) - 1, d ?? 1);
};
/** Dias entre dois YYYY-MM-DD (b − a). */
export const diferencaDias = (a: string, b: string): number => Math.round((diaUtc(b) - diaUtc(a)) / 86_400_000);
/** YYYY-MM-DD + n dias. */
export function somarDias(dia: string, n: number): string {
  const d = new Date(diaUtc(dia) + n * 86_400_000);
  return `${d.getUTCFullYear()}-${dd(d.getUTCMonth() + 1)}-${dd(d.getUTCDate())}`;
}

/* ------------------------------------------------------------------ blocos ------------------------------------------------------------------ */

/** A identidade de um bloco na agenda (a mesma série pode ter várias instâncias na semana). */
export const chaveBloco = (b: Pick<BlocoAgendaF4, "tipo" | "ref_id" | "pessoa_id" | "dia"> & { dia_original?: string | null }): string =>
  `${b.tipo}|${b.ref_id}|${b.pessoa_id}|${b.dia_original ?? b.dia}`;

export interface Intervalo { ini: number; fim: number }

/** O intervalo do bloco em minutos desde a meia-noite do seu dia; fim > 1440 quando passa a meia-noite. null = sem hora. */
export function intervaloBloco(b: Pick<BlocoAgendaF4, "hora_inicio" | "hora_fim">): Intervalo | null {
  const ini = hhmmParaMin(b.hora_inicio), f = hhmmParaMin(b.hora_fim);
  if (ini === null || f === null || ini >= MIN_DIA) return null;
  return { ini, fim: f <= ini ? f + MIN_DIA : f };
}

export const temHora = (b: Pick<BlocoAgendaF4, "hora_inicio" | "hora_fim">): boolean => intervaloBloco(b) !== null;

/** Um pedaço visível de um turno num dia: o próprio dia (até à meia-noite) ou a parte que vem de ontem. */
export interface Segmento<B> {
  bloco: B;
  ini: number;
  fim: number;
  /** Continua no dia seguinte. */
  continua: boolean;
  /** É a parte depois da meia-noite de um turno que começou ontem. */
  deOntem: boolean;
}

/** Os pedaços de turno visíveis em `dia` (os que começam nele e a parte depois da meia-noite dos de ontem). */
export function segmentosNoDia<B extends BlocoAgendaF4>(blocos: readonly B[], dia: string): Segmento<B>[] {
  const ontem = somarDias(dia, -1);
  const out: Segmento<B>[] = [];
  for (const b of blocos) {
    const i = intervaloBloco(b);
    if (!i) continue;
    if (b.dia === dia) out.push({ bloco: b, ini: i.ini, fim: Math.min(i.fim, MIN_DIA), continua: i.fim > MIN_DIA, deOntem: false });
    else if (b.dia === ontem && i.fim > MIN_DIA) out.push({ bloco: b, ini: 0, fim: i.fim - MIN_DIA, continua: false, deOntem: true });
  }
  return out.sort((a, b) => a.ini - b.ini || b.fim - a.fim);
}

/** Distribui os segmentos em faixas (os que se cruzam ficam em faixas diferentes). Devolve a faixa de cada um e o n.º de faixas. */
export function atribuirFaixas<S extends { ini: number; fim: number }>(segs: readonly S[]): { faixa: Map<S, number>; total: number } {
  const ord = [...segs].sort((a, b) => a.ini - b.ini || b.fim - a.fim);
  const fins: number[] = [];
  const faixa = new Map<S, number>();
  for (const s of ord) {
    let f = fins.findIndex((fim) => fim <= s.ini);
    if (f < 0) { f = fins.length; fins.push(s.fim); } else fins[f] = s.fim;
    faixa.set(s, f);
  }
  return { faixa, total: Math.max(1, fins.length) };
}

/** As chaves dos turnos que se sobrepõem a outro da mesma pessoa (tempo absoluto, contando a passagem da meia-noite). */
export function sobreposicoes(blocos: readonly BlocoAgendaF4[]): Set<string> {
  const porPessoa = new Map<string, { k: string; a: number; z: number }[]>();
  for (const b of blocos) {
    const i = intervaloBloco(b);
    if (!i || b.pessoa_id === null) continue;
    const base = diaUtc(b.dia) / 60_000;
    const l = porPessoa.get(b.pessoa_id) ?? [];
    l.push({ k: chaveBloco(b), a: base + i.ini, z: base + i.fim });
    porPessoa.set(b.pessoa_id, l);
  }
  const out = new Set<string>();
  for (const l of porPessoa.values()) {
    l.sort((x, y) => x.a - y.a);
    for (let i = 0; i < l.length; i++) {
      for (let j = i + 1; j < l.length && l[j]!.a < l[i]!.z; j++) { out.add(l[i]!.k); out.add(l[j]!.k); }
    }
  }
  return out;
}

/** O eixo da vista Dia: 06h–24h, alargado (à hora certa) se algum segmento começar antes ou acabar depois. */
export function eixoHoras(segs: readonly { ini: number; fim: number }[], padrao: Intervalo = EIXO_PADRAO): Intervalo {
  let ini = padrao.ini, fim = padrao.fim;
  for (const s of segs) { ini = Math.min(ini, Math.floor(s.ini / 60) * 60); fim = Math.max(fim, Math.ceil(s.fim / 60) * 60); }
  return { ini: Math.max(0, ini), fim: Math.min(MIN_DIA, fim) };
}

/* ------------------------------------------------------------------ o que cada bloco deixa ------------------------------------------------------------------ */

/** Tipos fixos na agenda (mudam-se na origem). */
const FIXOS: ReadonlySet<TipoBlocoAgenda> = new Set(["prazo_fm", "contrato"]);

export interface Edicao { dia: boolean; pessoa: boolean; horas: boolean }

/** O que se pode mudar no bloco: a permissão do servidor (ausente = não) e as regras do tipo. As horas acompanham o dia (só turnos com hora). */
export function edicaoBloco(b: BlocoAgendaF4): Edicao {
  if (FIXOS.has(b.tipo)) return { dia: false, pessoa: false, horas: false };
  const dia = b.pode_dia === true && b.tipo !== "ocorrencia";
  const pessoa = b.pode_pessoa === true;
  return { dia, pessoa, horas: dia && temHora(b) };
}

export const arrastavel = (b: BlocoAgendaF4): boolean => { const e = edicaoBloco(b); return e.dia || e.pessoa || e.horas; };

export type MotivoRecusa = "fixo" | "dia" | "pessoa" | "vago";

/** Só o turno pode ficar sem pessoa. */
export const podeFicarVago = (b: Pick<BlocoAgendaF4, "tipo">): boolean => b.tipo === "turno";

/** Pode largar o bloco em (pessoa, dia)? `pessoa_id` null = a linha «Turnos vagos». Largar no próprio sítio é válido (não muda nada). */
export function validarLargada(b: BlocoAgendaF4, destino: { pessoa_id: string | null; dia: string }): { ok: true } | { ok: false; motivo: MotivoRecusa } {
  const e = edicaoBloco(b);
  const mudaDia = destino.dia !== b.dia, mudaPessoa = destino.pessoa_id !== b.pessoa_id;
  if (!mudaDia && !mudaPessoa) return { ok: true };
  if (!e.dia && !e.pessoa && !e.horas) return { ok: false, motivo: "fixo" };
  if (mudaPessoa && destino.pessoa_id === null && !podeFicarVago(b)) return { ok: false, motivo: "vago" };
  if (mudaDia && !e.dia) return { ok: false, motivo: "dia" };
  if (mudaPessoa && !e.pessoa) return { ok: false, motivo: "pessoa" };
  return { ok: true };
}

export const TEXTO_RECUSA: Record<MotivoRecusa, string> = {
  fixo: "Este bloco é fixo na agenda: muda-se na origem.",
  dia: "Este bloco não pode mudar de dia.",
  pessoa: "Este bloco não pode mudar de pessoa.",
  vago: "Só os turnos podem ficar vagos.",
};

/** O novo intervalo depois de arrastar `delta` minutos: mover (mantém a duração) ou esticar uma ponta (mínimo 15 min, máximo 24h). */
export function aplicarArrasto(i: Intervalo, modo: "mover" | "inicio" | "fim", delta: number, passo = PASSO_MIN): Intervalo {
  const d = snap(delta, passo);
  const dur = i.fim - i.ini;
  if (modo === "mover") {
    const ini = Math.min(Math.max(0, snap(i.ini + d, passo)), MIN_DIA - passo);
    return { ini, fim: ini + dur };
  }
  if (modo === "inicio") {
    const ini = Math.min(Math.max(0, i.fim - MIN_DIA, snap(i.ini + d, passo)), i.fim - passo);
    return { ini, fim: i.fim };
  }
  const fim = Math.max(i.ini + passo, Math.min(i.ini + MIN_DIA, snap(i.fim + d, passo)));
  return { ini: i.ini, fim };
}

/** O intervalo em 'HH:MM' para o servidor (fim depois da meia-noite volta a 00:00–…; 24h exatas = fim igual ao início). */
export const intervaloParaHoras = (i: Intervalo): { hora_inicio: string; hora_fim: string } => ({ hora_inicio: minParaHhmm(i.ini), hora_fim: minParaHhmm(i.fim) });

/** «8h» / «8h30» de minutos. */
export function duracaoTexto(min: number): string {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return m ? `${h}h${dd(m)}` : `${h}h`;
}

/* ------------------------------------------------------------------ carga ------------------------------------------------------------------ */

export interface Carga { blocos: number; minutos: number; atraso: number }

/** A carga por `pessoa|dia`: n.º de blocos, minutos de turno (no dia em que começam) e em atraso. */
export function cargaPorPessoaDia(blocos: readonly BlocoAgendaF4[]): Map<string, Carga> {
  const m = new Map<string, Carga>();
  for (const b of blocos) {
    if (b.pessoa_id === null) continue; // vagos não pesam em ninguém
    const k = `${b.pessoa_id}|${b.dia}`;
    const c = m.get(k) ?? { blocos: 0, minutos: 0, atraso: 0 };
    c.blocos += 1;
    const i = intervaloBloco(b);
    if (i) c.minutos += i.fim - i.ini;
    if (b.atraso) c.atraso += 1;
    m.set(k, c);
  }
  return m;
}

/* ------------------------------------------------------------------ movimentos (otimista e desfazer) ------------------------------------------------------------------ */

export type Ambito = "dia" | "serie";

/** Um pedido a bmg_mover_bloco com o que lá estava antes (para desfazer e para a atualização otimista). */
export interface Movimento {
  tipo: TipoBlocoAgenda;
  ref: string;
  /** A pessoa e o dia atuais da instância arrastada (para a encontrar na cache). null = turno vago. */
  pessoa: string | null;
  diaAtual: string;
  /** p_dia: o dia do plano (dia_original). */
  diaOriginal: string;
  serie: boolean;
  ambito: Ambito;
  novoDia: string | null;
  novaPessoa: string | null;
  /** Tirar a pessoa (o turno fica vago): p_vagar de bmg_mover_bloco. */
  vagar?: boolean;
  horaInicio: string | null;
  horaFim: string | null;
  antes: { horaInicio: string | null; horaFim: string | null };
}

/** Os parâmetros de bmg_mover_bloco. p_vagar só vai quando é true (o servidor antigo não o conhece). */
export const paramsMovimento = (m: Movimento): Record<string, unknown> => ({
  p_tipo: m.tipo, p_ref: m.ref, p_dia: m.diaOriginal, p_novo_dia: m.novoDia, p_nova_pessoa: m.vagar ? null : m.novaPessoa, p_ambito: m.ambito,
  p_hora_inicio: m.horaInicio, p_hora_fim: m.horaFim,
  ...(m.vagar ? { p_vagar: true } : {}),
});

/** Monta o movimento de um bloco (nulls = não mudar; o que é igual ao atual passa a null). */
export function criarMovimento(
  b: BlocoAgendaF4,
  alt: { dia?: string | null; pessoa?: string | null; vagar?: boolean; horaInicio?: string | null; horaFim?: string | null },
  ambito: Ambito,
): Movimento | null {
  const novoDia = alt.dia && alt.dia !== b.dia ? alt.dia : null;
  const vagar = alt.vagar === true && b.pessoa_id !== null && podeFicarVago(b);
  const novaPessoa = !vagar && alt.pessoa && alt.pessoa !== b.pessoa_id ? alt.pessoa : null;
  const mudaHoras = (alt.horaInicio != null && alt.horaInicio !== (b.hora_inicio ?? null)) || (alt.horaFim != null && alt.horaFim !== (b.hora_fim ?? null));
  if (!novoDia && !novaPessoa && !vagar && !mudaHoras) return null;
  return {
    tipo: b.tipo, ref: b.ref_id, pessoa: b.pessoa_id, diaAtual: b.dia, diaOriginal: b.dia_original ?? b.dia, serie: b.serie === true,
    ambito: b.serie === true ? ambito : "dia", novoDia, novaPessoa, ...(vagar ? { vagar: true } : {}),
    horaInicio: mudaHoras ? alt.horaInicio ?? b.hora_inicio ?? null : null,
    horaFim: mudaHoras ? alt.horaFim ?? b.hora_fim ?? null : null,
    antes: { horaInicio: b.hora_inicio ?? null, horaFim: b.hora_fim ?? null },
  };
}

/** O dia do plano da instância depois do movimento. */
function diaOriginalDepois(m: Movimento): string {
  if (!m.novoDia) return m.diaOriginal;
  if (m.serie && m.ambito === "dia") return m.diaOriginal; // ajuste só deste dia: o plano fica
  return somarDias(m.diaOriginal, diferencaDias(m.diaAtual, m.novoDia));
}

/** Aplica o movimento aos blocos (atualização otimista): a instância (Só este dia) ou todas as da série desta pessoa (Toda a série). */
export function aplicarMovimento<B extends BlocoAgendaF4>(blocos: readonly B[], m: Movimento): B[] {
  const delta = m.novoDia ? diferencaDias(m.diaAtual, m.novoDia) : 0;
  return blocos.map((b) => {
    if (b.tipo !== m.tipo || b.ref_id !== m.ref || b.pessoa_id !== m.pessoa) return b;
    const daInstancia = b.dia === m.diaAtual && (b.dia_original ?? b.dia) === m.diaOriginal;
    if (m.ambito === "dia" && !daInstancia) return b;
    const n: B = { ...b };
    if (m.vagar) n.pessoa_id = null;
    else if (m.novaPessoa) n.pessoa_id = m.novaPessoa;
    if (m.horaInicio != null) n.hora_inicio = m.horaInicio;
    if (m.horaFim != null) n.hora_fim = m.horaFim;
    if (m.ambito === "serie" && m.serie) {
      if (delta) { n.dia = somarDias(b.dia, delta); n.dia_original = somarDias(b.dia_original ?? b.dia, delta); }
    } else if (m.serie) {
      if (m.novoDia) n.dia = m.novoDia;
      n.ajustado = true;
    } else if (m.novoDia) {
      n.dia = m.novoDia;
      n.dia_original = m.novoDia;
    }
    return n;
  });
}

/** O movimento que desfaz `m` (mesmo âmbito, a partir de onde o bloco ficou). Vagar desfaz-se a atribuir e atribuir um vago a vagar. */
export function inversoMovimento(m: Movimento): Movimento {
  const mudaHoras = m.horaInicio != null || m.horaFim != null;
  const pessoaDepois = m.vagar ? null : m.novaPessoa ?? m.pessoa;
  const mudouPessoa = !!m.vagar || !!m.novaPessoa;
  const voltaVago = mudouPessoa && m.pessoa === null;
  return {
    tipo: m.tipo, ref: m.ref, serie: m.serie, ambito: m.ambito,
    pessoa: pessoaDepois,
    diaAtual: m.novoDia ?? m.diaAtual,
    diaOriginal: diaOriginalDepois(m),
    novoDia: m.novoDia ? m.diaAtual : null,
    novaPessoa: mudouPessoa && !voltaVago ? m.pessoa : null,
    ...(voltaVago ? { vagar: true } : {}),
    horaInicio: mudaHoras ? m.antes.horaInicio : null,
    horaFim: mudaHoras ? m.antes.horaFim : null,
    antes: { horaInicio: m.horaInicio ?? m.antes.horaInicio, horaFim: m.horaFim ?? m.antes.horaFim },
  };
}
