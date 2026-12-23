// BMG-Services (18/12): as regras puras da distribuição de serviços nas Equipas (testadas em regrasDistribuicao.test.ts):
//  - destino de um serviço: só pessoas da mesma empresa da linha; «Por atribuir» = tirar a pessoa (o turno fica vago);
//  - atualização otimista e desfazer;
//  - pré-visualização da semana (o que vai aparecer na agenda): limpeza pela frequência a partir da próxima vez, turno pelo dia da
//    semana (dentro da validade), o resto na data;
//  - horário do RH vs turno (fora do horário, dia de folga) e turnos sobrepostos na semana da pessoa;
//  - a afeta do edifício na empresa (responsável por omissão das limpezas novas).
// O servidor é que decide (empresa, permissões, sobreposições): isto só orienta o ecrã.
import type { BlocoAgendaF4, HorarioDia, PessoaEquipa, TipoBlocoAgenda } from "@/hooks/bmg/tiposF4";
import type { AfetacaoServico, ServicoEquipa, TipoServico } from "@/hooks/bmg/tiposServicos";
import { MIN_DIA, hhmmParaMin, intervaloBloco, somarDias } from "../agenda/regrasGantt";
import { textoHorasDe, textoSemDuracao } from "../duracao";

const MIN_SEMANA = 7 * MIN_DIA;

/** A identidade de um serviço. */
export const chaveServico = (s: Pick<ServicoEquipa, "tipo" | "ref_id">): string => `${s.tipo}|${s.ref_id}`;

/* ------------------------------------------------------------------ destino ------------------------------------------------------------------ */

/** Para onde se larga: uma pessoa (com a empresa dela e se a sessão pode editar essa equipa) ou «Por atribuir» (pessoa_id null). */
export interface DestinoServico {
  pessoa_id: string | null;
  organization_id?: string | null;
  /** bmg.equipas.editar na empresa da pessoa (do servidor). Ausente = sim. */
  editar?: boolean;
}

export type MotivoDestino = "mesmo" | "fixo" | "empresa" | "sem_permissao";

export function validarDestino(s: ServicoEquipa, d: DestinoServico): { ok: true } | { ok: false; motivo: MotivoDestino } {
  if ((d.pessoa_id ?? null) === (s.pessoa_id ?? null)) return { ok: false, motivo: "mesmo" };
  if (!s.pode_atribuir) return { ok: false, motivo: "fixo" };
  if (d.pessoa_id !== null && d.organization_id && d.organization_id !== s.organization_id) return { ok: false, motivo: "empresa" };
  if (d.pessoa_id !== null && d.editar === false) return { ok: false, motivo: "sem_permissao" };
  return { ok: true };
}

export const TEXTO_DESTINO: Record<MotivoDestino, string> = {
  mesmo: "O serviço já está aí.",
  fixo: "Sem permissão para mudar a pessoa deste serviço.",
  empresa: "Só pessoas da empresa do serviço o podem receber.",
  sem_permissao: "Sem permissão para atribuir serviços a esta equipa.",
};

/* ------------------------------------------------------------------ atribuição (otimista e desfazer) ------------------------------------------------------------------ */

export interface Atribuicao {
  tipo: TipoServico;
  ref: string;
  /** null = por atribuir (turno: vago). */
  pessoa: string | null;
  pessoaNome?: string | null;
}

/** Os serviços depois da atribuição (para a cache, antes de o servidor responder). */
export function aplicarAtribuicao<S extends ServicoEquipa>(servicos: readonly S[], a: Atribuicao): S[] {
  return servicos.map((s) => (s.tipo === a.tipo && s.ref_id === a.ref
    ? { ...s, pessoa_id: a.pessoa, pessoa_nome: a.pessoa ? a.pessoaNome ?? s.pessoa_nome : null }
    : s));
}

/** Uma atribuição feita, com o que lá estava (para «Desfazer»). */
export interface Feita { tipo: TipoServico; ref: string; titulo: string; de: string | null; deNome: string | null; para: string | null; paraNome: string | null }

/** A atribuição que desfaz `f`. */
export const inversoAtribuicao = (f: Feita): Atribuicao => ({ tipo: f.tipo, ref: f.ref, pessoa: f.de, pessoaNome: f.deNome });

/** «Hall · limpeza passa para Ana Silva.» / «… fica por atribuir.» / «Turno … fica vago.» */
export function textoAtribuicao(f: Pick<Feita, "titulo" | "para" | "paraNome" | "de" | "deNome"> & { tipo: TipoServico }): string {
  if (f.para === null) return `«${f.titulo}» ${f.tipo === "turno" ? "fica vago" : "fica por atribuir"}${f.deNome ? ` (era de ${f.deNome})` : ""}.`;
  return `«${f.titulo}» passa para ${f.paraNome ?? "outra pessoa"}${f.deNome ? ` (era de ${f.deNome})` : ""}.`;
}

/* ------------------------------------------------------------------ filtros e grupos ------------------------------------------------------------------ */

export interface FiltrosServico { tipo?: string; empresa?: string; edificio?: string; pesquisa?: string }

const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt");

export function filtrarServicos<S extends ServicoEquipa>(servicos: readonly S[], f: FiltrosServico): S[] {
  const q = normalizar((f.pesquisa ?? "").trim());
  return servicos.filter((s) => (!f.tipo || s.tipo === f.tipo)
    && (!f.empresa || s.organization_id === f.empresa)
    && (!f.edificio || s.edificio_id === f.edificio)
    && (!q || normalizar(`${s.titulo} ${s.detalhe ?? ""} ${s.edificio_nome} ${s.pessoa_nome ?? ""}`).includes(q)));
}

const ORDEM_TIPO: Record<TipoServico, number> = { turno: 0, limpeza: 1, revisao: 2, inspecao: 3, backlog: 4, ocorrencia: 5 };

/** Os serviços por edifício (edifícios por nome; dentro, em atraso primeiro, depois por tipo e título). */
export function agruparPorEdificio<S extends ServicoEquipa>(servicos: readonly S[]): { edificio_id: string; edificio_nome: string; servicos: S[] }[] {
  const m = new Map<string, { edificio_id: string; edificio_nome: string; servicos: S[] }>();
  for (const s of servicos) {
    const g = m.get(s.edificio_id) ?? { edificio_id: s.edificio_id, edificio_nome: s.edificio_nome || "Sem nome", servicos: [] };
    g.servicos.push(s);
    m.set(s.edificio_id, g);
  }
  const grupos = [...m.values()].sort((a, b) => a.edificio_nome.localeCompare(b.edificio_nome, "pt"));
  for (const g of grupos) {
    g.servicos.sort((a, b) => Number(b.atraso) - Number(a.atraso) || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo] || a.titulo.localeCompare(b.titulo, "pt"));
  }
  return grupos;
}

/** A pessoa com a função (afeta por omissão) no edifício, nessa empresa; null se não houver. */
export function afetaDoEdificio(afetacoes: readonly AfetacaoServico[] | null | undefined, edificio: string, org: string, funcao: "afeta" | "substituta" = "afeta"): string | null {
  return (afetacoes ?? []).find((a) => a.edificio_id === edificio && a.organization_id === org && a.funcao === funcao)?.pessoa_id ?? null;
}

/* ------------------------------------------------------------------ textos curtos ------------------------------------------------------------------ */

const DIAS_ABREV = ["seg.", "ter.", "qua.", "qui.", "sex.", "sáb.", "dom."] as const;
export const diaSemanaCurto = (d: number | null | undefined): string => (d && d >= 1 && d <= 7 ? DIAS_ABREV[d - 1]! : "");

/** «Diária», «Semanal», «Quinzenal», «Mensal», «A cada N dias». */
export function frequenciaCurta(dias: number | null | undefined): string {
  if (!dias || dias < 1) return "";
  if (dias === 1) return "Diária";
  if (dias === 7) return "Semanal";
  if (dias === 14) return "Quinzenal";
  if (dias === 30 || dias === 31) return "Mensal";
  return `A cada ${dias} dias`;
}

const dataCurta = (d: string | null | undefined): string => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "");

/** Quando acontece: «seg. 08:00–16:00», «Semanal · próxima 21/12», «até 30/12»; na ocorrência «aberta a 19/12». */
export function textoQuando(s: Pick<ServicoEquipa, "tipo" | "dia_semana" | "hora_inicio" | "hora_fim" | "frequencia_dias" | "proxima" | "marcada_para">): string {
  if (s.tipo === "turno") return [diaSemanaCurto(s.dia_semana), s.hora_inicio && s.hora_fim ? `${s.hora_inicio.slice(0, 5)}–${s.hora_fim.slice(0, 5)}` : ""].filter(Boolean).join(" ");
  const quando = dataCurta(s.proxima);
  if (s.tipo === "limpeza") return [frequenciaCurta(s.frequencia_dias), quando ? `próxima ${quando}` : ""].filter(Boolean).join(" · ");
  if (s.tipo === "ocorrencia" && s.marcada_para) return `marcada para ${dataCurta(s.marcada_para)}`;
  if (s.tipo === "ocorrencia") return quando ? `aberta a ${quando}` : ""; // a data da ocorrência é a de abertura, não um prazo
  if (s.tipo === "backlog") return quando ? `prevista ${quando}` : "";
  return quando ? `até ${quando}` : "";
}

/** 22/12: o dia (YYYY-MM-DD) em Lisboa, seja qual for o fuso do browser. */
export function diaLisboa(d: Date = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${v("year")}-${v("month")}-${v("day")}`;
}

/** Dias de `de` a `ate` (YYYY-MM-DD); negativo = `ate` já passou. */
const diasEntre = (de: string, ate: string): number => Math.round((Date.parse(`${ate.slice(0, 10)}T00:00:00Z`) - Date.parse(`${de.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

/**
 * 22/12: o prazo relativo ao dia de hoje (Lisboa): «hoje», «amanhã», «em 99 dias», «há 3 dias» (atrasado).
 * Só nos tipos com data própria (limpeza, revisão, inspeção, backlog). No turno a data é o próximo dia da semana e na ocorrência é o
 * dia em que foi aberta — aí não há prazo a mostrar (null).
 */
export function prazoRelativo(s: Pick<ServicoEquipa, "tipo" | "proxima"> & { atraso?: boolean }, hoje: string): { texto: string; atrasado: boolean } | null {
  if (s.tipo === "turno" || s.tipo === "ocorrencia") return null;
  if (!s.proxima || !/^\d{4}-\d{2}-\d{2}/.test(s.proxima) || !/^\d{4}-\d{2}-\d{2}/.test(hoje)) return null;
  const n = diasEntre(hoje, s.proxima);
  // o servidor diz que está em atraso mas a data ainda não passou (ex.: limpeza em atraso tem a próxima = hoje)
  if (s.atraso && n >= 0) return { texto: "em atraso", atrasado: true };
  if (n === 0) return { texto: "hoje", atrasado: false };
  if (n === 1) return { texto: "amanhã", atrasado: false };
  if (n > 1) return { texto: `em ${n} dias`, atrasado: false };
  return { texto: `há ${-n} ${n === -1 ? "dia" : "dias"}`, atrasado: true };
}

/** 22/12: «Helena Matos [DEMO]» → { nome: «Helena Matos», etiquetas: [«DEMO»] } (o nome sem o texto entre [ ], que vira selo). */
export function separarEtiquetas(nome: string | null | undefined): { nome: string; etiquetas: string[] } {
  const etiquetas: string[] = [];
  const limpo = (nome ?? "").replace(/\[([^\]]*)\]/g, (_, t: string) => { if (t.trim()) etiquetas.push(t.trim()); return " "; }).replace(/\s+/g, " ").trim();
  return { nome: limpo || "Sem nome", etiquetas };
}

/** 22/12: os chips do quadro como filtro: só os por atribuir, só os em atraso ou só os turnos vagos ("" = todos). */
export type EstadoFiltro = "" | "livres" | "atraso" | "vagos";

export function filtrarPorEstado<S extends ServicoEquipa>(servicos: readonly S[], estado: EstadoFiltro): S[] {
  if (estado === "livres") return servicos.filter((s) => !s.pessoa_id);
  if (estado === "atraso") return servicos.filter((s) => s.atraso);
  if (estado === "vagos") return servicos.filter((s) => s.tipo === "turno" && !s.pessoa_id);
  return [...servicos];
}

/** 22/12: «56 / 40 h de turnos» (com as horas do contrato do RH), «56 h de turnos» (sem) ou "" (sem turnos nem contrato). */
export function textoHorasTurnos(minutos: number, horasSemanais: number | null | undefined): string {
  const h = Math.round(minutos / 60);
  const contrato = Number(horasSemanais) > 0 ? Number(horasSemanais) : null;
  if (contrato) return minutos ? `${h} / ${contrato} h de turnos` : `contrato ${contrato} h/sem`;
  return minutos ? `${h} h de turnos` : "";
}

/** 23/12: as horas marcadas da pessoa: «32h de 40h · 3 tarefas sem duração». Sem elas (servidor antigo), as horas de turnos. */
export function textoHorasPessoa(p: Pick<PessoaEquipa, "minutos_marcados" | "minutos_semana" | "sem_duracao" | "horas_semanais">, minutosTurnos: number): string {
  if (p.minutos_marcados === undefined) return textoHorasTurnos(minutosTurnos, p.horas_semanais);
  return [p.minutos_marcados || p.minutos_semana ? textoHorasDe(p.minutos_marcados, p.minutos_semana) : "", p.sem_duracao ? textoSemDuracao(p.sem_duracao) : ""].filter(Boolean).join(" · ");
}

/** 23/12: a explicação da carga (a regra de bmg_carga_semana), no máximo 100 %. */
export const TEXTO_CARGA = "A carga são as horas marcadas da pessoa esta semana na agenda (turnos, limpezas, revisões, inspeções, backlog e ocorrências) sobre as horas por semana no RH, ou 40 h se não houver. Uma tarefa ainda sem duração conta 5 %. Fica a laranja a partir de 80 %.";
export const TEXTO_HORAS = "«32h de 40h» são as horas marcadas e as horas por semana no RH. Uma tarefa feita dentro do turno não conta duas vezes.";
/** O limite a partir do qual a carga fica a laranja (igual no Quadro e nos Cartões). */
export const CARGA_ALTA = 80;

/* ------------------------------------------------------------------ pré-visualização da semana ------------------------------------------------------------------ */

/** O que entra na pré-visualização: um serviço existente ou um novo (com a validade, no turno). */
export type ItemPrevisao = Pick<ServicoEquipa, "tipo" | "titulo" | "frequencia_dias" | "dia_semana" | "hora_inicio" | "hora_fim" | "proxima"> & {
  chave: string;
  valido_de?: string | null;
  valido_ate?: string | null;
};

export interface BlocoPrevisao { chave: string; tipo: TipoServico; titulo: string; hora_inicio: string | null; hora_fim: string | null }

/** Os blocos que cada item dá em cada um dos 7 `dias` (segunda a domingo, YYYY-MM-DD). */
export function previsaoSemana(itens: readonly ItemPrevisao[], dias: readonly string[]): BlocoPrevisao[][] {
  const out: BlocoPrevisao[][] = dias.map(() => []);
  const ini = dias[0], fim = dias[dias.length - 1];
  if (!ini || !fim) return out;
  const idx = new Map(dias.map((d, i) => [d, i]));
  const por = (it: ItemPrevisao, dia: string) => {
    const i = idx.get(dia);
    if (i === undefined) return;
    out[i]!.push({ chave: it.chave, tipo: it.tipo, titulo: it.titulo, hora_inicio: it.tipo === "turno" ? it.hora_inicio : null, hora_fim: it.tipo === "turno" ? it.hora_fim : null });
  };
  for (const it of itens) {
    if (it.tipo === "turno") {
      const d = it.dia_semana && it.dia_semana >= 1 && it.dia_semana <= 7 ? dias[it.dia_semana - 1] : undefined;
      if (!d) continue;
      if (it.valido_de && d < it.valido_de) continue;
      if (it.valido_ate && d > it.valido_ate) continue;
      por(it, d);
      continue;
    }
    if (!it.proxima || !/^\d{4}-\d{2}-\d{2}/.test(it.proxima)) continue;
    const p = it.proxima.slice(0, 10);
    const freq = it.tipo === "limpeza" ? Math.floor(Number(it.frequencia_dias) || 0) : 0;
    if (freq >= 1) {
      let d = p;
      if (d < ini) {
        const atraso = Math.round((Date.parse(`${ini}T00:00:00Z`) - Date.parse(`${p}T00:00:00Z`)) / 86_400_000);
        d = somarDias(p, Math.ceil(atraso / freq) * freq);
      }
      for (let n = 0; d <= fim && n < 400; n++, d = somarDias(d, freq)) por(it, d);
    } else if (p >= ini && p <= fim) por(it, p);
  }
  return out;
}

/** A próxima vez de uma limpeza nova: a última vez + a frequência; sem última vez, hoje (a regra do servidor). */
export function proximaLimpezaNova(ultima: string | null | undefined, frequencia: number, hoje: string): string {
  return ultima && /^\d{4}-\d{2}-\d{2}$/.test(ultima) && frequencia >= 1 ? somarDias(ultima, frequencia) : hoje;
}

/* ------------------------------------------------------------------ horário do RH e turnos ------------------------------------------------------------------ */

export interface TurnoSemanal { chave?: string; titulo?: string; dia_semana: number | null; hora_inicio: string | null; hora_fim: string | null }

/** O horário do RH tem algum período? (sem horário não se avisa nada). */
export const temHorario = (h: readonly HorarioDia[] | null | undefined): boolean => (h ?? []).some((x) => !x.nao_trabalha && !!x.hora_inicio && !!x.hora_fim);

/** Os períodos de trabalho do dia (minutos), juntos quando se tocam. */
function periodosDoDia(h: readonly HorarioDia[], dia: number): { ini: number; fim: number }[] {
  const l: { ini: number; fim: number }[] = [];
  for (const x of h) {
    if (x.dia_semana !== dia || x.nao_trabalha) continue;
    const a = hhmmParaMin(x.hora_inicio), z = hhmmParaMin(x.hora_fim);
    if (a === null || z === null) continue;
    l.push({ ini: a, fim: z <= a ? MIN_DIA : z });
  }
  l.sort((a, b) => a.ini - b.ini);
  const out: { ini: number; fim: number }[] = [];
  for (const p of l) {
    const u = out[out.length - 1];
    if (u && p.ini <= u.fim) u.fim = Math.max(u.fim, p.fim);
    else out.push({ ...p });
  }
  return out;
}

/** O dia (1–7) é de folga no horário do RH? null = sem horário (não se sabe). */
export function diaDeFolga(h: readonly HorarioDia[] | null | undefined, dia: number): boolean | null {
  if (!temHorario(h)) return null;
  return periodosDoDia(h ?? [], dia).length === 0;
}

/** O turno sai do horário do RH da pessoa (ou cai num dia de folga)? null = sem horário no RH ou turno sem horas. */
export function turnoForaDoHorario(h: readonly HorarioDia[] | null | undefined, t: TurnoSemanal): boolean | null {
  if (!temHorario(h) || !t.dia_semana) return null;
  const a = hhmmParaMin(t.hora_inicio), z = hhmmParaMin(t.hora_fim);
  if (a === null || z === null) return null;
  const d = t.dia_semana;
  const partes = z > a ? [{ dia: d, ini: a, fim: z }] : [{ dia: d, ini: a, fim: MIN_DIA }, ...(z > 0 ? [{ dia: (d % 7) + 1, ini: 0, fim: z }] : [])];
  return partes.some((p) => !periodosDoDia(h ?? [], p.dia).some((x) => x.ini <= p.ini && x.fim >= p.fim));
}

/** O intervalo do turno em minutos da semana (segunda 00:00 = 0); 24h quando o fim é igual ao início. */
function intervaloSemana(t: TurnoSemanal): { a: number; z: number } | null {
  const ini = hhmmParaMin(t.hora_inicio), fim = hhmmParaMin(t.hora_fim);
  if (!t.dia_semana || ini === null || fim === null) return null;
  const a = (t.dia_semana - 1) * MIN_DIA + ini;
  return { a, z: a + (fim > ini ? fim - ini : fim + MIN_DIA - ini) };
}

/** Os turnos de `existentes` que se cruzam com `novo` na semana (a semana dá a volta: domingo à noite toca na segunda). */
export function turnosSobrepostos<T extends TurnoSemanal>(existentes: readonly T[], novo: TurnoSemanal): T[] {
  const n = intervaloSemana(novo);
  if (!n) return [];
  return existentes.filter((t) => {
    if (novo.chave && t.chave === novo.chave) return false;
    const i = intervaloSemana(t);
    if (!i) return false;
    return [-MIN_SEMANA, 0, MIN_SEMANA].some((k) => i.a + k < n.z && n.a < i.z + k);
  });
}

/* ------------------------------------------------------------------ cartão da pessoa ------------------------------------------------------------------ */

export interface AlertaPessoa { tipo: "fora_horario" | "sobreposicao"; texto: string }

/** Os avisos da pessoa: turnos fora do horário do RH e turnos que se sobrepõem (só se avisa; o servidor decide). */
export function alertasPessoa(horario: readonly HorarioDia[] | null | undefined, servicos: readonly ServicoEquipa[]): AlertaPessoa[] {
  const turnos = servicos.filter((s) => s.tipo === "turno").map((s) => ({ ...s, chave: chaveServico(s) }));
  const out: AlertaPessoa[] = [];
  for (const t of turnos) {
    if (turnoForaDoHorario(horario, t)) {
      out.push({ tipo: "fora_horario", texto: `Turno de ${diaSemanaCurto(t.dia_semana)} ${t.hora_inicio?.slice(0, 5)}–${t.hora_fim?.slice(0, 5)} em ${t.edificio_nome} fora do horário do RH.` });
    }
  }
  const vistos = new Set<string>();
  for (const t of turnos) {
    for (const o of turnosSobrepostos(turnos, t)) {
      const k = [t.chave, o.chave].sort().join("~");
      if (vistos.has(k)) continue;
      vistos.add(k);
      out.push({ tipo: "sobreposicao", texto: `Turnos sobrepostos: ${t.edificio_nome} (${diaSemanaCurto(t.dia_semana)} ${t.hora_inicio?.slice(0, 5)}) e ${o.edificio_nome} (${diaSemanaCurto(o.dia_semana)} ${o.hora_inicio?.slice(0, 5)}).` });
    }
  }
  return out;
}

export interface DiaMiniSemana { dia: string; n: number; tipos: TipoBlocoAgenda[]; minutos: number; atraso: boolean }

/** A semana da pessoa na agenda (para a mini-agenda): blocos, tipos (sem repetir), minutos de turno e se há atraso, por dia. */
export function resumoSemana(blocos: readonly BlocoAgendaF4[], pessoa: string, dias: readonly string[]): DiaMiniSemana[] {
  const m = new Map(dias.map((d) => [d, { dia: d, n: 0, tipos: [] as TipoBlocoAgenda[], minutos: 0, atraso: false }]));
  for (const b of blocos) {
    if (b.pessoa_id !== pessoa) continue;
    const x = m.get(b.dia);
    if (!x) continue;
    x.n += 1;
    if (!x.tipos.includes(b.tipo)) x.tipos.push(b.tipo);
    const i = b.tipo === "turno" ? intervaloBloco(b) : null;
    if (i) x.minutos += i.fim - i.ini;
    if (b.atraso) x.atraso = true;
  }
  return dias.map((d) => m.get(d)!);
}

/** 18/12: quantos blocos feitos da pessoa na semana estão por validar, validados ou a corrigir (os que trazem `validacao`). */
export interface ValidacoesPessoa { por_validar: number; validada: number; correcao: number }

export function validacoesPessoa(blocos: readonly Pick<BlocoAgendaF4, "pessoa_id" | "validacao">[], pessoa: string): ValidacoesPessoa {
  const r: ValidacoesPessoa = { por_validar: 0, validada: 0, correcao: 0 };
  for (const b of blocos) {
    if (b.pessoa_id !== pessoa || !b.validacao) continue;
    const v = b.validacao === "corrigir" ? "correcao" : b.validacao;
    if (v in r) r[v] += 1;
  }
  return r;
}

/** Os tipos que se podem criar de novo para a empresa no edifício: limpeza (empresa de limpeza), turno (concierge), backlog (a dona). */
export function tiposNovos(
  edificio: { organization_id: string; empresas?: readonly { org_id: string; papel: string; ativa?: boolean }[] | null },
  org: string,
): TipoServico[] {
  const papeis = new Set((edificio.empresas ?? []).filter((e) => e.org_id === org && e.ativa !== false).map((e) => e.papel));
  const out: TipoServico[] = [];
  if (papeis.has("limpeza")) out.push("limpeza");
  if (papeis.has("concierge")) out.push("turno");
  if (edificio.organization_id === org || papeis.has("gestor")) out.push("backlog");
  return out;
}

/** Uma empresa com secção nas Equipas. */
export interface EmpresaEquipa { id: string; nome: string }
