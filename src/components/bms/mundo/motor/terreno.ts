// BMG Services, o Mundo: a base da maquete. O lote com relva e passeio, a rua em frente, árvores, candeeiros e, à volta, os prédios
// vizinhos em branco, como numa maquete de arquiteto: só o edifício do cliente tem cor.
import * as THREE from "three";
import { hashTexto } from "../../tresd/regrasPlanta";
import type { Ret } from "../../tresd/regrasConstrucao";
import { cor } from "./edificio";
import { Malha, type Corte, type Tinta } from "./malha";
import { PAD, materialMaquete, materialPeca, materialSombra, novosUniformesAndar, type Uniformes } from "./materiais";
import { caixaPintada, juntar, pintada } from "./pecas";

const T = (hex: string, pad: number): Tinta => ({ cor: cor(hex), pad });
/** Fora de casa ninguém acende a luz do interior: a relva e as árvores ficam às escuras à noite. */
const aoRelento = (g: THREE.BufferGeometry) => { const m = g.getAttribute("aMat"); for (let i = 0; i < m.count; i++) m.setZ(i, 0); return g; };

export interface Lote { x0: number; z0: number; x1: number; z1: number; cx: number; cz: number; raio: number }

/** O lote à volta do edifício (múltiplos de 1 m, para não saltar a cada parede). */
export function loteDe(b: Ret | null): Lote {
  const r = b ?? { x0: 0, z0: 0, x1: 14, z1: 10 };
  const x0 = Math.floor(r.x0) - 5, z0 = Math.floor(r.z0) - 5, x1 = Math.ceil(r.x1) + 5, z1 = Math.ceil(r.z1) + 4;
  return { x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, raio: Math.max(x1 - x0, z1 - z0) / 2 };
}

function arvore(s: number): THREE.BufferGeometry {
  const acaso = (i: number) => (hashTexto(`${s}-${i}`) % 1000) / 1000, gs: THREE.BufferGeometry[] = [];
  const tronco = new THREE.CylinderGeometry(0.07, 0.13, 1.5, 7); tronco.translate(0, 0.75, 0); gs.push(pintada(tronco, new THREE.Color("#8A6749"), 0.9, 0));
  const tons = ["#7FA96B", "#8DB574", "#6F9C64"];
  for (let i = 0; i < 6; i++) {
    const r = 0.62 + acaso(i) * 0.38, a = i * 1.25 + acaso(i + 9), d = i ? 0.55 : 0, g = new THREE.IcosahedronGeometry(r, 2);
    g.scale(1, 0.86, 1); g.translate(Math.cos(a) * d, 1.75 + acaso(i + 20) * 0.9 + (i ? 0 : 0.35), Math.sin(a) * d);
    const p = pintada(g, new THREE.Color(tons[i % 3]!), 0.95, 0), c = p.getAttribute("color"), y = p.getAttribute("position");
    for (let k = 0; k < c.count; k++) { const f = 0.78 + THREE.MathUtils.clamp((y.getY(k) - 1.2) / 2, 0, 1) * 0.34; c.setXYZ(k, c.getX(k) * f, c.getY(k) * f, c.getZ(k) * f); }
    gs.push(p);
  }
  return aoRelento(juntar(gs));
}
/** A carrinha da BMG: aparece à porta quando há um técnico em serviço. */
export function carrinha(): THREE.BufferGeometry {
  const c = (l: number, a: number, p: number, k: string, x: number, y: number, z: number, b = 0) => caixaPintada(l, a, p, k, x, y, z, 0.45, b);
  const roda = (x: number, z: number) => { const g = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 18); g.rotateX(Math.PI / 2); g.translate(x, 0.33, z); return pintada(g, new THREE.Color("#24262C"), 0.8, 0); };
  return aoRelento(juntar([c(3.1, 1.55, 1.8, "#FBF7EF", -0.55, 0.42, 0), c(1.5, 0.75, 1.74, "#FBF7EF", 1.6, 0.42, 0), c(1.0, 0.72, 1.6, "#2B3550", 1.2, 1.12, 0), c(3.12, 0.3, 1.82, "#4462FF", -0.55, 0.78, 0), c(1.52, 0.12, 1.76, "#4462FF", 1.6, 0.84, 0),
    c(0.06, 0.16, 0.34, "#FFF2C8", 2.34, 0.72, 0.6, 0.7), c(0.06, 0.16, 0.34, "#FFF2C8", 2.34, 0.72, -0.6, 0.7), c(0.05, 0.3, 0.2, "#C4224A", -2.1, 0.8, 0.75), c(0.05, 0.3, 0.2, "#C4224A", -2.1, 0.8, -0.75), roda(1.55, 0.84), roda(1.55, -0.84), roda(-1.35, 0.84), roda(-1.35, -0.84)]));
}

export class Terreno {
  readonly grupo = new THREE.Group();
  private mat: THREE.MeshStandardMaterial; private matP: THREE.MeshStandardMaterial;
  private matV: THREE.MeshStandardMaterial; private somV: THREE.MeshDepthMaterial; private matL: THREE.MeshBasicMaterial;
  /** Os vizinhos entre a câmara e o edifício baixam, para nunca taparem a vista. */
  readonly vizinhos = { ...novosUniformesAndar(), uRecorte: { value: 1 }, uBaixo: { value: 0.1 }, uAlto: { value: 16 } };
  private feito = ""; private geos: THREE.BufferGeometry[] = [];
  readonly rua = { z: 0, x0: 0, x1: 0 };
  constructor(u: Uniformes) { this.mat = materialMaquete(u); this.matP = materialPeca(u, { value: 0 }); this.matV = materialMaquete(u, { corte: this.vizinhos }); this.somV = materialSombra(u, this.vizinhos);
    const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d")!, gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, "rgba(255,214,150,1)"); gr.addColorStop(0.45, "rgba(255,196,120,.38)"); gr.addColorStop(1, "rgba(255,190,110,0)"); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.matL = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }); }
  noite(n: number) { this.matL.opacity = n * 0.55; }

  /** Refaz a base se o lote mudou. `ocupado`: as zonas onde não pode haver árvores. */
  definir(l: Lote, ocupado: readonly Ret[], semente: string): boolean {
    const chave = `${l.x0},${l.z0},${l.x1},${l.z1}|${semente}|${ocupado.map((o) => `${o.x0},${o.z0},${o.x1},${o.z1}`).join(";")}`;
    if (chave === this.feito) return false;
    this.feito = chave;
    this.limpar();
    const g = new Malha(), M = 15, X0 = l.x0 - M, X1 = l.x1 + M, Z0 = l.z0 - M, zp = l.z1, zr = zp + 2.6, zf = zr + 6.4, Z1 = zf + 2.6 + 2.5;
    const y = -0.2, relva = T("#A9BF8B", PAD.relva), passeio = T("#DDD5C7", PAD.passeio), osso = T("#E9E0CF", PAD.liso), lado = T("#D5C9B4", PAD.liso), azul = T("#4462FF", PAD.liso);
    this.rua.z = zr + 1.7; this.rua.x0 = l.x0; this.rua.x1 = l.x1;
    // o tabuleiro, com o filete azul da marca à volta
    g.caixa(X0, y - 1.1, Z0, X1, y - 0.06, Z1, { xp: lado, xn: lado, zp: lado, zn: lado, topo: osso });
    const f = 0.035; g.caixa(X0 - f, y - 0.36, Z0 - f, X1 + f, y - 0.28, Z1 + f, { xp: azul, xn: azul, zp: azul, zn: azul, topo: azul, fundo: azul });
    g.caixa(l.x0, y - 0.06, l.z0, l.x1, y + 0.015, zp, { xp: passeio, xn: passeio, zp: passeio, zn: passeio, topo: relva });
    g.caixa(X0, y - 0.06, zp, X1, y + 0.03, zr, { zp: T("#C6BDAE", 0), zn: passeio, xp: passeio, xn: passeio, topo: passeio });
    g.caixa(X0, y - 0.06, zf, X1, y + 0.03, zf + 2.6, { zp: passeio, zn: T("#C6BDAE", 0), xp: passeio, xn: passeio, topo: passeio });
    g.caixa(X0, y - 0.06, zr, X1, y - 0.045, zf, { topo: T("#7C7F88", PAD.asfalto), xp: lado, xn: lado });
    for (let x = X0 + 1.5; x < X1 - 2; x += 4) g.caixa(x, y - 0.045, (zr + zf) / 2 - 0.06, x + 1.8, y - 0.04, (zr + zf) / 2 + 0.06, { topo: T("#EFE8DA", 0) });
    const px = Math.max(l.x0 + 3, l.cx - 7); for (let i = 0; i < 6; i++) g.caixa(px + i * 0.72, y - 0.045, zr + 0.25, px + i * 0.72 + 0.4, y - 0.038, zf - 0.25, { topo: T("#EFE8DA", 0) });
    // o caminho da rua à entrada
    const frente = ocupado.length ? Math.max(...ocupado.map((o) => o.z1)) : l.cz, da = ocupado.filter((o) => o.z1 > frente - 0.6), ex = da.length ? (Math.min(...da.map((o) => o.x0)) + Math.max(...da.map((o) => o.x1))) / 2 : l.cx;
    g.caixa(ex - 1.3, y, frente + 0.2, ex + 1.3, y + 0.03, zp, { topo: passeio, xp: passeio, xn: passeio });
    // os vizinhos em branco
    const acaso = (i: number) => (hashTexto(`${semente}-v${i}`) % 1000) / 1000, br = T("#F8F3EA", 0), brt = T("#FCF9F3", 0);
    const gv = new Malha();
    const bloco = (x0: number, z0: number, x1: number, z1: number, i: number) => {
      const nx = (x0 + x1) / 2 - l.cx, nz = (z0 + z1) / 2 - l.cz, nn = Math.hypot(nx, nz) || 1, corte: Corte = [nx / nn, nz / nn, 0, 1], f = { corte };
      const h = 3.2 + Math.floor(acaso(i) * 3) * 2.9, m = 0.5;
      gv.caixa(x0 + m, y - 0.6, z0 + m, x1 - m, y + h, z1 - m, { xp: br, xn: br, zp: br, zn: br, topo: brt }, f);
      if (acaso(i + 50) > 0.45) gv.caixa(x0 + m + 1, y + h, z0 + m + 1, x0 + m + 3.2, y + h + 1.1, z0 + m + 3, { xp: br, xn: br, zp: br, zn: br, topo: brt }, { ...f, base: y + h });
      const jan = T("#E6DDCD", 0);
      for (let k = y + 1; k + 1.4 < y + h; k += 2.9) {
        for (let x = x0 + m + 1; x + 1 < x1 - m; x += 2.2) for (const z of [z0 + m - 0.012, z1 - m]) gv.caixa(x, k, z, x + 1, k + 1.3, z + 0.012, { zp: jan, zn: jan }, { ...f, base: k });
        for (let z = z0 + m + 1; z + 1 < z1 - m; z += 2.2) for (const x of [x0 + m - 0.012, x1 - m]) gv.caixa(x, k, z, x + 0.012, k + 1.3, z + 1, { xp: jan, xn: jan }, { ...f, base: k });
      }
    };
    let i = 0;
    for (let x = X0 + 1; x < X1 - 5; ) { const w = 7 + Math.floor(acaso(++i) * 6); if (x + w > X1 - 1) break; bloco(x, Z0 + 1, x + w, l.z0 - 3.5, i); x += w + 1; }
    for (const [a, b] of [[X0 + 1, l.x0 - 3.5], [l.x1 + 3.5, X1 - 1]] as const) for (let z = l.z0 - 2; z + 7 < zp + 1; z += 9) bloco(a, z, b, Math.min(z + 8, zp - 0.5), ++i + 100);
    if (!gv.vazia) { this.junta(gv.geometria(), this.matV, true); this.grupo.children[this.grupo.children.length - 1]!.customDepthMaterial = this.somV; }
    this.junta(g.geometria(), this.mat, true);

    // árvores e candeeiros, em instâncias
    const pos: [number, number, number][] = [], livre = (x: number, z: number) => !ocupado.some((o) => x > o.x0 - 1.6 && x < o.x1 + 1.6 && z > o.z0 - 1.6 && z < o.z1 + 1.6) && Math.abs(x - ex) > 2.2;
    for (let x = X0 + 3; x < X1 - 2; x += 6.5) { pos.push([x, zp + 0.8, 0.95 + acaso(i++) * 0.3]); pos.push([x + 3, zf + 1.8, 0.95 + acaso(i++) * 0.3]); }
    for (let k = 0; k < 26; k++) { const x = l.x0 + 1 + acaso(900 + k) * (l.x1 - l.x0 - 2), z = l.z0 + 1 + acaso(960 + k) * (l.z1 - l.z0 - 2.4); if (livre(x, z) && !pos.some((p) => Math.hypot(p[0] - x, p[1] - z) < 2.4)) pos.push([x, z, 0.7 + acaso(k + 30) * 0.5]); }
    const tr = [arvore(1), arvore(2), arvore(3)], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    tr.forEach((geo, t) => {
      const meus = pos.filter((_, n) => n % 3 === t), im = new THREE.InstancedMesh(geo, this.matP, Math.max(1, meus.length)); im.count = meus.length;
      meus.forEach((p, n) => im.setMatrixAt(n, m4.compose(new THREE.Vector3(p[0], y, p[1]), q.setFromAxisAngle(Y, n * 2.1), new THREE.Vector3(p[2], p[2], p[2]))));
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false; this.grupo.add(im); this.geos.push(geo);
    });
    const poste = aoRelento(juntar([caixaPintada(0.09, 3.1, 0.09, "#3A3F48"), caixaPintada(0.5, 0.06, 0.12, "#3A3F48", 0, 3.1, 0.18), caixaPintada(0.34, 0.05, 0.1, "#FFE3A8", 0, 3.06, 0.2, 0.5, 1)]));
    const px2: number[] = []; for (let x = X0 + 6; x < X1 - 3; x += 9.5) px2.push(x);
    const im = new THREE.InstancedMesh(poste, this.matP, px2.length); px2.forEach((x, n) => im.setMatrixAt(n, m4.makeTranslation(x, y, zr - 0.35))); im.castShadow = true; im.frustumCulled = false; this.grupo.add(im); this.geos.push(poste);
    const luz = new THREE.PlaneGeometry(6.5, 6.5); luz.rotateX(-Math.PI / 2); const il = new THREE.InstancedMesh(luz, this.matL, px2.length); px2.forEach((x, n) => il.setMatrixAt(n, m4.makeTranslation(x, y + 0.06, zr + 0.1))); il.frustumCulled = false; il.renderOrder = 1; this.grupo.add(il); this.geos.push(luz);
    return true;
  }
  private junta(geo: THREE.BufferGeometry, m: THREE.Material, sombra: boolean) { const o = new THREE.Mesh(geo, m); o.receiveShadow = true; o.castShadow = sombra; this.grupo.add(o); this.geos.push(geo); }
  private limpar() { this.grupo.children.forEach((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); }); this.grupo.clear(); this.geos.forEach((g) => g.dispose()); this.geos = []; }
  largar() { this.limpar(); [this.mat, this.matP, this.matV, this.somV, this.matL].forEach((m) => m.dispose()); this.matL.map?.dispose(); }
}
