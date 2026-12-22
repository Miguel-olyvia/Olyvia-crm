// BMG Services, o Mundo: junta muitas caixas e faces numa só geometria (poucos desenhos por quadro, que é o que pesa num tablet).
import * as THREE from "three";

export interface Tinta { cor: THREE.Color; pad: number }
/** Como a face se comporta no corte: a direção da parede e se há sala do lado mais e do lado menos. */
export type Corte = readonly [nx: number, nz: number, mais: number, menos: number];
const SEM_CORTE: Corte = [0, 0, 0, 0];
export interface Face { base?: number; topo?: boolean; dentro?: number; corte?: Corte }

type P3 = readonly [number, number, number];

export class Malha {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private cor: number[] = [];
  private info: number[] = []; private lado: number[] = []; private idx: number[] = [];
  get vazia() { return this.idx.length === 0; }

  /** Um quadrilátero (a, b, c, d no sentido contrário ao dos ponteiros, visto de fora), com as uv em metros. */
  quad(a: P3, b: P3, c: P3, d: P3, n: P3, uvs: readonly [number, number, number, number, number, number, number, number], t: Tinta, f: Face = {}) {
    const i = this.pos.length / 3, l = f.corte ?? SEM_CORTE;
    for (const p of [a, b, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.cor.push(t.cor.r, t.cor.g, t.cor.b);
      this.info.push(t.pad, f.base ?? 0, f.topo ? 1 : 0, f.dentro ?? 0);
      this.lado.push(l[0], l[1], l[2], l[3]);
    }
    this.uv.push(...uvs);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** Um triângulo (os remates dos telhados). */
  tri(a: P3, b: P3, c: P3, n: P3, uvs: readonly [number, number, number, number, number, number], t: Tinta, f: Face = {}) {
    const i = this.pos.length / 3, l = f.corte ?? SEM_CORTE;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.cor.push(t.cor.r, t.cor.g, t.cor.b);
      this.info.push(t.pad, f.base ?? 0, f.topo ? 1 : 0, f.dentro ?? 0); this.lado.push(l[0], l[1], l[2], l[3]);
    }
    this.uv.push(...uvs);
    this.idx.push(i, i + 1, i + 2);
  }

  /**
   * Uma caixa direita. Cada face tem a sua tinta (sem tinta, não se desenha): x+, x-, z+, z-, topo e fundo.
   */
  caixa(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, faces: { xp?: Tinta; xn?: Tinta; zp?: Tinta; zn?: Tinta; topo?: Tinta; fundo?: Tinta }, f: Face & { dentroP?: number; dentroN?: number } = {}) {
    const dp = { ...f, dentro: f.dentroP ?? f.dentro }, dn = { ...f, dentro: f.dentroN ?? f.dentro };
    if (faces.xp) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [z1, y0, z0, y0, z0, y1, z1, y1], faces.xp, dp);
    if (faces.xn) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [z0, y0, z1, y0, z1, y1, z0, y1], faces.xn, dn);
    if (faces.zp) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [x0, y0, x1, y0, x1, y1, x0, y1], faces.zp, dp);
    if (faces.zn) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [x1, y0, x0, y0, x0, y1, x1, y1], faces.zn, dn);
    if (faces.topo) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [x0, z1, x1, z1, x1, z0, x0, z0], faces.topo, { ...f, topo: true });
    if (faces.fundo) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [x0, z0, x1, z0, x1, z1, x0, z1], faces.fundo, f);
  }

  geometria(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.cor, 3));
    g.setAttribute("aInfo", new THREE.Float32BufferAttribute(this.info, 4));
    g.setAttribute("aLado", new THREE.Float32BufferAttribute(this.lado, 4));
    g.setIndex(this.idx);
    return g;
  }
}
