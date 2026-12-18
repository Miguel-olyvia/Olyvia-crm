// BMG-Services (18/12): as regras puras do ecrã «Por validar» (o servidor volta a verificar tudo; aqui só se filtra, agrupa, ordena e
// explica): a chave de cada registo, o tempo à espera (âmbar a partir de 48 h), os filtros (empresa, edifício, técnico, tipo), o
// agrupamento por técnico ou por edifício, o lote a validar e a mudança otimista das leituras (tirar os registos já tratados).
import {
  normalizarValidacao, type AlvoValidacao, type ContagensValidacao, type EstadoValidacao, type ItemPorValidar, type LeituraPorValidar,
  type TipoValidavel,
} from "@/hooks/bmg/tiposValidacao";

/** A partir de quantas horas à espera o cartão fica âmbar. */
export const ESPERA_LONGA_H = 48;

/** Única por registo (o mesmo id pode existir em tabelas diferentes). */
export const chaveItem = (i: Pick<ItemPorValidar, "tipo" | "registo_id" | "ref_id">): string => `${i.tipo}:${i.registo_id || i.ref_id}`;

/** O id que vai para bmg_validar_tarefa / bmg_pedir_correcao: o registo (na ocorrência sem registo, a própria ocorrência). */
export const idParaValidar = (i: Pick<ItemPorValidar, "registo_id" | "ref_id">): string => i.registo_id || i.ref_id;

export const alvoDe = (i: Pick<ItemPorValidar, "tipo" | "registo_id" | "ref_id">): AlvoValidacao => ({ tipo: i.tipo, id: idParaValidar(i) });

/** O lote a validar (sem repetidos). */
export function loteDe(itens: readonly Pick<ItemPorValidar, "tipo" | "registo_id" | "ref_id">[]): AlvoValidacao[] {
  const vistos = new Set<string>();
  const out: AlvoValidacao[] = [];
  for (const i of itens) {
    const k = chaveItem(i);
    if (vistos.has(k)) continue;
    vistos.add(k);
    out.push(alvoDe(i));
  }
  return out;
}

/** Horas à espera: as do servidor (horas_espera) ou, sem elas, desde feita_em. null sem nenhuma das duas. */
export function horasEspera(i: Pick<ItemPorValidar, "horas_espera" | "feita_em">, agora: number = Date.now()): number | null {
  const h = i.horas_espera;
  if (typeof h === "number" && Number.isFinite(h)) return Math.max(0, h);
  if (!i.feita_em) return null;
  const t = new Date(i.feita_em).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (agora - t) / 3_600_000);
}

export const esperaLonga = (h: number | null): boolean => h !== null && h > ESPERA_LONGA_H;

/** «há 20 min», «há 5 h», «há 3 dias»; «—» sem valor. */
export function textoEspera(h: number | null): string {
  if (h === null) return "—";
  if (h < 1) return `há ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `há ${Math.round(h)} h`;
  const d = Math.floor(h / 24);
  return `há ${d} ${d === 1 ? "dia" : "dias"}`;
}

/** O estado normalizado do item (o servidor pode mandar «corrigir»). */
export const validacaoDe = (i: Pick<ItemPorValidar, "validacao">): EstadoValidacao | null => normalizarValidacao(i.validacao);

/* ------------------------------------------------------------------ filtros ------------------------------------------------------------------ */

export interface FiltrosValidacao {
  /** "" = todas. */
  empresa: string;
  edificio: string;
  tecnico: string;
  tipo: TipoValidavel | "";
}

export const FILTROS_VAZIOS: FiltrosValidacao = { empresa: "", edificio: "", tecnico: "", tipo: "" };

const idEmpresa = (i: ItemPorValidar) => i.organization_id ?? i.empresa_nome ?? "";
const idEdificio = (i: ItemPorValidar) => i.edificio_id ?? i.edificio_nome ?? "";
const idTecnico = (i: ItemPorValidar) => i.pessoa_id ?? i.pessoa_nome ?? "";

export function filtrarItens(itens: readonly ItemPorValidar[], f: FiltrosValidacao): ItemPorValidar[] {
  return itens.filter((i) =>
    (!f.empresa || idEmpresa(i) === f.empresa)
    && (!f.edificio || idEdificio(i) === f.edificio)
    && (!f.tecnico || idTecnico(i) === f.tecnico)
    && (!f.tipo || i.tipo === f.tipo));
}

export const temFiltros = (f: FiltrosValidacao): boolean => !!(f.empresa || f.edificio || f.tecnico || f.tipo);

export interface OpcaoFiltro { valor: string; rotulo: string; n: number }

function contar(itens: readonly ItemPorValidar[], id: (i: ItemPorValidar) => string, nome: (i: ItemPorValidar) => string | null): OpcaoFiltro[] {
  const m = new Map<string, OpcaoFiltro>();
  for (const i of itens) {
    const v = id(i);
    if (!v) continue;
    const x = m.get(v);
    if (x) x.n += 1;
    else m.set(v, { valor: v, rotulo: nome(i) || "—", n: 1 });
  }
  return [...m.values()].sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt"));
}

/** As opções de cada filtro (só o que existe na lista), com quantos registos tem cada uma. */
export function opcoesFiltros(itens: readonly ItemPorValidar[]) {
  return {
    empresas: contar(itens, idEmpresa, (i) => i.empresa_nome),
    edificios: contar(itens, idEdificio, (i) => i.edificio_nome),
    tecnicos: contar(itens, idTecnico, (i) => i.pessoa_nome),
    tipos: contar(itens, (i) => i.tipo, (i) => i.tipo),
  };
}

/* ------------------------------------------------------------------ agrupar ------------------------------------------------------------------ */

export type ModoGrupo = "tecnico" | "edificio";

export interface GrupoValidacao {
  chave: string;
  nome: string;
  /** Técnico: a empresa; edifício: a empresa dona do primeiro registo (só informação). */
  empresa: string | null;
  itens: ItemPorValidar[];
  /** A maior espera do grupo (horas). */
  esperaMax: number | null;
  /** Quantos estão à espera há mais de 48 h. */
  longos: number;
}

/** Os mais antigos primeiro (mais tempo à espera); empate pela hora a que foi feita e pelo título. */
export function compararItens(a: ItemPorValidar, b: ItemPorValidar, agora: number = Date.now()): number {
  const ha = horasEspera(a, agora) ?? -1, hb = horasEspera(b, agora) ?? -1;
  return hb - ha || (a.feita_em ?? "").localeCompare(b.feita_em ?? "") || a.titulo.localeCompare(b.titulo, "pt");
}

/** Os cartões em grupos (por técnico ou por edifício). Os grupos com a espera mais longa primeiro; dentro, os mais antigos primeiro. */
export function agruparItens(itens: readonly ItemPorValidar[], modo: ModoGrupo, agora: number = Date.now()): GrupoValidacao[] {
  const m = new Map<string, GrupoValidacao>();
  for (const i of itens) {
    const chave = modo === "tecnico" ? idTecnico(i) || "sem-tecnico" : idEdificio(i) || "sem-edificio";
    let g = m.get(chave);
    if (!g) {
      g = {
        chave,
        nome: (modo === "tecnico" ? i.pessoa_nome : i.edificio_nome) || (modo === "tecnico" ? "Sem técnico" : "Sem edifício"),
        empresa: i.empresa_nome,
        itens: [], esperaMax: null, longos: 0,
      };
      m.set(chave, g);
    }
    g.itens.push(i);
    const h = horasEspera(i, agora);
    if (h !== null && (g.esperaMax === null || h > g.esperaMax)) g.esperaMax = h;
    if (esperaLonga(h)) g.longos += 1;
  }
  const grupos = [...m.values()];
  for (const g of grupos) g.itens.sort((a, b) => compararItens(a, b, agora));
  return grupos.sort((a, b) => (b.esperaMax ?? -1) - (a.esperaMax ?? -1) || a.nome.localeCompare(b.nome, "pt"));
}

/** A lista plana pela ordem em que os cartões aparecem (para a navegação com as setas). */
export const ordemVisivel = (grupos: readonly GrupoValidacao[]): ItemPorValidar[] => grupos.flatMap((g) => g.itens);

/** O índice seguinte/anterior (fica nos limites). -1 sem itens. */
export function proximoIndice(atual: number, delta: number, n: number): number {
  if (n <= 0) return -1;
  if (atual < 0) return delta >= 0 ? 0 : n - 1;
  return Math.min(n - 1, Math.max(0, atual + delta));
}

/* ------------------------------------------------------------------ escrita otimista ------------------------------------------------------------------ */

export type Desfecho = "validada" | "correcao";

/**
 * Tira da leitura os registos `chaves` (já validados ou devolvidos) e acerta as contagens: saem de «por validar» (ou de «a corrigir», se
 * a leitura é a desse separador) e entram em «validadas hoje» ou «a corrigir». Pura (para os testes e para o cache do react-query).
 */
export function tirarDaLeitura(l: LeituraPorValidar | undefined, chaves: ReadonlySet<string>, desfecho: Desfecho): LeituraPorValidar | undefined {
  if (!l || !Array.isArray(l.itens)) return l;
  const ficam = l.itens.filter((i) => !chaves.has(chaveItem(i)));
  const saiu = l.itens.filter((i) => chaves.has(chaveItem(i)));
  if (!saiu.length) return l;
  const c: ContagensValidacao = { por_validar: 0, correcao: 0, validadas_hoje: 0, ...(l.contagens ?? {}) };
  const deCorrecao = saiu.filter((i) => validacaoDe(i) === "correcao").length;
  const dePorValidar = saiu.length - deCorrecao;
  const contagens: ContagensValidacao = {
    por_validar: Math.max(0, c.por_validar - dePorValidar),
    correcao: Math.max(0, c.correcao - deCorrecao) + (desfecho === "correcao" ? saiu.length : 0),
    validadas_hoje: c.validadas_hoje + (desfecho === "validada" ? saiu.length : 0),
  };
  return { ...l, itens: ficam, contagens };
}

/** «3 registos», «1 registo». */
export const nRegistos = (n: number): string => `${n} ${n === 1 ? "registo" : "registos"}`;
