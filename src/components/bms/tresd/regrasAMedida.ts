// As peças à medida (22/12/2026): o que o catálogo não tem, ou tem com outro tamanho e outra cor. Uma peça à medida é um modelo do
// catálogo esticado e pintado, ou um objeto feito de formas simples (um balcão em L, uma vitrine, um candeeiro). Vai gravada com o
// edifício (Construcao.modelos) e, depois de lida, vive ao lado do catálogo: o resto da app trata-a como outro modelo qualquer.
// O id sai do conteúdo: a mesma peça tem sempre o mesmo id, e duas diferentes nunca se confundem. Puro, com testes.
import { guardarModelo, modeloPorId, type FormaPeca, type MatPeca, type ModeloC, type PecaModelo } from "./catalogo";
import { corPrincipal, eHex, type Hex } from "./regrasVariantes";

/** Para que serve: decide como se pousa, se alguém se senta e se ocupa o chão. */
export type UsoAMedida = "assento" | "mesa" | "encostado" | "solto" | "parede" | "teto" | "em_cima" | "chao";
export const USOS: readonly UsoAMedida[] = ["assento", "mesa", "encostado", "solto", "parede", "teto", "em_cima", "chao"];
export interface AMedida {
  nome: string; uso: UsoAMedida;
  /** Esticar um modelo do catálogo: a medida final e a cor principal. `y`: a altura da base (em cima de um balcão, na parede). */
  base?: string; larg?: number; prof?: number; alt?: number; y?: number; cor?: Hex;
  /** Ou fazê-lo de formas simples; as medidas são as delas. */
  pecas?: PecaModelo[];
}

export const MAX_MODELOS = 1500, MAX_PECAS = 48;
const LADO_MAX = 14, ALTO_MAX = 2.79, MENOR = 0.01;
const FORMAS: readonly FormaPeca[] = ["caixa", "cil", "esf", "cone", "arr"], MATS: readonly MatPeca[] = ["mate", "metal", "vidro", "luz"];
const PREFIXO = "mm_";
export const eAMedida = (id: string): boolean => id.startsWith(PREFIXO);

const mm = (v: number) => Math.round(v * 1000) / 1000 || 0;
const num = (v: unknown, a: number, b: number): number | null => (typeof v === "number" && Number.isFinite(v) ? mm(Math.min(b, Math.max(a, v))) : null);
const GRAUS = Math.PI / 180;

/** Metade do que uma peça ocupa em cada eixo, já rodada (na ordem do desenho: x, depois z, depois y). */
export function meiaCaixa(p: PecaModelo): [number, number, number] {
  let [x, y, z] = [p.l / 2, p.a / 2, p.p / 2];
  const roda = (g: number | undefined, a: number, b: number): [number, number] => { const c = Math.abs(Math.cos((g ?? 0) * GRAUS)), s = Math.abs(Math.sin((g ?? 0) * GRAUS)); return [a * c + b * s, a * s + b * c]; };
  [y, z] = roda(p.rx, y, z); [x, y] = roda(p.rz, x, y); [x, z] = roda(p.ry, x, z);
  return [x, y, z];
}

function lerPeca(v: unknown): PecaModelo | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>, f = FORMAS.find((k) => k === o.f), mat = MATS.find((k) => k === o.mat);
  const x = num(o.x, -LADO_MAX, LADO_MAX), z = num(o.z, -LADO_MAX, LADO_MAX), y = num(o.y, 0, ALTO_MAX), l = num(o.l, MENOR, LADO_MAX), a = num(o.a, 0.005, ALTO_MAX), p = num(o.p, MENOR, LADO_MAX);
  if (!f || x == null || z == null || y == null || l == null || a == null || p == null) return null;
  const g = (k: "rx" | "ry" | "rz") => { const n = num(o[k], -360, 360); return n ? { [k]: n } : {}; };
  return { f, x, z, y, l, a, p, cor: eHex(o.cor) ? o.cor : "#BDB7AB", ...g("ry"), ...g("rx"), ...g("rz"), ...(mat && mat !== "mate" ? { mat } : {}) };
}

/** Uma peça à medida lida de fora (da base ou do Claude), com tudo dentro dos limites. null: não dá para desenhar. */
export function lerAMedida(v: unknown): AMedida | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const nome = (typeof o.nome === "string" ? o.nome.replace(/\s+/g, " ").trim().slice(0, 60) : "") || "Objeto", uso = USOS.find((u) => u === o.uso) ?? "solto";
  if (Array.isArray(o.pecas)) {
    const ps = o.pecas.slice(0, MAX_PECAS).map(lerPeca).filter((p): p is PecaModelo => !!p);
    if (!ps.length) return null;
    // o centro da peça é o centro do que ela ocupa: quem a descreveu pode tê-lo posto ao lado
    const cs = ps.map((p) => ({ p, m: meiaCaixa(p) })), lim = (e: "x" | "z", i: 0 | 2) => [Math.min(...cs.map((c) => c.p[e] - c.m[i])), Math.max(...cs.map((c) => c.p[e] + c.m[i]))] as const;
    const [x0, x1] = lim("x", 0), [z0, z1] = lim("z", 2);
    if (x1 - x0 > LADO_MAX || z1 - z0 > LADO_MAX) return null;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    // já centrada, a menos do que se arredonda: não se mexe, para a mesma peça ter o mesmo id sempre que se lê
    if (Math.abs(cx) < 0.0015 && Math.abs(cz) < 0.0015) return { nome, uso, pecas: ps };
    return { nome, uso, pecas: ps.map((p) => ({ ...p, x: mm(p.x - cx), z: mm(p.z - cz) })) };
  }
  const b = typeof o.base === "string" && !eAMedida(o.base) ? modeloPorId(o.base) : undefined;
  if (!b) return null;
  const larg = num(o.larg, 0.05, LADO_MAX), prof = num(o.prof, 0.02, LADO_MAX), alt = num(o.alt, 0.01, ALTO_MAX), y = num(o.y, 0, ALTO_MAX - 0.05);
  return { nome, uso, base: b.id, ...(larg ? { larg } : {}), ...(prof ? { prof } : {}), ...(alt ? { alt } : {}), ...(y != null && o.y != null ? { y } : {}), ...(eHex(o.cor) ? { cor: o.cor } : {}) };
}

/** Um número curto e sempre igual para o mesmo texto (cyrb53). */
function resumo(t: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const PECA = (p: PecaModelo) => [p.f, p.x, p.z, p.y, p.l, p.a, p.p, p.cor.toLowerCase(), p.ry ?? 0, p.rx ?? 0, p.rz ?? 0, p.mat ?? ""].join(",");
export const idAMedida = (a: AMedida): string => PREFIXO + resumo([a.nome, a.uso, a.base ?? "", a.larg ?? "", a.prof ?? "", a.alt ?? "", a.y ?? "", a.cor?.toLowerCase() ?? "", ...(a.pecas ?? []).map(PECA)].join("|"));

const TAGS: Record<UsoAMedida, string[]> = { assento: ["cadeira"], mesa: ["mesa"], encostado: [], solto: [], parede: [], teto: [], em_cima: [], chao: [] };
/** Não ocupa o chão: passa-se por baixo, está em cima de outra coisa ou anda-se por cima. */
const semLugar = (uso: UsoAMedida, y: number) => uso === "teto" || uso === "em_cima" || uso === "chao" || y >= 0.6;
const comTags = (uso: UsoAMedida, y: number): Pick<ModeloC, "encosto" | "tapete"> => ({ ...((uso === "encostado" || uso === "parede") ? { encosto: "parede" as const } : {}), ...(semLugar(uso, y) ? { tapete: true } : {}) });

/** O modelo que a desenha. */
export function modeloAMedida(a: AMedida): ModeloC | null {
  const id = idAMedida(a);
  if (a.pecas) {
    const ms = a.pecas.map(meiaCaixa), meio = a.pecas.map((p) => p.y + p.a / 2);
    const base = Math.max(0, Math.min(...ms.map((m, i) => meio[i]! - m[1]))), topo = Math.max(...ms.map((m, i) => meio[i]! + m[1]));
    const lado = (e: "x" | "z", i: 0 | 2) => mm(2 * Math.max(...a.pecas!.map((p, k) => Math.abs(p[e]) + ms[k]![i])));
    return { id, nome: a.nome, categoria: "decoracao", larg: lado("x", 0), prof: lado("z", 2), alt: mm(topo), pecas: a.pecas, tags: [...TAGS[a.uso]], oculto: true, ...comTags(a.uso, base), ...(base > 0.02 ? { elev: mm(base) } : {}) };
  }
  const b = a.base ? modeloPorId(a.base) : undefined;
  if (!b) return null;
  const e0 = b.elev ?? 0, y = a.y ?? e0, larg = a.larg ?? b.larg, prof = a.prof ?? b.prof, alt = Math.min(a.alt ?? b.alt - e0, 2.8 - y);
  const kx = larg / b.larg, kz = prof / b.prof, ky = alt / Math.max(0.01, b.alt - e0), principal = a.cor ? corPrincipal(b) : null;
  const pecas = b.pecas.map((p): PecaModelo => {
    const deLado = Math.abs(Math.sin((p.ry ?? 0) * GRAUS)) > 0.7;
    return { ...p, x: mm(p.x * kx), z: mm(p.z * kz), y: mm(y + Math.max(0, p.y - e0) * ky), l: p.l * (deLado ? kz : kx), p: p.p * (deLado ? kx : kz), a: p.a * ky, cor: a.cor && (b.glb || (principal && p.cor.toLowerCase() === principal && (!p.mat || p.mat === "mate"))) ? a.cor : p.cor };
  });
  // o que se pôs em cima de outra coisa já não se encosta sozinho nem ocupa o chão
  const { encosto: _e, tapete: _t, elev: _l, forma: _f, oculto: _o, ...resto } = b, pousado = a.y == null ? { ...(b.encosto ? { encosto: b.encosto } : {}), ...(b.tapete ? { tapete: true } : {}) } : comTags(a.uso, y);
  return { ...resto, id, base: b.id, nome: a.nome, larg, prof, alt: mm(y + alt), pecas, tags: [...(b.tags ?? []), b.id, b.id.split("_")[0]!, ...TAGS[a.uso]], oculto: true, ...pousado, ...(y > 0.02 ? { elev: y } : {}), ...(b.glb ? { esticaGlb: [kx, ky, kz] as const, ...(a.cor ? { corGlb: a.cor } : {}) } : {}) };
}

/** Põe a peça à mão do resto da app e devolve o id dela. null: não dá para desenhar. */
export function usarAMedida(v: unknown): { id: string; a: AMedida } | null {
  const a = lerAMedida(v);
  if (!a) return null;
  const id = idAMedida(a);
  if (!modeloPorId(id)) { const m = modeloAMedida(a); if (!m) return null; guardarModelo(m); }
  return { id, a };
}

/** As peças à medida gravadas num edifício. Devolve-as com o id certo e, para cada id lido, qual é o certo. */
export function lerModelos(v: unknown): { modelos: Record<string, AMedida>; certo: ReadonlyMap<string, string> } {
  const modelos: Record<string, AMedida> = {}, certo = new Map<string, string>();
  if (!v || typeof v !== "object" || Array.isArray(v)) return { modelos, certo };
  for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, MAX_MODELOS)) {
    if (!/^mm_[a-z0-9]{1,16}$/.test(k)) continue;
    const u = usarAMedida(x);
    if (u) { modelos[u.id] = u.a; certo.set(k, u.id); }
  }
  return { modelos, certo };
}

/** A peça à medida que nasce de um objeto que já lá está, com outro tamanho. */
export function comMedidas(modelo: string, deAgora: AMedida | undefined, m: { larg: number; prof: number; alt: number }): AMedida | null {
  const antes = modeloPorId(modelo);
  if (!antes) return null;
  const e = antes.elev ?? 0, k = { x: m.larg / antes.larg, y: m.alt / Math.max(0.01, antes.alt - e), z: m.prof / antes.prof };
  if (deAgora?.pecas) return lerAMedida({ ...deAgora, pecas: deAgora.pecas.map((p) => { const deLado = Math.abs(Math.sin((p.ry ?? 0) * GRAUS)) > 0.7; return { ...p, x: p.x * k.x, z: p.z * k.z, y: e + (p.y - e) * k.y, l: p.l * (deLado ? k.z : k.x), p: p.p * (deLado ? k.x : k.z), a: p.a * k.y }; }) });
  if (deAgora) return lerAMedida({ ...deAgora, ...m });
  return lerAMedida({ nome: antes.nome, uso: antes.encosto ? "encostado" : "solto", base: modelo, ...m });
}
