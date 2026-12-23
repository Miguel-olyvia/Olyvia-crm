// BMG-Services (23/12): as regras do «Comando» (/edificios/comando), puras e testadas. Dos dados que os outros ecrãs já leem saem:
//  - as decisões com proposta (falta, ocorrência sem responsável, turno vago, serviço por atribuir, atraso, equipamento que avaria demais,
//    inspeção fora da validade, pessoa sobrecarregada), cada item com quem o faz (ou o dia) e o porquê;
//  - as ligações aos outros módulos (Por validar, Contratos, FM, Consumíveis, Portaria, estimativas), que só levam ao sítio certo.
// Nada aqui grava: gravações() diz que RPC existente chamar por item e como a desfazer. Quem decide continua a ser o servidor.
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";
import type { BlocoAgendaF4, OperacaoEdificio, PessoaEquipa } from "@/hooks/bmg/tiposF4";
import type { PrazoContrato } from "@/hooks/bmg/tiposF3";
import type { AfetacaoServico, ServicoEquipa, TipoServico } from "@/hooks/bmg/tiposServicos";
import { CARGA_VAZIA, cargaPorPessoaDia, eTarefa } from "../agenda/regrasGantt";
import { PESO_SEM_DURACAO, cargaPctSemana, pesoTarefa, textoHorasDe } from "../duracao";
import { CARGA_ALTA } from "../equipas/regrasDistribuicao";
import { destinoServico } from "../equipas/regrasEquipas";

export interface PessoaComando extends PessoaEquipa { organization_id: string; empresa: string | null }
export interface EdificioComando { id: string; nome: string; lat: number | null; lng: number | null; gestor_pessoa_id: string | null; organization_id: string }
export interface DiaAusente { pessoa_id: string; dia: string; fraccao: number }
/** Uma falta dita no Comando, que ainda não está no RH. */
export interface FaltaDita { pessoa_id: string; de: string; ate: string }
export interface DadosComando {
  hoje: string;
  pessoas: PessoaComando[];
  servicos: ServicoEquipa[];
  /** Os blocos desta semana e da seguinte. */
  blocos: BlocoAgendaF4[];
  afetacoes: AfetacaoServico[];
  ausencias: DiaAusente[];
  ditas?: FaltaDita[];
  edificios: EdificioComando[];
  /** Todas as dos últimos 90 dias (para o padrão das avarias) e as abertas. */
  ocorrencias: OcorrenciaResumo[];
  operacao: OperacaoEdificio[];
  prazos: PrazoContrato[];
  porValidar: number | null;
  pode: { criarIntervencao: boolean; verEdificio: boolean; verContratos: boolean; verAusencias: boolean };
}

/** Limites das propostas. */
export const MAX_POR_DIA = 7;
/** O mesmo limite a partir do qual as Equipas põem a carga a laranja. */
export const LIMITE_CARGA = CARGA_ALTA;
export const AVARIAS_DEMAIS = 3;

export interface Candidato { id: string; nome: string; ok: boolean; pontos: number; porque: string; aviso: string | null }
export type Operacao = "dia" | "atribuir" | "data" | "criar";
export interface ItemDecisao {
  id: string; op: Operacao; tipo: TipoServico; ref: string; edificio_id: string; edificio: string; titulo: string; quando: string;
  /** O dia do plano (p_dia de bmg_mover_bloco). */
  dia: string;
  de: string | null; pessoa: string | null; novoDia: string | null; minimo: string | null;
  candidatos: Candidato[]; porque: string; aviso: string | null; falha: string | null; ativo: boolean; para: string | null;
}
export interface Ligacao { texto: string; sub: string | null; para: string }
export type TipoDecisao = "falta" | "ocorrencias" | "inspecao" | "avarias" | "atraso" | "vagos" | "livres" | "carga" | "semana"
  | "validar" | "sla" | "contratos" | "fm" | "consumiveis" | "portaria" | "estimativas";
export interface Decisao {
  id: string; tipo: TipoDecisao; tom: "mau" | "aviso" | "info"; titulo: string; resumo: string; porque: string[];
  itens: ItemDecisao[]; ligacoes: Ligacao[]; modulo: { rotulo: string; para: string }; pessoa_id: string | null; edificios: string[];
}
export type Escolhas = Record<string, { pessoa?: string; dia?: string; fora?: boolean }>;

/* ------------------------------------------------------------------ datas e texto ------------------------------------------------------------------ */

const data = (s: string) => { const [a, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(a ?? 1970, (m ?? 1) - 1, d ?? 1); };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const somar = (s: string, n: number) => { const d = data(s); d.setDate(d.getDate() + n); return iso(d); };
export const entre = (a: string, b: string) => Math.round((data(b).getTime() - data(a).getTime()) / 86_400_000);
export const diaSemana = (s: string) => ((data(s).getDay() + 6) % 7) + 1;
export const segundaDe = (s: string) => somar(s, 1 - diaSemana(s));
export const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
export const primeiro = (nome: string | null | undefined) => (nome ?? "").trim().split(/\s+/)[0] || "Sem nome";
const CURTO = ["seg.", "ter.", "qua.", "qui.", "sex.", "sáb.", "dom."];
const FOLGA = ["à segunda", "à terça", "à quarta", "à quinta", "à sexta", "ao sábado", "ao domingo"];
const TODOS = ["todas as segundas", "todas as terças", "todas as quartas", "todas as quintas", "todas as sextas", "todos os sábados", "todos os domingos"];
export function textoDia(s: string, hoje: string): string {
  const n = entre(hoje, s);
  return n === 0 ? "hoje" : n === 1 ? "amanhã" : `${CURTO[diaSemana(s) - 1]} ${s.slice(8, 10)}/${s.slice(5, 7)}`;
}
const simples = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
/** [início, fim] em minutos; fim ≤ início termina no dia seguinte. */
const janela = (ini: string, fim: string): [number, number] => { const a = minutos(ini), b = minutos(fim); return [a, b <= a ? b + 1440 : b]; };
const cruzam = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1];

/* ------------------------------------------------------------------ ofícios ------------------------------------------------------------------ */

/** As famílias de ofício. Os nomes vêm do Catálogo («Eletricista», «Técnico de AVAC»…), por isso compara-se por radical. */
const FAMILIAS: readonly { rotulo: string; pede: RegExp; tem: RegExp }[] = [
  { rotulo: "elevadores", pede: /elevador|ascensor|monta-?cargas/, tem: /elevador|ascensor/ },
  { rotulo: "gás", pede: /\bgas\b/, tem: /\bgas\b/ },
  { rotulo: "segurança contra incêndio", pede: /incendio|extintor|sadi|sprinkler/, tem: /incendio|extintor|seguranca/ },
  { rotulo: "AVAC", pede: /avac|ar condicionado|ventila|caldeira/, tem: /avac|climatiza/ },
  { rotulo: "canalização", pede: /canaliza|\bagua|fuga|esgoto|bomba/, tem: /canaliza/ },
  { rotulo: "eletricidade", pede: /eletric|gerador|quadro|ilumina|\bluz|videoporteiro|intercomunica/, tem: /eletric/ },
  { rotulo: "serralharia", pede: /serralh|portao|fechadura|caixilh/, tem: /serralh/ },
];
const LIMPEZA = { rotulo: "limpeza", tem: /limpeza|limpador/ };
const VIDROS = { rotulo: "vidros", tem: /vidro/ };
const PORTARIA = { rotulo: "portaria", tem: /portari|porteir|rece[cp]|concierge/ };

export function oficioPedido(tipo: TipoServico, texto: string): { rotulo: string; tem: RegExp } | null {
  const t = simples(texto);
  if (tipo === "turno") return PORTARIA;
  if (tipo === "limpeza") return /vidro/.test(t) ? VIDROS : LIMPEZA;
  if (tipo === "backlog") return null;
  return FAMILIAS.find((f) => f.pede.test(t)) ?? null;
}
/** "sim" (tem no RH ou no cargo), "confirmar" (sem ofícios no RH, ou manutenção geral), "nao" (tem outros). */
export function temOficio(p: Pick<PessoaComando, "oficios" | "cargo">, o: { tem: RegExp } | null): "sim" | "confirmar" | "nao" {
  if (!o) return "sim";
  const lista = (p.oficios ?? []).map(simples), cargo = simples(p.cargo ?? "");
  if (lista.some((x) => o.tem.test(x)) || (cargo && o.tem.test(cargo))) return "sim";
  if (!lista.length || lista.some((x) => /manutencao/.test(x))) return "confirmar";
  return "nao";
}

/* ------------------------------------------------------------------ disponibilidade ------------------------------------------------------------------ */

export const ausente = (d: Pick<DadosComando, "ausencias">, pessoa: string, dia: string) => d.ausencias.some((a) => a.pessoa_id === pessoa && a.dia === dia && a.fraccao >= 1);
const meioDia = (d: Pick<DadosComando, "ausencias">, pessoa: string, dia: string) => d.ausencias.some((a) => a.pessoa_id === pessoa && a.dia === dia && a.fraccao > 0 && a.fraccao < 1);

/** O horário do RH nesse dia: "folga", as janelas, ou "sem" (não há horário registado). */
export function horarioNoDia(p: Pick<PessoaComando, "horario">, dia: string): "folga" | "sem" | [number, number][] {
  const h = p.horario ?? [];
  if (!h.length) return "sem";
  const l = h.filter((x) => x.dia_semana === diaSemana(dia) && !x.nao_trabalha && x.hora_inicio && x.hora_fim);
  return l.length ? l.map((x) => janela(x.hora_inicio!, x.hora_fim!)) : "folga";
}
const trabalha = (d: DadosComando, p: PessoaComando, dia: string) => {
  const h = horarioNoDia(p, dia);
  return !ausente(d, p.pessoa_id, dia) && h !== "folga" && (h !== "sem" || diaSemana(dia) <= 5);
};
function km(a: EdificioComando | undefined, b: EdificioComando | undefined): number | null {
  if (!a || !b || a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}
/** Os minutos por semana da pessoa no RH (null = sem horas registadas). */
const capSemana = (p: Pick<PessoaComando, "minutos_semana" | "horas_semanais"> | undefined): number | null => p?.minutos_semana ?? (Number(p?.horas_semanais) > 0 ? Number(p!.horas_semanais) * 60 : null);
const somarCarga = (blocos: readonly BlocoAgendaF4[]) => [...cargaPorPessoaDia(blocos).values()].reduce((a, c) => ({ minutos: a.minutos + c.minutos, semDuracao: a.semDuracao + c.semDuracao }), CARGA_VAZIA);
/** A carga da semana em % (a mesma conta das Equipas: horas marcadas ÷ horas do RH; uma tarefa sem duração vale 5 %). */
export const cargaPct = (d: Pick<DadosComando, "blocos" | "hoje" | "pessoas">, pessoa: string) => {
  const ini = segundaDe(d.hoje), fim = somar(ini, 6), c = somarCarga(d.blocos.filter((b) => b.pessoa_id === pessoa && b.dia >= ini && b.dia <= fim));
  return cargaPctSemana(c.minutos, c.semDuracao, capSemana(d.pessoas.find((p) => p.pessoa_id === pessoa)));
};
/** Quanto pesa um bloco, em tarefas: uma sem duração é 1; as outras contam pelas horas (2 h de 40 h = 1). */
const peso = (b: BlocoAgendaF4, cap: number | null) => {
  if (!eTarefa(b)) return b.hora_inicio && b.hora_fim ? pesoTarefa(janela(b.hora_inicio, b.hora_fim)[1] - janela(b.hora_inicio, b.hora_fim)[0], cap) / PESO_SEM_DURACAO : 0;
  return pesoTarefa(b.duracao_min, cap) / PESO_SEM_DURACAO;
};
const pesoDe = (l: readonly BlocoAgendaF4[], cap: number | null) => l.reduce((a, b) => a + peso(b, cap), 0);

interface Alvo { tipo: TipoServico; ref: string; dia: string; ini: string | null; fim: string | null; org: string; edificio: string; texto: string; dur?: number | null }

/** As pessoas da empresa do serviço, da melhor para a pior; as que não podem vão no fim, com o motivo. */
export function candidatos(d: DadosComando, t: Alvo, menos: string | null): Candidato[] {
  const of = oficioPedido(t.tipo, t.texto), ed = d.edificios.find((e) => e.id === t.edificio), ate = somar(d.hoje, 6);
  return d.pessoas.filter((p) => p.organization_id === t.org && p.pessoa_id !== menos).map((p): Candidato => {
    const nao = (porque: string): Candidato => ({ id: p.pessoa_id, nome: p.nome, ok: false, pontos: -1, porque, aviso: null });
    const meus = d.blocos.filter((b) => b.pessoa_id === p.pessoa_id && !(b.tipo === t.tipo && b.ref_id === t.ref));
    const noDia = meus.filter((b) => b.dia === t.dia), cap = capSemana(p), semana = pesoDe(meus.filter((b) => b.dia >= d.hoje && b.dia <= ate), cap);
    if (ausente(d, p.pessoa_id, t.dia)) return nao("também está ausente");
    const h = horarioNoDia(p, t.dia), avisos: string[] = [];
    if (h === "folga") return nao(`folga ${FOLGA[diaSemana(t.dia) - 1]}`);
    if (h === "sem") { if (diaSemana(t.dia) > 5) return nao("sem horário de fim de semana no RH"); avisos.push("horário por registar no RH"); }
    const sabe = temOficio(p, of);
    if (sabe === "nao") return nao(`sem o ofício de ${of!.rotulo}`);
    if (sabe === "confirmar") avisos.push(`ofício de ${of!.rotulo} por confirmar`);
    if (t.ini && t.fim) {
      const j = janela(t.ini, t.fim);
      if (h !== "sem" && !h.some((x) => x[0] <= j[0] && x[1] >= j[1])) return nao("fora do horário no RH");
      // turno contra turno, tarefa contra tarefa (uma tarefa dentro de um turno é normal)
      const c = noDia.find((b) => (b.tipo === "turno") === (t.tipo === "turno") && b.hora_inicio && b.hora_fim && cruzam(janela(b.hora_inicio, b.hora_fim), j));
      if (c) return nao(t.tipo === "turno" ? `já tem turno em ${c.edificio_nome ?? "outro edifício"}` : `já tem «${c.titulo}» às ${c.hora_inicio}`);
    }
    if (noDia.length >= MAX_POR_DIA) return nao(`dia cheio (${noDia.length} trabalhos)`);
    // com horas dos dois lados, o dia enche pelas horas do horário no RH
    if (t.tipo !== "turno" && h !== "sem") {
      const capDia = h.reduce((a, x) => a + x[1] - x[0], 0), min = somarCarga(noDia).minutos;
      if (min && min + (t.dur ?? 0) > capDia) return nao(`dia cheio (${textoHorasDe(min, capDia)})`);
    }
    if (meioDia(d, p.pessoa_id, t.dia)) avisos.push("ausente parte desse dia");
    const af = d.afetacoes.find((a) => a.pessoa_id === p.pessoa_id && a.edificio_id === t.edificio && a.organization_id === t.org);
    const la = noDia.some((b) => b.edificio_id === t.edificio), conhece = !!af || (p.edificios ?? []).some((e) => e.edificio_id === t.edificio);
    const dist = la ? 0 : noDia.map((b) => km(ed, d.edificios.find((e) => e.id === b.edificio_id))).filter((x): x is number => x !== null).sort((a, b) => a - b)[0] ?? null;
    const r: string[] = [];
    if (la) r.push("já lá está nesse dia"); else if (af?.funcao === "substituta") r.push("substituição prevista neste edifício"); else if (conhece) r.push("conhece o edifício");
    if (!la && dist !== null) r.push(`tem trabalho a ${dist.toFixed(1).replace(".", ",")} km`);
    r.push(noDia.length ? `${contar(noDia.length, "outro trabalho", "outros trabalhos")} nesse dia` : "dia livre");
    const pontos = 100 + (af ? (af.funcao === "substituta" ? 36 : 30) : conhece ? 21 : 0) + (la ? 30 : dist === null ? 4 : 20 * Math.max(-1, 1 - dist / 5))
      - 2 * (pesoDe(noDia, cap) * 2 + semana) - 15 * avisos.length;
    return { id: p.pessoa_id, nome: p.nome, ok: true, pontos, porque: r.join(" · "), aviso: avisos.length ? avisos.join(" · ") : null };
  }).sort((a, b) => b.pontos - a.pontos || a.nome.localeCompare(b.nome, "pt"));
}

/** O melhor dia da pessoa a partir de `de` (8 dias): trabalha, está presente e tem menos serviço; em empate, o mais cedo. */
export function melhorDia(d: DadosComando, pessoa: string | null, de: string): string {
  const p = d.pessoas.find((x) => x.pessoa_id === pessoa);
  let melhor = de, menor = Infinity;
  for (let i = 0; i < 8; i++) {
    const k = somar(de, i);
    if (p ? !trabalha(d, p, k) : diaSemana(k) > 5) continue;
    const n = pesoDe(d.blocos.filter((b) => b.pessoa_id === pessoa && b.dia === k), capSemana(p)) + i * 0.6;
    if (n < menor) { menor = n; melhor = k; }
  }
  return melhor;
}

/* ------------------------------------------------------------------ propostas ------------------------------------------------------------------ */

interface Pedido {
  op: Operacao; tipo: TipoServico; ref: string; edificio_id: string; edificio: string; titulo: string; org: string; de: string | null;
  dia: string; diaReal: string; ini: string | null; fim: string | null; quando: string; minimo?: string; porque?: string;
  /** O texto onde se procura o ofício pedido (por omissão, o título). */
  texto?: string;
  /** A duração prevista em minutos. */
  dur?: number | null;
}
const chaveItem = (p: Pick<Pedido, "op" | "tipo" | "ref" | "dia">) => `${p.op}|${p.tipo}|${p.ref}|${p.dia}`;

/** Aplica um item a uma cópia dos dados: a proposta seguinte já conta com ele. */
export function aplicar(d: DadosComando, i: ItemDecisao): DadosComando {
  if (i.op === "criar") {
    // a intervenção nova passa a existir (só conta aqui: não se volta a propor)
    const s: ServicoEquipa = { tipo: "backlog", ref_id: `novo:${i.ref}`, edificio_id: i.edificio_id, edificio_nome: i.edificio, organization_id: "", empresa_nome: null, titulo: i.titulo, detalhe: null, pessoa_id: i.pessoa, pessoa_nome: null,
      frequencia_dias: null, dia_semana: null, hora_inicio: null, hora_fim: null, proxima: i.novoDia, atraso: false, pode_atribuir: false };
    return { ...d, servicos: [...d.servicos, s] };
  }
  const nome = d.pessoas.find((p) => p.pessoa_id === i.pessoa)?.nome ?? null;
  const meu = (b: BlocoAgendaF4) => b.tipo === i.tipo && b.ref_id === i.ref;
  if (i.op === "dia") return { ...d, blocos: d.blocos.map((b) => (meu(b) && (b.dia_original ?? b.dia) === i.dia ? { ...b, pessoa_id: i.pessoa } : b)) };
  if (i.op === "data") {
    return { ...d, servicos: d.servicos.map((s) => (s.tipo === i.tipo && s.ref_id === i.ref ? { ...s, proxima: i.novoDia, atraso: false } : s)),
      blocos: d.blocos.map((b) => (meu(b) ? { ...b, dia: i.novoDia!, dia_original: i.novoDia!, atraso: false } : b)) };
  }
  const servicos = d.servicos.map((s) => (s.tipo === i.tipo && s.ref_id === i.ref ? { ...s, pessoa_id: i.pessoa, pessoa_nome: nome } : s));
  if (d.blocos.some(meu)) return { ...d, servicos, blocos: d.blocos.map((b) => (meu(b) ? { ...b, pessoa_id: i.pessoa } : b)) };
  const s = d.servicos.find((x) => x.tipo === i.tipo && x.ref_id === i.ref);
  const quando = i.tipo === "ocorrencia" ? s?.marcada_para : s?.proxima, dia = quando && quando > d.hoje ? quando.slice(0, 10) : d.hoje;
  return { ...d, servicos, blocos: [...d.blocos, { dia, dia_original: dia, pessoa_id: i.pessoa, tipo: i.tipo, ref_id: i.ref, edificio_id: i.edificio_id, edificio_nome: i.edificio,
    titulo: i.titulo, detalhe: null, atraso: false, ordem: "99", hora_inicio: s?.hora_inicio ?? null, hora_fim: s?.hora_fim ?? null, duracao_min: s?.duracao_min ?? null }] };
}
export const pronto = (i: ItemDecisao) => i.ativo && !i.falha;

/** Resolve os pedidos por ordem: cada escolha conta para a seguinte, por isso ninguém fica marcado duas vezes. */
export function resolver(d0: DadosComando, pedidos: readonly Pedido[], esc: Escolhas): ItemDecisao[] {
  let d = d0;
  return pedidos.map((p) => {
    const id = chaveItem(p), e = esc[id] ?? {};
    const i: ItemDecisao = {
      id, op: p.op, tipo: p.tipo, ref: p.ref, edificio_id: p.edificio_id, edificio: p.edificio, titulo: p.titulo, quando: p.quando, dia: p.dia, de: p.de,
      pessoa: null, novoDia: null, minimo: null, candidatos: [], porque: "", aviso: null, falha: null, ativo: !e.fora,
      para: p.op === "criar" ? `/edificios/${encodeURIComponent(p.edificio_id)}?separador=manutencao&item=${encodeURIComponent(p.ref)}`
        : destinoServico({ tipo: p.tipo, ref_id: p.ref, edificio_id: p.edificio_id }, d0.pode.verEdificio),
    };
    if (p.op === "data" || p.op === "criar") {
      i.minimo = p.minimo ?? d.hoje; i.pessoa = p.de; i.novoDia = e.dia && e.dia >= i.minimo ? e.dia : melhorDia(d, p.de, i.minimo);
      const nome = primeiro(d.pessoas.find((x) => x.pessoa_id === p.de)?.nome), n = d.blocos.filter((b) => b.pessoa_id === p.de && b.dia === i.novoDia).length;
      i.porque = p.porque ?? `${nome} ${n ? `tem ${contar(n, "trabalho", "trabalhos")} nesse dia` : "tem o dia livre"}`;
      const pes = d.pessoas.find((x) => x.pessoa_id === p.de);
      if (pes && !trabalha(d, pes, i.novoDia)) i.aviso = `${nome} não trabalha nesse dia`;
    } else {
      i.candidatos = candidatos(d, { tipo: p.tipo, ref: p.ref, dia: p.diaReal, ini: p.ini, fim: p.fim, org: p.org, edificio: p.edificio_id, texto: p.texto ?? p.titulo, dur: p.dur }, p.de);
      const c = (e.pessoa ? i.candidatos.find((x) => x.id === e.pessoa) : undefined) ?? i.candidatos.find((x) => x.ok);
      if (c) { i.pessoa = c.id; i.porque = c.ok ? c.porque : "Escolha sua"; i.aviso = c.ok ? c.aviso : c.porque; }
      else i.falha = i.candidatos.length ? `Ninguém pode: ${i.candidatos.slice(0, 4).map((x) => `${primeiro(x.nome)} (${x.porque})`).join(", ")}.` : "Não há mais ninguém nesta empresa.";
    }
    if (pronto(i)) d = aplicar(d, i);
    return i;
  });
}
export const depoisDe = (d: DadosComando, itens: readonly ItemDecisao[]): DadosComando => itens.filter(pronto).reduce(aplicar, d);

const util = (hoje: string, x: string | null) => { let k = !x || x < hoje ? hoje : x.slice(0, 10); while (diaSemana(k) > 5) k = somar(k, 1); return k; };
const doBloco = (d: DadosComando, b: BlocoAgendaF4, op: Operacao, org: string): Pedido => ({
  op, tipo: b.tipo as TipoServico, ref: b.ref_id, edificio_id: b.edificio_id ?? "", edificio: b.edificio_nome ?? "Sem edifício", titulo: b.titulo, org, de: b.pessoa_id,
  dia: b.dia_original ?? b.dia, diaReal: b.dia, ini: b.hora_inicio ?? null, fim: b.hora_fim ?? null, dur: b.duracao_min,
  quando: `${textoDia(b.dia, d.hoje)}${b.hora_inicio ? ` · ${b.hora_inicio}–${b.hora_fim}` : ""}`,
});
const doServico = (s: ServicoEquipa, hoje: string, op: Operacao, dia: string, quando: string): Pedido => ({
  op, tipo: s.tipo, ref: s.ref_id, edificio_id: s.edificio_id, edificio: s.edificio_nome, titulo: s.titulo, org: s.organization_id, de: s.pessoa_id,
  dia: op === "data" ? (s.proxima ?? hoje).slice(0, 10) : dia, diaReal: dia, ini: s.hora_inicio, fim: s.hora_fim, quando, dur: s.duracao_min,
  ...(s.tipo === "revisao" ? { texto: `${s.titulo} ${s.detalhe ?? ""}` } : {}),
});

/** Os dias seguidos em que cada pessoa falta (a partir de hoje), com o fim de semana a ligar sexta a segunda. */
export function periodosDeFalta(d: Pick<DadosComando, "ausencias" | "hoje">): { pessoa_id: string; de: string; ate: string }[] {
  const m = new Map<string, string[]>();
  for (const a of d.ausencias) if (a.fraccao >= 1 && a.dia >= d.hoje) m.set(a.pessoa_id, [...(m.get(a.pessoa_id) ?? []), a.dia]);
  return [...m].flatMap(([pessoa_id, dias]) => {
    const r: { pessoa_id: string; de: string; ate: string }[] = [];
    for (const k of [...new Set(dias)].sort()) {
      const u = r[r.length - 1], salto = u ? entre(u.ate, k) : 0;
      if (u && (salto <= 1 || (salto <= 3 && diaSemana(u.ate) >= 5 && diaSemana(k) === 1))) u.ate = k; else r.push({ pessoa_id, de: k, ate: k });
    }
    return r;
  }).sort((a, b) => a.de.localeCompare(b.de));
}

function pedidosFalta(d: DadosComando, f: { pessoa_id: string; de: string; ate: string }): Pedido[] {
  const org = d.pessoas.find((p) => p.pessoa_id === f.pessoa_id)?.organization_id;
  if (!org) return [];
  return d.blocos.filter((b) => b.pessoa_id === f.pessoa_id && b.dia >= d.hoje && ausente(d, f.pessoa_id, b.dia) && b.dia <= f.ate && b.dia >= f.de && !b.validacao && b.pode_pessoa !== false)
    .sort((a, b) => a.dia.localeCompare(b.dia) || a.ordem.localeCompare(b.ordem)).flatMap((b): Pedido[] => {
      if (b.tipo === "turno" || b.tipo === "limpeza") return [doBloco(d, b, "dia", org)];
      if ((b.tipo === "revisao" || b.tipo === "backlog") && b.pode_dia !== false) return [{ ...doBloco(d, b, "data", org), quando: `estava para ${textoDia(b.dia, d.hoje)}`, minimo: somar(f.ate, 1),
        dia: d.servicos.find((s) => s.tipo === b.tipo && s.ref_id === b.ref_id)?.proxima?.slice(0, 10) ?? b.dia }];
      return b.tipo === "inspecao" || b.tipo === "ocorrencia" ? [doBloco(d, b, "atribuir", org)] : [];
    });
}
/** Quantos trabalhos ficam por fazer nessa falta. */
export const trabalhoDeQuemFalta = (d: DadosComando, f: FaltaDita) => pedidosFalta(d, f).length;
function pedidosServicos(d: DadosComando) {
  const s = d.servicos.filter((x) => x.pode_atribuir), h = d.hoje, sem = s.filter((x) => !x.pessoa_id);
  const ha = (x: ServicoEquipa) => contar(entre(x.proxima!.slice(0, 10), h), "dia", "dias");
  const alta = new Map(d.ocorrencias.map((o) => [o.id, o]));
  // o turno tem dono no plano, mas ficou vago num dia: resolve-se só esse dia
  const soNesseDia = d.blocos.filter((b) => b.tipo === "turno" && !b.pessoa_id && b.dia >= h && b.pode_pessoa !== false).flatMap((b) => {
    const x = s.find((k) => k.tipo === "turno" && k.ref_id === b.ref_id && k.pessoa_id);
    return x ? [doBloco(d, b, "dia", x.organization_id)] : [];
  });
  return {
    ocorrencias: sem.filter((x) => x.tipo === "ocorrencia").sort((a, b) => Number(alta.get(b.ref_id)?.prioridade === "alta") - Number(alta.get(a.ref_id)?.prioridade === "alta") || Number(b.atraso) - Number(a.atraso))
      .map((x) => ({ ...doServico(x, h, "atribuir", util(h, x.marcada_para ?? h), [x.detalhe, x.marcada_para && x.marcada_para >= h ? `marcada para ${textoDia(x.marcada_para, h)}` : null, x.atraso ? "prazo de resposta ultrapassado" : null].filter(Boolean).join(" · ") || "por atribuir"), texto: `${x.titulo} ${alta.get(x.ref_id)?.categoria ?? ""}` })),
    vagos: [...soNesseDia, ...sem.filter((x) => x.tipo === "turno").map((x) => doServico(x, h, "atribuir", x.proxima && x.proxima >= h ? x.proxima : somar(h, ((x.dia_semana ?? diaSemana(h)) - diaSemana(h) + 7) % 7),
      `${TODOS[(x.dia_semana ?? 1) - 1]}${x.hora_inicio ? ` · ${x.hora_inicio}–${x.hora_fim}` : ""}`))],
    livres: sem.filter((x) => x.tipo !== "ocorrencia" && x.tipo !== "turno").sort((a, b) => (a.proxima ?? "9").localeCompare(b.proxima ?? "9"))
      .map((x) => doServico(x, h, "atribuir", util(h, x.proxima), x.atraso && x.proxima && x.proxima < h ? `em atraso há ${ha(x)}` : x.proxima ? `${x.tipo === "inspecao" ? "validade" : "próxima"} ${textoDia(x.proxima, h)}` : "sem data")),
    atraso: s.filter((x) => x.pessoa_id && (x.tipo === "revisao" || x.tipo === "backlog") && x.proxima && x.proxima.slice(0, 10) < h && !ausente(d, x.pessoa_id, h))
      .map((x) => doServico(x, h, "data", h, `em atraso há ${ha(x)}`)),
  };
}
function pedidosCarga(d: DadosComando): { p: PessoaComando; pct: number; pedidos: Pedido[] }[] {
  const fim = somar(segundaDe(d.hoje), 6);
  return d.pessoas.flatMap((p) => {
    const pct = cargaPct(d, p.pessoa_id);
    if (pct < LIMITE_CARGA) return [];
    const l = d.blocos.filter((b) => b.pessoa_id === p.pessoa_id && b.tipo === "limpeza" && b.dia > d.hoje && b.dia <= fim && !b.atraso && !b.validacao && b.pode_pessoa !== false && !ausente(d, p.pessoa_id, b.dia));
    // tira limpezas até a carga descer do limite
    let resto = pct;
    const tirar = l.filter((b) => { if (resto < LIMITE_CARGA) return false; resto -= pesoTarefa(b.duracao_min, capSemana(p)); return true; });
    return l.length ? [{ p, pct, pedidos: tirar.map((b) => doBloco(d, b, "dia", p.organization_id)) }] : [];
  });
}
/** Uma assinatura curta do conteúdo: dispensar uma decisão vale até ela mudar. */
const assinar = (l: readonly string[]) => { let h = 5381; for (const c of [...l].sort().join(",")) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
const MOD = {
  agenda: { rotulo: "Agenda", para: "/edificios/agenda" }, equipas: { rotulo: "Equipas", para: "/edificios/equipas" }, ocorrencias: { rotulo: "Ocorrências", para: "/edificios/ocorrencias" },
  validar: { rotulo: "Por validar", para: "/edificios/por-validar" }, contratos: { rotulo: "Contratos", para: "/edificios/contratos" }, carteira: { rotulo: "Carteira", para: "/edificios/carteira" },
  ausencias: { rotulo: "Ausências no RH", para: "/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias" },
} as const;
const tituloIntervencao = (que: string, s: string) => `${que}: ${s}`.slice(0, 200);

/** As decisões à espera. Com `edificio`, só o que é desse edifício (as pessoas continuam a contar com o trabalho que têm nos outros). */
export function decisoes(d: DadosComando, esc: Escolhas = {}, edificio?: string): Decisao[] {
  const out: Decisao[] = [], daqui = (id: string | null) => !edificio || id === edificio, so = (l: Pedido[]) => l.filter((p) => daqui(p.edificio_id)), T = pedidosServicos(d);
  const L = { ocorrencias: so(T.ocorrencias), vagos: so(T.vagos), livres: so(T.livres), atraso: so(T.atraso) };
  const operacao = d.operacao.filter((o) => daqui(o.edificio_id)), ocorrencias = d.ocorrencias.filter((o) => daqui(o.edificio_id));
  const por = (x: Omit<Decisao, "itens" | "ligacoes" | "edificios" | "pessoa_id"> & { pessoa_id?: string }, pedidos: Pedido[]) => {
    if (pedidos.length) out.push({ pessoa_id: null, ...x, id: `${x.id}-${assinar(pedidos.map(chaveItem))}`, itens: resolver(d, pedidos, esc), ligacoes: [], edificios: [...new Set(pedidos.map((p) => p.edificio_id))] });
  };
  const ligar = (x: Omit<Decisao, "itens" | "ligacoes" | "edificios" | "pessoa_id">, l: (Ligacao & { ed?: string })[]) => {
    if (l.length) out.push({ pessoa_id: null, ...x, id: `${x.id}-${assinar(l.map((k) => k.para + k.sub))}`, itens: [], ligacoes: l.map(({ texto, sub, para }) => ({ texto, sub, para })), edificios: [...new Set(l.flatMap((k) => (k.ed ? [k.ed] : [])))] });
  };
  const ficha = (id: string, sep: string) => `/edificios/${encodeURIComponent(id)}?separador=${sep}`;

  for (const f of periodosDeFalta(d)) {
    const p = d.pessoas.find((x) => x.pessoa_id === f.pessoa_id);
    if (!p) continue;
    const ped = so(pedidosFalta(d, f)), colegas = d.pessoas.filter((x) => x.organization_id === p.organization_id).length - 1;
    por({ id: `falta-${p.pessoa_id}`, tipo: "falta", tom: "mau", pessoa_id: p.pessoa_id, modulo: d.pode.verAusencias ? MOD.ausencias : MOD.agenda,
      titulo: `${primeiro(p.nome)} falta ${f.de === f.ate ? textoDia(f.de, d.hoje) : `de ${textoDia(f.de, d.hoje)} até ${textoDia(f.ate, d.hoje)}`}`,
      resumo: `${contar(ped.length, "trabalho fica", "trabalhos ficam")} sem ninguém em ${contar(new Set(ped.map((x) => x.edificio_id)).size, "edifício", "edifícios")}.`,
      porque: [d.ditas?.some((x) => x.pessoa_id === f.pessoa_id && x.de <= f.ate && x.ate >= f.de) ? "A falta foi dita aqui: falta registá-la no RH." : "A ausência está registada no RH.", `Cruzei folgas, horários, ofícios, turnos e distâncias de ${contar(colegas, "colega", "colegas")}${p.empresa ? ` da ${p.empresa}` : ""}.`,
        "Nos turnos e limpezas, a substituição vale só nesses dias: o plano normal não muda.", "As revisões e intervenções ficam com a mesma pessoa, no regresso, no dia com menos trabalho."] }, ped);
  }
  por({ id: "ocorrencias", tipo: "ocorrencias", tom: "mau", modulo: MOD.ocorrencias, titulo: `${contar(L.ocorrencias.length, "ocorrência espera", "ocorrências esperam")} por alguém`,
    resumo: "Ainda sem responsável.", porque: ["As de prioridade alta são distribuídas primeiro.", "Proponho quem tem o ofício certo; em caso de empate, quem já anda por perto."] }, L.ocorrencias);

  const intervencoes = new Set(d.servicos.filter((s) => s.tipo === "backlog").map((s) => `${s.edificio_id}|${simples(s.titulo)}`));
  const criar = (e: EdificioComando | undefined, ref: string, titulo: string): Pedido | null => {
    if (!d.pode.criarIntervencao || !e || intervencoes.has(`${e.id}|${simples(titulo)}`)) return null;
    const g = d.pessoas.find((p) => p.pessoa_id === e.gestor_pessoa_id);
    return { op: "criar", tipo: "backlog", ref, edificio_id: e.id, edificio: e.nome, titulo, org: e.organization_id, de: g?.pessoa_id ?? null, dia: d.hoje, diaReal: d.hoje, ini: null, fim: null,
      quando: "intervenção nova no FM", porque: g ? `${primeiro(g.nome)} gere este edifício` : "Este edifício ainda não tem gestor FM" };
  };
  for (const s of d.servicos.filter((x) => x.tipo === "inspecao" && daqui(x.edificio_id) && x.proxima && x.proxima.slice(0, 10) < d.hoje)) {
    const c = criar(d.edificios.find((e) => e.id === s.edificio_id), s.ref_id, tituloIntervencao("Marcar inspeção", s.titulo));
    if (c) por({ id: `inspecao-${s.ref_id}`, tipo: "inspecao", tom: "mau", modulo: { rotulo: "Manutenção", para: ficha(s.edificio_id, "manutencao") }, titulo: "Inspeção fora da validade",
      resumo: `${s.titulo}, ${s.edificio_nome}: expirou há ${contar(entre(s.proxima!, d.hoje), "dia", "dias")}.`, porque: ["Não mudo a validade: só avança com o relatório da entidade inspetora.", "Proponho uma intervenção para a marcar já."] }, [c]);
  }
  const avarias = new Map<string, OcorrenciaResumo[]>();
  for (const o of ocorrencias) if (o.equipamento_id && entre(o.criada_em, d.hoje) <= 90) avarias.set(o.equipamento_id, [...(avarias.get(o.equipamento_id) ?? []), o]);
  for (const [q, l] of avarias) {
    if (l.length < AVARIAS_DEMAIS) continue;
    const nome = l[0]!.equipamento_nome ?? "Equipamento", c = criar(d.edificios.find((e) => e.id === l[0]!.edificio_id), q, tituloIntervencao("Avaliar substituição ou reparação de fundo", nome));
    if (c) por({ id: `avarias-${q}-${l.length}`, tipo: "avarias", tom: "aviso", modulo: { rotulo: "Manutenção", para: ficha(l[0]!.edificio_id, "manutencao") }, titulo: `${nome} avaria demais`,
      resumo: `${l.length} ocorrências em 90 dias, ${l[0]!.edificio_nome ?? "sem edifício"}.`, porque: [`Ocorrências: ${l.map((o) => o.numero ?? o.titulo).join(", ")}.`, "Um padrão assim pede uma decisão de fundo, não mais um remendo."] }, [c]);
  }
  por({ id: "atraso", tipo: "atraso", tom: "aviso", modulo: MOD.agenda, titulo: `${contar(L.atraso.length, "trabalho em atraso", "trabalhos em atraso")} por remarcar`, resumo: "Com pessoa atribuída, mas a data já passou.",
    porque: ["Procurei o próximo dia de trabalho de cada pessoa com menos serviço.", "A pessoa é a mesma: só muda a data."] }, L.atraso);
  por({ id: "vagos", tipo: "vagos", tom: "aviso", modulo: MOD.agenda, titulo: contar(L.vagos.length, "turno de portaria vago", "turnos de portaria vagos"), resumo: "Sem alguém marcado, a portaria fica por assegurar.",
    porque: ["Verifiquei folgas, horário e turnos sobrepostos.", "Quem já trabalha no edifício tem prioridade."] }, L.vagos);
  por({ id: "livres", tipo: "livres", tom: "info", modulo: MOD.equipas, titulo: contar(L.livres.length, "serviço por atribuir", "serviços por atribuir"), resumo: "Sem pessoa, não aparecem na agenda de ninguém.",
    porque: ["Distribuí pelo ofício, pela proximidade e pela carga da semana.", "Cada proposta já conta com as anteriores."] }, L.livres);
  for (const c of pedidosCarga(d).map((x) => ({ ...x, pedidos: so(x.pedidos) }))) por({ id: `carga-${c.p.pessoa_id}`, tipo: "carga", tom: "aviso", pessoa_id: c.p.pessoa_id, modulo: MOD.equipas, titulo: `${primeiro(c.p.nome)} está a ${c.pct}% da carga`,
    resumo: `Aliviar ${contar(c.pedidos.length, "limpeza", "limpezas")} desta semana.`, porque: [`Aviso a partir de ${LIMITE_CARGA}%, com a mesma conta das Equipas.`, "Passo só dias soltos para colegas com folga na agenda: o plano normal fica igual."] }, c.pedidos);

  // As ligações aos outros módulos: decidem-se lá, o Comando leva ao sítio.
  const comDono = new Set(d.servicos.filter((s) => s.tipo === "ocorrencia" && !s.pessoa_id).map((s) => s.ref_id)), agora = Date.now();
  const abertas = ocorrencias.filter((o) => o.estado !== "resolvida"), oc = (o: OcorrenciaResumo) => destinoServico({ tipo: "ocorrencia", ref_id: o.id, edificio_id: o.edificio_id }, d.pode.verEdificio)!;
  const passou = abertas.filter((o) => o.sla_limite && new Date(o.sla_limite).getTime() < agora && !comDono.has(o.id));
  ligar({ id: "sla", tipo: "sla", tom: "mau", modulo: MOD.ocorrencias, titulo: `${contar(passou.length, "ocorrência fora", "ocorrências fora")} do prazo de resposta`, resumo: "Com responsável, mas o prazo já passou.", porque: ["O prazo é o do contrato do edifício, contado desde o registo."] },
    passou.map((o) => ({ texto: o.titulo, sub: [o.edificio_nome, o.responsavel_nome].filter(Boolean).join(" · ") || null, para: oc(o), ed: o.edificio_id })));
  if (d.porValidar && !edificio) ligar({ id: "validar", tipo: "validar", tom: "aviso", modulo: MOD.validar, titulo: `${contar(d.porValidar, "tarefa feita", "tarefas feitas")} à espera de validação`, resumo: "Dadas como feitas pelos técnicos.", porque: ["Só fica fechado depois de alguém validar ou pedir correção."] },
    [{ texto: "Abrir a lista por validar", sub: contar(d.porValidar, "registo", "registos"), para: MOD.validar.para }]);
  const est = abertas.filter((o) => o.estimativa?.estado === "enviada");
  ligar({ id: "estimativas", tipo: "estimativas", tom: "info", modulo: MOD.ocorrencias, titulo: `${contar(est.length, "estimativa espera", "estimativas esperam")} pelo cliente`, resumo: "A reparação só avança depois da resposta.", porque: ["São as estimativas já enviadas e ainda sem decisão."] },
    est.map((o) => ({ texto: o.titulo, sub: o.edificio_nome, para: oc(o), ed: o.edificio_id })));
  const ct = d.prazos.filter((p) => daqui(p.edificio_id)).filter((p) => (p.dias_para_denuncia !== null && p.dias_para_denuncia >= 0 && p.dias_para_denuncia <= 30) || (p.dias_para_renovacao >= 0 && p.dias_para_renovacao <= 60));
  ligar({ id: "contratos", tipo: "contratos", tom: "aviso", modulo: d.pode.verContratos ? MOD.contratos : MOD.carteira, titulo: `${contar(ct.length, "contrato chega", "contratos chegam")} ao prazo`, resumo: "Renovações a 60 dias ou denúncias a 30.", porque: ["Depois do prazo de denúncia, o contrato renova-se nas mesmas condições."] },
    ct.map((p) => ({ texto: `${p.numero} · ${p.servico_nome}`, sub: `${p.edificio_nome ?? "Sem edifício"} · ${p.dias_para_denuncia !== null && p.dias_para_denuncia >= 0 && p.dias_para_denuncia <= 30 ? `denúncia até ${textoDia(p.denuncia_ate!, d.hoje)}` : `renova em ${contar(p.dias_para_renovacao, "dia", "dias")}`}`,
      para: d.pode.verContratos ? `/edificios/contratos?contrato=${encodeURIComponent(p.id)}` : ficha(p.edificio_id, "contratos"), ed: p.edificio_id })));
  const deEd = (k: "prazos_alerta" | "consumiveis_abaixo" | "encomendas_por_entregar", sep: string, um: string, varios: string) =>
    operacao.filter((o) => (o[k] ?? 0) > 0).map((o) => ({ texto: o.nome, sub: contar(o[k]!, um, varios), para: ficha(o.edificio_id, sep), ed: o.edificio_id }));
  const soma = (k: "prazos_alerta" | "consumiveis_abaixo" | "encomendas_por_entregar") => operacao.reduce((a, o) => a + (o[k] ?? 0), 0);
  ligar({ id: "fm", tipo: "fm", tom: "aviso", modulo: MOD.carteira, titulo: `${contar(soma("prazos_alerta"), "prazo de FM pede", "prazos de FM pedem")} atenção`, resumo: "Prazos legais e contratos de prestadores.", porque: ["São os prazos que o separador FM de cada edifício já assinala."] }, deEd("prazos_alerta", "fm", "prazo", "prazos"));
  ligar({ id: "consumiveis", tipo: "consumiveis", tom: "info", modulo: MOD.carteira, titulo: `${contar(soma("consumiveis_abaixo"), "consumível abaixo", "consumíveis abaixo")} do mínimo`, resumo: "A reposição pede-se na ficha do edifício.", porque: ["O mínimo é o definido em cada arrecadação."] }, deEd("consumiveis_abaixo", "consumiveis", "artigo", "artigos"));
  ligar({ id: "portaria", tipo: "portaria", tom: "info", modulo: MOD.carteira, titulo: `${contar(soma("encomendas_por_entregar"), "encomenda", "encomendas")} por entregar na portaria`, resumo: "Chegada registada, ainda sem entrega.", porque: ["Vêm do registo da portaria de cada edifício."] }, deEd("encomendas_por_entregar", "concierge", "encomenda", "encomendas"));
  const ordem = { mau: 0, aviso: 1, info: 2 };
  return out.map((x, k) => ({ x, k })).sort((a, b) => ordem[a.x.tom] - ordem[b.x.tom] || a.k - b.k).map((r) => r.x);
}

/** Tudo o que tem proposta, resolvido por urgência numa só decisão. */
export function planoSemana(d: DadosComando, esc: Escolhas = {}, dispensados: ReadonlySet<string> = new Set()): Decisao {
  const L = pedidosServicos(d), vistos = new Set<string>();
  const ped = [...periodosDeFalta(d).flatMap((f) => pedidosFalta(d, f)), ...L.ocorrencias, ...L.vagos, ...L.atraso, ...L.livres, ...pedidosCarga(d).flatMap((c) => c.pedidos)]
    .filter((p) => { const k = `${p.tipo}|${p.ref}|${p.op === "dia" ? p.dia : ""}`; if (vistos.has(k)) return false; vistos.add(k); return !dispensados.has(chaveItem(p)); });
  const criar = decisoes(d, esc).flatMap((x) => x.itens).filter((i) => i.op === "criar" && !dispensados.has(i.id));
  const itens = [...resolver(d, ped, esc), ...criar];
  return { id: "semana", tipo: "semana", tom: "info", pessoa_id: null, modulo: MOD.agenda, ligacoes: [], edificios: [...new Set(itens.map((p) => p.edificio_id))], itens,
    titulo: "A semana planeada de uma vez", resumo: itens.length ? `${contar(itens.length, "decisão", "decisões")} numa só proposta.` : "Não há nada por distribuir: a semana já está arrumada.",
    porque: ["Resolvo por urgência: primeiro as faltas e as ocorrências, no fim o equilíbrio das cargas.", "Cada escolha conta para a seguinte, por isso ninguém fica marcado duas vezes."] };
}

/* ------------------------------------------------------------------ gravar e desfazer ------------------------------------------------------------------ */

export interface Chamada { rpc: string; params: Record<string, unknown> }
const mover = (i: ItemDecisao, x: { dia: string; novoDia?: string | null; pessoa?: string | null; ambito: "dia" | "serie" }): Chamada => ({
  rpc: "bmg_mover_bloco", params: { p_tipo: i.tipo, p_ref: i.ref, p_dia: x.dia, p_novo_dia: x.novoDia ?? null, p_nova_pessoa: x.pessoa ?? null, p_ambito: x.ambito, p_hora_inicio: null, p_hora_fim: null } });

/** A RPC que grava o item (as mesmas das Equipas, da Agenda e do FM). */
export function gravacao(i: ItemDecisao): Chamada {
  if (i.op === "dia") return mover(i, { dia: i.dia, pessoa: i.pessoa, ambito: "dia" });
  if (i.op === "data") return mover(i, { dia: i.dia, novoDia: i.novoDia, ambito: "dia" });
  if (i.op === "atribuir") return { rpc: "bmg_atribuir_servico", params: { p_tipo: i.tipo, p_ref: i.ref, p_pessoa: i.pessoa } };
  return { rpc: "bmg_guardar_backlog", params: { p_dados: { edificio_id: i.edificio_id, intervencao: i.titulo, prioridade: "alta", horizonte: "imediato", estado: "planeada", data_prevista: i.novoDia, ...(i.pessoa ? { responsavel_pessoa_id: i.pessoa } : {}) } } };
}
/** A RPC que desfaz o item. `resposta` é o que a gravação devolveu (o id da intervenção criada). */
export function reposicao(i: ItemDecisao, resposta: unknown): Chamada | null {
  if (i.op === "dia") { const c = mover(i, { dia: i.dia, pessoa: i.de, ambito: "dia" }); return i.de ? c : { ...c, params: { ...c.params, p_vagar: true } }; }
  if (i.op === "data") return mover(i, { dia: i.novoDia!, novoDia: i.dia, ambito: "dia" });
  if (i.op === "atribuir") return { rpc: "bmg_atribuir_servico", params: { p_tipo: i.tipo, p_ref: i.ref, p_pessoa: i.de } };
  return typeof resposta === "string" ? { rpc: "bmg_apagar_backlog", params: { p_id: resposta } } : null;
}
