// BMG-Services (fase 1): a construção do prédio em three.js, portada de `construir` do protótipo (j3.js). Devolve um grupo com os
// níveis (cada um com a casca/fachada, a laje, a planta e as paredes por dentro), a cobertura, o poço das caves e a envolvente (rua,
// passeio, vizinhos e árvores), mais o que a cena precisa de mexer depois: os níveis (corte/explodir), os materiais das fachadas
// (raio-X), os das janelas (acendem à noite) e `libertar` (dispose de tudo). Fica fora do bundle principal (carregado com o 3D).
import * as THREE from "three";
import {
  alturaCobertura, dimensoes, niveis, nucleo, recuo, rng, zonasDoNivel, type Dimensoes, type EdificioMaquete, type EspacoMaquete, type Zona,
} from "./geometria";
import { fachadaCanvas, misturar, normalDe, plantaCanvas, simplesCanvas, sombraContacto, type JanelaDesenhada } from "./texturas";

export interface NivelConstruido {
  L: number;
  idx: number;
  grupo: THREE.Group;
  casca: THREE.Mesh;
  /** A caixilharia em relevo e as cornijas deste nível (escondem-se com a fachada transparente ou cortada). */
  detalhes?: THREE.Group;
}

export interface PredioConstruido {
  d: Dimensoes;
  grupo: THREE.Group;
  niveis: NivelConstruido[];
  cobertura: { grupo: THREE.Group; idx: number };
  /** Materiais das fachadas e das caves (ficam transparentes no raio-X e com os pisos afastados). */
  matsFachada: THREE.Material[];
  /** Materiais com janelas (emissivas à noite) e a força de cada um. */
  matsJanela: { m: THREE.MeshStandardMaterial; forte: number }[];
  /** O poço do elevador (mais visível no raio-X). */
  matPoco: THREE.MeshStandardMaterial;
  /** O vidro das varandas (transmissão; na qualidade Baixa passa a transparência simples). */
  matVidro: THREE.MeshPhysicalMaterial;
  libertar: () => void;
}

type Inst = [number, number, number, number?, number?, number?, number?, number?];

const corLin = (h: string) => new THREE.Color(h);

/** Várias caixas/cilindros iguais numa só chamada de desenho. */
function instancias(geo: THREE.BufferGeometry, mat: THREE.Material, lista: Inst[], cores?: string[]): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, lista.length));
  const o = new THREE.Object3D();
  lista.forEach((p, i) => {
    o.position.set(p[0], p[1], p[2]);
    o.rotation.set(p[6] ?? 0, p[7] ?? 0, 0);
    o.scale.set(p[3] ?? 1, p[4] ?? 1, p[5] ?? 1);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    if (cores) m.setColorAt(i, corLin(cores[i % cores.length]!));
  });
  m.count = lista.length;
  m.instanceMatrix.needsUpdate = true;
  if (cores && m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** O telhado de quatro águas (telhadoGeo do protótipo). */
export function telhadoGeo(W: number, D: number, h: number): THREE.BufferGeometry {
  const w = W / 2, d = D / 2, pos: number[] = [], uv: number[] = [];
  type V = [number, number, number];
  const tri = (a: V, b: V, c: V, ua: [number, number], ub: [number, number], uc: [number, number]) => {
    pos.push(...a, ...b, ...c);
    uv.push(ua[0] / 2, ua[1] / 2, ub[0] / 2, ub[1] / 2, uc[0] / 2, uc[1] / 2);
  };
  const A: V = [-w, 0, -d], B: V = [w, 0, -d], C: V = [w, 0, d], Dd: V = [-w, 0, d];
  if (W >= D) {
    const rx = w - d, R1: V = [-rx, h, 0], R2: V = [rx, h, 0], s = Math.hypot(d, h);
    tri(Dd, C, R2, [-w, 0], [w, 0], [rx, s]); tri(Dd, R2, R1, [-w, 0], [rx, s], [-rx, s]);
    tri(B, A, R1, [w, 0], [-w, 0], [-rx, s]); tri(B, R1, R2, [w, 0], [-rx, s], [rx, s]);
    tri(A, Dd, R1, [-d, 0], [d, 0], [0, s]); tri(C, B, R2, [d, 0], [-d, 0], [0, s]);
  } else {
    const rz = d - w, R1: V = [0, h, -rz], R2: V = [0, h, rz], s = Math.hypot(w, h);
    tri(Dd, C, R2, [-w, 0], [w, 0], [0, s]); tri(B, A, R1, [w, 0], [-w, 0], [0, s]);
    tri(A, Dd, R2, [-d, 0], [d, 0], [rz, s]); tri(A, R2, R1, [-d, 0], [rz, s], [-rz, s]);
    tri(C, B, R1, [d, 0], [-d, 0], [rz, s]); tri(C, R1, R2, [d, 0], [rz, s], [-rz, s]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** As coordenadas de textura de uma fatia (um nível) da fachada inteira (fatiarUV do protótipo). */
function fatiarUV(geo: THREE.BufferGeometry, v0: number, v1: number, uW: number, uD: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  [0, 1, 4, 5].forEach((f) => {
    const u = f < 2 ? uD : uW;
    for (let i = f * 4; i < f * 4 + 4; i++) {
      uv.setY(i, v0 + uv.getY(i) * (v1 - v0));
      uv.setX(i, u + uv.getX(i) * (1 - 2 * u));
    }
  });
  uv.needsUpdate = true;
}

/** As coordenadas de textura de uma caixa com a textura repetida a cada tw × th metros (uvCaixa do protótipo). */
function uvCaixa(geo: THREE.BufferGeometry, w: number, h: number, d: number, tw: number, th: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let f = 0; f < 6; f++) {
    const sx = f < 2 ? d / tw : f > 3 ? w / tw : 0, sy = f === 2 || f === 3 ? 0 : h / th;
    for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  }
  uv.needsUpdate = true;
}

/** A guarda da varanda com balaústres e corrimão (guardas do protótipo). */
function guardas(vs: readonly number[], y0: number, zf: number, prof: number, larg: number): { bal: Inst[]; cor: Inst[] } {
  const bal: Inst[] = [], cor: Inst[] = [];
  vs.forEach((vx) => {
    for (let x = -larg / 2 + 0.06; x <= larg / 2 - 0.05; x += 0.13) bal.push([vx + x, y0 + 0.5, zf, 1, 0.92, 1]);
    for (let z = 0.12; z < prof - 0.05; z += 0.13) { bal.push([vx - larg / 2 + 0.02, y0 + 0.5, zf - z, 1, 0.92, 1]); bal.push([vx + larg / 2 - 0.02, y0 + 0.5, zf - z, 1, 0.92, 1]); }
    cor.push([vx, y0 + 0.98, zf, larg + 0.04, 0.05, 0.06], [vx - larg / 2 + 0.02, y0 + 0.98, zf - prof / 2, 0.05, 0.05, prof], [vx + larg / 2 - 0.02, y0 + 0.98, zf - prof / 2, 0.05, 0.05, prof]);
  });
  return { bal, cor };
}

export function construirPredio(b: EdificioMaquete, espacos: readonly EspacoMaquete[], anisotropia = 4): PredioConstruido {
  const d = dimensoes(b);
  const { W, D, hp, N, C, hRC, Hf, est, cob, cor, seed, fpp } = d;
  const r = rng(seed);
  const texturas: THREE.Texture[] = [];
  const tex = (c: HTMLCanvasElement, repetir = false): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropia;
    if (repetir) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    texturas.push(t);
    return t;
  };
  const mk = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const g = new THREE.Group();
  g.name = "predio";

  const mBetao = mk({ color: corLin("#b9bcc0"), roughness: 0.95 });
  const mBetaoE = mk({ color: corLin("#8f949b"), roughness: 1 });
  const mParede = mk({ color: corLin("#f4f1ea"), roughness: 0.9 });
  const mReboco = mk({ color: corLin(est === "vidro" ? "#5d6b78" : cor), roughness: 0.9, metalness: est === "vidro" ? 0.3 : 0 });
  const mInv = new THREE.MeshBasicMaterial({ visible: false });
  const mPoco = mk({ color: corLin("#3f74d8"), transparent: true, opacity: 0.42, roughness: 0.2, metalness: 0.1, depthWrite: false });
  const mFerro = mk({ color: corLin("#23272e"), roughness: 0.5, metalness: 0.6 });
  const mPedra = mk({ color: corLin("#e6dcc8"), roughness: 0.85 });
  const mEscuro = mk({ color: corLin("#2b2f36"), roughness: 0.7 });
  const mAmarelo = mk({ color: corLin("#ffc21a"), roughness: 0.45 });
  const mCobalto = mk({ color: corLin("#1f4fa3"), roughness: 0.5 });
  const mVidro = new THREE.MeshPhysicalMaterial({ color: corLin("#cfe3f2"), transmission: 0.92, thickness: 0.08, ior: 1.5, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04 });
  const mAlum = mk({ color: corLin("#4a5058"), roughness: 0.45, metalness: 0.6 });
  const matsJanela: PredioConstruido["matsJanela"] = [];
  const caixa = new THREE.BoxGeometry(1, 1, 1);
  const balaustre = new THREE.CylinderGeometry(0.016, 0.016, 1, 6);

  // fachadas (uma textura por face, fatiada por nível)
  const normais = new Map<HTMLCanvasElement, THREE.CanvasTexture>();
  const face = (f: "frente" | "lado" | "tras", w: number, s: number) => {
    const o = fachadaCanvas(d, f, w, seed + s);
    return { map: tex(o.cor), emi: tex(o.luz), varandas: o.varandas, jan: o.jan, c: o.cor };
  };
  const normalDaFace = (c: HTMLCanvasElement): THREE.CanvasTexture => {
    let t = normais.get(c);
    if (!t) {
      t = new THREE.CanvasTexture(normalDe(c, 1.6, 1024));
      t.anisotropy = anisotropia;
      texturas.push(t);
      normais.set(c, t);
    }
    return t;
  };
  const tf = face("frente", W, 1), tl = face("lado", D, 2), tt = face("tras", W, 3);
  const matF: Record<"frente" | "traseira" | "esq" | "dir", THREE.MeshStandardMaterial> = {} as never;
  ([["frente", tf], ["traseira", tt], ["esq", tl], ["dir", tl]] as const).forEach(([f, t]) => {
    const m = est === "vidro"
      ? new THREE.MeshPhysicalMaterial({ map: t.map, emissiveMap: t.emi, emissive: corLin("#ffd59a"), emissiveIntensity: 0, roughness: 0.1, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.4 })
      : mk({ map: t.map, emissiveMap: t.emi, emissive: corLin("#ffd59a"), emissiveIntensity: 0, roughness: 0.86, metalness: 0, envMapIntensity: 0.45 });
    if (est !== "vidro") { m.normalMap = normalDaFace(t.c); m.normalScale.set(0.85, 0.85); }
    matF[f] = m;
    matsJanela.push({ m, forte: 1.3 });
  });

  const nv = niveis(d);
  const { ex, ez, sx, sz } = nucleo(d);
  const temConcierge = !!b.concierge;
  const niveisC: NivelConstruido[] = [];

  nv.forEach((n) => {
    const gi = new THREE.Group();
    gi.name = `nivel-${n.L}`;
    g.add(gi);
    const rc = recuo(d, n.L), Wl = W - 2 * rc, Dl = D - 2 * rc;
    const zonas: Zona[] = zonasDoNivel(d, n.L, espacos);
    // casca: as 4 fachadas (pisos) ou betão (caves); topo e fundo invisíveis para se ver para dentro
    const geo = new THREE.BoxGeometry(Wl, n.h, Dl);
    let casca: THREE.Mesh;
    if (n.L >= 0) {
      fatiarUV(geo, n.y0 / Hf, (n.y0 + n.h) / Hf, rc / W, rc / D);
      casca = new THREE.Mesh(geo, [matF.dir, matF.esq, mInv, mInv, matF.frente, matF.traseira]);
    } else casca = new THREE.Mesh(geo, [mBetaoE, mBetaoE, mInv, mInv, mBetaoE, mBetaoE]);
    casca.position.y = n.y0 + n.h / 2;
    casca.castShadow = n.L >= 0;
    casca.receiveShadow = true;
    casca.userData = { zonas, fachada: true };
    gi.add(casca);
    // laje e planta
    const laje = new THREE.Mesh(new THREE.BoxGeometry(Wl, 0.26, Dl), mBetao);
    laje.position.y = n.y0 - 0.13;
    laje.receiveShadow = true;
    gi.add(laje);
    const pc = plantaCanvas({ W: Wl, D: Dl, zonas, L: n.L, fpp, ex, ez, sx, sz, seed: seed + n.idx });
    const planta = new THREE.Mesh(new THREE.PlaneGeometry(Wl - 0.1, Dl - 0.1), mk({ map: tex(pc), roughness: 0.8 }));
    planta.rotation.x = -Math.PI / 2;
    planta.position.y = n.y0 + 0.012;
    planta.receiveShadow = true;
    planta.userData = { zonas };
    gi.add(planta);
    // paredes interiores
    const mur: Inst[] = [];
    const wh = Math.min(2.4, n.h - 0.3);
    const M2 = (x0: number, z0: number, x1: number, z1: number) =>
      mur.push([(x0 + x1) / 2, n.y0 + wh / 2, (z0 + z1) / 2, Math.max(0.14, Math.abs(x1 - x0)), wh, Math.max(0.14, Math.abs(z1 - z0))]);
    const carros: Inst[] = [], cabines: Inst[] = [], coresCarro: string[] = [], pilares: Inst[] = [];
    zonas.forEach((z) => {
      const w = z.x1 - z.x0;
      if (z.kind === "piso") {
        const zc = 0.8, nf = Math.ceil(fpp / 2), nb = Math.floor(fpp / 2);
        M2(z.x0, zc, z.x1, zc);
        if (z.x0 < -2.7) M2(z.x0, -zc, Math.min(z.x1, -2.7), -zc);
        if (z.x1 > 2.9) M2(Math.max(z.x0, 2.9), -zc, z.x1, -zc);
        for (let i = 1; i < nf; i++) { const xx = z.x0 + (i * w) / nf; M2(xx, zc, xx, Dl / 2); }
        for (let i = 1; i < nb; i++) { const xx = z.x0 + (i * w) / nb; if (xx < -2.8 || xx > 3) M2(xx, -Dl / 2, xx, -zc); }
      } else if (z.kind === "hall") {
        M2(z.x0 + w * 0.22, -Dl / 2, z.x0 + w * 0.22, Dl / 2 - 3);
        M2(z.x1 - w * 0.22, -Dl / 2, z.x1 - w * 0.22, Dl / 2 - 3);
        if (temConcierge || /portaria|rece/i.test(z.nome)) {
          const balcao = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.05, 0.8), mCobalto);
          balcao.position.set((z.x0 + z.x1) / 2 + w * 0.12, n.y0 + 0.53, 0.8);
          balcao.castShadow = true;
          gi.add(balcao);
          const tampo = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 1), mPedra);
          tampo.position.set(balcao.position.x, n.y0 + 1.08, 0.8);
          gi.add(tampo);
        }
        const cx = (z.x0 + z.x1) / 2 - w * 0.1;
        const vaso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.24, 0.55, 12), mPedra);
        vaso.position.set(cx - 2, n.y0 + 0.28, Dl / 2 - 1.2);
        gi.add(vaso);
        const fol = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), mk({ color: corLin("#3f7d4f"), flatShading: true, roughness: 0.8 }));
        fol.position.set(cx - 2, n.y0 + 1.05, Dl / 2 - 1.2);
        fol.castShadow = true;
        gi.add(fol);
      } else if (z.kind === "garagem") {
        for (let xx = z.x0 + 0.3; xx + 2.5 <= z.x1; xx += 2.6) {
          const filas = [Dl / 2 - 2.6];
          if (xx + 2.5 < -2.8 || xx > 3) filas.push(-Dl / 2 + 2.6);
          for (const zz of filas) {
            if (r() < 0.7) {
              carros.push([xx + 1.25, n.y0 + 0.55, zz, 1.8, 0.75, 4.2]);
              cabines.push([xx + 1.25, n.y0 + 1.18, zz + (zz > 0 ? 0.25 : -0.25), 1.6, 0.55, 2.2]);
              coresCarro.push(["#c8433a", "#2f6fb5", "#e8e4da", "#3b3f46", "#d9a521", "#9aa3ad", "#1d2533"][Math.floor(r() * 7)]!);
            }
          }
        }
        for (let xx = z.x0 + 3.9; xx < z.x1 - 1; xx += 7.8) for (const zz of [-1.5, 1.5]) pilares.push([xx, n.y0 + (n.h - 0.1) / 2, zz, 0.45, n.h - 0.1, 0.45]);
      } else {
        for (let xx = z.x0 + 2.4; xx < z.x1 - 0.5; xx += 2.2) { M2(xx, Dl / 2 - 3, xx, Dl / 2); M2(xx, -Dl / 2, xx, -Dl / 2 + 3); }
        M2(z.x0, Dl / 2 - 3, z.x1, Dl / 2 - 3);
        M2(z.x0, -Dl / 2 + 3, z.x1, -Dl / 2 + 3);
      }
    });
    M2(sx + 1.35, sz - 1.9, sx + 1.35, sz + 1.9);
    M2(sx - 1.35, sz - 1.9, sx - 1.35, sz + 1.9);
    if (mur.length) gi.add(instancias(caixa, mParede, mur));
    if (carros.length) {
      gi.add(instancias(caixa, mk({ color: 0xffffff, roughness: 0.35, metalness: 0.4 }), carros, coresCarro));
      gi.add(instancias(caixa, mk({ color: corLin("#1c2430"), roughness: 0.1, metalness: 0.3 }), cabines));
    }
    if (pilares.length) gi.add(instancias(caixa, mBetao, pilares));
    // escadas
    const st: Inst[] = [];
    const sh = n.h / 12;
    for (let i = 0; i < 6; i++) st.push([sx - 0.65, n.y0 + (i + 0.5) * sh, sz + 1.5 - i * 0.5, 1.15, sh, 0.5]);
    for (let i = 0; i < 6; i++) st.push([sx + 0.65, n.y0 + (i + 6.5) * sh, sz - 1.5 + i * 0.5, 1.15, sh, 0.5]);
    st.push([sx, n.y0 + 6 * sh, sz - 1.65, 2.5, 0.15, 0.6]);
    gi.add(instancias(caixa, mPedra, st));
    // poço do elevador (e a cabina no r/c)
    const poco = new THREE.Mesh(new THREE.BoxGeometry(2, n.h, 2.2), mPoco);
    poco.position.set(ex, n.y0 + n.h / 2, ez);
    poco.renderOrder = 2;
    poco.userData = { tipoEspaco: "elevador" };
    gi.add(poco);
    if (n.L === 0) {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 1.7), mAmarelo);
      cab.position.set(ex, n.y0 + 1.2, ez);
      cab.castShadow = true;
      cab.userData = { tipoEspaco: "elevador" };
      gi.add(cab);
    }
    // varandas (frente)
    if (n.L >= 1 && (est === "azulejo" || est === "pombalino") && tf.varandas.length) {
      const lajes: Inst[] = [];
      tf.varandas.forEach((vx) => {
        lajes.push([vx, n.y0 + 0.06, Dl / 2 + 0.38, 1.6, 0.12, 0.75]);
        lajes.push([vx, n.y0 - 0.06, Dl / 2 + 0.3, 1.5, 0.12, 0.55]);
      });
      gi.add(instancias(caixa, mPedra, lajes));
      const gd = guardas(tf.varandas, n.y0 + 0.12, Dl / 2 + 0.72, 0.7, 1.6);
      gi.add(instancias(balaustre, mFerro, gd.bal));
      gi.add(instancias(caixa, mFerro, gd.cor));
    }
    if (n.L >= 1 && est === "moderno") {
      const vl = new THREE.Mesh(new THREE.BoxGeometry(Wl - 1, 0.14, 1.1), mParede);
      vl.position.set(0, n.y0 + 0.07, Dl / 2 + 0.55);
      vl.castShadow = true;
      gi.add(vl);
      const vv = new THREE.Mesh(new THREE.BoxGeometry(Wl - 1, 1.0, 0.05), mVidro);
      vv.position.set(0, n.y0 + 0.64, Dl / 2 + 1.08);
      gi.add(vv);
    }
    niveisC.push({ L: n.L, idx: n.idx, grupo: gi, casca });
  });

  // caixilharia em relevo (peitoril, padieira e ombreiras de cada janela), por nível
  if (est !== "vidro") {
    const porNivel = new Map<number, { ped: Inst[]; alu: Inst[] }>();
    const acima = niveisC.filter((n) => n.L >= 0);
    const nivelDe = (y: number) => { let k = acima[0]; for (const n of acima) if (y >= nv[n.idx]!.y0 - 0.01) k = n; return k; };
    const faces: [string, JanelaDesenhada[]][] = [["frente", tf.jan], ["traseira", tt.jan], ["esq", tl.jan], ["dir", tl.jan]];
    for (const [f, lista] of faces) for (const j of lista) {
      const nn = nivelDe(j.y + 0.1);
      if (!nn) continue;
      const L = porNivel.get(nn.idx) ?? { ped: [], alu: [] };
      porNivel.set(nn.idx, L);
      const pedra = j.t !== "alum", fw = pedra ? 0.24 : 0.1, sp = pedra ? 0.14 : 0.07;
      const pecas: [number, number, number, number, number, number][] = [
        [0, j.y - 0.045, sp * 0.9, j.w + fw * 1.4, 0.09, sp * 1.8],
        [0, j.y + j.h + (pedra ? 0.09 : 0.04), sp * 0.5, j.w + fw * 1.2, pedra ? 0.18 : 0.08, sp],
        [-(j.w / 2 + fw / 4), j.y + j.h / 2, sp * 0.45, fw / 2, j.h, sp * 0.9],
        [j.w / 2 + fw / 4, j.y + j.h / 2, sp * 0.45, fw / 2, j.h, sp * 0.9],
      ];
      for (const [dx, y, dz, ssx, ssy, ssz] of pecas) {
        let px: number, pz: number, ry = 0;
        if (f === "frente") { px = -W / 2 + j.x + dx; pz = D / 2 + dz; }
        else if (f === "traseira") { px = W / 2 - j.x - dx; pz = -D / 2 - dz; }
        else if (f === "dir") { pz = D / 2 - j.x - dx; px = W / 2 + dz; ry = Math.PI / 2; }
        else { pz = -D / 2 + j.x + dx; px = -W / 2 - dz; ry = Math.PI / 2; }
        (pedra ? L.ped : L.alu).push([px, y, pz, ssx, ssy, ssz, 0, ry]);
      }
    }
    porNivel.forEach((L, idx) => {
      const n = niveisC.find((x) => x.idx === idx);
      if (!n) return;
      n.detalhes ??= new THREE.Group();
      n.grupo.add(n.detalhes);
      if (L.ped.length) n.detalhes.add(instancias(caixa, mPedra, L.ped));
      if (L.alu.length) n.detalhes.add(instancias(caixa, mAlum, L.alu));
    });
  }

  // cornija (não no vidro)
  if (est !== "vidro" && N > 0) {
    const anel = (y: number, hh: number, pr: number): Inst[] => [
      [0, y, D / 2 + pr / 2, W + pr * 2, hh, pr], [0, y, -D / 2 - pr / 2, W + pr * 2, hh, pr],
      [W / 2 + pr / 2, y, 0, pr, hh, D], [-W / 2 - pr / 2, y, 0, pr, hh, D],
    ];
    const mCor = mk({ color: corLin(misturar(cor, "#ffffff", 0.55)), roughness: 0.8 });
    const topo = niveisC.find((n) => n.L === N);
    topo?.grupo.add(instancias(caixa, mCor, [...anel(Hf - 0.22, 0.26, 0.34), ...anel(Hf - 0.42, 0.1, 0.18)]));
    niveisC.find((n) => n.L === 0)?.grupo.add(instancias(caixa, mCor, anel(hRC - 0.08, 0.16, 0.2)));
  }

  // cobertura
  const gr = new THREE.Group();
  gr.name = "cobertura";
  g.add(gr);
  const rT = recuo(d, N), Wt = W - 2 * rT, Dt = D - 2 * rT;
  const tCas = tex(simplesCanvas("cascalho", seed), true);
  tCas.repeat.set(Wt / 4, Dt / 4);
  const topo = new THREE.Mesh(new THREE.BoxGeometry(Wt, 0.32, Dt), [mReboco, mReboco, mk({ map: tCas, roughness: 1 }), mReboco, mReboco, mReboco]);
  topo.position.y = Hf + 0.16;
  topo.castShadow = true;
  topo.receiveShadow = true;
  topo.userData = { tipoEspaco: "cobertura" };
  gr.add(topo);
  const yT = Hf + 0.32;
  const hCob = alturaCobertura(d);
  const casa = (hh: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(3.4, hh, 3.2), mReboco);
    m.position.set(ex, yT + hh / 2, ez + 0.4);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData = { tipoEspaco: "maquinas" };
    gr.add(m);
    const porta = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.9, 0.06), mEscuro);
    porta.position.set(ex + 0.6, yT + 0.95, ez + 2.02);
    gr.add(porta);
  };
  if (cob === "plana") {
    const par: Inst[] = [[0, yT + 0.55, Dt / 2 - 0.12, Wt, 1.1, 0.25], [0, yT + 0.55, -Dt / 2 + 0.12, Wt, 1.1, 0.25], [-Wt / 2 + 0.12, yT + 0.55, 0, 0.25, 1.1, Dt], [Wt / 2 - 0.12, yT + 0.55, 0, 0.25, 1.1, Dt]];
    const mp = instancias(caixa, mReboco, par);
    mp.userData = { tipoEspaco: "cobertura" };
    gr.add(mp);
    casa(2.9);
    const av: Inst[] = [], ventoinhas: Inst[] = [];
    for (let i = 0; i < 3; i++) { const xx = Wt * 0.18 + i * 1.7; av.push([xx, yT + 0.45, Dt * 0.18, 1.3, 0.9, 0.9]); ventoinhas.push([xx, yT + 0.93, Dt * 0.18, 0.7, 0.06, 0.7]); }
    const ma = instancias(caixa, mk({ color: corLin("#d5d8dc"), roughness: 0.5, metalness: 0.4 }), av);
    ma.userData = { tipoEspaco: "cobertura" };
    gr.add(ma);
    gr.add(instancias(new THREE.CylinderGeometry(0.5, 0.5, 1, 16), mEscuro, ventoinhas));
    const sol: Inst[] = [];
    for (let xx = -Wt / 2 + 1.6; xx < -4; xx += 1.9) for (let zz = 1; zz < Dt / 2 - 1.4; zz += 1.6) sol.push([xx, yT + 0.55, zz, 1.7, 0.05, 1.05, -0.45]);
    if (sol.length) {
      const ms = instancias(caixa, mk({ color: corLin("#1d3460"), roughness: 0.25, metalness: 0.6 }), sol);
      ms.userData = { tipoEspaco: "cobertura" };
      gr.add(ms);
    }
  } else if (cob === "telhado") {
    const tt2 = tex(simplesCanvas("telha", seed), true);
    const tel = new THREE.Mesh(telhadoGeo(Wt + 0.7, Dt + 0.7, hCob), mk({ map: tt2, roughness: 0.8, side: THREE.DoubleSide }));
    tel.position.y = yT - 0.05;
    tel.castShadow = true;
    tel.receiveShadow = true;
    tel.userData = { tipoEspaco: "cobertura" };
    gr.add(tel);
    casa(hCob * 0.8 + 1.4);
    for (const [xx, zz] of [[Wt * 0.3, Dt * 0.1], [-Wt * 0.32, -Dt * 0.15]] as const) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(0.6, hCob + 0.9, 0.6), mReboco);
      ch.position.set(xx, yT + (hCob + 0.9) / 2, zz);
      ch.castShadow = true;
      gr.add(ch);
    }
  } else {
    const ta = tex(simplesCanvas("ardosia", seed), true);
    ta.repeat.set(0.5, 0.5);
    const sp = new THREE.Shape();
    sp.moveTo(-Dt / 2, 0); sp.lineTo(Dt / 2, 0); sp.lineTo(Dt / 2 - 1.2, hCob); sp.lineTo(-Dt / 2 + 1.2, hCob); sp.closePath();
    const eg = new THREE.ExtrudeGeometry(sp, { depth: Wt, bevelEnabled: false });
    eg.rotateY(-Math.PI / 2);
    eg.translate(Wt / 2, 0, 0);
    const man = new THREE.Mesh(eg, mk({ map: ta, roughness: 0.7 }));
    man.position.y = yT;
    man.castShadow = true;
    man.receiveShadow = true;
    man.userData = { tipoEspaco: "cobertura" };
    gr.add(man);
    const dorm: Inst[] = [], dv: Inst[] = [];
    tf.varandas.forEach((vx) => { dorm.push([vx, yT + 1.25, Dt / 2 - 0.85, 1.3, 1.5, 1.1]); dv.push([vx, yT + 1.2, Dt / 2 - 0.28, 0.8, 1.0, 0.04]); });
    if (dorm.length) {
      gr.add(instancias(caixa, mReboco, dorm));
      const mDv = mk({ color: corLin("#4c6684"), roughness: 0.2, metalness: 0.3, emissive: corLin("#ffd59a"), emissiveIntensity: 0 });
      matsJanela.push({ m: mDv, forte: 0.9 });
      gr.add(instancias(caixa, mDv, dv));
    }
    casa(hCob + 1.3);
  }
  // antenas e a parabólica
  {
    const yA = yT + (cob === "plana" ? 0 : hCob * 0.2);
    const ant: Inst[] = [];
    for (const [xx, zz, hh] of [[-Wt * 0.3, -Dt * 0.25, 4.2], [Wt * 0.34, -Dt * 0.3, 3.2]] as const) {
      ant.push([xx, yA + hh / 2, zz, 0.06, hh, 0.06]);
      [0.55, 0.8, 1].forEach((f, i) => ant.push([xx, yA + hh * f, zz, 1.4 - i * 0.35, 0.04, 0.04]));
    }
    gr.add(instancias(caixa, mFerro, ant));
    const prato = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 8, 0, Math.PI * 2, 0, Math.PI / 3.2), mk({ color: corLin("#e9ecef"), roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide }));
    prato.position.set(Wt * 0.1, yA + 1.1, -Dt * 0.38);
    prato.rotation.x = -Math.PI / 2.6;
    prato.castShadow = true;
    gr.add(prato);
    const pe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 6), mFerro);
    pe.position.set(Wt * 0.1, yA + 0.55, -Dt * 0.38);
    gr.add(pe);
  }

  // poço das caves (as paredes de terra à volta)
  if (C > 0) {
    const hh = C * d.hCv + 0.4;
    const mPit = mk({ color: corLin("#7d756a"), roughness: 1, side: THREE.BackSide });
    const pit = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, hh, D + 0.12), [mPit, mPit, mInv, mPit, mPit, mPit]);
    pit.position.y = -hh / 2 + 0.01;
    g.add(pit);
  }

  // envolvente: chão com o buraco do prédio (com relevo), sombra de contacto, rua, passeio, vizinhos, árvores, candeeiros, carros e elétrico
  const zs0 = D / 2 + 4.5;
  const calc = simplesCanvas("calcada", seed);
  const tC = tex(calc, true);
  tC.repeat.set(0.25, 0.25);
  const nC = new THREE.CanvasTexture(normalDe(calc, 2, 512));
  nC.wrapS = nC.wrapT = THREE.RepeatWrapping;
  nC.repeat.copy(tC.repeat);
  texturas.push(nC);
  const sh = new THREE.Shape();
  sh.moveTo(-350, -350); sh.lineTo(350, -350); sh.lineTo(350, 350); sh.lineTo(-350, 350); sh.closePath();
  const furo = new THREE.Path();
  furo.moveTo(-W / 2 - 0.02, -D / 2 - 0.02); furo.lineTo(-W / 2 - 0.02, D / 2 + 0.02); furo.lineTo(W / 2 + 0.02, D / 2 + 0.02); furo.lineTo(W / 2 + 0.02, -D / 2 - 0.02); furo.closePath();
  sh.holes.push(furo);
  const sg = new THREE.ShapeGeometry(sh);
  sg.rotateX(-Math.PI / 2);
  const chao = new THREE.Mesh(sg, mk({ map: tC, normalMap: nC, roughness: 0.95 }));
  chao.receiveShadow = true;
  g.add(chao);
  const sCt = new THREE.Mesh(new THREE.PlaneGeometry(W + 10, D + 10), new THREE.MeshBasicMaterial({ map: tex(sombraContacto(W, D)), transparent: true, depthWrite: false, opacity: 0.9 }));
  sCt.rotation.x = -Math.PI / 2;
  sCt.position.y = 0.03;
  sCt.renderOrder = 1;
  g.add(sCt);
  const tA = tex(simplesCanvas("asfalto", seed), true);
  tA.repeat.set(70, 1);
  const rua = new THREE.Mesh(new THREE.PlaneGeometry(700, 10), mk({ map: tA, roughness: 0.9 }));
  rua.rotation.x = -Math.PI / 2;
  rua.position.set(0, 0.02, zs0 + 5);
  rua.receiveShadow = true;
  g.add(rua);
  g.add(instancias(caixa, mPedra, [[0, 0.08, zs0 - 0.15, 700, 0.16, 0.3], [0, 0.08, zs0 + 10.15, 700, 0.16, 0.3]]));
  // vizinhos: brancos/claros com janelas (acesas à noite) e capeamento
  const tV = tex(simplesCanvas("vizinho", seed), true), tVe = tex(simplesCanvas("vizinho-e", seed + 1), true);
  const viz: [number, number, number, number, number][] = [];
  let xl = -W / 2 - 5, xr = W / 2 + 5;
  for (let i = 0; i < 3; i++) {
    const w = 10 + r() * 8, h = 9 + r() * 15, dd = D + (r() - 0.5) * 6;
    viz.push([xl - w / 2, h, w, dd, D / 2 - dd / 2 - r()]); xl -= w + 1.5;
    const w2 = 10 + r() * 8, h2 = 9 + r() * 15, d2 = D + (r() - 0.5) * 6;
    viz.push([xr + w2 / 2, h2, w2, d2, D / 2 - d2 / 2 - r()]); xr += w2 + 1.5;
  }
  for (let i = 0; i < 4; i++) { const w = 14 + r() * 10, h = 10 + r() * 14, dd = 12; viz.push([-30 + i * 20 + r() * 4, h, w, dd, -D / 2 - 9 - dd / 2]); }
  const pal = ["#efe4d0", "#e6ecef", "#f1e3d9", "#e3ebe2", "#f2ecdc", "#e9e1ea"];
  viz.forEach(([vx, h, w, dd, vz], i) => {
    const geo = new THREE.BoxGeometry(w, h, dd);
    uvCaixa(geo, w, h, dd, 12, 12.8);
    const m = mk({ color: corLin(pal[i % pal.length]!), map: tV, emissiveMap: tVe, emissive: corLin("#ffd59a"), emissiveIntensity: 0, roughness: 0.95 });
    matsJanela.push({ m, forte: 0.9 });
    const v = new THREE.Mesh(geo, m);
    v.position.set(vx, h / 2, vz);
    v.castShadow = true;
    v.receiveShadow = true;
    g.add(v);
    const tp = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.4, dd + 0.3), mk({ color: corLin(misturar(pal[i % pal.length]!, "#ffffff", 0.4)), roughness: 0.9 }));
    tp.position.set(vx, h + 0.2, vz);
    g.add(tp);
  });
  // árvores low-poly (seis copas por árvore)
  const troncos: Inst[] = [], folhas: Inst[] = [], coresFolha: string[] = [];
  const palF = ["#5f8f4e", "#4d7f45", "#6e9b55", "#57884a", "#3f6f3c"];
  for (let xx = -72; xx <= 72; xx += 8.5) {
    if (Math.abs(xx) < W * 0.3) continue;
    for (const [tx, tz] of [[xx, zs0 - 1.5], [xx + 4, zs0 + 11.8]] as const) {
      const s = 0.8 + r() * 0.5;
      troncos.push([tx, 1.4, tz]);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + r(), rr = k === 5 ? 0 : 0.9 * s;
        const sc = (k === 5 ? 1.25 : 0.85 + r() * 0.3) * s;
        folhas.push([tx + Math.cos(a) * rr, 3.3 * s + 0.6 + (k === 5 ? 0.8 * s : (r() - 0.3) * 0.7 * s), tz + Math.sin(a) * rr, sc, sc * 0.9, sc]);
        coresFolha.push(palF[Math.floor(r() * palF.length)]!);
      }
    }
  }
  if (troncos.length) {
    g.add(instancias(new THREE.CylinderGeometry(0.13, 0.22, 2.8, 6), mk({ color: corLin("#5a4632"), roughness: 1 }), troncos));
    g.add(instancias(new THREE.IcosahedronGeometry(1, 0), mk({ color: 0xffffff, roughness: 0.85, flatShading: true }), folhas, coresFolha));
  }
  // candeeiros
  const lp: Inst[] = [], lh: Inst[] = [];
  for (let xx = -64; xx <= 64; xx += 16) { lp.push([xx, 2.6, zs0 - 0.5, 1, 5.2, 1]); lh.push([xx, 5.25, zs0 - 0.2, 0.55, 0.18, 0.7]); }
  g.add(instancias(new THREE.CylinderGeometry(0.07, 0.09, 1, 8), mFerro, lp));
  const mLamp = mk({ color: corLin("#f6f1e2"), emissive: corLin("#ffd59a"), emissiveIntensity: 0, roughness: 0.4 });
  matsJanela.push({ m: mLamp, forte: 3 });
  g.add(instancias(caixa, mLamp, lh));
  // carros estacionados na rua
  {
    const pos: Inst[] = [], cab: Inst[] = [], rodas: Inst[] = [], cores: string[] = [];
    const palC = ["#9aa3ad", "#c8433a", "#1d2533", "#e8e4da", "#2f6fb5", "#3b3f46", "#d9a521"];
    [-W * 1.9, -W * 0.95, W * 0.75, W * 1.55, W * 2.4, -W * 2.8].forEach((xx, i) => {
      const zz = i % 2 ? zs0 + 2.4 : zs0 + 8, rot = i % 2 ? 0 : Math.PI;
      if (Math.abs(xx) < W * 0.55) return;
      pos.push([xx, 0.62, zz, 4.2, 0.72, 1.8, 0, rot]);
      cab.push([xx - (rot ? -0.15 : 0.15), 1.22, zz, 2.3, 0.55, 1.62, 0, rot]);
      cores.push(palC[Math.floor(r() * palC.length)]!);
      for (const [dx, dz] of [[-1.35, 0.9], [1.35, 0.9], [-1.35, -0.9], [1.35, -0.9]] as const) rodas.push([xx + dx, 0.34, zz + dz, 1, 1, 1, Math.PI / 2, 0]);
    });
    if (pos.length) {
      g.add(instancias(caixa, mk({ color: 0xffffff, roughness: 0.3, metalness: 0.5 }), pos, cores));
      g.add(instancias(caixa, new THREE.MeshPhysicalMaterial({ color: corLin("#1c2430"), roughness: 0.08, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }), cab));
      g.add(instancias(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14), mk({ color: corLin("#16181c"), roughness: 0.8 }), rodas));
    }
  }
  // o elétrico e o fio
  {
    const zb = zs0 + 7.2;
    const bonde = new THREE.Group();
    const mJb = mk({ map: tex(simplesCanvas("bonde", seed)), emissiveMap: tex(simplesCanvas("bonde-e", seed)), emissive: corLin("#ffd59a"), emissiveIntensity: 0, roughness: 0.5 });
    matsJanela.push({ m: mJb, forte: 1.4 });
    const corpo = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.35, 2.3), mAmarelo);
    corpo.position.y = 0.95; corpo.castShadow = true;
    const cima = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.25, 2.3), [mJb, mJb, mParede, mParede, mJb, mJb]);
    cima.position.y = 2.25; cima.castShadow = true;
    const teja = new THREE.Mesh(new THREE.BoxGeometry(10, 0.22, 2.05), mk({ color: corLin("#9aa1a8"), roughness: 0.6 }));
    teja.position.y = 2.98;
    const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.4, 6), mFerro);
    poste.position.set(-1.5, 4.5, 0); poste.rotation.z = -0.55;
    bonde.add(corpo, cima, teja, poste);
    bonde.position.set(-40, 0, zb);
    g.add(bonde);
    const fio = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 700, 4), mFerro);
    fio.rotation.z = Math.PI / 2;
    fio.position.set(0, 6.25, zb);
    g.add(fio);
  }

  const matsFachada: THREE.Material[] = [...Object.values(matF), mBetaoE];
  const libertar = () => {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== caixa) m.geometry.dispose();
      const ms = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      ms.forEach((x) => x.dispose());
    });
    caixa.dispose();
    balaustre.dispose();
    texturas.forEach((t) => t.dispose());
  };
  return { d, grupo: g, niveis: niveisC, cobertura: { grupo: gr, idx: nv.length }, matsFachada, matsJanela, matPoco: mPoco, matVidro: mVidro, libertar };
}
