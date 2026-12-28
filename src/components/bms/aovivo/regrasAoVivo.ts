// A vista «Ao vivo» (28/12/2026: «quero mostrar ao cliente e ele ficar WOW, ver o que está a decorrer e onde, no mapa»). Regras puras, com testes.
// Nunca se inventa trabalho: o que se vê são as tarefas marcadas. Num dia que ainda não chegou mostra-se o plano, e diz-se que é o plano.
import type { Edificio, Servico } from "@/lib/bms/tipos";
import type { ContratoLista, DadosLista, TarefaLista } from "../clientes/regrasLista";
import { diaLisboa, inicioDiaLisboa } from "../tarefas/regrasTarefas";

export const DIA = 1440;
export const SERVICOS_VIVOS: readonly Servico[] = ["limpeza", "manutencao", "concierge"];
/** As cores no mapa: mais fortes do que os tons dos cartões, para se verem de dia e de noite. */
export const COR_SERVICO: Record<Servico, string> = { limpeza: "#1FB585", manutencao: "#F0692B", concierge: "#8B6BF5" };
export const NOME_CURTO: Record<Servico, string> = { limpeza: "Limpeza", manutencao: "Manutenção", concierge: "Concierge" };

// ---------------------------------------------------------------------------------------------------------------- o dia
export interface Trabalho {
  id: string; edificio: string; cliente: string; servico: Servico; titulo: string; tecnico: string | null;
  /** Minutos desde a meia-noite do dia que se vê (negativo: começou na véspera). */ ini: number; fim: number;
  /** As horas verdadeiras, quando já houve check-in. */ entrou: number | null; saiu: number | null; concluida: boolean;
}
/** O trabalho de um dia, também o que começou na véspera e ainda dura. */
export function trabalhosDoDia(tarefas: readonly TarefaLista[], dia: string): Trabalho[] {
  const zero = inicioDiaLisboa(dia).getTime(), min = (iso: string) => (Date.parse(iso) - zero) / 60_000, l: Trabalho[] = [];
  for (const t of tarefas) {
    if (t.estado === "cancelada") continue;
    const ini = min(t.inicio_previsto), fim = ini + Math.max(15, t.duracao_min || 0), entrou = t.checkin_em ? min(t.checkin_em) : null, saiu = t.checkout_em ? min(t.checkout_em) : null;
    if (Math.min(ini, entrou ?? ini) >= DIA || Math.max(fim, saiu ?? fim) <= 0) continue;
    l.push({ id: t.id, edificio: t.edificio_id, cliente: t.cliente_id, servico: t.servico, titulo: t.titulo, tecnico: t.tecnico_nome, ini, fim, entrou, saiu, concluida: t.estado === "concluida" });
  }
  return l.sort((a, b) => a.ini - b.ini || a.titulo.localeCompare(b.titulo, "pt"));
}
export const diasComTrabalho = (tarefas: readonly TarefaLista[]): string[] => [...new Set(tarefas.filter((t) => t.estado !== "cancelada").map((t) => diaLisboa(t.inicio_previsto)))].sort();
/** Os serviços feitos só se leem dos últimos dias: um dia mais antigo mostrava só o que ficou por fazer, como se fosse o dia inteiro. */
export const DIAS_ATRAS = 9;
export const diasInteiros = (dias: readonly string[], hoje: string): string[] => { const de = new Date(Date.parse(`${hoje}T12:00:00Z`) - DIAS_ATRAS * 864e5).toISOString().slice(0, 10); return dias.filter((d) => d >= de); };
/** Hoje, se houver trabalho; senão o próximo dia com trabalho; senão o último que houve. */
export const diaParaMostrar = (dias: readonly string[], hoje: string): string => (dias.includes(hoje) ? hoje : dias.find((d) => d > hoje) ?? dias.at(-1) ?? hoje);

/** Um minuto que ainda não chegou é sempre plano: nunca se diz que está lá alguém. */
export const ehPlano = (m: number, relogio: number | null): boolean => relogio === null || m > relogio;
/** `agora`: está lá alguém (ou, no plano, estará). `marcado`: já devia ter começado e ainda não há check-in. */
export type Momento = "agora" | "marcado" | "depois" | "feito" | "porConfirmar";
/** `relogio`: os minutos de agora se o dia for hoje; `null` num dia por vir; `DIA` num dia que já passou. */
export function momento(t: Trabalho, m: number, relogio: number | null): Momento {
  if (t.entrou !== null) {
    if (m < t.entrou) return "depois";
    const fim = t.saiu ?? Math.max(t.fim, t.entrou);
    if (m < fim) return "agora";
    if (t.saiu !== null || t.concluida) return "feito";
    // quem não marcou a saída continua lá até agora; num dia que já passou não se sabe
    return relogio === DIA ? "porConfirmar" : relogio !== null && m <= relogio ? "agora" : "feito";
  }
  if (m < t.ini) return "depois";
  // dado como feito sem check-in: está feito, mas não se diz que esteve lá alguém a esta hora
  if (t.concluida) return "feito";
  if (relogio !== null && t.fim <= relogio) return m < t.fim && relogio < DIA ? "marcado" : "porConfirmar";
  if (ehPlano(m, relogio)) return m < t.fim ? "agora" : "feito";
  return "marcado";
}
const PESO: Record<Momento, number> = { agora: 5, marcado: 4, depois: 3, feito: 2, porConfirmar: 1 };

export interface EstadoLugar { momento: Momento | "semTrabalho"; servico: Servico | null; /** Quantos serviços estão lá a decorrer. */ n: number }
/** O estado de cada edifício num minuto: o que está a decorrer manda; depois o que falta; depois o que já se fez. */
export function estadoDosLugares(trabalhos: readonly Trabalho[], m: number, relogio: number | null): Map<string, EstadoLugar> {
  const r = new Map<string, EstadoLugar>();
  for (const t of trabalhos) {
    const x = momento(t, m, relogio), a = r.get(t.edificio), n = (a?.n ?? 0) + (x === "agora" ? 1 : 0);
    if (!a || a.momento === "semTrabalho" || PESO[x] > PESO[a.momento]) r.set(t.edificio, { momento: x, servico: t.servico, n });
    else a.n = n;
  }
  return r;
}
export interface Contas { aDecorrer: number; marcados: number; edificios: number; feitos: number; porConfirmar: number; /** Ainda por começar. */ porVir: number; /** Minutos de trabalho até este momento. */ minutos: number }
export function contasDoMinuto(trabalhos: readonly Trabalho[], m: number, relogio: number | null): Contas {
  const c: Contas = { aDecorrer: 0, marcados: 0, edificios: 0, feitos: 0, porConfirmar: 0, porVir: 0, minutos: 0 }, onde = new Set<string>();
  for (const t of trabalhos) {
    const x = momento(t, m, relogio);
    if (x === "marcado") c.marcados++;
    if (x === "agora") { c.aDecorrer++; onde.add(t.edificio); }
    if (x === "feito") c.feitos++;
    if (x === "porConfirmar") c.porConfirmar++;
    if (x === "depois") c.porVir++;
    if (x === "agora" || x === "feito") c.minutos += Math.max(0, Math.min(m, x === "feito" ? t.saiu ?? t.fim : m) - Math.max(0, t.entrou ?? t.ini));
  }
  c.edificios = onde.size;
  return c;
}
export const PASSO = 15;
/** Quantos serviços há em cada quarto de hora, por serviço: o desenho da linha do dia. */
export function ondaDoDia(trabalhos: readonly Trabalho[]): Record<Servico, number>[] {
  const l = Array.from({ length: DIA / PASSO }, () => ({ limpeza: 0, manutencao: 0, concierge: 0 }) as Record<Servico, number>);
  for (const t of trabalhos) {
    const a = Math.max(0, Math.floor((t.entrou ?? t.ini) / PASSO)), b = Math.min(l.length, Math.ceil((t.saiu ?? t.fim) / PASSO));
    for (let i = a; i < b; i++) l[i]![t.servico]++;
  }
  return l;
}
/** Onde começa o dia a correr: um pouco antes do primeiro serviço que começa nesse dia. */
export function comecoDoDia(trabalhos: readonly Trabalho[]): number {
  const p = trabalhos.filter((t) => t.ini > 0).reduce((a, t) => Math.min(a, t.ini), DIA);
  return p === DIA ? 0 : Math.max(0, Math.floor((p - 30) / PASSO) * PASSO);
}
export const horaDoMinuto = (m: number): string => { const x = ((Math.floor(m) % DIA) + DIA) % DIA; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
const conta = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
/** A frase por cima do mapa: sempre com os números verdadeiros desse minuto. */
export function fraseDoMinuto(m: number, c: Contas, total: number, plano: boolean): string {
  if (!total) return "Sem serviços marcados neste dia.";
  if (plano) {
    if (!c.aDecorrer) return c.porVir ? (c.feitos ? "Uma pausa no plano. O próximo serviço vem a seguir." : "O dia ainda vai começar.") : "O plano deste dia acaba aqui.";
    const onde = conta(c.edificios, "edifício", "edifícios");
    return m < 420 ? `A cidade ainda acorda e o plano já conta com ${onde}.` : m < 720 ? `Manhã cheia: ${onde} no plano desta hora.` : m < 1080 ? `A tarde segue, com ${onde} no plano.` : `A cidade abranda e o plano segue em ${onde}.`;
  }
  if (c.aDecorrer) { const onde = conta(c.edificios, "edifício", "edifícios"); return m < 420 ? `A cidade ainda acorda e já há gente em ${onde}.` : m < 720 ? `Manhã cheia: gente em ${onde}.` : m < 1080 ? `A tarde segue, com gente em ${onde}.` : `A cidade abranda e nós seguimos em ${onde}.`; }
  if (c.marcados) return `${conta(c.marcados, "serviço marcado", "serviços marcados")} para agora, à espera do check-in.`;
  if (c.feitos >= total) return "Tudo feito neste dia.";
  const ja = [c.feitos ? conta(c.feitos, "serviço feito", "serviços feitos") : "", c.porConfirmar ? `${conta(c.porConfirmar, "serviço", "serviços")} por confirmar` : ""].filter(Boolean).join(" e ");
  return !ja ? "Tudo pronto para começar o dia." : c.porVir ? `${ja}. O próximo vem a seguir.` : `${ja}.`;
}

// ---------------------------------------------------------------------------------------------------------------- os lugares
/** Quão certo é o lugar: na porta (ou no próprio edifício), na rua certa, ou só na zona. */
export type Precisao = "porta" | "rua" | "zona";
export interface Lugar { lat: number; lng: number; concelho: string; precisao: Precisao }
export const DITO_PRECISAO: Record<Precisao, string | null> = { porta: null, rua: "No mapa está pela rua, não pela porta.", zona: "No mapa está pela zona. O sítio exato está por confirmar." };
const VIAS = new Set("rua avenida av praca largo travessa estrada alameda calcada praceta rotunda caminho beco patio via urbanizacao bairro quinta edificio lote de da do das dos e a o ao aos em dom dona doutor doutora dr dra engenheiro eng professor prof general capitao cap marechal santo santa sao nossa senhora sra sr".split(" "));
const palavras = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((p) => p.length > 1 && !VIAS.has(p));
/** O código postal é mesmo da rua que está na morada? Há moradas com o código de outra rua, e o mapa punha o edifício no sítio errado.
 *  Basta metade das palavras da rua (as moradas vêm abreviadas e com gralhas). Sem rua no código postal não há com que comparar. */
export function codigoDaMesmaRua(rua: string | null | undefined, morada: string | null | undefined): boolean {
  const r = [...new Set(palavras(rua ?? ""))], m = new Set(palavras(morada ?? ""));
  return !r.length || r.filter((p) => m.has(p)).length * 2 >= r.length;
}
/** O código postal completo escrito na morada. */
export const cp7DaMorada = (morada: string | null | undefined): string | null => /(?:^|\D)([1-9]\d{3})\s?-\s?(\d{3})(?!\d)/.exec(morada ?? "")?.slice(1, 3).join("-") ?? null;
/** Portugal, com as ilhas. Um ponto fora daqui é engano. */
export const emPortugal = (lat: number, lng: number): boolean => lat > 30 && lat < 42.5 && lng > -31.5 && lng < -6;
const meio = (l: readonly number[]): number => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]!;
/** Há códigos postais (os das grandes entidades) a que o serviço dá um ponto qualquer no meio do país. Conhecem-se por ficarem longe
 *  dos outros do mesmo concelho; com menos de três não há com que comparar. Devolve as chaves a recusar. */
export function pontosEnganados(l: readonly { chave: string; lat: number; lng: number; concelho: string }[], km = 40): Set<string> {
  const porConcelho = new Map<string, (typeof l)[number][]>(), mal = new Set<string>();
  for (const p of l) if (p.concelho) porConcelho.set(p.concelho, [...(porConcelho.get(p.concelho) ?? []), p]);
  for (const g of porConcelho.values()) {
    if (g.length < 3) continue;
    const lat = meio(g.map((p) => p.lat)), lng = meio(g.map((p) => p.lng));
    for (const p of g) if (Math.hypot((p.lat - lat) * 111, (p.lng - lng) * 111 * Math.cos((lat * Math.PI) / 180)) > km) mal.add(p.chave);
  }
  return mal;
}
/** Vários edifícios no mesmo ponto abrem-se em espiral, para se poderem tocar um a um. */
export function espalhar<T extends { id: string; lat: number; lng: number }>(l: readonly T[], metros = 38): T[] {
  const vistos = new Map<string, number>();
  return [...l].sort((a, b) => a.id.localeCompare(b.id)).map((p) => {
    const k = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`, n = vistos.get(k) ?? 0; vistos.set(k, n + 1);
    if (!n) return p;
    const ang = n * 2.399963, d = metros * Math.sqrt(n);
    return { ...p, lat: p.lat + (d * Math.cos(ang)) / 111_320, lng: p.lng + (d * Math.sin(ang)) / (111_320 * Math.cos((p.lat * Math.PI) / 180)) };
  });
}
/** Os edifícios de quem é cliente agora: com rotinas ou tarefas, ou de um cliente com contrato que ainda não tem rotinas em lado nenhum. */
export function edificiosCuidados(edificios: readonly Edificio[], d: Pick<DadosLista, "contratos" | "rotinas" | "tarefas">, hoje: string, fora: ReadonlySet<string>): Edificio[] {
  const vivo = (c: ContratoLista) => c.estado === "ativo" && (!c.data_fim || c.data_fim >= hoje), contratos = d.contratos.filter(vivo), ids = new Set(contratos.map((c) => c.id));
  const com = new Set<string>([...d.rotinas.filter((r) => ids.has(r.contrato_id)).map((r) => r.edificio_id), ...d.tarefas.filter((t) => t.estado !== "cancelada").map((t) => t.edificio_id)]);
  const servidos = new Set(edificios.filter((e) => com.has(e.id)).map((e) => e.cliente_id)), clientes = new Set(contratos.map((c) => c.cliente_id));
  return edificios.filter((e) => !fora.has(e.cliente_id) && (com.has(e.id) || (clientes.has(e.cliente_id) && !servidos.has(e.cliente_id))));
}
export interface Caixa { o: number; s: number; e: number; n: number }
export function caixaDe(l: readonly { lat: number; lng: number }[]): Caixa | null {
  if (!l.length) return null;
  return l.reduce<Caixa>((c, p) => ({ o: Math.min(c.o, p.lng), e: Math.max(c.e, p.lng), s: Math.min(c.s, p.lat), n: Math.max(c.n, p.lat) }), { o: 180, e: -180, s: 90, n: -90 });
}
/** Os concelhos com mais edifícios, do maior para o menor: os atalhos do mapa. */
export function concelhos(l: readonly Lugar[], max = 5): { nome: string; n: number }[] {
  const m = new Map<string, number>();
  for (const p of l) if (p.concelho) m.set(p.concelho, (m.get(p.concelho) ?? 0) + 1);
  return [...m].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, "pt")).slice(0, max);
}
export const vizinhos = (dias: readonly string[], dia: string): { antes: string | null; depois: string | null } => ({ antes: dias.filter((d) => d < dia).at(-1) ?? null, depois: dias.find((d) => d > dia) ?? null });
