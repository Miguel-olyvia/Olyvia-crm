// BMLar Beta (21/12/2026): o ambiente de cada sala, como nos jogos de vida: de 0 a 100 e em estrelas (0 a 5), calculado da própria
// construção. A sala percebe o que é (pelo nome ou pelo que lá está: um escritório, uma copa, uma casa de banho…) e diz o que lhe
// falta para subir («Ponha uma planta», «Falta uma janela»). É isto que dá vontade de voltar e melhorar. Puro: não importa three nem React.
import { funcaoDoModelo, type IdFuncao } from "./catalogoMenus";
import { TINTA_POR_OMISSAO, modeloPorId, type Construcao, type ObjetoC, type PisoC, type SalaC } from "./regrasConstrucao";
import type { Forma } from "./regrasPlanta";

export type TipoSala = "escritorio" | "reunioes" | "rececao" | "copa" | "wc" | "quarto" | "loja" | "arrumos" | "consultorio" | "ginasio" | "geral";

export const NOME_TIPO: Record<TipoSala, string> = {
  escritorio: "escritório", reunioes: "sala de reuniões", rececao: "receção", copa: "copa", wc: "casa de banho", quarto: "quarto",
  loja: "loja", arrumos: "arrumos", consultorio: "consultório", ginasio: "ginásio", geral: "sala",
};

/** Com o artigo, para «Parece um escritório». */
export const COM_ARTIGO: Record<TipoSala, string> = {
  escritorio: "um escritório", reunioes: "uma sala de reuniões", rececao: "uma receção", copa: "uma copa", wc: "uma casa de banho", quarto: "um quarto",
  loja: "uma loja", arrumos: "uns arrumos", consultorio: "um consultório", ginasio: "um ginásio", geral: "uma sala",
};

/** Uma coisa que falta à sala, com os pontos que dá e por onde se resolve (a ferramenta ou a função do catálogo). */
export interface Falta {
  id: "essencial" | "porta" | "janela" | "luz" | "vida" | "cor" | "espaco" | "equipamento";
  texto: string;
  pontos: number;
  /** Abrir o catálogo nesta função (ex.: plantas). */
  funcao?: IdFuncao;
  /** Ou escolher esta ferramenta (porta, janela, pintar). */
  ferramenta?: "porta" | "janela" | "pintar";
  /** Ou juntar (equipa) ou pedir (cliente) um equipamento real desta forma: é a ponte entre o jogo e o serviço. */
  forma?: Forma;
}

/** As salas onde se conta com climatização (um equipamento real, registado no edifício). */
export const SALAS_COM_CLIMA: readonly TipoSala[] = ["escritorio", "reunioes", "rececao", "consultorio", "loja", "ginasio", "quarto"];
/** Quanto vale a climatização numa sala que conta com ela (o resto da conta encolhe na mesma proporção, para o máximo ficar 100). */
export const PONTOS_CLIMA = 10;

/** Um equipamento do edifício, para saber em que sala está: pela ligação ao espaço da sala ou pela posição no piso. */
export interface EquipamentoNoPiso { id: string; forma: Forma; espacoId: string | null; x?: number | null; z?: number | null }
/** As formas dos equipamentos de cada sala do piso (por id da sala). */
export function equipamentosPorSala(p: PisoC, equipamentos: readonly EquipamentoNoPiso[]): Map<string, Forma[]> {
  const m = new Map<string, Forma[]>(p.salas.map((s) => [s.id, []]));
  for (const e of equipamentos) {
    const s = p.salas.find((x) => (x.ativoId && e.espacoId === x.ativoId))
      ?? (e.x != null && e.z != null ? p.salas.find((x) => e.x! >= x.x && e.x! <= x.x + x.larg && e.z! >= x.z && e.z! <= x.z + x.prof) : undefined);
    if (s) m.get(s.id)!.push(e.forma);
  }
  return m;
}

export interface AmbienteSala {
  salaId: string;
  tipo: TipoSala;
  /** Se o tipo veio do que lá está (e não do nome): diz-se «parece um escritório». */
  adivinhado: boolean;
  pontos: number;
  estrelas: number;
  /** O que falta, do que dá mais pontos para o que dá menos. */
  faltas: Falta[];
  /** O humor de quem lá está (para os balões das pessoas). */
  humor: "feliz" | "normal" | "triste";
}

const semAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** O tipo pelo nome da sala (null se o nome não diz nada, como «Sala 3»). */
export function tipoPeloNome(nome: string): TipoSala | null {
  const n = semAcentos(nome);
  const regras: [RegExp, TipoSala][] = [
    [/reuni|board|formacao/, "reunioes"],
    [/rece[cp]|entrada|atendimento|lobby|hall/, "rececao"],
    [/copa|cozinha|cafe|bar\b|refeit|cantina|kitchen/, "copa"],
    [/\bwc\b|banho|sanit|balne|vestiario|lavabo/, "wc"],
    [/quarto|suite|dormit/, "quarto"],
    [/loja|montra|showroom|venda/, "loja"],
    [/armaz|arrum|arquivo|tecnic|deposito|garagem|bastidor/, "arrumos"],
    [/consult|gabinete medico|enfermaria|clinica/, "consultorio"],
    [/ginasio|treino|fitness|estudio de/, "ginasio"],
    [/escritorio|open ?space|gabinete|posto|direcao|administra|contabil|office/, "escritorio"],
  ];
  return regras.find(([r]) => r.test(n))?.[1] ?? null;
}

/** Se uma porta ou janela fica numa das paredes da sala. */
export function naParede(s: SalaC, x: number, z: number): boolean {
  const T = 0.2;
  const dentroX = x >= s.x - T && x <= s.x + s.larg + T, dentroZ = z >= s.z - T && z <= s.z + s.prof + T;
  return (dentroX && (Math.abs(z - s.z) < T || Math.abs(z - (s.z + s.prof)) < T)) || (dentroZ && (Math.abs(x - s.x) < T || Math.abs(x - (s.x + s.larg)) < T));
}

export const objetosDaSala = (p: PisoC, s: SalaC): ObjetoC[] => p.objetos.filter((o) => o.x > s.x && o.x < s.x + s.larg && o.z > s.z && o.z < s.z + s.prof);

/** Quantos objetos de cada função há na sala. */
function contarFuncoes(objs: readonly ObjetoC[]): Map<IdFuncao, number> {
  const m = new Map<IdFuncao, number>();
  for (const o of objs) {
    const mod = modeloPorId(o.modelo);
    if (!mod) continue;
    const f = funcaoDoModelo(mod);
    m.set(f, (m.get(f) ?? 0) + 1);
  }
  return m;
}

/** O tipo pelo que lá está (quando o nome não diz). */
function tipoPeloConteudo(f: Map<IdFuncao, number>): TipoSala | null {
  const n = (x: IdFuncao) => f.get(x) ?? 0;
  if (n("canalizacao") && !n("eletrodomesticos")) return "wc";
  if (n("camas")) return n("mesas") ? "consultorio" : "quarto";
  if (n("eletrodomesticos")) return "copa";
  if (n("desporto")) return "ginasio";
  if (n("montras") && n("arrumacao")) return "loja";
  if (n("mesas") && n("assentos") >= 4 && n("mesas") <= 2) return "reunioes";
  if (n("mesas") && n("assentos")) return "escritorio";
  if ((n("arrumacao") || n("carga") || n("tecnico")) && !n("assentos")) return "arrumos";
  return null;
}

/** O essencial de cada tipo: as funções que têm de lá estar (quantas, e como se diz o que falta). */
type Precisa = readonly [IdFuncao, number, string];
const ESSENCIAL: Record<TipoSala, readonly Precisa[]> = {
  escritorio: [["mesas", 1, "uma secretária"], ["assentos", 1, "uma cadeira"]],
  reunioes: [["mesas", 1, "uma mesa"], ["assentos", 3, "3 cadeiras"]],
  rececao: [["mesas", 1, "um balcão"], ["assentos", 1, "lugares para esperar"]],
  copa: [["eletrodomesticos", 1, "um eletrodoméstico"], ["mesas", 1, "uma mesa ou bancada"]],
  wc: [["canalizacao", 2, "sanita e lavatório"]],
  quarto: [["camas", 1, "uma cama"], ["arrumacao", 1, "um sítio para arrumar"]],
  loja: [["arrumacao", 1, "expositores"], ["mesas", 1, "um balcão"]],
  arrumos: [["arrumacao", 1, "estantes ou armários"]],
  consultorio: [["camas", 1, "uma marquesa"], ["mesas", 1, "uma secretária"]],
  ginasio: [["desporto", 2, "2 aparelhos"]],
  geral: [["assentos", 1, "onde sentar"], ["mesas", 1, "uma mesa"]],
};
const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Onde não se espera janela (uma casa de banho interior ou uns arrumos vivem bem com luz). */
const SEM_JANELA: readonly TipoSala[] = ["wc", "arrumos"];

export function estrelasDe(pontos: number): number {
  return pontos >= 90 ? 5 : pontos >= 70 ? 4 : pontos >= 50 ? 3 : pontos >= 30 ? 2 : pontos >= 10 ? 1 : 0;
}

/** O ambiente de uma sala. */
/**
 * O ambiente de uma sala. `equipamentos`: as formas dos equipamentos reais da sala; sem eles (undefined) a conta é só a da construção
 * (como no jogo puro); com eles, uma sala que conta com climatização e não a tem fica com essa falta.
 */
export function ambienteDaSala(p: PisoC, s: SalaC, equipamentos?: readonly Forma[]): AmbienteSala {
  const objs = objetosDaSala(p, s);
  const f = contarFuncoes(objs);
  const n = (x: IdFuncao) => f.get(x) ?? 0;
  const pelo = tipoPeloNome(s.nome);
  const doConteudo = pelo ? null : tipoPeloConteudo(f);
  const tipo: TipoSala = pelo ?? doConteudo ?? "geral";
  const faltas: Falta[] = [];
  let pontos = 0;

  // o essencial (35): metade se só parte está
  const ess = ESSENCIAL[tipo];
  const cumpre = ess.map(([fn, q]) => Math.min(n(fn), q) / q);
  const fracao = cumpre.reduce((t, x) => t + x, 0) / cumpre.length;
  pontos += Math.round(35 * fracao);
  if (fracao < 1) {
    const emFalta = ess.filter(([fn, q]) => n(fn) < q);
    faltas.push({ id: "essencial", texto: maiuscula(emFalta.map((x) => x[2]).join(" e ")), pontos: 35 - Math.round(35 * fracao), funcao: emFalta[0]?.[0] });
  }
  // a porta (15)
  const temPorta = p.aberturas.some((a) => a.tipo === "porta" && naParede(s, a.x, a.z));
  if (temPorta) pontos += 15; else faltas.push({ id: "porta", texto: "Uma porta", pontos: 15, ferramenta: "porta" });
  // a luz natural (15); onde não se espera janela, um candeeiro chega
  const temJanela = p.aberturas.some((a) => a.tipo === "janela" && naParede(s, a.x, a.z));
  if (temJanela || (SEM_JANELA.includes(tipo) && n("iluminacao"))) pontos += 15;
  else faltas.push(SEM_JANELA.includes(tipo)
    ? { id: "janela", texto: "Luz: uma janela ou um candeeiro", pontos: 15, funcao: "iluminacao" }
    : { id: "janela", texto: "Uma janela (luz natural)", pontos: 15, ferramenta: "janela" });
  // a luz da noite (10)
  if (n("iluminacao")) pontos += 10;
  else if (!SEM_JANELA.includes(tipo)) faltas.push({ id: "luz", texto: "Um candeeiro", pontos: 10, funcao: "iluminacao" });
  else pontos += temJanela ? 10 : 0;
  // vida: plantas, quadros, tapetes (10)
  if (n("plantas") || n("decoracao") || n("montras")) pontos += 10;
  else faltas.push({ id: "vida", texto: "Uma planta ou um quadro", pontos: 10, funcao: "plantas" });
  // a cor (10)
  const pintada = (s.tinta != null && s.tinta !== TINTA_POR_OMISSAO) || (s.dentro ?? []).some((x) => x != null);
  if (pintada) pontos += 10; else faltas.push({ id: "cor", texto: "Pintar as paredes", pontos: 10, ferramenta: "pintar" });
  // o espaço (5): nem vazia nem a abarrotar
  const area = s.larg * s.prof;
  const ocupado = objs.reduce((t, o) => { const m = modeloPorId(o.modelo); return t + (m && !m.tapete ? m.larg * m.prof : 0); }, 0);
  if (objs.length && ocupado <= area * 0.55) pontos += 5;
  else if (objs.length) faltas.push({ id: "espaco", texto: "Espaço para andar: há móveis a mais", pontos: 5 });

  // o equipamento real (10): só quando se sabe o que há e a sala conta com ele
  if (equipamentos && SALAS_COM_CLIMA.includes(tipo)) {
    pontos = Math.round(pontos * (100 - PONTOS_CLIMA) / 100);
    if (equipamentos.includes("avac")) pontos += PONTOS_CLIMA;
    else faltas.push({ id: "equipamento", texto: "Climatização (equipamento)", pontos: PONTOS_CLIMA, forma: "avac" });
  }
  pontos = Math.max(0, Math.min(100, pontos));
  const estrelas = estrelasDe(pontos);
  // do que dá mais para o que dá menos; no empate, o equipamento real primeiro (é a ponte para o serviço)
  faltas.sort((a, b) => b.pontos - a.pontos || (a.forma ? 0 : 1) - (b.forma ? 0 : 1));
  return { salaId: s.id, tipo, adivinhado: !pelo && !!doConteudo, pontos, estrelas, faltas, humor: estrelas >= 4 ? "feliz" : estrelas <= 1 ? "triste" : "normal" };
}

/** O ambiente de todas as salas de um piso (por id). */
export function ambientesDoPiso(p: PisoC, equipamentos?: ReadonlyMap<string, readonly Forma[]>): Map<string, AmbienteSala> {
  return new Map(p.salas.filter((s) => !s.aberta).map((s) => [s.id, ambienteDaSala(p, s, equipamentos ? equipamentos.get(s.id) ?? [] : undefined)]));
}

/** O ambiente do edifício: a média das salas, pesada pela área (0 se não há salas). */
export function ambienteDoEdificio(c: Construcao, equipamentosDoPiso?: (p: PisoC) => ReadonlyMap<string, readonly Forma[]>): { pontos: number; estrelas: number; salas: number; cinco: number } {
  let soma = 0, area = 0, salas = 0, cinco = 0;
  for (const p of c.pisos) {
    const eq = equipamentosDoPiso?.(p);
    for (const s of p.salas) {
    if (s.aberta) continue; // o ambiente é o das salas: cá fora não se pedem luzes nem quadros
    const a = ambienteDaSala(p, s, eq ? eq.get(s.id) ?? [] : undefined);
    const peso = Math.max(1, s.larg * s.prof);
    soma += a.pontos * peso;
    area += peso;
    salas += 1;
    if (a.estrelas === 5) cinco += 1;
    }
  }
  const pontos = area ? Math.round(soma / area) : 0;
  return { pontos, estrelas: estrelasDe(pontos), salas, cinco };
}

/** As salas que subiram de estrelas de uma versão para a outra (para a festa): [id, estrelas antes, estrelas agora]. */
export function salasQueSubiram(antes: ReadonlyMap<string, number>, agora: ReadonlyMap<string, number>): [string, number, number][] {
  const r: [string, number, number][] = [];
  agora.forEach((e, id) => { const a = antes.get(id); if (a != null && e > a) r.push([id, a, e]); });
  return r;
}
