// As contas da picagem de ponto (23/12/2026, migração 20270170700000). A base guarda entradas e saídas; aqui diz-se o que isso quer dizer:
// quem está a trabalhar, há quanto tempo, quem devia ter entrado e quem se esqueceu de sair.
import { diaLisboa, inicioDiaLisboa, somarDias } from "../tarefas/regrasTarefas";
import type { Tom } from "../pecas";

export interface Sitio { nome: string; distancia_m: number }
export interface Picagem { id: string; momento: string; sentido: "entrada" | "saida"; /** A hora foi indicada mais tarde (esquecimento). */ depois: boolean; com_posicao: boolean; sitio: Sitio | null }
export interface Turno { inicio: string; fim: string }
export interface MeuPonto { agora: string; pessoa: { id: string; nome: string; empresa_id: string; empresa_nome: string } | null; turnos: Turno[]; picagens: Picagem[] }
export interface PessoaPonto {
  pessoa_id: string; nome: string; empresa_id: string; empresa_nome: string; cargo: string | null; telefone: string | null;
  tem_conta: boolean; pode_acertar: boolean; ausente: boolean; turnos: Turno[]; primeira_tarefa: string | null; picagens: Picagem[];
}
export interface EquipaPonto { agora: string; dia: string; pode_ver: boolean; pessoas: PessoaPonto[] }

const MIN = 60_000;
/** Uma entrada com mais de 16 horas sem saída é um esquecimento. A base usa o mesmo limite. */
export const HORAS_MAX = 16;
/** Dez minutos de folga antes de chamar atraso a alguém. */
export const FOLGA_ATRASO_MIN = 10;
/** Uma hora depois do fim do horário sem saída, pergunta-se. */
export const FOLGA_SAIDA_MIN = 60;
/** Até esta distância diz-se que a pessoa está no sítio (o GPS dentro de um edifício anda por aqui). */
export const RAIO_SITIO_M = 200;

const t = (iso: string) => new Date(iso).getTime();
export const porOrdem = (l: readonly Picagem[]): Picagem[] => [...l].sort((a, b) => t(a.momento) - t(b.momento));

/** O instante de uma hora («09:30») num dia de Lisboa. */
export function instante(dia: string, hora: string): number {
  const [h, m] = hora.split(":").map(Number) as [number, number], base = inicioDiaLisboa(dia).getTime();
  const quase = base + (h * 60 + m) * MIN;
  // nos dois dias por ano em que a hora muda, acerta-se pela hora que o relógio mostra
  const desvio = Math.round((inicioDiaLisboa(somarDias(dia, 1)).getTime() - base) / MIN) - 1440;
  return desvio && h >= 2 ? quase + desvio * MIN : quase;
}

/** A entrada que ainda não tem saída, se a última picagem for uma entrada. */
export function entradaAberta(l: readonly Picagem[], agora: Date): Picagem | null {
  const u = porOrdem(l).filter((p) => t(p.momento) <= agora.getTime()).pop();
  return u?.sentido === "entrada" ? u : null;
}
/**
 * As horas certas são as do servidor. Se o relógio do telemóvel anda mais de um minuto fora, corrige-se pela diferença vista na última leitura;
 * e nunca se fica atrás de uma picagem que o servidor já aceitou (o ecrã só anda de 20 em 20 segundos).
 */
export function horaCerta(relogio: Date, servidor: string | undefined, lidoEm: number, picagens: readonly Picagem[] = []): Date {
  const desvio = servidor && lidoEm ? t(servidor) - lidoEm : 0;
  return new Date(Math.max(relogio.getTime() + (Math.abs(desvio) > MIN ? desvio : 0), servidor ? t(servidor) : 0, ...picagens.map((p) => t(p.momento))));
}
export const esquecida = (p: Picagem, agora: Date): boolean => agora.getTime() - t(p.momento) >= HORAS_MAX * 60 * MIN;

export interface Periodo { de: Picagem; ate: Picagem | null }
/** Entrada com a saída que se lhe segue. Duas entradas seguidas: a primeira fica sem saída, como no RH. */
export function periodos(l: readonly Picagem[]): Periodo[] {
  const r: Periodo[] = [];
  let aberta: Picagem | null = null;
  for (const p of porOrdem(l)) {
    if (p.sentido === "entrada") { if (aberta) r.push({ de: aberta, ate: null }); aberta = p; }
    else if (aberta) { r.push({ de: aberta, ate: p }); aberta = null; }
  }
  if (aberta) r.push({ de: aberta, ate: null });
  return r;
}

/** Os períodos que tocam num dia (um turno da noite aparece nos dois). Um que ficou sem saída só conta no dia em que começou. */
export function periodosDoDia(l: readonly Picagem[], dia: string, agora: Date): Periodo[] {
  const de = inicioDiaLisboa(dia).getTime(), ate = inicioDiaLisboa(somarDias(dia, 1)).getTime(), aberta = entradaAberta(l, agora);
  return periodos(l).filter((p) => {
    const ini = t(p.de.momento), viva = p.de === aberta && !esquecida(p.de, agora), fim = p.ate ? t(p.ate.momento) : viva ? agora.getTime() : ini;
    return ini < ate && (fim > de || ini >= de);
  });
}

/** Minutos trabalhados nesse dia. O que está a correr conta até agora; o que ficou sem saída não inventa horas. */
export function minutosDoDia(l: readonly Picagem[], dia: string, agora: Date): number {
  const de = inicioDiaLisboa(dia).getTime(), ate = inicioDiaLisboa(somarDias(dia, 1)).getTime(), aberta = entradaAberta(l, agora);
  let ms = 0;
  for (const p of periodosDoDia(l, dia, agora)) {
    const fim = p.ate ? t(p.ate.momento) : p.de === aberta && !esquecida(p.de, agora) ? agora.getTime() : null;
    if (fim !== null) ms += Math.max(0, Math.min(fim, ate) - Math.max(t(p.de.momento), de));
  }
  return Math.floor(ms / MIN);
}

export type EstadoPonto = "sem_saida" | "atrasado" | "a_trabalhar" | "por_entrar" | "saiu" | "sem_entrada" | "ausente" | "livre";
export interface SituacaoPonto { estado: EstadoPonto; /** Entrada em curso, ou a que ficou por fechar. */ entrada: Picagem | null; /** A última picagem do dia. */ ultima: Picagem | null; /** Quando devia ter entrado, ou entra. */ previsto: number | null; minutos: number }

/** O estado de uma pessoa num dia. */
export function situacaoPonto(p: Pick<PessoaPonto, "ausente" | "turnos" | "primeira_tarefa" | "picagens">, dia: string, agora: Date): SituacaoPonto {
  const agoraMs = agora.getTime(), hoje = diaLisboa(agora) === dia, doDia = periodosDoDia(p.picagens, dia, agora), minutos = minutosDoDia(p.picagens, dia, agora);
  const aberta = hoje ? entradaAberta(p.picagens, agora) : null, ultima = doDia.length ? doDia[doDia.length - 1]!.ate ?? doDia[doDia.length - 1]!.de : null;
  const inicio = p.turnos.length ? Math.min(...p.turnos.map((x) => instante(dia, x.inicio))) : p.primeira_tarefa ? t(p.primeira_tarefa) : null;
  const ultimoFim = p.turnos.length ? Math.max(...p.turnos.map((x) => instante(dia, x.fim))) : null;
  // um turno que acaba às 23:59 continua no dia seguinte: não é o fim
  const fim = ultimoFim !== null && p.turnos.some((x) => x.fim >= "23:59") ? null : ultimoFim;
  const com = (estado: EstadoPonto, x: Partial<SituacaoPonto> = {}): SituacaoPonto => ({ estado, entrada: null, ultima, previsto: inicio, minutos, ...x });

  if (aberta) {
    const passou = fim !== null && t(aberta.momento) < fim && agoraMs > fim + FOLGA_SAIDA_MIN * MIN;
    return com(esquecida(aberta, agora) || passou ? "sem_saida" : "a_trabalhar", { entrada: aberta });
  }
  // num dia que já passou, ou numa entrada antiga que outra tapou, uma entrada sem saída é um esquecimento
  const semSaida = doDia.filter((x) => !x.ate && diaLisboa(x.de.momento) === dia).pop();
  if (semSaida) return com("sem_saida", { entrada: semSaida.de });
  if (doDia.length) return com("saiu");
  if (p.ausente) return com("ausente");
  if (inicio === null) return com("livre");
  if (!hoje) return com(dia < diaLisboa(agora) ? "sem_entrada" : "por_entrar");
  if (agoraMs <= inicio + FOLGA_ATRASO_MIN * MIN) return com("por_entrar");
  return com(fim !== null && agoraMs > fim ? "sem_entrada" : "atrasado");
}

export const ASPETO_PONTO: Record<EstadoPonto, { nome: string; tom: Tom; ordem: number }> = {
  sem_saida: { nome: "Sem saída", tom: "aviso", ordem: 0 },
  atrasado: { nome: "Em atraso", tom: "alerta", ordem: 1 },
  sem_entrada: { nome: "Não entrou", tom: "alerta", ordem: 2 },
  a_trabalhar: { nome: "A trabalhar", tom: "ok", ordem: 3 },
  por_entrar: { nome: "Ainda não entrou", tom: "azul", ordem: 4 },
  saiu: { nome: "Já saiu", tom: "neutro", ordem: 5 },
  ausente: { nome: "Ausente", tom: "lilas", ordem: 6 },
  livre: { nome: "Sem horário", tom: "neutro", ordem: 7 },
};

export type FiltroPonto = "todos" | "agora" | "tratar" | "fora";
export const TRATAR: readonly EstadoPonto[] = ["sem_saida", "atrasado", "sem_entrada"];
export const passaNoFiltro = (f: FiltroPonto, s: SituacaoPonto): boolean =>
  f === "todos" ? true : f === "agora" ? s.estado === "a_trabalhar" : f === "tratar" ? TRATAR.includes(s.estado) : estaFora(s);

/** Está a trabalhar, mas picou longe de qualquer sítio conhecido (ou sem posição). */
export const estaFora = (s: SituacaoPonto): boolean =>
  s.estado === "a_trabalhar" && !!s.entrada && (!s.entrada.com_posicao || !s.entrada.sitio || s.entrada.sitio.distancia_m > RAIO_SITIO_M);

/** «Sede Lisboa», «A 1,2 km de Sede Lisboa», «Longe dos sítios conhecidos», «Sem localização». */
export function textoSitio(p: Pick<Picagem, "com_posicao" | "sitio" | "depois">): string {
  if (p.depois && !p.com_posicao) return "Hora indicada depois";
  if (!p.com_posicao) return "Sem localização";
  if (!p.sitio) return "Longe dos sítios conhecidos";
  const d = p.sitio.distancia_m;
  return d <= RAIO_SITIO_M ? p.sitio.nome : `A ${d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} km`} de ${p.sitio.nome}`;
}

/** A hora escrita («18:15») na saída de uma entrada: no mesmo dia ou, se for mais cedo do que a entrada, no dia seguinte. Fora das regras: null. */
export function saidaIndicada(entrada: Picagem, hora: string, agora: Date): string | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return null;
  const dia = diaLisboa(entrada.momento), ini = t(entrada.momento);
  let m = instante(dia, hora);
  if (m <= ini) m = instante(somarDias(dia, 1), hora);
  return m > ini && m <= agora.getTime() && m <= ini + HORAS_MAX * 60 * MIN ? new Date(m).toISOString() : null;
}
