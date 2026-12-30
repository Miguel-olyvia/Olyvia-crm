// BMG Services, o Mundo (22/12/2026): da planta gravada a uma rede de paredes. Puro (sem three) e testado em muros.test.ts.
// As salas são retângulos e as paredes soltas são segmentos; aqui juntam-se todos numa rede: cada troço aparece uma só vez (a
// parede entre duas salas não se desenha duas vezes), sabe que sala tem de cada lado e que acabamento leva cada face, e os
// cantos e cruzamentos encaixam sem faces sobrepostas (senão piscavam no 3D).
import { paredesTapadas } from "../../tresd/regrasDivisorias";
import { medidasDoVao, type AberturaC, type IdAcab, type PisoC, type SalaC } from "../../tresd/regrasConstrucao";

/** A altura de uma parede inteira: até à laje do piso de cima. */
export const ALTURA_MURO = 2.8;
export const ESPESSURA = { fora: 0.2, dentro: 0.12 } as const;
export const VERGA = 2.1;

/** Um troço de parede. `eixo` x: corre em x com z = c; eixo z: corre em z com x = c. «mais» é o lado de coordenada maior. */
export interface Muro {
  eixo: "x" | "z";
  c: number;
  de: number;
  ate: number;
  y0: number;
  y1: number;
  esp: number;
  /** O acabamento de cada face (null = o da fachada por omissão). */
  mais: IdAcab | null;
  menos: IdAcab | null;
  /** Se há sala desse lado: é o que decide se a parede baixa quando tapa o interior. */
  salaMais: string | null;
  salaMenos: string | null;
  /** O bocado por baixo de uma janela: o topo vê-se. */
  peitoril?: boolean;
  /** Por baixo do vidro de uma divisória: não baixa com as outras, senão o vidro ficava no ar. */
  fixo?: boolean;
}
/** Um troço na diagonal (só as paredes soltas): desenha-se à parte, sem encaixes. */
export interface MuroTorto { x1: number; z1: number; x2: number; z2: number; esp: number; a: IdAcab | null; b: IdAcab | null; dentro: boolean }
/** Uma porta ou janela no sítio certo da parede, com a direção dela. */
export interface Vao {
  id: string; tipo: "porta" | "janela"; estilo?: string; x: number; z: number; eixo: "x" | "z"; larg: number; esp: number;
  /** Entre que alturas abre. */
  base: number; topo: number;
  salaMais: string | null; salaMenos: string | null;
}
export interface Rede { muros: Muro[]; tortos: MuroTorto[]; vaos: Vao[] }

const E = 1e-4;
const chave = (v: number) => Math.round(v * 1000);
const salaEm = (p: PisoC, x: number, z: number): SalaC | undefined =>
  p.salas.find((s) => !s.aberta && x > s.x + E && x < s.x + s.larg - E && z > s.z + E && z < s.z + s.prof - E);

interface Linha { eixo: "x" | "z"; c: number; trocos: { de: number; ate: number; solta?: { acab?: readonly [IdAcab | null, IdAcab | null]; inverte: boolean } }[] }

/** Junta os lados das salas e as paredes soltas direitas por linha (mesmo eixo e mesma coordenada). */
function linhasDoPiso(p: PisoC): { linhas: Linha[]; tortos: MuroTorto[] } {
  const mapa = new Map<string, Linha>();
  const tortos: MuroTorto[] = [];
  const junta = (eixo: "x" | "z", c: number, a: number, b: number, solta?: Linha["trocos"][number]["solta"]) => {
    const k = `${eixo}${chave(c)}`;
    let l = mapa.get(k);
    if (!l) mapa.set(k, (l = { eixo, c, trocos: [] }));
    l.trocos.push({ de: Math.min(a, b), ate: Math.max(a, b), solta });
  };
  for (const s of p.salas) {
    if (s.aberta) continue; // uma zona ao ar livre: só o chão
    junta("x", s.z, s.x, s.x + s.larg);
    junta("x", s.z + s.prof, s.x, s.x + s.larg);
    junta("z", s.x, s.z, s.z + s.prof);
    junta("z", s.x + s.larg, s.z, s.z + s.prof);
  }
  for (const w of p.paredes) {
    // acab[0] é a face do lado da normal (z1 - z2, x2 - x1)
    if (Math.abs(w.z1 - w.z2) < E) junta("x", w.z1, w.x1, w.x2, { acab: w.acab, inverte: w.x2 < w.x1 });
    else if (Math.abs(w.x1 - w.x2) < E) junta("z", w.x1, w.z1, w.z2, { acab: w.acab, inverte: w.z2 > w.z1 });
    else {
      const dentro = !!salaEm(p, (w.x1 + w.x2) / 2, (w.z1 + w.z2) / 2);
      tortos.push({ x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2, esp: dentro ? ESPESSURA.dentro : ESPESSURA.fora, a: w.acab?.[0] ?? null, b: w.acab?.[1] ?? null, dentro });
    }
  }
  return { linhas: [...mapa.values()], tortos };
}

/** O lado de uma sala: 0 trás, 1 direita, 2 frente, 3 esquerda (a mesma ordem de SalaC.dentro e SalaC.fora). */
const ladoDaSala = (eixo: "x" | "z", salaDoLadoMais: boolean): 0 | 1 | 2 | 3 => (eixo === "x" ? (salaDoLadoMais ? 0 : 2) : salaDoLadoMais ? 3 : 1);

interface Bocado { de: number; ate: number; mais?: SalaC; menos?: SalaC; solta?: Linha["trocos"][number]["solta"]; vao: AberturaC | null }

/** A rede de paredes de um piso. */
export function redeDoPiso(p: PisoC, fachada: IdAcab | null = null, altura: number = ALTURA_MURO): Rede {
  const { linhas, tortos } = linhasDoPiso(p);
  const vaos: Vao[] = [];
  const doEixo = { x: linhas.filter((l) => l.eixo === "x"), z: linhas.filter((l) => l.eixo === "z") };
  const cobre = (l: Linha, a: number, b: number) => l.trocos.some((t) => t.de <= a + E && t.ate >= b - E);
  const bocados = new Map<Linha, Bocado[]>();

  // cada porta ou janela pertence à parede direita mais perto
  const daLinha = new Map<Linha, AberturaC[]>();
  for (const a of p.aberturas) {
    let melhor: Linha | null = null, d = 0.35;
    for (const l of linhas) {
      const perp = Math.abs((l.eixo === "x" ? a.z : a.x) - l.c), ao = l.eixo === "x" ? a.x : a.z;
      if (perp < d && l.trocos.some((t) => ao >= t.de - E && ao <= t.ate + E)) { d = perp; melhor = l; }
    }
    if (melhor) daLinha.set(melhor, [...(daLinha.get(melhor) ?? []), a]);
  }

  for (const l of linhas) {
    const outras = doEixo[l.eixo === "x" ? "z" : "x"];
    const min = Math.min(...l.trocos.map((t) => t.de)), max = Math.max(...l.trocos.map((t) => t.ate));
    const cortes = new Set<number>();
    const corta = (v: number) => { if (v > min - E && v < max + E) cortes.add(chave(v)); };
    for (const t of l.trocos) { corta(t.de); corta(t.ate); }
    for (const o of outras) if (o.trocos.some((t) => t.de <= l.c + E && t.ate >= l.c - E)) corta(o.c);
    const abre = daLinha.get(l) ?? [];
    for (const a of abre) { const ao = l.eixo === "x" ? a.x : a.z, m = medidasDoVao(a).larg / 2; corta(ao - m); corta(ao + m); }
    const v = [...cortes].sort((a, b) => a - b).map((n) => n / 1000);
    const lista: Bocado[] = [];
    for (let i = 0; i + 1 < v.length; i++) {
      const de = v[i]!, ate = v[i + 1]!, meio = (de + ate) / 2;
      const aqui = l.trocos.filter((t) => t.de <= meio && t.ate >= meio);
      if (!aqui.length || ate - de < E) continue;
      const [mais, menos] = l.eixo === "x" ? [salaEm(p, meio, l.c + 0.05), salaEm(p, meio, l.c - 0.05)] : [salaEm(p, l.c + 0.05, meio), salaEm(p, l.c - 0.05, meio)];
      const vao = abre.find((a) => Math.abs((l.eixo === "x" ? a.x : a.z) - meio) < medidasDoVao(a).larg / 2) ?? null;
      lista.push({ de, ate, mais, menos, solta: aqui.find((t) => t.solta)?.solta, vao });
    }
    bocados.set(l, lista);
  }

  const espessura = (b: Bocado) => (b.mais && b.menos ? ESPESSURA.dentro : ESPESSURA.fora);
  /** O que chega a um nó, na linha perpendicular: para trás e para a frente dele. */
  const noNo = (l: Linha, v: number) => {
    let antes: Bocado | null = null, depois: Bocado | null = null;
    for (const o of doEixo[l.eixo === "x" ? "z" : "x"]) {
      if (Math.abs(o.c - v) > E || !cobre(o, l.c, l.c)) continue;
      for (const b of bocados.get(o)!) { if (Math.abs(b.ate - l.c) < E) antes = b; if (Math.abs(b.de - l.c) < E) depois = b; }
    }
    return { antes, depois } as { antes: Bocado | null; depois: Bocado | null };
  };
  const nosso = (l: Linha, v: number) => { const bs = bocados.get(l)!; return { a: bs.some((b) => Math.abs(b.ate - v) < E), d: bs.some((b) => Math.abs(b.de - v) < E) }; };

  /**
   * Quanto a ponta de um troço cresce (+) ou encolhe (-) num nó. Quem atravessa o nó no eixo z manda; senão manda o eixo x: um
   * chega à face de fora do canto e o outro encosta-se a ele. Assim nenhuma face fica por cima de outra.
   */
  const ajuste = (l: Linha, v: number): number => {
    const { antes, depois } = noNo(l, v);
    if (!antes && !depois) return 0;
    const meia = Math.max(antes ? espessura(antes) : 0, depois ? espessura(depois) : 0) / 2;
    if (l.eixo === "x") {
      if (antes && depois) return -meia;
      const n = nosso(l, v);
      return n.a && n.d ? 0 : meia;
    }
    const n = nosso(l, v);
    return n.a && n.d ? 0 : -meia;
  };

  const muros: Muro[] = [];
  for (const l of linhas) {
    for (const b of bocados.get(l)!) {
      const acabDe = (sala: SalaC | undefined, oposta: SalaC | undefined, ladoMais: boolean): IdAcab | null => {
        const s = b.solta?.acab ? b.solta.acab[ladoMais !== b.solta.inverte ? 0 : 1] : null;
        if (sala) return s ?? sala.dentro?.[ladoDaSala(l.eixo, ladoMais)] ?? sala.tinta ?? "branco";
        if (oposta) return oposta.fora?.[ladoDaSala(l.eixo, !ladoMais)] ?? fachada;
        return s ?? fachada;
      };
      const base = {
        eixo: l.eixo, c: l.c, esp: espessura(b), mais: acabDe(b.mais, b.menos, true), menos: acabDe(b.menos, b.mais, false),
        salaMais: b.mais?.id ?? null, salaMenos: b.menos?.id ?? null,
        de: b.de - ajuste(l, b.de), ate: b.ate + ajuste(l, b.ate),
      };
      if (base.ate - base.de < 0.005) continue;
      if (!b.vao) muros.push({ ...base, y0: 0, y1: altura });
      else {
        const m = medidasDoVao(b.vao);
        if (m.base > 0.02) muros.push({ ...base, y0: 0, y1: m.base, peitoril: true });
        if (altura > m.topo + 0.01) muros.push({ ...base, y0: m.topo, y1: altura });
      }
    }
    for (const a of daLinha.get(l) ?? []) {
      const ao = l.eixo === "x" ? a.x : a.z;
      const b = bocados.get(l)!.find((k) => k.vao === a);
      if (!b) continue;
      vaos.push({
        id: a.id, tipo: a.tipo, estilo: a.estilo, eixo: l.eixo, ...medidasDoVao(a), esp: espessura(b),
        x: l.eixo === "x" ? ao : l.c, z: l.eixo === "x" ? l.c : ao, salaMais: b.mais?.id ?? null, salaMenos: b.menos?.id ?? null,
      });
    }
  }
  return { muros, tortos, vaos };
}

/** As paredes sem os bocados que uma divisória substitui: no lugar do vidro não há parede lisa, por baixo e por cima dele há. */
export function semTapadas(muros: readonly Muro[], p: Pick<PisoC, "salas" | "objetos">): Muro[] {
  const tapas = paredesTapadas(p);
  if (!tapas.length) return [...muros];
  return tapas.reduce<Muro[]>((l, t) => l.flatMap((m) => {
    if (m.eixo !== t.eixo || Math.abs(m.c - t.c) > 0.03 || m.y0 >= t.y1 - 0.01 || m.y1 <= t.y0 + 0.01 || t.de >= m.ate - 0.01 || t.ate <= m.de + 0.01) return [m];
    const de = Math.max(m.de, t.de), ate = Math.min(m.ate, t.ate);
    return [
      ...(de - m.de > 0.01 ? [{ ...m, ate: de }] : []), ...(m.ate - ate > 0.01 ? [{ ...m, de: ate }] : []),
      ...(t.y0 - m.y0 > 0.03 ? [{ ...m, de, ate, y1: t.y0, peitoril: true, fixo: true }] : []), ...(m.y1 - t.y1 > 0.03 ? [{ ...m, de, ate, y0: t.y1 }] : []),
    ];
  }), [...muros]);
}

/**
 * Onde se desenha uma coisa pendurada na parede (rot 0: de costas para z menor). A planta conta com paredes de 10 cm, mas as de fora
 * desenham-se com 20: sem isto, um quadro ou um letreiro ficava metido na parede. Só mexe no desenho, e só o que falta até à face.
 */
export function naFaceDaParede<C extends { x: number; z: number; rot: number }>(muros: readonly Muro[], c: C, prof: number): C {
  const eixo = c.rot === 0 || c.rot === 180 ? "x" : "z", frente = c.rot === 0 || c.rot === 270 ? 1 : -1;
  const [ao, perp] = eixo === "x" ? [c.x, c.z] : [c.z, c.x], costas = perp - (frente * prof) / 2;
  let falta = 0;
  for (const m of muros) {
    if (m.eixo !== eixo || ao < m.de - E || ao > m.ate + E) continue;
    const f = (m.c + (frente * m.esp) / 2 - costas) * frente;
    if (f > falta && f <= m.esp / 2) falta = f;
  }
  if (!falta) return c;
  const v = perp + frente * (falta + 0.002);
  return eixo === "x" ? { ...c, z: v } : { ...c, x: v };
}
