// 10/12/2026 (Rúben: «Ligo o render à Olyvia, com um botão no Estúdio e uma fila no Supabase?» «Sim, avança»).
// A foto realista do antes e do depois: o computador com a placa gráfica (o Blender, olyvia-render) desenha a mesma divisão que o
// Visualizador3D, com luz e materiais a sério. Este ficheiro só tem dados: passa o Espaco e os modelos dos produtos (o que o
// Visualizador3D recebe) para uma cena em JSON já resolvida, para o trabalhador não ter de saber nada da app:
//   * as paredes com os troços sólidos à volta das aberturas (trocosDeParede) e a normal para dentro (normalInterior);
//   * cada peça com o centro, a base, a rotação e as medidas, e o modelo: as partes do genérico já colocadas pela tabela da app
//     (categoriasGlb.ts, a mesma conta do montarGenerico), ou um GLB que se escala às medidas (próprio ou do HTML), ou uma caixa;
//   * a cor de cada material das partes (a do produto no corpo, a de cada zona quando o produto as tem) e a foto, quando há;
//   * a câmara, num canto da divisão a olhar para o meio (a mesma para o antes e o depois, para se compararem).
// As coordenadas são as da planta: x para a direita, y para baixo (para dentro do ecrã), z para cima, em metros. As partes dos genéricos
// vêm no espaço do GLB (y para cima, frente para +z), como a tabela as dá: o trabalhador converte.
import { categoriaDoTipo, categoriaPorId, opcoesComOmissao, urlDoGenerico, USAR_GLB_GENERICOS, type CategoriaGlb, type FormaGlb, type MaterialGlb, type V3, type ZonaGlb } from "../planta3d/categoriasGlb";
import { temGeometriaPropria, type ProdutoModelo3D } from "../planta3d/catalogo3d";
import { urlDoModeloHtml } from "../planta3d/modelosHtml/glb";
import { contornoDe, normalInterior, trocosDeParede, type Espaco, type PecaProduto, type Ponto, type Troco } from "../planta3d/modelo";
import { revestimentoDaSuperficie, type Revestimento } from "../planta3d/revestimentos";

export const VERSAO_CENA_RENDER = 2;
/** 11/12: a versão do desenho do computador das fotos. Entra na impressão digital: quando o Blender passa a desenhar melhor (11/12, as
 *  casas de banho a sério: lavatório com cuba e torneira, espelho LED, chuveiro, travertino), sobe-se este número e cada divisão volta
 *  a ser desenhada da próxima vez que se abre o 3D realista, em vez de ficar para sempre com a foto antiga. O trabalhador não o lê. */
export const VERSAO_DESENHO = 2;

/** 11/12: `foto` é a foto do produto no Catálogo (só https): o trabalhador faz as peças com ela (sem ela, ou se não descarregar, a cor). */
export interface SuperficieRender { tipo: Revestimento["tipo"]; cor: string; junta?: string; modulo: number; moduloAlto?: number; nome: string; foto?: string }
export interface ParedeRender { id: string; a: [number, number]; b: [number, number]; espessura: number; normal: [number, number]; trocos: Troco[] }
export interface AberturaRender { parede: string; tipo: "porta" | "janela"; posicao: number; largura: number; altura: number; peitoril: number; cor: string }
export interface ParteRender { nome: string; forma: FormaGlb; mat: MaterialGlb; pos: V3; esc: V3; rot: V3; emRuntime: boolean; cor?: string; textura?: TexturaRender }
export interface TexturaRender { url: string; ladoCm: number; tingir: boolean }
export type ModeloRender =
  | { k: "generico"; categoria: string; glb: string; partes: ParteRender[] }
  | { k: "glb"; glb: string }
  | { k: "caixa" };
export interface PecaRender {
  id: string; nome: string; tipo: string; x: number; y: number; z: number; rotacao: number; espelhada: boolean;
  w: number; d: number; h: number; cor: string; metal: number; rugosidade: number; textura?: TexturaRender; modelo: ModeloRender;
}
export interface CenaRender {
  peDireito: number; contorno: [number, number][]; paredes: ParedeRender[]; aberturas: AberturaRender[];
  pavimento: SuperficieRender; parede: SuperficieRender; pecas: PecaRender[];
}
export interface CameraRender { posicao: [number, number, number]; alvo: [number, number, number]; lente: number }
/** 10/12: o ponto do 360 (a altura dos olhos) e para onde fica a olhar ao abrir (o meio das peças). */
export interface PanoramaRender { posicao: [number, number, number]; alvo: [number, number, number] }
export interface PedidoRender { versao: number; desenho: number; titulo: string; antes: CenaRender; depois: CenaRender; camera: CameraRender; panorama: PanoramaRender }

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const r3v = (v: readonly number[]): V3 => [r3(v[0]), r3(v[1]), r3(v[2])];
const par = (p: Ponto): [number, number] => [r3(p.x), r3(p.y)];
const COR_PORTA = "#a98467", COR_JANELA = "#f1f1ee";

function superficie(r: Revestimento): SuperficieRender {
  return { tipo: r.tipo, cor: r.cor, ...(r.junta ? { junta: r.junta } : {}), modulo: r.modulo, ...(r.moduloAlto ? { moduloAlto: r.moduloAlto } : {}), nome: r.nome,
    ...(r.foto && /^https:\/\//.test(r.foto) ? { foto: r.foto } : {}) };
}

/** A categoria genérica que a peça usa, pela mesma regra do Visualizador3D (categoriaDaPeca). */
function categoriaDaPeca(m: ProdutoModelo3D): CategoriaGlb | undefined {
  const pr = m.mockup3d.params;
  return USAR_GLB_GENERICOS && !temGeometriaPropria(pr) && pr?.k !== "cozinha" ? categoriaPorId(m.mockup3d.generico?.id) ?? categoriaDoTipo(m.mockup3d.tipo) : undefined;
}

function texturaDe(t: { url: string; ladoCm: number; tingir?: boolean } | undefined): TexturaRender | undefined {
  return t && /^https:\/\//.test(t.url) ? { url: t.url, ladoCm: t.ladoCm, tingir: !!t.tingir } : undefined;
}

/** O modelo de uma peça: as partes do genérico colocadas, um GLB (próprio ou do HTML) a escalar, ou uma caixa. */
function modeloDaPeca(m: ProdutoModelo3D, p: PecaProduto, cor: string): ModeloRender {
  const mk = m.mockup3d;
  if (mk.url) return { k: "glb", glb: mk.url };
  const pr = mk.params;
  if (pr && "html" in pr && pr.html && (pr.k === "torneira" || pr.k === "lava_loica" || pr.k === "placa")) return { k: "glb", glb: urlDoModeloHtml(pr.k, pr.html.modelo) };
  const c = categoriaDaPeca(m);
  if (!c) return { k: "caixa" };
  const gen = p.opc?.gen;
  const o = opcoesComOmissao(c, mk.tipo, { ...mk.generico?.o, ...gen });
  const params = { w: p.largura, d: p.profundidade, h: mk.altura, o };
  const zonas = mk.zonas?.porZona ? mk.zonas.zonas : undefined;
  const ligadas = new Set<ZonaGlb>(mk.zonas?.ligadas ?? []);
  const partes: ParteRender[] = [];
  for (const parte of c.partes) {
    if (parte.ver && !parte.ver(params)) continue;
    const k = parte.colocar(params);
    // a cor: o corpo leva a do produto; com zonas, cada parte da zona leva a da zona (as de metal só nas zonas ligadas)
    const z = parte.zona ? zonas?.[parte.zona] : undefined;
    const pinta = parte.mat === "corpo" || (!!parte.zona && ligadas.has(parte.zona));
    const corParte = pinta ? z?.cor ?? (parte.mat === "corpo" ? cor : undefined) : undefined;
    const tx = pinta ? texturaDe(z?.textura) : undefined;
    partes.push({ nome: parte.nome, forma: parte.forma, mat: parte.mat, pos: r3v(k.pos), esc: r3v(k.esc), rot: r3v(k.rot ?? [0, 0, 0]), emRuntime: !!parte.emRuntime,
      ...(corParte ? { cor: corParte } : {}), ...(tx ? { textura: tx } : {}) });
  }
  return { k: "generico", categoria: c.id, glb: urlDoGenerico(c.id), partes };
}

function pecaRender(p: PecaProduto, m: ProdutoModelo3D | undefined): PecaRender {
  const alt = m?.mockup3d.altura ?? 0.5;
  const genCor = p.opc?.gen?.cor;
  const cor = typeof genCor === "string" ? genCor : m?.mockup3d.cor ?? "#cccccc";
  const mat = m?.mockup3d.material;
  const tx = texturaDe(m?.mockup3d.textura);
  return {
    id: p.id, nome: p.nome ?? m?.nome ?? "Peça", tipo: m?.mockup3d.tipo ?? "caixa", x: r3(p.x), y: r3(p.y), z: r3(p.altura), rotacao: r3(p.rotacao), espelhada: !!p.espelhada,
    w: r3(p.largura), d: r3(p.profundidade), h: r3(alt), cor, metal: mat?.metalness ?? 0, rugosidade: mat?.roughness ?? 0.4, ...(tx ? { textura: tx } : {}),
    modelo: m ? modeloDaPeca(m, p, cor) : { k: "caixa" },
  };
}

/** A cena de uma divisão (o antes ou o depois), pronta para o trabalhador. */
export function cenaDoEspaco(e: Espaco, modelos: Readonly<Record<string, ProdutoModelo3D>>): CenaRender {
  return {
    peDireito: r3(e.peDireito),
    contorno: contornoDe(e.paredes).map(par),
    paredes: e.paredes.map((w, i) => ({ id: w.id, a: par(w.a), b: par(w.b), espessura: r3(w.espessura || 0.1), normal: par(normalInterior(e.paredes, i)), trocos: trocosDeParede(w, e.aberturas, e.peDireito) })),
    aberturas: e.aberturas.filter((a) => e.paredes.some((w) => w.id === a.parede)).map((a) => ({
      parede: a.parede, tipo: a.tipo === "janela" ? "janela" : "porta", posicao: r3(a.posicao), largura: r3(a.largura), altura: r3(a.altura), peitoril: r3(a.peitoril),
      cor: a.cor ?? (a.tipo === "janela" ? COR_JANELA : COR_PORTA),
    })),
    pavimento: superficie(revestimentoDaSuperficie(e.revestimentos, "pavimento")),
    parede: superficie(revestimentoDaSuperficie(e.revestimentos, "parede")),
    pecas: e.pecas.map((p) => pecaRender(p, modelos[p.produtoId])),
  };
}

/** A distância (m) de um ponto à pegada de uma peça (0 se estiver dentro). */
function distanciaAPeca(q: Ponto, p: PecaRender): number {
  const a = (-p.rotacao * Math.PI) / 180, dx = q.x - p.x, dy = q.y - p.y;
  const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
  const ex = Math.max(0, Math.abs(lx) - p.w / 2), ey = Math.max(0, Math.abs(ly) - p.d / 2);
  return Math.hypot(ex, ey);
}

/** O centro (média dos vértices) de um contorno. */
function centro(pts: readonly Ponto[]): Ponto {
  const n = pts.length || 1;
  return { x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n };
}

/**
 * A câmara: num canto da divisão, recuada 0,3 m para dentro pela bissetriz, a 1,55 m do chão, a olhar para o meio a 1 m.
 * O canto escolhido é o mais longe do meio (vê-se mais) sem peças à frente da lente; a lente abre mais nas divisões pequenas.
 */
export function cameraDaCena(c: CenaRender, outras: readonly PecaRender[] = []): CameraRender {
  const pts = c.contorno.map(([x, y]) => ({ x, y }));
  const m = centro(pts);
  const pecas = [...c.pecas, ...outras];
  let melhor: { pos: Ponto; nota: number } | null = null;
  for (let i = 0; i < c.paredes.length; i++) {
    const ant = c.paredes[(i - 1 + c.paredes.length) % c.paredes.length], esta = c.paredes[i];
    const bx = ant.normal[0] + esta.normal[0], by = ant.normal[1] + esta.normal[1], bl = Math.hypot(bx, by);
    if (bl < 0.3) continue; // canto quase raso: não é um canto
    const v = { x: esta.a[0], y: esta.a[1] };
    const pos = { x: v.x + (bx / bl) * 0.42, y: v.y + (by / bl) * 0.42 };
    const longe = Math.hypot(pos.x - m.x, pos.y - m.y);
    const perto = pecas.reduce((s, p) => Math.min(s, distanciaAPeca(pos, p)), Infinity);
    const nota = longe - (perto < 0.25 ? 3 : perto < 0.5 ? 0.8 : 0);
    if (!melhor || nota > melhor.nota + 1e-6) melhor = { pos, nota };
  }
  const pos = melhor?.pos ?? { x: m.x, y: m.y + 0.5 };
  const area = Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;
  return { posicao: [r3(pos.x), r3(pos.y), 1.55], alvo: [r3(m.x), r3(m.y), 1.0], lente: area < 8 ? 16 : area < 16 ? 18 : 22 };
}

/** Um ponto dentro do contorno (par-ímpar). */
function dentro(q: Ponto, pts: readonly Ponto[]): boolean {
  let d = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) d = !d;
  }
  return d;
}
/** A distância de um ponto a um segmento. */
function aoSegmento(q: Ponto, a: Ponto, b: Ponto): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l));
  return Math.hypot(q.x - (a.x + t * dx), q.y - (a.y + t * dy));
}

/**
 * O ponto do 360: numa grelha de 10 cm dentro da divisão, o que fica mais longe das peças (do antes e do depois) e das paredes, até 0,9 m
 * (mais do que isso não conta), e depois o mais perto do meio. Olha para o meio das peças do depois (ou para o meio da divisão, sem peças).
 */
export function pontoPanorama(c: CenaRender, outras: readonly PecaRender[] = []): PanoramaRender {
  const pts = c.contorno.map(([x, y]) => ({ x, y }));
  const m = centro(pts), pecas = [...c.pecas, ...outras];
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  let melhor: { q: Ponto; nota: number } | null = null;
  for (let x = Math.min(...xs) + 0.05; x < Math.max(...xs); x += 0.1) {
    for (let y = Math.min(...ys) + 0.05; y < Math.max(...ys); y += 0.1) {
      const q = { x, y };
      if (!dentro(q, pts)) continue;
      const paredes = pts.reduce((s, a, i) => Math.min(s, aoSegmento(q, a, pts[(i + 1) % pts.length])), Infinity);
      const livre = Math.min(paredes, pecas.reduce((s, p) => Math.min(s, distanciaAPeca(q, p)), Infinity));
      const nota = Math.min(livre, 0.9) - 0.15 * Math.hypot(x - m.x, y - m.y);
      if (!melhor || nota > melhor.nota + 1e-9) melhor = { q, nota };
    }
  }
  const q = melhor?.q ?? m;
  const alvoPts = c.pecas.length ? c.pecas.map((p) => ({ x: p.x, y: p.y })) : [m];
  const a = centro(alvoPts);
  // o alvo nunca em cima do ponto (a câmara precisa de uma direção)
  const alvo = Math.hypot(a.x - q.x, a.y - q.y) < 0.2 ? { x: q.x, y: q.y - 1 } : a;
  return { posicao: [r3(q.x), r3(q.y), 1.55], alvo: [r3(alvo.x), r3(alvo.y), 1.2] };
}

/** O pedido inteiro: o antes, o depois e a câmara (a do depois, que é a que interessa ver bem). */
export function pedidoRender(titulo: string, antes: { espaco: Espaco; modelos: Readonly<Record<string, ProdutoModelo3D>> }, depois: { espaco: Espaco; modelos: Readonly<Record<string, ProdutoModelo3D>> }): PedidoRender {
  const a = cenaDoEspaco(antes.espaco, antes.modelos), d = cenaDoEspaco(depois.espaco, depois.modelos);
  return { versao: VERSAO_CENA_RENDER, desenho: VERSAO_DESENHO, titulo, antes: a, depois: d, camera: cameraDaCena(d, a.pecas), panorama: pontoPanorama(d, a.pecas) };
}

/** O texto do pedido com as chaves por ordem (o mesmo projeto dá sempre o mesmo texto e, por isso, a mesma impressão digital). */
export function textoCanonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(textoCanonico).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${textoCanonico(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** A impressão digital (SHA-256 em hexadecimal) do pedido: um projeto que não mudou volta a usar a foto que já tem. */
export async function impressaoDoPedido(p: PedidoRender): Promise<string> {
  const bytes = new TextEncoder().encode(textoCanonico(p));
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
