// BMG-Services (fase 1): a construção do prédio em three.js, portada de `construir` do protótipo (j3.js). Devolve um grupo com os
// níveis (cada um com a casca/fachada, a laje, a planta e as paredes por dentro), a cobertura, o poço das caves e a envolvente (rua,
// passeio, vizinhos e árvores), mais o que a cena precisa de mexer depois: os níveis (corte/explodir), os materiais das fachadas
// (raio-X), os das janelas (acendem à noite) e `libertar` (dispose de tudo). Fica fora do bundle principal (carregado com o 3D).
import * as THREE from "three";
import {
  alturaCobertura, dimensoes, niveis, nucleo, recuo, rng, zonasDoNivel, type Dimensoes, type EdificioMaquete, type EspacoMaquete, type Zona,
} from "./geometria";
import { fachadaCanvas, misturar, plantaCanvas, simplesCanvas } from "./texturas";

export interface NivelConstruido {
  L: number;
  idx: number;
  grupo: THREE.Group;
  casca: THREE.Mesh;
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
  const mVidro = mk({ color: corLin("#cfe3f2"), transparent: true, opacity: 0.38, roughness: 0.05, metalness: 0.2, depthWrite: false });
  const matsJanela: PredioConstruido["matsJanela"] = [];
  const caixa = new THREE.BoxGeometry(1, 1, 1);

  // fachadas (uma textura por face, fatiada por nível)
  const face = (f: "frente" | "lado" | "tras", w: number, s: number) => {
    const o = fachadaCanvas(d, f, w, seed + s);
    return { map: tex(o.cor), emi: tex(o.luz), varandas: o.varandas };
  };
  const tf = face("frente", W, 1), tl = face("lado", D, 2), tt = face("tras", W, 3);
  const matF: Record<"frente" | "traseira" | "esq" | "dir", THREE.MeshStandardMaterial> = {} as never;
  ([["frente", tf], ["traseira", tt], ["esq", tl], ["dir", tl]] as const).forEach(([f, t]) => {
    const m = est === "vidro"
      ? mk({ map: t.map, emissiveMap: t.emi, emissive: corLin("#ffd59a"), emissiveIntensity: 0, roughness: 0.12, metalness: 0.5, envMapIntensity: 1.4 })
      : mk({ map: t.map, emissiveMap: t.emi, emissive: corLin("#ffd59a"), emissiveIntensity: 0, roughness: 0.86, metalness: 0, envMapIntensity: 0.45 });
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
    const carros: Inst[] = [], coresCarro: string[] = [];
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
        }
      } else if (z.kind === "garagem") {
        for (let xx = z.x0 + 0.3; xx + 2.5 <= z.x1; xx += 2.6) {
          if (r() < 0.7) {
            carros.push([xx + 1.25, n.y0 + 0.55, Dl / 2 - 2.6, 1.8, 0.75, 4.2]);
            coresCarro.push(["#c8433a", "#2f6fb5", "#e8e4da", "#3b3f46", "#d9a521", "#9aa3ad"][Math.floor(r() * 6)]!);
          }
        }
      } else {
        for (let xx = z.x0 + 2.4; xx < z.x1 - 0.5; xx += 2.2) { M2(xx, Dl / 2 - 3, xx, Dl / 2); M2(xx, -Dl / 2, xx, -Dl / 2 + 3); }
        M2(z.x0, Dl / 2 - 3, z.x1, Dl / 2 - 3);
        M2(z.x0, -Dl / 2 + 3, z.x1, -Dl / 2 + 3);
      }
    });
    M2(sx + 1.35, sz - 1.9, sx + 1.35, sz + 1.9);
    M2(sx - 1.35, sz - 1.9, sx - 1.35, sz + 1.9);
    if (mur.length) gi.add(instancias(caixa, mParede, mur));
    if (carros.length) gi.add(instancias(caixa, mk({ color: 0xffffff, roughness: 0.35, metalness: 0.4 }), carros, coresCarro));
    // escadas
    const st: Inst[] = [];
    const sh = n.h / 12;
    for (let i = 0; i < 6; i++) st.push([sx - 0.65, n.y0 + (i + 0.5) * sh, sz + 1.5 - i * 0.5, 1.15, sh, 0.5]);
    for (let i = 0; i < 6; i++) st.push([sx + 0.65, n.y0 + (i + 6.5) * sh, sz - 1.5 + i * 0.5, 1.15, sh, 0.5]);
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
      const lajes: Inst[] = [], guardas: Inst[] = [];
      tf.varandas.forEach((vx) => {
        lajes.push([vx, n.y0 + 0.06, Dl / 2 + 0.38, 1.6, 0.12, 0.75]);
        guardas.push([vx, n.y0 + 0.6, Dl / 2 + 0.74, 1.6, 0.9, 0.04]);
      });
      gi.add(instancias(caixa, mPedra, lajes));
      gi.add(instancias(caixa, mk({ color: corLin("#23272e"), roughness: 0.5, metalness: 0.6, transparent: true, opacity: 0.55 }), guardas));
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

  // cornija (não no vidro)
  if (est !== "vidro" && N > 0) {
    const anel = (y: number, hh: number, pr: number): Inst[] => [
      [0, y, D / 2 + pr / 2, W + pr * 2, hh, pr], [0, y, -D / 2 - pr / 2, W + pr * 2, hh, pr],
      [W / 2 + pr / 2, y, 0, pr, hh, D], [-W / 2 - pr / 2, y, 0, pr, hh, D],
    ];
    const mCor = mk({ color: corLin(misturar(cor, "#ffffff", 0.55)), roughness: 0.8 });
    const topo = niveisC.find((n) => n.L === N);
    topo?.grupo.add(instancias(caixa, mCor, anel(Hf - 0.22, 0.26, 0.34)));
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
    const av: Inst[] = [];
    for (let i = 0; i < 3; i++) av.push([Wt * 0.18 + i * 1.7, yT + 0.45, Dt * 0.18, 1.3, 0.9, 0.9]);
    const ma = instancias(caixa, mk({ color: corLin("#d5d8dc"), roughness: 0.5, metalness: 0.4 }), av);
    ma.userData = { tipoEspaco: "cobertura" };
    gr.add(ma);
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
    casa(hCob + 1.3);
  }

  // poço das caves (as paredes de terra à volta)
  if (C > 0) {
    const hh = C * d.hCv + 0.4;
    const mPit = mk({ color: corLin("#7d756a"), roughness: 1, side: THREE.BackSide });
    const pit = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, hh, D + 0.12), [mPit, mPit, mInv, mPit, mPit, mPit]);
    pit.position.y = -hh / 2 + 0.01;
    g.add(pit);
  }

  // envolvente: chão com o buraco do prédio, rua, passeio, vizinhos e árvores
  const zs0 = D / 2 + 4.5;
  const tC = tex(simplesCanvas("calcada", seed), true);
  tC.repeat.set(0.25, 0.25);
  const sh = new THREE.Shape();
  sh.moveTo(-220, -220); sh.lineTo(220, -220); sh.lineTo(220, 220); sh.lineTo(-220, 220); sh.closePath();
  const furo = new THREE.Path();
  furo.moveTo(-W / 2 - 0.02, -D / 2 - 0.02); furo.lineTo(-W / 2 - 0.02, D / 2 + 0.02); furo.lineTo(W / 2 + 0.02, D / 2 + 0.02); furo.lineTo(W / 2 + 0.02, -D / 2 - 0.02); furo.closePath();
  sh.holes.push(furo);
  const sg = new THREE.ShapeGeometry(sh);
  sg.rotateX(-Math.PI / 2);
  const chao = new THREE.Mesh(sg, mk({ map: tC, roughness: 0.95 }));
  chao.receiveShadow = true;
  g.add(chao);
  const tA = tex(simplesCanvas("asfalto", seed), true);
  tA.repeat.set(44, 1);
  const rua = new THREE.Mesh(new THREE.PlaneGeometry(440, 10), mk({ map: tA, roughness: 0.9 }));
  rua.rotation.x = -Math.PI / 2;
  rua.position.set(0, 0.02, zs0 + 5);
  rua.receiveShadow = true;
  g.add(rua);
  g.add(instancias(caixa, mPedra, [[0, 0.08, zs0 - 0.15, 440, 0.16, 0.3], [0, 0.08, zs0 + 10.15, 440, 0.16, 0.3]]));
  const viz: Inst[] = [], coresViz: string[] = [];
  const pal = ["#efe4d0", "#e6ecef", "#f1e3d9", "#e3ebe2", "#f2ecdc", "#e9e1ea"];
  let xl = -W / 2 - 5, xr = W / 2 + 5;
  for (let i = 0; i < 3; i++) {
    const w = 10 + r() * 8, h = 9 + r() * 15, dd = D + (r() - 0.5) * 6;
    viz.push([xl - w / 2, h / 2, D / 2 - dd / 2 - r(), w, h, dd]); xl -= w + 1.5;
    const w2 = 10 + r() * 8, h2 = 9 + r() * 15, d2 = D + (r() - 0.5) * 6;
    viz.push([xr + w2 / 2, h2 / 2, D / 2 - d2 / 2 - r(), w2, h2, d2]); xr += w2 + 1.5;
  }
  for (let i = 0; i < 4; i++) { const w = 14 + r() * 10, h = 10 + r() * 14; viz.push([-30 + i * 20 + r() * 4, h / 2, -D / 2 - 15, w, h, 12]); }
  viz.forEach((_, i) => coresViz.push(pal[i % pal.length]!));
  g.add(instancias(caixa, mk({ color: 0xffffff, roughness: 0.95 }), viz, coresViz));
  const troncos: Inst[] = [], folhas: Inst[] = [], coresFolha: string[] = [];
  const palF = ["#5f8f4e", "#4d7f45", "#6e9b55", "#57884a", "#3f6f3c"];
  for (let xx = -60; xx <= 60; xx += 8.5) {
    if (Math.abs(xx) < W * 0.3) continue;
    for (const zz of [zs0 - 1.5, zs0 + 11.8]) {
      const s = 0.8 + r() * 0.5;
      troncos.push([xx, 1.4, zz, 1, 1, 1]);
      folhas.push([xx, 3.3 * s + 0.9, zz, 1.4 * s, 1.3 * s, 1.4 * s]);
      coresFolha.push(palF[Math.floor(r() * palF.length)]!);
    }
  }
  if (troncos.length) {
    g.add(instancias(new THREE.CylinderGeometry(0.13, 0.22, 2.8, 6), mk({ color: corLin("#5a4632"), roughness: 1 }), troncos));
    g.add(instancias(new THREE.IcosahedronGeometry(1, 0), mk({ color: 0xffffff, roughness: 0.85, flatShading: true }), folhas, coresFolha));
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
    texturas.forEach((t) => t.dispose());
  };
  return { d, grupo: g, niveis: niveisC, cobertura: { grupo: gr, idx: nv.length }, matsFachada, matsJanela, matPoco: mPoco, libertar };
}
