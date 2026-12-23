// O que se vê duas vezes desenha-se uma (23/12/2026, Rúben: «duplicação de paredes e coisas fora do sítio, passei várias vezes pelo mesmo
// sítio»). Cada sala é lida à parte: uma divisória envidraçada vinha descrita de um lado e do outro, por cima da parede da planta, e uma
// coisa junto a uma porta aberta vinha nas duas salas. Aqui a divisória passa a ser a própria parede, uma só vez, e das coisas
// repetidas fica uma. Serve ao gerar e para arrumar um 3D que já está feito. Regras puras, com testes.
import { medidasDoVao, modeloPorId, pegadaDoObjeto, type AberturaC, type Construcao, type ObjetoC, type PisoC, type Ret, type Rot } from "../tresd/regrasConstrucao";
import { eDivisoria, temDuasFaces } from "../tresd/regrasDivisorias";
import type { AMedida } from "../tresd/regrasAMedida";
import { assentar, type PostoNoPiso } from "./regrasAssentar";
import type { EdificioLido, PisoLido, SalaLida } from "./regrasGerado";

const arred = (v: number) => Math.round(v * 100) / 100;
const deitado = (rot: Rot) => rot === 0 || rot === 180;
/** Quanto dois intervalos têm em comum. */
const comum = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

// ---------------------------------------------------------------------------------------------------------------- os nomes
const SEM_PESO = new Set(["de", "do", "da", "dos", "das", "com", "em", "no", "na", "nos", "nas", "e", "a", "o", "as", "os", "um", "uma", "para", "por", "ao", "sem"]);
const palavras = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w && !SEM_PESO.has(w));
/** «Secretária branca» e «Secretária branca regulável» são o mesmo; «Cartaz «Never quit»» e «Cartaz «Believe»» não. */
export function nomesParecidos(a: string, b: string): boolean {
  const p = [...new Set(palavras(a))], q = new Set(palavras(b));
  if (!p.length || !q.size || p[0] !== [...q][0]) return false;
  return p.filter((w) => q.has(w)).length / Math.min(p.length, q.size) >= 0.75;
}
const perto = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.12, 0.3 * Math.max(a, b));

// ---------------------------------------------------------------------------------------------------------------- as coisas
export interface Vista { id: string; sala: string; modelo: string; nome: string; x: number; z: number; rot: Rot; /** Um equipamento: entre ele e um objeto igual, fica ele. */ aparelho?: boolean }
type Caixa = Ret & { y0: number; y1: number };
function caixa(v: Vista, minimo: number): Caixa | null {
  const m = modeloPorId(v.modelo);
  if (!m) return null;
  const f = pegadaDoObjeto(v), l = Math.max(minimo, f.larg) / 2, p = Math.max(minimo, f.prof) / 2;
  return { x0: v.x - l, x1: v.x + l, z0: v.z - p, z1: v.z + p, y0: m.elev ?? 0, y1: Math.max(m.alt, (m.elev ?? 0) + 0.05) };
}
/** A mesma coisa pelo modelo, ou pelo nome e pelo tamanho. O sítio vê-se à parte. */
export const iguais = (a: Pick<Vista, "modelo" | "nome">, b: Pick<Vista, "modelo" | "nome">): boolean => {
  if (a.modelo === b.modelo) return true;
  const m = modeloPorId(a.modelo), n = modeloPorId(b.modelo);
  return !!m && !!n && nomesParecidos(a.nome, b.nome) && perto(m.larg, n.larg) && perto(m.prof, n.prof) && perto(m.alt - (m.elev ?? 0), n.alt - (n.elev ?? 0));
};
/** A parte da mais pequena que está dentro da outra (0 a 1), só se estiverem à mesma altura. */
function emCimaDe(a: Caixa, b: Caixa): number {
  if (comum(a.y0, a.y1, b.y0, b.y1) < 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0)) return 0;
  const area = (r: Ret) => (r.x1 - r.x0) * (r.z1 - r.z0);
  return (comum(a.x0, a.x1, b.x0, b.x1) * comum(a.z0, a.z1, b.z0, b.z1)) / Math.max(1e-6, Math.min(area(a), area(b)));
}
/** Até onde uma coisa ao pé de uma porta pode ser a mesma, vista das duas salas. */
const PELA_PORTA = 0.7;
/**
 * As coisas que são outra vista da mesma: iguais e no mesmo sítio, ou iguais dos dois lados de uma porta. Fica a que estava mais para
 * dentro da sala dela (a outra viu-se de fora e foi parar à borda).
 */
export function repetidas(l: readonly Vista[], salas: ReadonlyMap<string, Ret>, portas: readonly { x: number; z: number }[]): Set<string> {
  const fora = new Set<string>();
  const dentro = (v: Vista) => { const s = salas.get(v.sala); return s ? Math.min(v.x - s.x0, s.x1 - v.x, v.z - s.z0, s.z1 - v.z) : -1; };
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const a = l[i]!, b = l[j]!;
    if (fora.has(a.id)) break;
    if (fora.has(b.id) || Math.abs(a.x - b.x) > 3 || Math.abs(a.z - b.z) > 3 || !iguais(a, b)) continue;
    const outra = a.sala !== b.sala, ca = caixa(a, outra ? 0.3 : 0.06), cb = caixa(b, outra ? 0.3 : 0.06);
    if (!ca || !cb) continue;
    const mesmo = emCimaDe(ca, cb) >= 0.5, x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    if (!mesmo && !(outra && Math.hypot(a.x - b.x, a.z - b.z) < PELA_PORTA && portas.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2) && comum(ca.y0, ca.y1, cb.y0, cb.y1) > 0)) continue;
    fora.add(!!a.aparelho !== !!b.aparelho ? (a.aparelho ? b.id : a.id) : dentro(b) > dentro(a) + 0.05 ? a.id : b.id);
  }
  return fora;
}

const ROT: Record<string, Rot> = { esquerda: 90, cima: 180, direita: 270 };
const retDe = (s: Pick<SalaLida, "x" | "z" | "larg" | "prof">): Ret => ({ x0: s.x, z0: s.z, x1: s.x + s.larg, z1: s.z + s.prof });
/** Um piso lido, sem o que se viu duas vezes. As divisórias ficam para arrumarDivisorias. */
export function semRepetidas(p: PisoLido): { piso: PisoLido; quantas: number } {
  const temSitio = (o: { x?: number; z?: number }): o is { x: number; z: number } => Number.isFinite(o.x) && Number.isFinite(o.z);
  const l: Vista[] = [
    ...p.equipamentos.flatMap((e, i): Vista[] => (e.modelo && temSitio(e) ? [{ id: `e${i}`, sala: e.sala, modelo: e.modelo, nome: e.nome, x: e.x, z: e.z, rot: ROT[e.virado ?? ""] ?? 0, aparelho: true }] : [])),
    // o que não se viu de perto (uma planta desenhada) está onde o desenho o põe
    ...(p.moveis ?? []).flatMap((m, i): Vista[] => { const n = m.exato && modeloPorId(m.modelo)?.nome; return n && temSitio(m) && !eDivisoria(m.modelo) ? [{ id: `m${i}`, sala: m.sala, modelo: m.modelo, nome: n, x: m.x, z: m.z, rot: ROT[m.virado] ?? 0 }] : []; }),
  ];
  const fora = repetidas(l, new Map(p.salas.map((s) => [s.chave, retDe(s)])), p.portas.flatMap((o) => (temSitio(o) ? [{ x: o.x, z: o.z }] : [])));
  return fora.size ? { quantas: fora.size, piso: { ...p, equipamentos: p.equipamentos.filter((_, i) => !fora.has(`e${i}`)), moveis: p.moveis?.filter((_, i) => !fora.has(`m${i}`)) } } : { piso: p, quantas: 0 };
}

// ---------------------------------------------------------------------------------------------------------------- as salas
/**
 * A mesma sala medida duas vezes (passou-se lá outra vez): mais de metade da mais pequena por cima da outra, com o mesmo tipo ou o
 * mesmo nome. Fica a que mais imagens mostram, com as imagens das duas, e as portas e janelas passam para ela.
 */
export function juntarSalasRepetidas(lido: EdificioLido): EdificioLido {
  const avisos: string[] = [];
  const pisos = lido.pisos.map((p) => {
    const novo = new Map<string, string>(); let salas = [...p.salas];
    for (const a of [...salas].sort((x, y) => (y.imagens?.length ?? 0) - (x.imagens?.length ?? 0))) for (const b of [...salas]) {
      if (a === b || a.chave === b.chave || !salas.includes(b) || novo.has(a.chave)) continue;
      const r = retDe(a), s = retDe(b), menor = Math.min(a.larg * a.prof, b.larg * b.prof);
      if (!(menor > 0) || comum(r.x0, r.x1, s.x0, s.x1) * comum(r.z0, r.z1, s.z0, s.z1) < 0.55 * menor) continue;
      if (a.tipo !== b.tipo && !nomesParecidos(a.nome, b.nome)) continue;
      const eu = salas.find((x) => x.chave === a.chave)!;
      novo.set(b.chave, a.chave); for (const [k, v] of novo) if (v === b.chave) novo.set(k, a.chave);
      salas = salas.filter((x) => x !== b).map((x) => (x === eu ? { ...eu, imagens: [...new Set([...(eu.imagens ?? []), ...(b.imagens ?? [])])].sort((m, n) => m - n) } : x));
      avisos.push(`«${b.nome || "Sala"}» era a mesma sala que «${a.nome || "Sala"}», vista outra vez: ficou uma.`);
    }
    if (!novo.size) return p;
    const de = (c: string) => novo.get(c) ?? c;
    return { ...p, salas, portas: p.portas.map((o) => ({ ...o, de: de(o.de), para: de(o.para) })).filter((o) => o.de !== o.para), janelas: p.janelas.map((j) => ({ ...j, sala: de(j.sala) })), equipamentos: p.equipamentos.map((e) => ({ ...e, sala: de(e.sala) })), ...(p.moveis ? { moveis: p.moveis.map((m) => ({ ...m, sala: de(m.sala) })) } : {}) };
  });
  return avisos.length ? { ...lido, pisos, avisos: [...(lido.avisos ?? []), ...avisos] } : lido;
}

// ---------------------------------------------------------------------------------------------------------------- as divisórias
type Posta = Pick<ObjetoC, "modelo" | "x" | "z" | "rot">;
interface Linha { eixo: "x" | "z"; c: number; de: number; ate: number }
/** As paredes das salas, cada linha seguida uma vez só. */
function linhas(salas: readonly Pick<PisoC["salas"][number], "x" | "z" | "larg" | "prof">[]): Linha[] {
  const l: Linha[] = salas.flatMap((s): Linha[] => [
    { eixo: "x", c: s.z, de: s.x, ate: s.x + s.larg }, { eixo: "x", c: s.z + s.prof, de: s.x, ate: s.x + s.larg },
    { eixo: "z", c: s.x, de: s.z, ate: s.z + s.prof }, { eixo: "z", c: s.x + s.larg, de: s.z, ate: s.z + s.prof },
  ]).sort((a, b) => a.de - b.de), junta: Linha[] = [];
  for (const k of l) { const j = junta.find((o) => o.eixo === k.eixo && Math.abs(o.c - k.c) < 0.01 && k.de <= o.ate + 0.01); if (j) j.ate = Math.max(j.ate, k.ate); else junta.push({ ...k }); }
  return junta;
}
/** Até onde uma divisória lida é a parede que lá está, medida a olho. */
const DA_PAREDE = 0.6;
/** Quanto pode deslizar para não ficar à frente de uma porta. */
const DESLIZA = 0.6;
/**
 * As divisórias em cima das paredes delas, uma por sítio. `fora`: as que eram a mesma vista do outro lado. `soltas`: as que não são
 * parede de nenhuma sala. `jaFeito`: num 3D já guardado, uma que ficou no meio de uma sala e é igual a outra é a que se empurrou para lá.
 */
export function arrumarDivisorias(salas: Parameters<typeof linhas>[0], aberturas: readonly AberturaC[], l: readonly Posta[], jaFeito = false): { postas: Posta[]; fora: number; soltas: Posta[] } {
  const paredes = linhas(salas), soltas: Posta[] = [], certas: { o: Posta; w: Linha; de: number; ate: number }[] = [];
  let fora = 0;
  const nota = (o: Posta) => { const m = modeloPorId(o.modelo)!; return (temDuasFaces(o.modelo) ? 1000 : 0) + (m.pecas?.length ?? 0) + m.larg; };
  for (const o of [...l].sort((a, b) => nota(b) - nota(a))) {
    const larg = modeloPorId(o.modelo)!.larg, eixo = deitado(o.rot) ? "x" : "z", c = eixo === "x" ? o.z : o.x, ao = eixo === "x" ? o.x : o.z;
    const w = paredes.filter((k) => k.eixo === eixo && Math.abs(k.c - c) <= DA_PAREDE && comum(k.de, k.ate, ao - larg / 2, ao + larg / 2) >= larg / 2).sort((a, b) => Math.abs(a.c - c) - Math.abs(b.c - c))[0];
    if (!w) { soltas.push(o); continue; }
    const irmas = certas.filter((k) => k.w === w), pisa = (m: number) => irmas.some((k) => comum(k.de, k.ate, m - larg / 2, m + larg / 2) > 0.4 * Math.min(larg, k.ate - k.de));
    const cabe = (m: number) => (w.ate - w.de < larg ? (w.de + w.ate) / 2 : Math.min(w.ate - larg / 2, Math.max(w.de + larg / 2, m)));
    if (pisa(cabe(ao))) { fora++; continue; }
    const portas = aberturas.filter((a) => a.tipo === "porta" && Math.abs((eixo === "x" ? a.z : a.x) - w.c) < 0.2).map((a) => [eixo === "x" ? a.x : a.z, medidasDoVao(a).larg / 2] as const);
    const tapa = (m: number) => portas.reduce((t, [p, meia]) => t + comum(p - meia, p + meia, m - larg / 2, m + larg / 2), 0) + irmas.reduce((t, k) => t + comum(k.de, k.ate, m - larg / 2, m + larg / 2), 0);
    let melhor = cabe(ao), custo = tapa(melhor);
    for (let d = 0.05; d <= DESLIZA + 1e-6 && custo > 0.03; d += 0.05) for (const s of [-1, 1]) { const m = cabe(ao + s * d), k = tapa(m); if (k < custo - 0.01) { melhor = m; custo = k; } }
    const meio = arred(melhor);
    certas.push({ w, de: meio - larg / 2, ate: meio + larg / 2, o: { ...o, ...(eixo === "x" ? { x: meio, z: arred(w.c) } : { x: arred(w.c), z: meio }) } });
  }
  const ficam = soltas.filter((o) => { const m = modeloPorId(o.modelo)!; return !(jaFeito && certas.some((k) => { const n = modeloPorId(k.o.modelo)!; return Math.abs(n.larg - m.larg) <= 0.15 * n.larg && Math.abs(n.alt - m.alt) <= 0.2 * n.alt; })); });
  return { postas: certas.map((k) => k.o), fora: fora + soltas.length - ficam.length, soltas: ficam };
}

// ---------------------------------------------------------------------------------------------------------------- um 3D já feito
export interface Arrumado { construcao: Construcao; /** Divisórias e objetos que estavam a mais. */ repetidos: number; /** Coisas que voltaram ao sítio. */ mexidos: number }
/** Quanto de uma mesa fica por cima do que está à volta. */
function apertos(o: ObjetoC, outros: readonly ObjetoC[]): number {
  const f = pegadaDoObjeto(o);
  return outros.reduce((t, k) => { const g = pegadaDoObjeto(k); return t + comum(o.x - f.larg / 2, o.x + f.larg / 2, k.x - g.larg / 2, k.x + g.larg / 2) * comum(o.z - f.prof / 2, o.z + f.prof / 2, k.z - g.prof / 2, k.z + g.prof / 2); }, 0);
}
/**
 * Arruma um 3D que já está feito, sem o pedir outra vez ao Claude: as divisórias repetidas, os objetos iguais no mesmo sítio e as mesas
 * que tinham rodado para caber (uma igual ao lado está virada de outra maneira, e assim as cadeiras deixam de ficar dentro dela). O que
 * estava em cima de um móvel com um bocado de fora, ou a flutuar, volta a ficar pousado. Só
 * mexe no que se viu nas imagens (as peças à medida); o que alguém pôs do catálogo fica.
 */
export function arrumarFeito(c: Construcao, /** Os ativos com sítio marcado (postosDosAtivos): também têm coisas em cima. */ ativos: readonly PostoNoPiso[] = []): Arrumado {
  let repetidos = 0, mexidos = 0;
  const modelos: Record<string, AMedida> = { ...c.modelos };
  const pisos = c.pisos.map((p): PisoC => {
    const divisorias = p.objetos.filter((o) => eDivisoria(o.modelo)), r = arrumarDivisorias(p.salas, p.aberturas, divisorias, true);
    repetidos += r.fora;
    const postas = [...r.postas, ...r.soltas] as ObjetoC[];
    mexidos += postas.filter((o) => { const a = divisorias.find((d) => d.id === o.id); return !a || Math.hypot(a.x - o.x, a.z - o.z) > 0.005; }).length;
    const salaDe = (o: ObjetoC) => p.salas.find((s) => o.x >= s.x && o.x <= s.x + s.larg && o.z >= s.z && o.z <= s.z + s.prof)?.id ?? "";
    let resto = p.objetos.filter((o) => !eDivisoria(o.modelo));
    const fora = repetidas(resto.filter((o) => c.modelos?.[o.modelo]).map((o) => ({ ...o, sala: salaDe(o), nome: modeloPorId(o.modelo)?.nome ?? "" })), new Map(p.salas.map((s) => [s.id, retDe(s)])), p.aberturas.filter((a) => a.tipo === "porta"));
    repetidos += fora.size; resto = resto.filter((o) => !fora.has(o.id));
    for (const o of resto) {
      const m = modeloPorId(o.modelo);
      if (!c.modelos?.[o.modelo] || !m || c.modelos[o.modelo]!.uso !== "mesa" || Math.abs(m.larg - m.prof) < 0.2) continue;
      const irma = resto.find((k) => k !== o && k.modelo === o.modelo && deitado(k.rot) !== deitado(o.rot) && (Math.abs(k.x - o.x) < 0.06 || Math.abs(k.z - o.z) < 0.06) && Math.hypot(k.x - o.x, k.z - o.z) < m.larg * 1.1);
      if (!irma) continue;
      const outros = resto.filter((k) => k !== o && !modeloPorId(k.modelo)?.tapete), virada = { ...o, rot: irma.rot };
      if (apertos(virada, outros) < apertos(o, outros) - 0.05) { resto = resto.map((k) => (k === o ? virada : k)); mexidos++; }
    }
    const a = assentar({ ...p, objetos: [...postas, ...resto] }, modelos, ativos.filter((k) => k.nivel === p.nivel));
    mexidos += a.mexidos; Object.assign(modelos, a.modelos);
    return fora.size || r.fora || mexidos ? a.p : p;
  });
  return { construcao: { ...c, pisos, ...(c.modelos ? { modelos } : {}) }, repetidos, mexidos };
}
