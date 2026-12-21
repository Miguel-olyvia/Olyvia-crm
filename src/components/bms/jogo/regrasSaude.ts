// BMLar Beta (18/12/2026): as regras puras da saúde do edifício e das pontuações (especificação «Grupo BMG 4 empresas», secção 20.5).
// Sem React, sem base de dados e sem relógio escondido: o «agora» entra sempre por parâmetro. Testadas em regrasSaude.test.ts.
// Regras de base (decididas pelo Rúben): a pontuação só mede coisas verdadeiras (ativos, rotinas, tarefas e pedidos); reportar um
// problema NUNCA tira pontos (o que tira é ficar por resolver, e pesa mais quanto mais antigo e mais crítico); nunca há pontuação por
// técnico, só por subempresa; sem prémios com valor. Datas e dias sempre no fuso de Lisboa.
import type { Ativo, Criticidade, Servico, TipoAtivo } from "@/lib/bms/tipos";
import type { Frequencia, Pedido, Rotina, Tarefa } from "@/lib/bms/tiposOperacao";
import { TIPO_ATIVO_DO_SERVICO } from "@/components/bms/contratos/regrasContratos";
import { diaDaSemanaIso, diaLisboa, inicioDiaLisboa, segundaDaSemana, somarDias } from "@/components/bms/tarefas/regrasTarefas";

/* ================================================================== tipos de entrada (as linhas tal como vêm da base) ================================================================== */

export type AtivoSaude = Pick<
  Ativo,
  "id" | "edificio_id" | "nome" | "tipo" | "estado" | "criticidade" | "piso" | "espaco_id" | "pos_x" | "categoria" | "marca" | "modelo" | "uso" | "area_m2" | "tipo_posto" | "horario"
>;
export type RotinaSaude = Pick<Rotina, "id" | "edificio_id" | "ativo_id" | "servico" | "frequencia" | "dias_semana" | "data_inicio" | "data_fim" | "ativa">;
export type TarefaSaude = Pick<Tarefa, "id" | "ativo_id" | "rotina_id" | "pedido_id" | "servico" | "estado" | "checkout_em">;
export type PedidoSaude = Pick<
  Pedido,
  "id" | "ativo_id" | "tipo" | "titulo" | "estado" | "origem" | "pre_visualizacao" | "tarefa_id" | "respondido_em" | "resposta_pre_visualizacao" | "created_at" | "updated_at"
>;

export interface DadosSaude {
  agora: Date;
  ativos: readonly AtivoSaude[];
  rotinas: readonly RotinaSaude[];
  tarefas: readonly TarefaSaude[];
  pedidos: readonly PedidoSaude[];
  /** Os ids dos ativos que têm lugar no 3D. Se faltar, conta `pos_x != null`. */
  comLugar?: ReadonlySet<string>;
}

/* ================================================================== tipos de saída ================================================================== */

export type CorBarra = "verde" | "amarelo" | "vermelho" | "cinza";

export interface BarraAtivo {
  ativoId: string;
  /** 0 a 100: 100 logo depois de uma tarefa concluída, 0 quando passou o prazo da seguinte. */
  valor: number;
  cor: CorBarra;
  /** Frase curta para mostrar. */
  motivo: string;
  /** O dia (meia-noite de Lisboa) em que a próxima intervenção devia estar feita. */
  proxima: Date | null;
  /** A última tarefa concluída que conta para esta barra. */
  ultima: Date | null;
  semRotina: boolean;
  problema: boolean;
}

export interface Conquista {
  id: string;
  nome: string;
  descricao: string;
  ganha: boolean;
  /** 0 a 1. */
  progresso: number;
}

export type TipoSugestao = "rotina" | "lugar" | "dados" | "problema";
export interface Sugestao {
  id: string;
  ativoId: string | null;
  texto: string;
  /** Quanto a saúde sobe (calculado a sério, com a mudança simulada). */
  pontos: number;
  tipo: TipoSugestao;
}

export interface ContagensSaude {
  ativos: number;
  verdes: number;
  amarelos: number;
  vermelhos: number;
  semRotina: number;
  problemasAbertos: number;
}

export interface PontoHistorico {
  /** AAAA-MM-DD, fuso de Lisboa. */
  dia: string;
  valor: number;
}

export interface SaudeEdificio {
  valor: number;
  estrelas: 1 | 2 | 3 | 4 | 5;
  partes: { emDia: number; problemas: number; inventario: number };
  barras: Record<string, BarraAtivo>;
  /** Saúde de cada piso (chave = `Ativo.piso`; os ativos sem piso ficam em `PISO_SEM_NOME`). */
  porPiso: Record<string, number>;
  contagens: ContagensSaude;
  conquistas: Conquista[];
  sugestoes: Sugestao[];
  sequenciaSemanas: number;
  /** Os últimos 30 dias (o último é hoje), para a tendência na liga. */
  historico?: PontoHistorico[];
}

/* ================================================================== constantes da conta ================================================================== */

/** Os pesos das três partes da saúde (somam 100). */
export const PESOS_SAUDE = { emDia: 60, problemas: 25, inventario: 15 } as const;

/** Cor da barra pelo valor: verde a partir de `verde`, amarelo a partir de `amarelo`, vermelho abaixo (0 = passou do prazo). */
export const LIMIARES_COR = { verde: 10, amarelo: 1 } as const;

/** O peso de cada ativo na média das barras e no castigo de um problema, pela criticidade. */
export const PESO_CRITICIDADE: Record<Criticidade, number> = { alta: 3, media: 2, baixa: 1 };

/**
 * O valor de um ativo sem rotina nenhuma: 50, a meio. Não é 0 porque o ativo não está atrasado (não há plano que falhe) e castigar
 * cada ativo levantado faria o cliente preferir não registar nada. Não é 100 porque um ativo sem plano não está «em dia» e, se
 * valesse o mesmo que um com rotina cumprida, a sugestão «com rotina, a saúde sobe» deixava de ser verdade.
 */
export const VALOR_SEM_ROTINA = 50;

/**
 * Quanto cada barra conta na parte «em dia». A barra desce sempre de 100 a 0 ao longo do intervalo (é o que se vê), mas a saúde mede
 * se o plano está cumprido: um ativo feito a tempo vale tudo, mesmo que a barra já vá a meio. Se contasse o valor da barra, um
 * edifício com tudo feito no dia certo ficava em média a 50 % e nunca chegava às 5 estrelas. Amarelo (perto do prazo) vale um pouco
 * menos, atrasado vale 0, sem rotina vale `VALOR_SEM_ROTINA`. Um problema aberto não muda o crédito (reportar não tira pontos).
 */
export const CREDITO_EM_DIA = { verde: 100, amarelo: 80, atrasado: 0 } as const;

/** O crédito de uma barra na parte «em dia» (ver `CREDITO_EM_DIA`). */
export function creditoDaBarra(b: Pick<BarraAtivo, "valor" | "semRotina">): number {
  if (b.semRotina) return VALOR_SEM_ROTINA;
  const c = corDoValor(b.valor);
  return c === "verde" ? CREDITO_EM_DIA.verde : c === "amarelo" ? CREDITO_EM_DIA.amarelo : CREDITO_EM_DIA.atrasado;
}

/** A saúde de um edifício sem ativos: neutra, até haver levantamento. */
export const SAUDE_NEUTRA = 50;

/** O castigo de base de um problema aberto, pela criticidade do ativo (pontos tirados à parte «problemas», que vai de 0 a 100). */
export const CASTIGO_PROBLEMA: Record<Criticidade, number> = { alta: 20, media: 12, baixa: 6 };
/** Nas primeiras horas um problema reportado não castiga: reportar nunca tira pontos, só ficar por resolver. */
export const HORAS_GRACA_PROBLEMA = 24;
/** Depois da graça, o castigo cresce uma vez o de base por cada `DIAS_DOBRA_PROBLEMA` dias, até `MULTIPLICADOR_MAX_PROBLEMA` vezes. */
export const DIAS_DOBRA_PROBLEMA = 7;
export const MULTIPLICADOR_MAX_PROBLEMA = 3;

/** Estrelas pela média dos últimos `DIAS_ESTRELAS` dias de saúde (o primeiro limiar atingido ganha; abaixo de todos, 1 estrela). */
export const LIMIARES_ESTRELAS: readonly { minimo: number; estrelas: 2 | 3 | 4 | 5 }[] = [
  { minimo: 90, estrelas: 5 },
  { minimo: 75, estrelas: 4 },
  { minimo: 60, estrelas: 3 },
  { minimo: 40, estrelas: 2 },
];
export const DIAS_ESTRELAS = 30;

/** A saúde mínima de uma semana boa (para a sequência e a conquista «Primeira semana a 90»). */
export const SAUDE_SEMANA_BOA = 90;

/** Quantos dias para trás se olha para as conquistas e a sequência (26 semanas). */
export const JANELA_HISTORICO_DIAS = 182;

/** Quantas sugestões se mostram, no máximo. */
export const MAX_SUGESTOES = 5;

/** A chave de `porPiso` para os ativos sem piso. */
export const PISO_SEM_NOME = "";

/** A frequência sugerida a um ativo sem rotina, pelo tipo (a mais comum no serviço desse tipo). */
export const FREQUENCIA_SUGERIDA: Record<TipoAtivo, Frequencia> = { equipamento: "semestral", espaco: "semanal", posto: "diaria" };

/** O intervalo nominal de cada frequência, em dias: só serve para escolher a rotina mais apertada. */
export const DIAS_DA_FREQUENCIA: Record<Frequencia, number> = {
  diaria: 1, semanal: 7, quinzenal: 14, mensal: 30, trimestral: 91, semestral: 182, anual: 365,
};

const SERVICO_DO_TIPO: Record<TipoAtivo, Servico> = { equipamento: "manutencao", espaco: "limpeza", posto: "concierge" };
const H_MS = 3_600_000;
const DIA_MS = 86_400_000;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/* ================================================================== utilitários de datas ================================================================== */

const instante = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
};
const ehDia = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s.slice(0, 10));
const dia10 = (s: string): string => s.slice(0, 10);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * As contas de datas de uma chamada, guardadas em cache (Map). As funções de Lisboa usam Intl e custam caro; uma chamada a
 * `calcularSaude` faz as mesmas milhares de vezes (cada ativo, em cada dia do histórico, e em cada sugestão simulada).
 * Só guarda resultados de funções puras: o resultado é o mesmo com ou sem cache.
 */
interface Calendario {
  /** O dia de Lisboa de um instante (ms). */
  dia(t: number): string;
  /** A meia-noite de Lisboa do dia (ms). */
  inicio(dia: string): number;
  /** O último milissegundo do dia de Lisboa. */
  fim(dia: string): number;
  /** `proximoDiaDaRotina`, por rotina e dia. */
  proximo(r: RotinaSaude, dia: string): string;
  /** `instante` de um texto ISO. */
  instante(iso: string | null | undefined): number | null;
}

function novoCalendario(): Calendario {
  const dias = new Map<number, string>();
  const inicios = new Map<string, number>();
  const fins = new Map<string, number>();
  const proximos = new Map<string, string>();
  const instantes = new Map<string, number | null>();
  return {
    dia(t) {
      let v = dias.get(t);
      if (v === undefined) dias.set(t, (v = diaLisboa(new Date(t))));
      return v;
    },
    inicio(dia) {
      let v = inicios.get(dia);
      if (v === undefined) inicios.set(dia, (v = inicioDiaLisboa(dia).getTime()));
      return v;
    },
    fim(dia) {
      let v = fins.get(dia);
      if (v === undefined) fins.set(dia, (v = this.inicio(somarDias(dia, 1)) - 1));
      return v;
    },
    proximo(r, dia) {
      const k = `${r.frequencia}|${(r.dias_semana ?? []).join(",")}|${dia}`;
      let v = proximos.get(k);
      if (v === undefined) proximos.set(k, (v = proximoDiaDaRotina(r, dia)));
      return v;
    },
    instante(iso) {
      if (!iso) return null;
      let v = instantes.get(iso);
      if (v === undefined) instantes.set(iso, (v = instante(iso)));
      return v;
    },
  };
}

/** «12 de janeiro» (sem depender do idioma da máquina). */
export function diaCurto(dia: string): string {
  const [, m, d] = dia.split("-").map(Number);
  return `${d ?? 1} de ${MESES[(m ?? 1) - 1] ?? ""}`;
}

/** «AAAA-MM-DD» mais n meses; o dia fica no último do mês quando não existe (31 de janeiro + 1 mês = 28 ou 29 de fevereiro). */
export function somarMeses(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const total = (a ?? 0) * 12 + ((m ?? 1) - 1) + n;
  const ano = Math.floor(total / 12);
  const mes = total - ano * 12; // 0..11
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return `${ano}-${String(mes + 1).padStart(2, "0")}-${String(Math.min(d ?? 1, ultimo)).padStart(2, "0")}`;
}

/**
 * O dia em que a intervenção seguinte devia estar feita, depois de uma feita no dia `dia`.
 * Diária e semanal seguem os dias da semana da rotina (diária sem dias = segunda a sexta; semanal sem dias = 7 dias depois).
 */
export function proximoDiaDaRotina(r: Pick<RotinaSaude, "frequencia" | "dias_semana">, dia: string): string {
  const dias = (r.dias_semana ?? []).filter((x) => Number.isInteger(x) && x >= 1 && x <= 7);
  switch (r.frequencia) {
    case "diaria":
    case "semanal": {
      const usar = dias.length > 0 ? dias : r.frequencia === "diaria" ? [1, 2, 3, 4, 5] : [];
      if (usar.length === 0) return somarDias(dia, 7);
      for (let i = 1; i <= 7; i++) {
        const c = somarDias(dia, i);
        if (usar.includes(diaDaSemanaIso(c))) return c;
      }
      return somarDias(dia, 7);
    }
    case "quinzenal":
      return somarDias(dia, 14);
    case "mensal":
      return somarMeses(dia, 1);
    case "trimestral":
      return somarMeses(dia, 3);
    case "semestral":
      return somarMeses(dia, 6);
    case "anual":
      return somarMeses(dia, 12);
    default:
      return somarDias(dia, 7);
  }
}

/* ================================================================== índice (feito uma vez por conta) ================================================================== */

interface Problema {
  chave: string;
  ativoId: string | null;
  titulo: string;
  criticidade: Criticidade;
  abertura: number | null; // null = só pelo estado do ativo (sem data)
  fecho: number | null; // null = continua aberto
  pedidoId: string | null;
}

interface Indice {
  ativos: readonly AtivoSaude[];
  porId: Map<string, AtivoSaude>;
  /** As rotinas que cobrem cada ativo (pelo próprio ativo, pelo espaço onde está ou pelo edifício inteiro). */
  rotinasDe: Map<string, RotinaSaude[]>;
  /** Os instantes das tarefas concluídas que contam para cada ativo, por serviço, ordenados. */
  conclusoes: Map<string, Map<Servico, number[]>>;
  problemas: Problema[];
  comLugar: (a: AtivoSaude) => boolean;
  /** A parte de cada ativo no inventário (0, 0,5 ou 1): não depende do dia, calcula-se uma vez. */
  inventarioDe: Map<string, number>;
  /** Os ativos que cada rotina cobre. */
  ativosDaRotina: Map<string, string[]>;
  cal: Calendario;
}

function cobre(r: RotinaSaude, a: AtivoSaude): boolean {
  if (r.edificio_id !== a.edificio_id) return false;
  // Ligada diretamente ao ativo: conta sempre (foi a equipa que escolheu este ativo para a rotina).
  if (r.ativo_id === a.id) return true;
  // Rotina de um espaço com o serviço de outro tipo (por exemplo, manutenção da sala técnica): cobre os ativos desse tipo que lá estão.
  if (r.ativo_id && a.espaco_id && r.ativo_id === a.espaco_id) return TIPO_ATIVO_DO_SERVICO[r.servico] === a.tipo;
  // Rotina do edifício inteiro: cobre os ativos do tipo do serviço.
  if (r.ativo_id == null) return TIPO_ATIVO_DO_SERVICO[r.servico] === a.tipo;
  return false;
}

/** Da mais apertada para a mais larga; em empate, pelo id. */
const ORDEM_ROTINAS = (x: RotinaSaude, y: RotinaSaude) => DIAS_DA_FREQUENCIA[x.frequencia] - DIAS_DA_FREQUENCIA[y.frequencia] || (x.id < y.id ? -1 : 1);

function indexar(d: DadosSaude, cal: Calendario = novoCalendario()): Indice {
  const porId = new Map(d.ativos.map((a) => [a.id, a]));
  const rotinasDe = new Map<string, RotinaSaude[]>();
  const rotinasValidas = d.rotinas.filter((r) => r.ativa && ehDia(r.data_inicio) && TIPO_ATIVO_DO_SERVICO[r.servico] !== undefined);
  // Já ordenadas da mais apertada para a mais larga; em empate, pelo id (a conta não depende da ordem em que as linhas chegam).
  const ordem = ORDEM_ROTINAS;
  for (const a of d.ativos) rotinasDe.set(a.id, rotinasValidas.filter((r) => cobre(r, a)).sort(ordem));

  const conclusoes = new Map<string, Map<Servico, number[]>>();
  const rotinaAtivos = new Map<string, string[]>();
  for (const [aid, rs] of rotinasDe) {
    for (const r of rs) {
      const l = rotinaAtivos.get(r.id);
      if (l) l.push(aid);
      else rotinaAtivos.set(r.id, [aid]);
    }
  }
  const juntar = (aid: string, s: Servico, t: number) => {
    let m = conclusoes.get(aid);
    if (!m) conclusoes.set(aid, (m = new Map()));
    const l = m.get(s);
    if (l) l.push(t);
    else m.set(s, [t]);
  };
  for (const t of d.tarefas) {
    if (t.estado !== "concluida") continue;
    const quando = cal.instante(t.checkout_em);
    if (quando == null) continue;
    const alvos = new Set<string>();
    if (t.ativo_id && porId.has(t.ativo_id)) alvos.add(t.ativo_id);
    if (t.rotina_id) for (const aid of rotinaAtivos.get(t.rotina_id) ?? []) alvos.add(aid);
    for (const aid of alvos) juntar(aid, t.servico, quando);
  }
  for (const m of conclusoes.values()) for (const l of m.values()) l.sort((x, y) => x - y);

  // Problemas: os pedidos de avaria (com a data em que abriram e, se já fecharam, quando) e, no momento atual, os ativos que a equipa
  // marcou com avaria, em reparação ou fora de serviço sem pedido aberto.
  const tarefaPorId = new Map(d.tarefas.map((t) => [t.id, t]));
  const tarefaDoPedido = new Map<string, TarefaSaude>();
  for (const t of d.tarefas) if (t.pedido_id) tarefaDoPedido.set(t.pedido_id, t);
  const problemas: Problema[] = [];
  for (const p of d.pedidos) {
    if (p.tipo !== "avaria") continue;
    const abertura = instante(p.created_at);
    if (abertura == null) continue;
    let fecho: number | null = null;
    if (p.estado === "recusado") fecho = instante(p.updated_at) ?? abertura;
    else if (p.estado === "tarefa_criada") {
      const t = (p.tarefa_id ? tarefaPorId.get(p.tarefa_id) : undefined) ?? tarefaDoPedido.get(p.id);
      // Fica aberto até a tarefa ser concluída. Sem a tarefa nos dados não se sabe: conta como aberto (não se inventa um fecho).
      if (t?.estado === "concluida") fecho = instante(t.checkout_em) ?? instante(p.updated_at) ?? abertura;
      else if (t?.estado === "cancelada") fecho = instante(p.updated_at) ?? abertura;
    }
    const a = p.ativo_id ? porId.get(p.ativo_id) : undefined;
    problemas.push({
      chave: `pedido:${p.id}`,
      ativoId: a ? a.id : null,
      titulo: p.titulo,
      criticidade: a?.criticidade ?? "media",
      abertura,
      fecho: fecho != null ? Math.max(fecho, abertura) : null,
      pedidoId: p.id,
    });
  }
  for (const a of d.ativos) {
    if (a.estado === "ok") continue;
    problemas.push({ chave: `estado:${a.id}`, ativoId: a.id, titulo: a.nome, criticidade: a.criticidade, abertura: null, fecho: null, pedidoId: null });
  }

  const comLugar = d.comLugar ? (a: AtivoSaude) => d.comLugar!.has(a.id) : (a: AtivoSaude) => a.pos_x != null && Number.isFinite(a.pos_x);
  const inventarioDe = new Map<string, number>();
  for (const a of d.ativos) inventarioDe.set(a.id, (comLugar(a) ? 0.5 : 0) + (camposEmFalta(a).length === 0 ? 0.5 : 0));
  return { ativos: d.ativos, porId, rotinasDe, conclusoes, problemas, comLugar, inventarioDe, ativosDaRotina: rotinaAtivos, cal };
}

/* ================================================================== barras ================================================================== */

function ultimaAte(lista: readonly number[] | undefined, t: number): number | null {
  if (!lista || lista.length === 0) return null;
  let lo = 0;
  let hi = lista.length - 1;
  let res = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lista[mid]! <= t) {
      res = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return res >= 0 ? lista[res]! : null;
}

/** Os problemas abertos no instante t. O estado do ativo só conta no momento atual (não tem histórico). */
function problemasEm(idx: Indice, t: number, atual: boolean): Problema[] {
  const pedidoAbertoNoAtivo = new Set<string>();
  const res: Problema[] = [];
  for (const p of idx.problemas) {
    if (p.abertura == null) continue;
    if (p.abertura <= t && (p.fecho == null || p.fecho > t)) {
      res.push(p);
      if (p.ativoId) pedidoAbertoNoAtivo.add(p.ativoId);
    }
  }
  if (atual) for (const p of idx.problemas) if (p.abertura == null && p.ativoId && !pedidoAbertoNoAtivo.has(p.ativoId)) res.push(p);
  return res;
}

/** O castigo de um problema aberto no instante t: zero nas horas de graça, depois cresce com a idade até ao máximo. */
export function castigoProblema(criticidade: Criticidade, horasAberto: number | null): number {
  const base = CASTIGO_PROBLEMA[criticidade];
  if (horasAberto == null) return base; // só pelo estado do ativo: sem data, conta o castigo de base
  if (horasAberto < HORAS_GRACA_PROBLEMA) return 0;
  const dias = (horasAberto - HORAS_GRACA_PROBLEMA) / 24;
  return base * Math.min(MULTIPLICADOR_MAX_PROBLEMA, 1 + dias / DIAS_DOBRA_PROBLEMA);
}

export function corDoValor(valor: number): Exclude<CorBarra, "cinza"> {
  if (valor >= LIMIARES_COR.verde) return "verde";
  if (valor >= LIMIARES_COR.amarelo) return "amarelo";
  return "vermelho";
}

const SEM_PROBLEMAS: readonly Problema[] = [];

function barraDoAtivo(idx: Indice, a: AtivoSaude, t: number, dia: string, meus: readonly Problema[], atual: boolean): BarraAtivo {
  const cal = idx.cal;
  // A primeira rotina em vigor nesse dia (a lista já vem ordenada da mais apertada para a mais larga).
  const r = (idx.rotinasDe.get(a.id) ?? []).find((x) => dia10(x.data_inicio) <= dia && (!ehDia(x.data_fim) || dia10(x.data_fim!) >= dia));
  const problema = meus.length > 0;
  const textoProblema = (): string => {
    if (meus.some((p) => p.pedidoId)) return meus.length > 1 ? `Tem ${meus.length} problemas por resolver.` : "Tem um problema por resolver.";
    if (atual && a.estado === "fora_servico") return "Está fora de serviço.";
    if (atual && a.estado === "reparacao") return "Está em reparação.";
    return "Tem uma avaria.";
  };

  if (!r) {
    return {
      ativoId: a.id, valor: VALOR_SEM_ROTINA, cor: problema ? "vermelho" : "cinza",
      motivo: problema ? textoProblema() : "Sem rotina: ainda não há plano para este ativo.",
      proxima: null, ultima: null, semRotina: true, problema,
    };
  }
  const ultima = ultimaAte(idx.conclusoes.get(a.id)?.get(r.servico), t);
  // Sem tarefa concluída desde o início da rotina, conta como se a rotina tivesse começado cheia: o primeiro prazo é o da frequência.
  const inicioRotina = cal.inicio(dia10(r.data_inicio));
  const ref = Math.max(ultima ?? -Infinity, inicioRotina);
  const diaRef = cal.dia(ref);
  const diaProx = cal.proximo(r, diaRef);
  const limite = cal.fim(diaProx) + 1;
  const valor = Math.round(clamp((100 * (limite - t)) / Math.max(1, limite - ref), 0, 100));
  const cor = problema ? "vermelho" : corDoValor(valor);
  const quando = diaCurto(diaProx);
  let motivo: string;
  if (problema) motivo = textoProblema();
  else if (valor <= 0) motivo = `Atrasado: devia estar feito até ${quando}.`;
  else if (cor === "amarelo") motivo = `Está quase: a próxima é até ${quando}.`;
  else if (ultima == null) motivo = `Rotina a começar: a primeira é até ${quando}.`;
  else motivo = `Em dia. A próxima é até ${quando}.`;
  return {
    ativoId: a.id, valor, cor, motivo,
    proxima: new Date(cal.inicio(diaProx)), ultima: ultima != null ? new Date(ultima) : null, semRotina: false, problema,
  };
}

/* ================================================================== a conta num instante ================================================================== */

const CAMPOS_DADOS: Record<TipoAtivo, readonly (keyof AtivoSaude)[]> = {
  equipamento: ["categoria", "piso", "marca", "modelo"],
  espaco: ["piso", "uso", "area_m2"],
  posto: ["piso", "tipo_posto", "horario"],
};
const NOME_CAMPO: Partial<Record<keyof AtivoSaude, string>> = {
  categoria: "categoria", piso: "piso", marca: "marca", modelo: "modelo", uso: "uso", area_m2: "área", tipo_posto: "tipo de posto", horario: "horário",
};
const preenchido = (v: unknown): boolean => (typeof v === "string" ? v.trim() !== "" : typeof v === "number" ? Number.isFinite(v) : v != null);

/** Os dados essenciais que faltam a um ativo (pelo tipo). O nome é obrigatório na base, por isso não entra. */
export function camposEmFalta(a: AtivoSaude): string[] {
  return (CAMPOS_DADOS[a.tipo] ?? []).filter((c) => !preenchido(a[c])).map((c) => NOME_CAMPO[c] ?? String(c));
}


interface Resultado {
  valor: number;
  partes: { emDia: number; problemas: number; inventario: number };
  barras: Record<string, BarraAtivo>;
  porPiso: Record<string, number>;
  contagens: ContagensSaude;
}

function partesDe(idx: Indice, ativos: readonly AtivoSaude[], barras: Record<string, BarraAtivo>, problemas: readonly Problema[], t: number) {
  let soma = 0;
  let pesos = 0;
  for (const a of ativos) {
    const w = PESO_CRITICIDADE[a.criticidade] ?? 1;
    soma += w * creditoDaBarra(barras[a.id]!);
    pesos += w;
  }
  const emDia = pesos > 0 ? soma / pesos : SAUDE_NEUTRA;
  let castigo = 0;
  for (const p of problemas) castigo += castigoProblema(p.criticidade, p.abertura == null ? null : (t - p.abertura) / H_MS);
  const probl = Math.max(0, 100 - castigo);
  let somaInv = 0;
  for (const a of ativos) somaInv += idx.inventarioDe.get(a.id) ?? 0;
  const inventario = ativos.length > 0 ? (100 * somaInv) / ativos.length : 0;
  const valor = ativos.length === 0 ? SAUDE_NEUTRA : (PESOS_SAUDE.emDia * emDia + PESOS_SAUDE.problemas * probl + PESOS_SAUDE.inventario * inventario) / 100;
  return { valor: Math.round(clamp(valor, 0, 100)), partes: { emDia: Math.round(emDia), problemas: Math.round(probl), inventario: Math.round(inventario) } };
}

function avaliar(idx: Indice, t: number, atual: boolean): Resultado {
  const abertos = problemasEm(idx, t, atual);
  const dia = idx.cal.dia(t);
  const porAtivo = new Map<string, Problema[]>();
  for (const p of abertos) {
    if (!p.ativoId) continue;
    const l = porAtivo.get(p.ativoId);
    if (l) l.push(p);
    else porAtivo.set(p.ativoId, [p]);
  }
  const barras: Record<string, BarraAtivo> = {};
  const contagens: ContagensSaude = { ativos: idx.ativos.length, verdes: 0, amarelos: 0, vermelhos: 0, semRotina: 0, problemasAbertos: abertos.length };
  for (const a of idx.ativos) {
    const b = barraDoAtivo(idx, a, t, dia, porAtivo.get(a.id) ?? SEM_PROBLEMAS, atual);
    barras[a.id] = b;
    if (b.semRotina) contagens.semRotina++;
    if (b.cor === "verde") contagens.verdes++;
    else if (b.cor === "amarelo") contagens.amarelos++;
    else if (b.cor === "vermelho") contagens.vermelhos++;
  }
  const geral = partesDe(idx, idx.ativos, barras, abertos, t);
  const porPiso: Record<string, number> = {};
  const pisos = new Map<string, AtivoSaude[]>();
  for (const a of idx.ativos) {
    const k = a.piso ?? PISO_SEM_NOME;
    const l = pisos.get(k);
    if (l) l.push(a);
    else pisos.set(k, [a]);
  }
  for (const [k, lista] of pisos) {
    const doPiso: Problema[] = [];
    for (const a of lista) for (const p of porAtivo.get(a.id) ?? SEM_PROBLEMAS) doPiso.push(p);
    porPiso[k] = partesDe(idx, lista, barras, doPiso, t).valor;
  }
  return { ...geral, barras, porPiso, contagens };
}

/** O instante em que se avalia um dia: o fim desse dia, ou o agora se o dia é hoje. */
function instanteDoDia(cal: Calendario, agora: Date, dia: string): { t: number; atual: boolean } {
  const hoje = cal.dia(agora.getTime());
  if (dia === hoje) return { t: agora.getTime(), atual: true };
  return { t: cal.fim(dia), atual: false };
}

/* ================================================================== histórico ================================================================== */

interface Dia {
  dia: string;
  valor: number;
  todasVerdes: boolean;
}

function serie(idx: Indice, agora: Date, dias: number): Dia[] {
  const hoje = idx.cal.dia(agora.getTime());
  const res: Dia[] = [];
  for (let i = Math.max(1, Math.floor(dias)) - 1; i >= 0; i--) {
    const dia = somarDias(hoje, -i);
    const { t, atual } = instanteDoDia(idx.cal, agora, dia);
    const r = avaliar(idx, t, atual);
    const c = r.contagens;
    res.push({ dia, valor: r.valor, todasVerdes: c.verdes > 0 && c.amarelos === 0 && c.vermelhos === 0 });
  }
  return res;
}

/**
 * A saúde «como se fosse esse dia»: só com as tarefas concluídas até ao fim desse dia e os pedidos abertos nessa altura.
 * Hoje conta até ao `agora`. O estado atual dos ativos (avaria, fora de serviço) só entra no dia de hoje: não tem histórico.
 */
export function saudeNoDia(d: DadosSaude, dia: Date): number {
  const idx = indexar(d);
  const { t, atual } = instanteDoDia(idx.cal, d.agora, idx.cal.dia(dia.getTime()));
  return avaliar(idx, t, atual).valor;
}

/** Os últimos `dias` dias (o último é hoje), do mais antigo para o mais recente. */
export function historicoDaSaude(d: DadosSaude, dias: number): PontoHistorico[] {
  return serie(indexar(d), d.agora, dias).map(({ dia, valor }) => ({ dia, valor }));
}

/** Estrelas pela média dos valores dados (normalmente os últimos 30 dias). */
export function estrelasDaMedia(valores: readonly number[]): 1 | 2 | 3 | 4 | 5 {
  if (valores.length === 0) return 1;
  const media = valores.reduce((s, v) => s + v, 0) / valores.length;
  return LIMIARES_ESTRELAS.find((l) => media >= l.minimo)?.estrelas ?? 1;
}

/** As semanas (segunda a domingo) seguidas, a acabar na atual, com a média da saúde ≥ 90. A atual conta com os dias já passados. */
export function sequenciaDeSemanas(serieDias: readonly PontoHistorico[]): number {
  if (serieDias.length === 0) return 0;
  const semanas = new Map<string, number[]>();
  for (const p of serieDias) {
    const s = segundaDaSemana(p.dia);
    const l = semanas.get(s);
    if (l) l.push(p.valor);
    else semanas.set(s, [p.valor]);
  }
  let semana = segundaDaSemana(serieDias[serieDias.length - 1]!.dia);
  let n = 0;
  for (;;) {
    const v = semanas.get(semana);
    if (!v || v.reduce((s, x) => s + x, 0) / v.length < SAUDE_SEMANA_BOA) break;
    n++;
    semana = somarDias(semana, -7);
  }
  return n;
}

/* ================================================================== conquistas ================================================================== */

export const IDS_CONQUISTAS = ["edificio_completo", "olho_atento", "tudo_em_dia", "sem_avarias_criticas", "resposta_rapida", "casa_arrumada", "primeira_semana_90"] as const;

const conquista = (id: string, nome: string, descricao: string, ganha: boolean, progresso: number): Conquista => ({
  id, nome, descricao, ganha, progresso: ganha ? 1 : Math.round(clamp(progresso, 0, 0.99) * 100) / 100,
});

function maiorSequencia(dias: readonly Dia[], ok: (d: Dia) => boolean): { maior: number; atual: number } {
  let maior = 0;
  let atual = 0;
  for (const d of dias) {
    atual = ok(d) ? atual + 1 : 0;
    maior = Math.max(maior, atual);
  }
  return { maior, atual };
}

function calcularConquistas(d: DadosSaude, idx: Indice, agoraRes: Resultado, dias: readonly Dia[]): Conquista[] {
  const agora = d.agora.getTime();
  const n = idx.ativos.length;
  const nLugar = idx.ativos.filter((a) => idx.comLugar(a)).length;

  const olho = d.pedidos.some((p) => p.tipo === "avaria" && p.origem === "portal" && !p.pre_visualizacao && p.ativo_id != null && (instante(p.created_at) ?? Infinity) <= agora);

  const verdes = maiorSequencia(dias, (x) => x.todasVerdes);

  // 30 dias sem avarias críticas: o maior intervalo, desde o início do que se sabe do edifício, sem nenhuma avaria crítica aberta.
  const inicios = [
    ...d.rotinas.map((r) => (ehDia(r.data_inicio) ? idx.cal.inicio(dia10(r.data_inicio)) : null)),
    ...d.pedidos.map((p) => instante(p.created_at)),
    ...d.tarefas.map((t) => instante(t.checkout_em)),
  ].filter((x): x is number => x != null && x <= agora);
  const inicioHistorico = inicios.length > 0 ? Math.min(...inicios) : null;
  const criticos = idx.problemas
    .filter((p) => p.criticidade === "alta")
    .map((p) => ({ ini: p.abertura ?? agora, fim: p.abertura == null ? agora : p.fecho ?? agora }))
    .filter((p) => p.ini <= agora)
    .sort((a, b) => a.ini - b.ini);
  let maiorFolga = 0;
  let folgaAtual = 0;
  if (inicioHistorico != null) {
    let cursor = inicioHistorico;
    for (const p of criticos) {
      maiorFolga = Math.max(maiorFolga, p.ini - cursor);
      cursor = Math.max(cursor, p.fim);
    }
    folgaAtual = Math.max(0, agora - cursor);
    maiorFolga = Math.max(maiorFolga, folgaAtual);
  }

  const resposta = d.pedidos.some((p) => {
    const ini = instante(p.created_at);
    const fim = instante(p.respondido_em);
    return !p.resposta_pre_visualizacao && ini != null && fim != null && fim <= agora && fim - ini <= 48 * H_MS;
  });

  // Semanas completas (segunda a domingo, todas dentro da janela e já passadas) com média ≥ 90.
  const porSemana = new Map<string, number[]>();
  for (const x of dias) {
    const s = segundaDaSemana(x.dia);
    const l = porSemana.get(s);
    if (l) l.push(x.valor);
    else porSemana.set(s, [x.valor]);
  }
  const semanaBoa = [...porSemana.values()].some((v) => v.length === 7 && v.reduce((s, y) => s + y, 0) / 7 >= SAUDE_SEMANA_BOA);
  const diasBons = maiorSequencia(dias, (x) => x.valor >= SAUDE_SEMANA_BOA).atual;

  return [
    conquista("edificio_completo", "Edifício completo", "Todos os ativos têm o seu lugar no 3D.", n > 0 && nLugar === n, n > 0 ? nLugar / n : 0),
    conquista("olho_atento", "Olho atento", "Reportou o primeiro problema no mapa do edifício.", olho, 0),
    conquista("tudo_em_dia", "Tudo em dia", "Uma semana inteira com todas as barras verdes.", verdes.maior >= 7, verdes.atual / 7),
    conquista("sem_avarias_criticas", "30 dias sem avarias críticas", "Um mês inteiro sem avarias nos ativos críticos.", maiorFolga >= 30 * DIA_MS, folgaAtual / (30 * DIA_MS)),
    conquista("resposta_rapida", "Resposta rápida", "Respondeu a uma proposta em menos de 48 horas.", resposta, 0),
    conquista("casa_arrumada", "Casa arrumada", "Inventário completo: tudo no sítio e com os dados em dia.", n > 0 && agoraRes.partes.inventario >= 100, agoraRes.partes.inventario / 100),
    conquista("primeira_semana_90", "Primeira semana a 90", "Uma semana inteira com a saúde acima de 90.", semanaBoa, diasBons / 7),
  ];
}

/* ================================================================== sugestões ================================================================== */

const NOME_TIPO_PLURAL: Record<TipoAtivo, [string, string]> = { equipamento: ["equipamento", "equipamentos"], espaco: ["espaço", "espaços"], posto: ["posto", "postos"] };
function nomeGrupo(lista: readonly AtivoSaude[]): string {
  const tipos = new Set(lista.map((a) => a.tipo));
  const [s, p] = tipos.size === 1 ? NOME_TIPO_PLURAL[lista[0]!.tipo] : ["ativo", "ativos"];
  return lista.length === 1 ? `1 ${s}` : `${lista.length} ${p}`;
}
const COM_ROTINA: Record<TipoAtivo, string> = {
  equipamento: "Com manutenção semestral",
  espaco: "Com limpeza semanal",
  posto: "Com o posto coberto todos os dias úteis",
};

/*
 * As simulações mudam só a parte do índice que a mudança toca, e avaliam só o momento atual (sem histórico, conquistas nem
 * sugestões). Cada uma dá exatamente o mesmo que voltar a indexar os dados mudados (os testes comparam com essa conta).
 */

/** Juntar uma rotina nova: entra na lista de cada ativo que cobre, na ordem certa. */
function comRotina(idx: Indice, r: RotinaSaude): Indice {
  const rotinasDe = new Map(idx.rotinasDe);
  const cobertos: string[] = [];
  for (const a of idx.ativos) {
    if (!cobre(r, a)) continue;
    rotinasDe.set(a.id, [...(rotinasDe.get(a.id) ?? []), r].sort(ORDEM_ROTINAS));
    cobertos.push(a.id);
  }
  const ativosDaRotina = new Map(idx.ativosDaRotina).set(r.id, cobertos);
  return { ...idx, rotinasDe, ativosDaRotina };
}

/** Juntar uma tarefa concluída: conta para o ativo dela e para os ativos que a rotina dela cobre. */
function comTarefaConcluida(idx: Indice, ativoId: string, rotinaId: string, servico: Servico, quando: number): Indice {
  const alvos = new Set<string>([ativoId, ...(idx.ativosDaRotina.get(rotinaId) ?? [])]);
  const conclusoes = new Map(idx.conclusoes);
  for (const aid of alvos) {
    const m = new Map(conclusoes.get(aid) ?? []);
    m.set(servico, [...(m.get(servico) ?? []), quando].sort((x, y) => x - y));
    conclusoes.set(aid, m);
  }
  return { ...idx, conclusoes };
}

/** Tirar problemas (pedidos resolvidos e o estado do ativo posto a «ok»). */
const semProblemas = (idx: Indice, chaves: ReadonlySet<string>): Indice => ({ ...idx, problemas: idx.problemas.filter((p) => !chaves.has(p.chave)) });

/** Mudar a parte do inventário de alguns ativos. */
function comInventario(idx: Indice, novo: (a: AtivoSaude) => number | null): Indice {
  const inventarioDe = new Map(idx.inventarioDe);
  for (const a of idx.ativos) {
    const v = novo(a);
    if (v != null) inventarioDe.set(a.id, v);
  }
  return { ...idx, inventarioDe };
}

function calcularSugestoes(d: DadosSaude, idx: Indice, atual: Resultado): Sugestao[] {
  const base = atual.valor;
  const hoje = idx.cal.dia(d.agora.getTime());
  const res: Sugestao[] = [];
  const t = d.agora.getTime();
  const ganho = (sim: Indice) => avaliar(sim, t, true).valor - base;

  // Ativos sem rotina: com a frequência mais comum do serviço, a começar hoje.
  for (const a of idx.ativos) {
    const b = atual.barras[a.id]!;
    if (!b.semRotina) continue;
    const rotina: RotinaSaude = {
      id: `simulada:${a.id}`, edificio_id: a.edificio_id, ativo_id: a.id, servico: SERVICO_DO_TIPO[a.tipo],
      frequencia: FREQUENCIA_SUGERIDA[a.tipo], dias_semana: [], data_inicio: hoje, data_fim: null, ativa: true,
    };
    const p = ganho(comRotina(idx, rotina));
    if (p > 0) res.push({ id: `rotina:${a.id}`, ativoId: a.id, tipo: "rotina", pontos: p, texto: `«${a.nome}» não tem rotina. ${COM_ROTINA[a.tipo]}, a saúde sobe.` });
  }

  // Ativos atrasados (barra a 0 sem problema): o que sobe quando a intervenção for feita.
  for (const a of idx.ativos) {
    const b = atual.barras[a.id]!;
    if (b.semRotina || b.valor > 0) continue;
    const r = (idx.rotinasDe.get(a.id) ?? [])[0];
    if (!r) continue;
    const p = ganho(comTarefaConcluida(idx, a.id, r.id, r.servico, t));
    if (p > 0) res.push({ id: `atrasado:${a.id}`, ativoId: a.id, tipo: "rotina", pontos: p, texto: `A rotina de «${a.nome}» está atrasada. Quando for feita, a saúde sobe.` });
  }

  // Problemas abertos, por ativo (ou por pedido, quando não tem ativo).
  const abertos = problemasEm(idx, d.agora.getTime(), true);
  const grupos = new Map<string, Problema[]>();
  for (const p of abertos) {
    const k = p.ativoId ?? p.chave;
    const l = grupos.get(k);
    if (l) l.push(p);
    else grupos.set(k, [p]);
  }
  for (const [k, lista] of grupos) {
    const ativoId = lista[0]!.ativoId;
    const chaves = new Set(lista.map((p) => p.chave));
    if (ativoId) chaves.add(`estado:${ativoId}`);
    const p = ganho(semProblemas(idx, chaves));
    if (p <= 0) continue;
    const nome = ativoId ? idx.porId.get(ativoId)?.nome ?? lista[0]!.titulo : lista[0]!.titulo;
    res.push({ id: `problema:${k}`, ativoId, tipo: "problema", pontos: p, texto: `Quando o problema de «${nome}» ficar resolvido, a saúde sobe.` });
  }

  // Ativos sem lugar no 3D, todos juntos.
  const semLugar = idx.ativos.filter((a) => !idx.comLugar(a));
  if (semLugar.length > 0) {
    const p = ganho(comInventario(idx, (a) => (idx.comLugar(a) ? null : 0.5 + (camposEmFalta(a).length === 0 ? 0.5 : 0))));
    if (p > 0) {
      const g = nomeGrupo(semLugar);
      res.push({
        id: "lugar", ativoId: semLugar.length === 1 ? semLugar[0]!.id : null, tipo: "lugar", pontos: p,
        texto: `${g} ainda não ${semLugar.length === 1 ? "tem" : "têm"} lugar no 3D.`,
      });
    }
  }

  // Ativos com dados essenciais por preencher, todos juntos.
  const semDados = idx.ativos.filter((a) => camposEmFalta(a).length > 0);
  if (semDados.length > 0) {
    const ids = new Set(semDados.map((a) => a.id));
    const p = ganho(comInventario(idx, (a) => (ids.has(a.id) ? (idx.comLugar(a) ? 0.5 : 0) + 0.5 : null)));
    if (p > 0) {
      const g = nomeGrupo(semDados);
      const um = semDados.length === 1;
      const faltam = um ? ` (falta ${camposEmFalta(semDados[0]!).join(", ")})` : "";
      res.push({
        id: "dados", ativoId: um ? semDados[0]!.id : null, tipo: "dados", pontos: p,
        texto: `${um ? `«${semDados[0]!.nome}»` : g} ${um ? "tem" : "têm"} dados por preencher${faltam}. Completar sobe a saúde.`,
      });
    }
  }

  const ordemTipo: Record<TipoSugestao, number> = { problema: 0, rotina: 1, lugar: 2, dados: 3 };
  return res.sort((a, b) => b.pontos - a.pontos || ordemTipo[a.tipo] - ordemTipo[b.tipo] || (a.id < b.id ? -1 : 1)).slice(0, MAX_SUGESTOES);
}

/* ================================================================== a conta toda ================================================================== */

/** A saúde do edifício agora, com as barras, as estrelas, a sequência, as conquistas e as sugestões. */
export function calcularSaude(d: DadosSaude): SaudeEdificio {
  const idx = indexar(d);
  const agora = avaliar(idx, d.agora.getTime(), true);
  const dias = serie(idx, d.agora, JANELA_HISTORICO_DIAS);
  const ultimos = dias.slice(-DIAS_ESTRELAS);
  const historico = ultimos.map(({ dia, valor }) => ({ dia, valor }));
  const sugestoes: Sugestao[] =
    idx.ativos.length === 0
      ? [{ id: "levantamento", ativoId: null, tipo: "dados", pontos: 0, texto: "Ainda não há ativos neste edifício. O levantamento é o primeiro passo para ver a saúde a sério." }]
      : calcularSugestoes(d, idx, agora);
  return {
    valor: agora.valor,
    estrelas: estrelasDaMedia(ultimos.map((x) => x.valor)),
    partes: agora.partes,
    barras: agora.barras,
    porPiso: agora.porPiso,
    contagens: agora.contagens,
    conquistas: calcularConquistas(d, idx, agora, dias),
    sugestoes,
    sequenciaSemanas: sequenciaDeSemanas(dias),
    historico,
  };
}

/* ================================================================== lado da BMG: liga e subempresas ================================================================== */

export interface EdificioLiga {
  id: string;
  nome: string;
  cliente: string;
  saude: SaudeEdificio;
  /** Se faltar, usa `saude.historico`. */
  historico?: readonly PontoHistorico[];
}

export interface LinhaLiga {
  posicao: number;
  id: string;
  nome: string;
  cliente: string;
  valor: number;
  estrelas: 1 | 2 | 3 | 4 | 5;
  problemasAbertos: number;
  /** Diferença para o valor de há 7 dias (positivo = melhorou); null sem histórico desse dia. */
  tendencia7d: number | null;
  /** O que mais sobe a saúde deste edifício agora (fase E: a liga para agir); null se não há nada que suba. */
  sugestao: Sugestao | null;
}

export function tendencia7Dias(historico: readonly PontoHistorico[] | undefined, valorAtual: number): number | null {
  if (!historico || historico.length === 0) return null;
  const ultimo = historico[historico.length - 1]!.dia;
  const alvo = somarDias(ultimo, -7);
  const p = historico.find((x) => x.dia === alvo);
  return p ? valorAtual - p.valor : null;
}

/** Todos os edifícios pela saúde, com os piores em cima (em empate: mais problemas abertos primeiro, depois o nome). */
export function ordenarLiga(edificios: readonly EdificioLiga[]): LinhaLiga[] {
  return [...edificios]
    .sort((a, b) => a.saude.valor - b.saude.valor || b.saude.contagens.problemasAbertos - a.saude.contagens.problemasAbertos || a.nome.localeCompare(b.nome, "pt-PT"))
    .map((e, i) => ({
      posicao: i + 1,
      id: e.id,
      nome: e.nome,
      cliente: e.cliente,
      valor: e.saude.valor,
      estrelas: e.saude.estrelas,
      problemasAbertos: e.saude.contagens.problemasAbertos,
      tendencia7d: tendencia7Dias(e.historico ?? e.saude.historico, e.saude.valor),
      sugestao: e.saude.sugestoes.find((s) => s.pontos > 0) ?? null,
    }));
}

export type TarefaEmpresa = Pick<Tarefa, "id" | "empresa_responsavel_id" | "estado" | "inicio_previsto" | "checkout_em">;
export interface AvaliacaoServico {
  tarefa_id: string;
  estrelas: number;
}
export interface PontuacaoEmpresa {
  empresaId: string;
  /** Tarefas cujo dia já acabou (ou já concluídas), sem as canceladas. */
  devidas: number;
  /** Concluídas até ao fim do dia previsto (Lisboa). */
  aHoras: number;
  /** 0 a 100; null sem tarefas devidas. */
  percentagemAHoras: number | null;
  /** 1 a 5, com uma casa decimal; null sem avaliações. */
  avaliacaoMedia: number | null;
  avaliacoes: number;
}

/**
 * A pontuação de cada subempresa responsável (NUNCA por técnico): tarefas a horas e avaliação média do cliente.
 * «Problemas resolvidos à primeira» fica de fora: os dados não ligam uma avaria a uma segunda visita pelo mesmo problema.
 */
export function pontuacaoPorEmpresa(tarefas: readonly TarefaEmpresa[], agora: Date, avaliacoes: readonly AvaliacaoServico[] = []): PontuacaoEmpresa[] {
  const t0 = agora.getTime();
  const cal = novoCalendario();
  const por = new Map<string, { devidas: number; aHoras: number; estrelas: number[] }>();
  const empresaDaTarefa = new Map<string, string>();
  for (const t of tarefas) {
    const emp = t.empresa_responsavel_id;
    if (!emp || t.estado === "cancelada") continue;
    const ini = instante(t.inicio_previsto);
    if (ini == null) continue;
    const limite = cal.fim(cal.dia(ini));
    const fim = t.estado === "concluida" ? instante(t.checkout_em) : null;
    const devida = (fim != null && fim <= t0) || limite < t0;
    let e = por.get(emp);
    if (!e) por.set(emp, (e = { devidas: 0, aHoras: 0, estrelas: [] }));
    if (t.estado === "concluida") empresaDaTarefa.set(t.id, emp);
    if (!devida) continue;
    e.devidas++;
    if (fim != null && fim <= limite && fim <= t0) e.aHoras++;
  }
  const vistas = new Set<string>();
  for (const a of avaliacoes) {
    const emp = empresaDaTarefa.get(a.tarefa_id);
    if (!emp || vistas.has(a.tarefa_id) || !Number.isInteger(a.estrelas) || a.estrelas < 1 || a.estrelas > 5) continue;
    vistas.add(a.tarefa_id); // uma avaliação por tarefa (a primeira que chega)
    por.get(emp)!.estrelas.push(a.estrelas);
  }
  return [...por.entries()]
    .map(([empresaId, e]) => ({
      empresaId,
      devidas: e.devidas,
      aHoras: e.aHoras,
      percentagemAHoras: e.devidas > 0 ? Math.round((100 * e.aHoras) / e.devidas) : null,
      avaliacaoMedia: e.estrelas.length > 0 ? Math.round((10 * e.estrelas.reduce((s, x) => s + x, 0)) / e.estrelas.length) / 10 : null,
      avaliacoes: e.estrelas.length,
    }))
    .sort((a, b) => (b.percentagemAHoras ?? -1) - (a.percentagemAHoras ?? -1) || (a.empresaId < b.empresaId ? -1 : 1));
}
