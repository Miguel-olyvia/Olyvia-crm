// 14/12/2026 (Rúben: «melhora muito mais o diário»). O separador Diário do Estúdio da obra: as linhas do diário (as da equipa na Olyvia,
// as dos técnicos e as que vieram do Infraspeak) arrumadas por dia, cada uma com o seu tipo, um título curto, a origem e o pedido à parte,
// e o texto com as datas e os euros à portuguesa. As incidências em aberto (do Infraspeak) ficam à parte, com o essencial: o problema,
// o valor pendente, se o cliente retém o pagamento e o estado. Sem React e sem base: só o que a página já tem (o ecrã é DiarioDaObra.tsx).
import type { Negocio } from "../motor";
import { diarioDaObra } from "./previsaoObra";
import { dataDaObservacao, limparTexto } from "./observacoesDados";

export type TipoEntrada = "incidencia" | "fecho" | "plano" | "anexos" | "tecnico" | "olyvia" | "nota";
export type Origem = "Infraspeak" | "Olyvia" | "Técnico" | "Equipa";
export type FiltroDiario = "tudo" | "incidencias" | "fotografias" | "notas" | "plano" | "infraspeak";

export const FILTROS_DIARIO: readonly { id: FiltroDiario; nome: string }[] = [
  { id: "tudo", nome: "Tudo" }, { id: "incidencias", nome: "Incidências" }, { id: "fotografias", nome: "Fotografias" },
  { id: "notas", nome: "Notas" }, { id: "plano", nome: "Plano" }, { id: "infraspeak", nome: "Infraspeak" },
];

export interface EntradaVista {
  /** chave estável no ecrã */
  id: string;
  data: Date | null;
  /** «10:57», quando a linha traz a hora */
  hora: string | null;
  /** o dia (aaaa-mm-dd, hora local) ou "" sem data */
  dia: string;
  tipo: TipoEntrada;
  titulo: string;
  /** o texto inteiro, quando não cabe no título ("" quando o título já diz tudo) */
  texto: string;
  origem: Origem;
  /** quem escreveu (sem «Infraspeak · ») */
  quem: string;
  /** o número do pedido no Infraspeak */
  pedido: string | null;
  /** a incidência a que a linha pertence («Incidência pós-obra», «Assistência»…) */
  contexto: string | null;
  fotos: string[];
  /** «4 documentos e fotografias carregados: a, b e mais 2» */
  anexos: { n: number; nomes: string[] } | null;
  /** o essencial de uma incidência (só nas linhas de incidência) */
  essencial: Essencial | null;
}

export interface Essencial { porResolver: boolean; valorPendente: number | null; retem: boolean }

export interface IncidenciaAberta {
  pedido: string;
  tipo: string;
  /** o problema numa frase (do texto mais longo da incidência) */
  problema: string;
  valorPendente: number | null;
  retem: boolean;
  criada: Date | null;
  ultima: Date | null;
  registos: number;
}

/* ------------------------------------------------------------------ texto */
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const nEur = new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1430.81 → «1430,81 €» (com o espaço dos milhares do pt-PT a partir de 10 000). */
export const euros = (v: number) => `${nEur.format(v)} €`;

const RX_DATA = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g;
// «1.430,81 €», «1430.81€», «383,76 euros», «€ 250», «EUR 90»
const RX_EUR = /(€|EUR)\s*(\d{1,3}(?:[ .\u00a0]\d{3})+|\d+)(?:[.,](\d{1,2}))?(?!\d)|(\d{1,3}(?:[ .\u00a0]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:€|euros?\b|EUR\b)/gi;

function numeroEur(int: string, dec: string | undefined): number {
  return Number(int.replace(/[ .\u00a0]/g, "")) + (dec ? Number(dec.padEnd(2, "0")) / 100 : 0);
}

/** As datas («09-12-2026», «10/12/2026», «28.08.2026») por extenso e os euros à portuguesa; as linhas em branco a mais saem. */
export function formatarTexto(t: string): string {
  return t
    .replace(RX_DATA, (m, d: string, mm: string, a: string) => {
      const mes = Number(mm) - 1, dia = Number(d);
      return mes >= 0 && mes < 12 && dia >= 1 && dia <= 31 ? `${dia} de ${MESES_LONGOS[mes]} de ${a}` : m;
    })
    .replace(RX_EUR, (m, _s: string, i1: string, d1: string, i2: string, d2: string) => {
      const v = i1 != null ? numeroEur(i1, d1) : numeroEur(i2, d2);
      return Number.isFinite(v) ? euros(v) : m;
    })
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Os valores em euros de um texto (pela ordem). */
export function valoresEur(t: string): number[] {
  const out: number[] = [];
  for (const m of t.matchAll(RX_EUR)) out.push(m[2] != null ? numeroEur(m[2], m[3]) : numeroEur(m[4], m[5]));
  return out.filter((v) => Number.isFinite(v) && v > 0);
}

const RX_RETEM = /\bret(?:[ée]m|ido|ida|idos|idas|en[çc][ãa]o|er|eve|iveram)\b/i;
const RX_PENDENTE = /pendente|em falta|por pagar|em d[íi]vida|por liquidar|ret(?:[ée]m|id|en[çc])/i;

/** O valor pendente: o euro mais perto de «pendente», «por pagar», «retido»… (na mesma frase). */
export function valorPendente(t: string): number | null {
  for (const frase of t.split(/(?<=[.!?;])\s+|\n+/)) {
    if (!RX_PENDENTE.test(frase)) continue;
    const v = valoresEur(frase);
    if (v.length) return v[v.length - 1];
  }
  return null;
}
// «retém 25%», «não pretende proceder ao pagamento», «recusa-se a pagar», «suspende o pagamento»
const RX_NAO_PAGA = /n[ãa]o\s+(?:pretende|vai|quer|ir[áa])\s+(?:proceder\s+ao\s+)?pag|recus\w*(?:-se)?\s+a\s+pagar|suspend\w*\s+o\s+pagamento|n[ãa]o\s+paga\b/i;
export const retemPagamento = (t: string) => (RX_RETEM.test(t) && /pag|valor|montante|fatura|%|€/i.test(t)) || RX_NAO_PAGA.test(t);

/** A primeira frase, até `max` letras (com «…» se cortar). */
export function primeiraFrase(t: string, max = 140): string {
  const x = t.replace(/\s+/g, " ").trim();
  const f = /^(.{20,}?[.!?])(\s|$)/.exec(x)?.[1] ?? x;
  return f.length > max ? `${f.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : f;
}

/* ------------------------------------------------------------------ dias */
const dois = (n: number) => String(n).padStart(2, "0");
export const chaveDia = (d: Date) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
/** «Quarta, 9 de dezembro» (com o ano quando não é o de hoje); «Hoje» e «Ontem» por extenso também. */
export function rotuloDoDia(chave: string, hoje = new Date()): string {
  if (!chave) return "Sem data";
  const [a, m, d] = chave.split("-").map(Number);
  const x = new Date(a, m - 1, d);
  const base = `${DIAS_SEMANA[x.getDay()]}, ${d} de ${MESES_LONGOS[m - 1]}${a !== hoje.getFullYear() ? ` de ${a}` : ""}`;
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  if (chave === chaveDia(hoje)) return `Hoje · ${base}`;
  if (chave === chaveDia(ontem)) return `Ontem · ${base}`;
  return base;
}

/* ------------------------------------------------------------------ as linhas */
const RX_CONTEXTO = /^(Incid[êe]ncia p[óo]s-obra|Incid[êe]ncia|Assist[êe]ncia|Retifica[çc][ãa]o de medidas|Retifica[çc][ãa]o):\s*/i;
const RX_ANEXOS = /^(\d+)\s+(?:documentos?|fotografias?|ficheiros?)(?:\s+(?:e|ou)\s+(?:documentos?|fotografias?|ficheiros?))?\s+carregad[oa]s?(?::\s*(.+))?$/is;
const RX_ESTADO = /^Pedido (criado no Infraspeak|aprovado|iniciado|agendado|pausado|retomado|fechado|reaberto|recusado|enviado por email)(.*)$/is;
const NOME_ESTADO: Record<string, string> = {
  "criado no infraspeak": "Pedido criado", aprovado: "Pedido aprovado", iniciado: "Pedido iniciado", agendado: "Pedido agendado",
  pausado: "Pedido em pausa", retomado: "Pedido retomado", fechado: "Pedido fechado", reaberto: "Pedido reaberto", recusado: "Pedido recusado",
  "enviado por email": "Pedido enviado por email",
};
const RX_FECHO = /\b(fechad[ao] no Infraspeak|obra (?:fechada|conclu[íi]da|acabada|finalizada)|pedido fechado a|auto de rece[çc][ãa]o)/i;
const CURTO = 110;

function nomesDosAnexos(s: string | undefined): string[] {
  if (!s) return [];
  return s.replace(/\s+e mais \d+\s*$/i, "").split(/,\s*/).map((x) => x.trim()).filter(Boolean);
}

/** As mensagens copiadas do Infraspeak trazem o ruído do ecrã de lá: «Ontem», «ontem, 12:02», a inicial do avatar («A») e o cargo
 *  solto («Administrativo»). Ficam só as frases. */
export function limparMensagem(t: string): string {
  const L = t.split("\n").map((x) => x.trim());
  return L.filter((x, i) => {
    if (!x) return false;
    if (x.length <= 2) return false;
    if (/^(hoje|ontem|anteontem)(,\s*\d{1,2}:\d{2})?$/i.test(x)) return false;
    if (/^\d{1,2}\s+\p{L}{3,}\.?(\s+\d{4})?(,\s*\d{1,2}:\d{2})?$/u.test(x)) return false;
    // o cargo depois da inicial: «A» / «Administrativo»
    if (i > 0 && L[i - 1].length <= 2 && /^\p{Lu}\p{Ll}+$/u.test(x)) return false;
    return true;
  }).join("\n");
}

/** As incidências do Infraspeak que estão em aberto (pelos números dos pedidos), a partir do que a obra guarda. */
export function pedidosEmAberto(d: Pick<Negocio, "obra">): Set<string> {
  const inf = (d.obra?.infraspeak ?? null) as Record<string, unknown> | null;
  const out = new Set<string>();
  if (!inf) return out;
  for (const k of ["incidenciasAbertas", "abertas"]) for (const p of (Array.isArray(inf[k]) ? inf[k] : []) as unknown[]) out.add(String(p));
  for (const x of (Array.isArray(inf.incidencias) ? inf.incidencias : []) as Record<string, unknown>[]) {
    if (x && x.pedido != null && /^abert|por resolver|em curso/i.test(String(x.estado ?? ""))) out.add(String(x.pedido));
    if (x && x.pedido != null && /^fechad|resolvid/i.test(String(x.estado ?? ""))) out.delete(String(x.pedido));
  }
  return out;
}

/** Os pedidos do Infraspeak que são incidências (assistências, retificações), abertas ou não. */
function pedidosDeIncidencias(d: Pick<Negocio, "obra">): Map<string, string> {
  const inf = (d.obra?.infraspeak ?? null) as Record<string, unknown> | null;
  const out = new Map<string, string>();
  for (const x of (Array.isArray(inf?.incidencias) ? inf!.incidencias : []) as Record<string, unknown>[]) if (x?.pedido != null) out.set(String(x.pedido), String(x.tipo ?? "Incidência"));
  return out;
}

/** Todas as linhas do diário, prontas para o ecrã, da mais recente para a mais antiga (as sem data no fim). */
export function entradasDoDiario(d: Negocio, hoje = new Date()): EntradaVista[] {
  const brutas = d.obra?.diario ?? [];
  const abertas = pedidosEmAberto(d), incs = pedidosDeIncidencias(d);
  const out: EntradaVista[] = [];
  diarioDaObra(d).forEach((e, n) => {
    const orig = e.ordem >= 0 ? brutas[e.ordem] : undefined;
    const deInfra = /^Infraspeak\b/.test(e.quem) || /^Infraspeak:/.test(e.t);
    const quem = e.quem.replace(/^Infraspeak\s*·\s*/, "").replace(/^Mensagens\s*·\s*/, "") || (deInfra ? "Infraspeak" : "");
    const limpo = limparTexto(e.t);
    let t = limpo.t || e.t;
    if (/Mensagens/.test(e.quem)) t = limparMensagem(t);
    const pedido = limpo.pedido ?? orig?.pedido?.id ?? null;
    let contexto: string | null = null;
    const mc = RX_CONTEXTO.exec(t);
    if (mc) { contexto = mc[1].charAt(0).toUpperCase() + mc[1].slice(1); t = t.slice(mc[0].length); }
    if (!contexto && pedido && incs.has(pedido)) contexto = incs.get(pedido)!;
    const data = dataDaObservacao(e.q, hoje);
    const hora = /(\d{1,2}):(\d{2})/.exec(e.q);
    const tecnico = ["horas", "validacao", "correcao", "foto"].includes(e.k) && !deInfra;
    const olyvia = /\bOlyvia\b/.test(e.quem);
    const origem: Origem = deInfra ? "Infraspeak" : tecnico ? "Técnico" : olyvia ? "Olyvia" : "Equipa";

    let tipo: TipoEntrada, titulo = "", texto = "";
    let anexos: EntradaVista["anexos"] = null;
    const ma = RX_ANEXOS.exec(t), me = RX_ESTADO.exec(t);
    if (ma) {
      const nA = Number(ma[1]);
      anexos = { n: nA, nomes: nomesDosAnexos(ma[2]) };
      tipo = "anexos"; titulo = `${nA} ${nA === 1 ? "documento ou fotografia" : "documentos e fotografias"}`;
    } else if (/^Incid[êe]ncia .*criada no Infraspeak/i.test(t) || (contexto && /^Pedido criado/i.test(t))) {
      tipo = "incidencia"; titulo = `${contexto ?? "Incidência"} aberta`;
    } else if (me) {
      const est = me[1].toLowerCase();
      tipo = est === "fechado" ? "fecho" : "plano";
      titulo = `${contexto && contexto !== "Pedido" ? `${contexto}: ` : ""}${contexto ? NOME_ESTADO[est].replace(/^Pedido /, "") : NOME_ESTADO[est]}`;
      const resto = me[2].replace(/^[:\s.]+/, "").trim();
      if (resto) texto = resto;
    } else if (/^Descri[çc][ãa]o:\s*/i.test(t)) {
      tipo = "plano"; titulo = "Descrição do pedido mudou"; texto = t.replace(/^Descri[çc][ãa]o:\s*/i, "");
    } else if (contexto && (e.k === "ocorrencia" || e.k === "nota" || e.k === "correcao")) {
      tipo = "incidencia";
    } else if (e.k === "ocorrencia" && !deInfra && !tecnico) {
      tipo = "incidencia";
    } else if (RX_FECHO.test(t) && (e.k === "marco" || e.k === "validacao")) {
      tipo = "fecho";
    } else if (tecnico) {
      tipo = e.fotos.length && e.k === "foto" ? "anexos" : "tecnico";
    } else if (olyvia) {
      tipo = "olyvia";
    } else if (e.k === "nota") {
      tipo = "nota";
    } else {
      tipo = e.k === "ocorrencia" ? "incidencia" : "plano";
    }
    if (!titulo) {
      const f = formatarTexto(t);
      if (f.length <= CURTO && !f.includes("\n")) titulo = f;
      else {
        // a incidência fica com o nome do tipo (o essencial vai nas etiquetas); o resto com a primeira frase (ou linha)
        titulo = tipo === "incidencia" ? (contexto ?? "Incidência") : primeiraFrase(f.split("\n")[0], 160);
        // o título já é a primeira frase: o texto fica com o resto (sem repetir)
        texto = f.startsWith(titulo) && !titulo.endsWith("…") ? f.slice(titulo.length).trim() : f;
      }
    } else if (texto) texto = formatarTexto(texto);
    titulo = formatarTexto(titulo);
    titulo = titulo.charAt(0).toUpperCase() + titulo.slice(1);

    const corpo = `${t}`;
    const essencial: Essencial | null = tipo === "incidencia"
      ? { porResolver: !!pedido && abertas.has(pedido), valorPendente: valorPendente(corpo), retem: retemPagamento(corpo) }
      : null;
    out.push({
      id: `${e.ordem}:${n}`, data, hora: hora ? `${dois(Number(hora[1]))}:${hora[2]}` : null, dia: data ? chaveDia(data) : "",
      tipo, titulo, texto, origem, quem, pedido, contexto, fotos: e.fotos, anexos, essencial,
    });
  });
  return out.sort((a, b) => {
    const x = a.data?.getTime(), y = b.data?.getTime();
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x;
  });
}

/** As incidências do Infraspeak por resolver, com o essencial tirado das linhas do diário do mesmo pedido. */
export function incidenciasEmAberto(d: Negocio, L: readonly EntradaVista[]): IncidenciaAberta[] {
  const abertas = pedidosEmAberto(d), tipos = pedidosDeIncidencias(d);
  return [...abertas].map((pedido) => {
    const doPedido = L.filter((e) => e.pedido === pedido);
    const textos = doPedido.map((e) => e.texto || e.titulo);
    const longo = [...doPedido].filter((e) => e.tipo === "incidencia" && e.texto).sort((a, b) => b.texto.length - a.texto.length)[0];
    const tudo = textos.join("\n");
    const datas = doPedido.map((e) => e.data).filter((x): x is Date => !!x).sort((a, b) => +a - +b);
    return {
      pedido, tipo: tipos.get(pedido) ?? doPedido.find((e) => e.contexto)?.contexto ?? "Incidência",
      problema: longo ? primeiraFrase(longo.texto, 160) : (doPedido.find((e) => e.tipo === "incidencia" && !/aberta$/.test(e.titulo))?.titulo ?? "Sem descrição no Infraspeak."),
      valorPendente: valorPendente(tudo), retem: retemPagamento(tudo),
      criada: datas[0] ?? null, ultima: datas[datas.length - 1] ?? null, registos: doPedido.length,
    };
  }).sort((a, b) => (b.ultima?.getTime() ?? 0) - (a.ultima?.getTime() ?? 0));
}

const semAcentos = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** As linhas que passam no filtro e na pesquisa. */
export function filtrarEntradas(L: readonly EntradaVista[], f: FiltroDiario, q: string): EntradaVista[] {
  const termos = semAcentos(q).split(/\s+/).filter(Boolean);
  return L.filter((e) => {
    const ok = f === "tudo" ? true
      : f === "incidencias" ? e.tipo === "incidencia" || !!e.contexto
      : f === "fotografias" ? e.fotos.length > 0 || !!e.anexos
      : f === "notas" ? e.tipo === "nota" || e.tipo === "tecnico"
      : f === "plano" ? e.tipo === "plano" || e.tipo === "fecho" || e.tipo === "olyvia"
      : e.origem === "Infraspeak";
    if (!ok) return false;
    if (!termos.length) return true;
    const alvo = semAcentos(`${e.titulo} ${e.texto} ${e.quem} ${e.pedido ?? ""} ${e.contexto ?? ""} ${e.anexos?.nomes.join(" ") ?? ""}`);
    return termos.every((x) => alvo.includes(x));
  });
}

/** Quantas linhas há em cada filtro (para os chips). */
export function contarFiltros(L: readonly EntradaVista[]): Record<FiltroDiario, number> {
  return Object.fromEntries(FILTROS_DIARIO.map((x) => [x.id, filtrarEntradas(L, x.id, "").length])) as Record<FiltroDiario, number>;
}

/** As linhas agrupadas por dia, o mais recente primeiro (as sem data no fim). */
export function porDia(L: readonly EntradaVista[]): { dia: string; L: EntradaVista[] }[] {
  const m = new Map<string, EntradaVista[]>();
  for (const e of L) { const a = m.get(e.dia); if (a) a.push(e); else m.set(e.dia, [e]); }
  return [...m.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : b.localeCompare(a))).map(([dia, X]) => ({ dia, L: X }));
}
