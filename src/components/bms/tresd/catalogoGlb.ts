// BMLar Beta: junta os modelos em ficheiro (modelosGlb.ts) ao catálogo de peças (catalogo.ts), num catálogo só. Puro: não importa three.
//  - um modelo em ficheiro com `substitui` dá o seu ficheiro ao modelo antigo com esse id: o id fica (está gravado em plantas), as
//    medidas passam a ser as do ficheiro e as peças antigas ficam como reserva (enquanto o ficheiro carrega, ou se falhar), encolhidas
//    para caberem na pegada nova;
//  - um modelo em ficheiro sem `substitui` entra como modelo novo, com o id do ficheiro e uma caixa neutra como reserva;
//    (se o ficheiro for maior do que a pegada antiga, encolhe-se: `escalaGlb`, para as plantas gravadas não mudarem de colisões);
//  - os modelos de parede em ficheiro levam `elev` (a altura da base); a `alt` do modelo conta do chão ao topo;
//  - EXTRA: modelos de peças que passam a usar o mesmo ficheiro de outro (e ficam ocultos se ficarem iguais a ele).
// Só importa TIPOS de catalogo.ts (sem ciclos): catalogo.ts chama juntarModelosGlb no fim.
import type { ModeloC, PecaModelo } from "./catalogo";
import { MODELOS_GLB, type ModeloGlb } from "./modelosGlb";

/** Modelos de peças que também se desenham com um ficheiro, além dos `substitui`. `oculto`: deixa de aparecer no catálogo. */
const EXTRA: readonly { id: string; glb: string; oculto?: boolean }[] = [
  // o bastidor de rede (serviço) e o de servidores (técnico) ficavam iguais com o mesmo ficheiro: fica o técnico à vista
  { id: "bastidor", glb: "ia_bastidor", oculto: true },
];

/**
 * Os modelos antigos mais usados cuja pegada se mantém: o ficheiro encolhe (no máximo 25%) para caber nela. Escolhidos um a um: só
 * onde o resultado continua com medidas reais (uma cadeira de 0,9 m, uma secretária de 0,69 m).
 */
const AJUSTAR_A_PEGADA = new Set([
  "secretaria", "cadeira", "armario", "sofa", "sofa_canto", "poltrona", "caixote", "bengaleiro", "mesa_cabeceira", "banco_alto",
  "gerador", "caldeira", "termoacumulador", "boca_incendio", "camara", "desfibrilhador",
]);

const cm = (v: number) => Math.round(v * 100) / 100;
const COR_RESERVA = "#D9D3C7";

/** A caixa neutra que se vê enquanto o ficheiro carrega (ou se falhar), do tamanho do modelo. */
function reservaDe(g: ModeloGlb): PecaModelo[] {
  const elev = g.elev ?? 0;
  const raso = g.alt < 0.05;
  return [{ f: raso ? "caixa" : "arr", x: 0, z: 0, y: elev, l: g.larg, a: Math.max(0.01, g.alt), p: g.prof, cor: COR_RESERVA }];
}

/**
 * As peças antigas encolhidas (ou esticadas) para a caixa nova: x e z pela razão das pegadas, y pela razão das alturas a contar
 * da base. Assim a reserva fica sempre dentro da pegada e da altura do modelo.
 */
function ajustarPecas(pecas: readonly PecaModelo[], de: { larg: number; prof: number; alt: number }, para: { larg: number; prof: number; alt: number }): PecaModelo[] {
  const sx = para.larg / de.larg, sz = para.prof / de.prof, sy = para.alt / de.alt;
  if (Math.abs(sx - 1) < 1e-6 && Math.abs(sz - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) return [...pecas];
  return pecas.map((p) => {
    // uma peça rodada de 90° troca l e p: escala-se pela razão do eixo em que fica
    const troca = Math.abs(Math.round((p.ry ?? 0) / 90)) % 2 === 1;
    const rodada = (p.ry ?? 0) % 90 !== 0;
    const s = Math.min(sx, sz);
    const kl = rodada ? s : troca ? sz : sx, kp = rodada ? s : troca ? sx : sz;
    return { ...p, x: p.x * sx, z: p.z * sz, y: p.y * sy, l: p.l * kl, a: p.a * sy, p: p.p * kp };
  });
}

const juntarTags = (a: readonly string[] | undefined, b: readonly string[]) => [...new Set([...(a ?? []), ...b])];

/** O modelo antigo com o ficheiro: medidas do ficheiro, peças como reserva, e o que lhe faltar (encosto, tapete, tags). */
function comFicheiro(m: ModeloC, g: ModeloGlb, oculto = false): ModeloC {
  const elev = g.elev;
  // nos da lista, se o ficheiro é maior do que a pegada antiga, encolhe-se para caber nela (as plantas gravadas e as colisões não
  // mudam); nos outros ficam as medidas do ficheiro, que são as reais (encolher um frigorífico ou um espelho estragava-os)
  const k = AJUSTAR_A_PEGADA.has(m.id) ? Math.min(1, m.larg / g.larg, m.prof / g.prof) : 1;
  const para = { larg: cm(g.larg * k), prof: cm(g.prof * k), alt: cm((elev ?? 0) + g.alt * k) };
  const r: ModeloC = {
    ...m,
    ...para,
    glb: g.id,
    pecas: ajustarPecas(m.pecas, m, para),
    tags: juntarTags(m.tags, g.tags),
  };
  if (elev != null) r.elev = elev;
  if (k < 1) r.escalaGlb = Math.round(k * 10000) / 10000;
  if (!m.encosto && g.encosto) r.encosto = g.encosto;
  if (!m.tapete && g.tapete) r.tapete = true;
  if (oculto) r.oculto = true;
  return r;
}

/** Um modelo novo a partir do ficheiro (id do ficheiro, caixa neutra de reserva). */
function novo(g: ModeloGlb): ModeloC {
  const m: ModeloC = {
    id: g.id, nome: g.nome, categoria: g.categoria, larg: g.larg, prof: g.prof, alt: cm((g.elev ?? 0) + g.alt),
    pecas: reservaDe(g), tags: [...g.tags], glb: g.id,
  };
  if (g.elev != null) m.elev = g.elev;
  if (g.encosto) m.encosto = g.encosto;
  if (g.tapete) m.tapete = true;
  if (g.forma) m.forma = g.forma;
  return m;
}

/**
 * O catálogo final: os modelos de peças (com o ficheiro, quando há) e os modelos em ficheiro novos, cada um no fim do bloco da sua
 * categoria. Lança erro se um `substitui` ou um EXTRA apontar para um id que não existe (apanha-se no teste).
 */
export function juntarModelosGlb(pecas: readonly ModeloC[]): ModeloC[] {
  const porId = new Map(pecas.map((m) => [m.id, m]));
  const glbPorId = new Map(MODELOS_GLB.map((g) => [g.id, g]));
  const trocas = new Map<string, ModeloC>();
  for (const g of MODELOS_GLB) {
    if (!g.substitui) continue;
    const m = porId.get(g.substitui);
    if (!m) throw new Error(`catalogoGlb: ${g.id} substitui ${g.substitui}, que não existe no catálogo`);
    trocas.set(m.id, comFicheiro(m, g));
  }
  for (const e of EXTRA) {
    const m = porId.get(e.id), g = glbPorId.get(e.glb);
    if (!m || !g) throw new Error(`catalogoGlb: EXTRA ${e.id} → ${e.glb} não existe`);
    trocas.set(m.id, comFicheiro(m, g, e.oculto));
  }
  const base = pecas.map((m) => trocas.get(m.id) ?? m);
  // os novos entram no fim do bloco da sua categoria (o catálogo de peças está arrumado por categorias)
  const out: ModeloC[] = [];
  const novos = MODELOS_GLB.filter((g) => !g.substitui).map(novo);
  const categorias = [...new Set(base.map((m) => m.categoria))];
  for (const c of categorias) {
    out.push(...base.filter((m) => m.categoria === c), ...novos.filter((m) => m.categoria === c));
  }
  out.push(...novos.filter((m) => !categorias.includes(m.categoria)));
  return out;
}
