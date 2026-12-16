// BMG-Services (fase 1): as texturas desenhadas em canvas da maquete 3D (fachadaCanvas, plantaCanvas e simplesCanvas do protótipo
// j3.js). Só canvas 2D, sem three.js: PredioProcedural transforma-as em CanvasTexture. Mesma semente = mesmo desenho.
import { rng, type Dimensoes, type Zona } from "./geometria";

function cv(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  return c;
}

/** Mistura duas cores #rrggbb (t = 0 → a, 1 → b). */
export function misturar(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const k = Math.min(1, Math.max(0, t));
  return `#${pa.map((v, i) => Math.round(v + (pb[i]! - v) * k).toString(16).padStart(2, "0")).join("")}`;
}

function azulejoTile(x: CanvasRenderingContext2D, s: number, base: string): void {
  x.fillStyle = misturar(base, "#ffffff", 0.55);
  x.fillRect(0, 0, s, s);
  const h = s / 2;
  const c = "#1f4fa3";
  x.strokeStyle = "rgba(120,130,150,.55)";
  x.lineWidth = 1;
  x.strokeRect(0.5, 0.5, h, h); x.strokeRect(h + 0.5, 0.5, h, h); x.strokeRect(0.5, h + 0.5, h, h); x.strokeRect(h + 0.5, h + 0.5, h, h);
  for (const [ox, oy] of [[0, 0], [h, 0], [0, h], [h, h]] as const) {
    const cx = ox + h / 2, cy = oy + h / 2;
    x.fillStyle = c;
    x.beginPath(); x.moveTo(cx, oy + h * 0.12); x.lineTo(ox + h * 0.88, cy); x.lineTo(cx, oy + h * 0.88); x.lineTo(ox + h * 0.12, cy); x.closePath(); x.fill();
    x.fillStyle = misturar(base, "#ffffff", 0.55); x.beginPath(); x.arc(cx, cy, h * 0.17, 0, 7); x.fill();
    x.fillStyle = "#e0a82e"; x.beginPath(); x.arc(cx, cy, h * 0.07, 0, 7); x.fill();
    x.fillStyle = c;
    for (const [qx, qy] of [[ox, oy], [ox + h, oy], [ox, oy + h], [ox + h, oy + h]] as const) { x.beginPath(); x.arc(qx, qy, h * 0.16, 0, 7); x.fill(); }
  }
}

export type Face = "frente" | "lado" | "tras";

export interface FachadaDesenhada {
  /** A cor da fachada. */
  cor: HTMLCanvasElement;
  /** As janelas acesas (mapa emissivo, de noite). */
  luz: HTMLCanvasElement;
  /** O centro (m, a partir do meio da fachada) de cada varanda da frente. */
  varandas: number[];
  /** As janelas desenhadas (m: x do centro a partir da esquerda da face, y do peitoril, largura, altura, tipo) para a caixilharia em relevo. */
  jan: JanelaDesenhada[];
}

export interface JanelaDesenhada { x: number; y: number; w: number; h: number; t: "pedra" | "alum" }

/** A fachada de uma face do edifício (largura `w` m, altura Hf), no estilo do edifício. */
export function fachadaCanvas(d: Dimensoes, face: Face, w: number, semente: number): FachadaDesenhada {
  const H = d.Hf;
  const k = Math.min(34, 1900 / Math.max(d.W, d.D, H));
  const cw = Math.round(w * k), ch = Math.round(H * k);
  const c = cv(cw, ch), x = c.getContext("2d")!;
  const e = cv(cw, ch), ex = e.getContext("2d")!;
  ex.fillStyle = "#000"; ex.fillRect(0, 0, cw, ch);
  const r = rng(semente);
  const Y = (m: number) => ch - m * k;
  const { est, hRC, hp, N } = d;
  const cor = d.cor;
  const frente = face === "frente", lado = face === "lado";
  const varandas: number[] = [];
  const jan: JanelaDesenhada[] = [];
  const faixa = (y0: number, hm: number, fill: string) => { x.fillStyle = fill; x.fillRect(0, Y(y0 + hm), cw, hm * k); };
  if (est === "vidro") { x.fillStyle = "#26384a"; x.fillRect(0, 0, cw, ch); }
  else {
    x.fillStyle = cor; x.fillRect(0, 0, cw, ch);
    const n = (cw * ch) / 40;
    for (let i = 0; i < n; i++) {
      x.fillStyle = r() < 0.5 ? `rgba(0,0,0,${(r() * 0.05).toFixed(3)})` : `rgba(255,255,255,${(r() * 0.07).toFixed(3)})`;
      x.fillRect(r() * cw, r() * ch, 1 + r() * 2, 1 + r() * 2);
    }
  }
  if (est === "azulejo" && !lado) {
    const t = Math.max(8, Math.round(0.15 * k)) * 2;
    const tc = cv(t, t);
    azulejoTile(tc.getContext("2d")!, t, cor);
    const p = x.createPattern(tc, "repeat");
    if (p) { x.fillStyle = p; x.fillRect(0, 0, cw, Y(hRC)); }
  }
  if (est === "azulejo" || est === "pombalino") {
    faixa(0, hRC, "#e3d8c2");
    x.strokeStyle = "rgba(90,70,40,.22)"; x.lineWidth = Math.max(1, k * 0.025);
    for (let yy = 0, i = 0; yy < hRC; yy += 0.45, i++) {
      x.beginPath(); x.moveTo(0, Y(yy)); x.lineTo(cw, Y(yy)); x.stroke();
      for (let xx = (i % 2) * 0.6; xx < w; xx += 1.2) { x.beginPath(); x.moveTo(xx * k, Y(yy)); x.lineTo(xx * k, Y(Math.min(hRC, yy + 0.45))); x.stroke(); }
    }
    faixa(hRC - 0.05, 0.28, "#efe7d6"); faixa(hRC - 0.08, 0.04, "rgba(0,0,0,.18)");
  }
  if (est === "pombalino") {
    x.fillStyle = "rgba(250,244,232,.75)"; x.fillRect(0, 0, 0.6 * k, Y(hRC)); x.fillRect(cw - 0.6 * k, 0, 0.6 * k, Y(hRC));
    for (let i = 2; i <= N; i++) { const yy = hRC + (i - 1) * hp; faixa(yy - 0.1, 0.2, "rgba(250,244,232,.8)"); faixa(yy - 0.13, 0.04, "rgba(0,0,0,.12)"); }
  }
  if (est === "moderno") {
    for (let i = 1; i <= N; i++) { const yy = hRC + (i - 1) * hp; faixa(yy - 0.3, 0.55, "rgba(255,255,255,.62)"); faixa(yy - 0.34, 0.05, "rgba(0,0,0,.14)"); }
  }
  const vidroG = (x0: number, y0: number, ww: number, hh: number, lit: boolean, sh: number) => {
    const g = x.createLinearGradient(0, y0, 0, y0 + hh);
    g.addColorStop(0, "#9fbedb"); g.addColorStop(0.45, "#4c6684"); g.addColorStop(1, "#22334a");
    x.fillStyle = g; x.fillRect(x0, y0, ww, hh);
    x.fillStyle = "rgba(255,255,255,.14)";
    x.beginPath(); x.moveTo(x0 + ww * 0.15, y0); x.lineTo(x0 + ww * 0.45, y0); x.lineTo(x0 + ww * 0.1, y0 + hh); x.lineTo(x0, y0 + hh); x.lineTo(x0, y0 + hh * 0.7); x.closePath(); x.fill();
    if (sh > 0) {
      x.fillStyle = "#d6cdbd"; x.fillRect(x0, y0, ww, hh * sh);
      x.fillStyle = "rgba(0,0,0,.12)";
      for (let yy = y0 + 3; yy < y0 + hh * sh; yy += Math.max(3, k * 0.06)) x.fillRect(x0, yy, ww, 1);
    }
    if (lit) {
      const a = 0.55 + r() * 0.45;
      const gl = ex.createLinearGradient(0, y0, 0, y0 + hh);
      gl.addColorStop(0, `rgba(255,214,150,${a})`); gl.addColorStop(1, `rgba(240,160,70,${a})`);
      ex.fillStyle = gl; ex.fillRect(x0, y0 + hh * sh, ww, hh * (1 - sh));
    }
  };
  const janela = (cxm: number, fy: number, ww: number, wh: number, sill: number, tipo: "pedra" | "alum") => {
    const x0 = (cxm - ww / 2) * k, y0 = Y(fy + sill + wh), W = ww * k, Hh = wh * k;
    jan.push({ x: cxm, y: fy + sill, w: ww, h: wh, t: tipo });
    if (tipo === "pedra") {
      const f = 0.17 * k;
      x.fillStyle = "#efe6d3"; x.fillRect(x0 - f, y0 - f * 1.4, W + 2 * f, Hh + f * 1.4);
      x.fillStyle = "rgba(0,0,0,.12)"; x.fillRect(x0 - f, y0 + Hh, W + 2 * f, f * 0.5);
    }
    if (tipo === "alum") { x.fillStyle = "#3a3f46"; x.fillRect(x0 - 0.05 * k, y0 - 0.05 * k, W + 0.1 * k, Hh + 0.1 * k); }
    const sh = [0, 0, 0, 0.3, 0.55, 0.9][Math.floor(r() * 6)]!;
    vidroG(x0, y0, W, Hh, r() < 0.42, sh);
    x.strokeStyle = tipo === "alum" ? "#3a3f46" : "#f5f2ea"; x.lineWidth = Math.max(1.5, 0.07 * k);
    x.strokeRect(x0, y0, W, Hh);
    x.beginPath(); x.moveTo(x0 + W / 2, y0); x.lineTo(x0 + W / 2, y0 + Hh);
    if (tipo !== "alum") { x.moveTo(x0, y0 + Hh * 0.32); x.lineTo(x0 + W, y0 + Hh * 0.32); }
    x.stroke();
  };
  const mod = est === "moderno" ? 3.4 : 3.0;
  let ncol = Math.max(1, Math.floor(w / mod));
  if (lado && est !== "vidro") ncol = Math.max(1, Math.floor(w / 4.2));
  const passo = w / ncol;
  for (let i = 1; i <= N; i++) {
    const fy = hRC + (i - 1) * hp;
    if (est === "vidro") {
      faixa(fy - 0.05, 0.9, "#1b2733"); faixa(fy + 0.82, 0.05, "rgba(255,255,255,.12)");
      const np = Math.max(1, Math.round(w / 1.5)), pw = w / np;
      for (let j = 0; j < np; j++) {
        const x0 = j * pw * k, y0 = Y(fy + hp - 0.05), hh = (hp - 0.95) * k, ww = pw * k;
        const g = x.createLinearGradient(0, y0, 0, y0 + hh);
        const t = r() * 0.12;
        g.addColorStop(0, misturar("#b9d3ea", "#8fb0cf", t)); g.addColorStop(0.55, misturar("#5f7f9f", "#4a6a8c", t)); g.addColorStop(1, "#2b4258");
        x.fillStyle = g; x.fillRect(x0, y0, ww, hh);
        if (r() < 0.35) { ex.fillStyle = `rgba(255,236,200,${0.45 + r() * 0.4})`; ex.fillRect(x0, y0, ww, hh); }
        x.fillStyle = "#b8c3cc"; x.fillRect(x0, y0 - 0.04 * k, Math.max(1.5, 0.07 * k), hh + 0.9 * k);
      }
      continue;
    }
    for (let j = 0; j < ncol; j++) {
      if (lado && est !== "moderno" && (j + i) % 3 === 0) continue;
      const cxm = (j + 0.5) * passo;
      if (est === "azulejo") { janela(cxm, fy, 1.0, frente ? 2.3 : 1.5, frente ? 0.12 : 0.85, "pedra"); if (frente) varandas.push(cxm - w / 2); }
      else if (est === "pombalino") { janela(cxm, fy, 1.15, frente ? 2.25 : 1.7, frente ? 0.12 : 0.75, "pedra"); if (frente && (j % 2 === 0 || ncol < 4)) varandas.push(cxm - w / 2); }
      else janela(cxm, fy, Math.min(2.4, passo * 0.72), 1.55, 0.9, "alum");
    }
  }
  // rés-do-chão
  const centro = Math.floor(ncol / 2);
  if (est === "vidro") {
    const g = x.createLinearGradient(0, Y(hRC), 0, ch); g.addColorStop(0, "#6f8fae"); g.addColorStop(1, "#2a3f55");
    x.fillStyle = g; x.fillRect(0, Y(hRC - 0.3), cw, (hRC - 0.3) * k);
    ex.fillStyle = "rgba(255,230,180,.85)"; ex.fillRect(0, Y(hRC - 0.3), cw, (hRC - 0.3) * k);
    x.fillStyle = "#b8c3cc"; for (let xx = 0; xx < w; xx += 2.2) x.fillRect(xx * k, Y(hRC), Math.max(2, 0.09 * k), hRC * k);
    faixa(hRC - 0.35, 0.35, "#1b2733");
  } else if (est === "moderno") {
    for (let j = 0; j < ncol; j++) {
      const cxm = (j + 0.5) * passo, ww = passo * 0.8;
      if (!lado || j % 2 === 0) {
        vidroG((cxm - ww / 2) * k, Y(hRC - 0.5), ww * k, (hRC - 0.9) * k, r() < 0.6 || (frente && j === centro), 0);
        x.strokeStyle = "#2f343a"; x.lineWidth = Math.max(2, 0.08 * k); x.strokeRect((cxm - ww / 2) * k, Y(hRC - 0.5), ww * k, (hRC - 0.9) * k);
      }
    }
    if (frente) faixa(hRC - 0.55, 0.2, "#e9e6df");
  } else {
    for (let j = 0; j < ncol; j++) {
      const cxm = (j + 0.5) * passo;
      if (frente && j === centro) {
        const dw = 1.5, dh = 2.7, x0 = (cxm - dw / 2) * k, y0 = Y(dh);
        x.fillStyle = "#efe6d3"; x.fillRect(x0 - 0.2 * k, Y(dh + 0.5), (dw + 0.4) * k, (dh + 0.5) * k);
        vidroG(x0, Y(dh + 0.35), dw * k, 0.3 * k, true, 0);
        x.fillStyle = "#4a2f1d"; x.fillRect(x0, y0, dw * k, dh * k);
        ex.fillStyle = "rgba(255,210,140,.9)"; ex.fillRect(x0, Y(dh + 0.35), dw * k, 0.3 * k);
      } else if (!lado || j % 2 === 0) {
        janela(cxm, 0, 1.1, 1.7, 0.85, "pedra");
      }
    }
  }
  if (est !== "vidro") { faixa(H - 0.38, 0.38, misturar(cor, "#ffffff", 0.5)); faixa(H - 0.42, 0.05, "rgba(0,0,0,.18)"); }
  else faixa(H - 0.5, 0.5, "#1b2733");
  const gg = x.createLinearGradient(0, ch * 0.75, 0, ch);
  gg.addColorStop(0, "rgba(40,30,20,0)"); gg.addColorStop(1, "rgba(40,30,20,.16)");
  x.fillStyle = gg; x.fillRect(0, ch * 0.75, cw, ch * 0.25);
  return { cor: c, luz: e, varandas, jan };
}

/** A planta de um nível: frações com soalho, átrio em xadrez, garagem com lugares, arrecadações; elevador e escadas. */
export function plantaCanvas(o: { W: number; D: number; zonas: readonly Zona[]; L: number; fpp: number; ex: number; ez: number; sx: number; sz: number; seed: number }): HTMLCanvasElement {
  const k = Math.min(30, 1024 / Math.max(o.W, o.D));
  const c = cv(o.W * k, o.D * k), x = c.getContext("2d")!;
  const X = (m: number) => (m + o.W / 2) * k, Z = (m: number) => (m + o.D / 2) * k;
  const r = rng(o.seed);
  x.fillStyle = "#ece6da"; x.fillRect(0, 0, c.width, c.height);
  const txt = (t: string, xm: number, zm: number, sz: number, corT?: string) => {
    x.font = `600 ${Math.round(sz * k)}px Inter, system-ui, sans-serif`;
    x.fillStyle = corT ?? "#22304a"; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(t.length > 26 ? `${t.slice(0, 25)}…` : t, X(xm), Z(zm));
  };
  for (const z of o.zonas) {
    x.save(); x.beginPath(); x.rect(X(z.x0), 0, (z.x1 - z.x0) * k, c.height); x.clip();
    const zc = 0.8, w = z.x1 - z.x0, cx = (z.x0 + z.x1) / 2;
    if (z.kind === "piso") {
      x.fillStyle = "#e4ddcf"; x.fillRect(X(z.x0), Z(-zc), w * k, 2 * zc * k);
      const nf = Math.ceil(o.fpp / 2), nb = Math.floor(o.fpp / 2), L = "ABCDEFGH";
      let li = 0;
      const fr = (x0: number, x1: number, z0: number, z1: number) => {
        x.fillStyle = ["#c99a68", "#bf8f5f", "#d2a676", "#b88a5c"][li % 4]!;
        x.fillRect(X(x0), Z(z0), (x1 - x0) * k, (z1 - z0) * k);
        x.strokeStyle = "rgba(80,50,20,.18)"; x.lineWidth = 1;
        for (let zz = z0; zz < z1; zz += 0.2) { x.beginPath(); x.moveTo(X(x0), Z(zz)); x.lineTo(X(x1), Z(zz)); x.stroke(); }
        txt(`${o.L}.º ${L[li++]}`, (x0 + x1) / 2, (z0 + z1) / 2 + (z0 > 0 ? 0.5 : -0.5), Math.min(1.1, (x1 - x0) * 0.2), "#3b2614");
      };
      for (let i = 0; i < nb; i++) fr(z.x0 + (i * w) / nb, z.x0 + ((i + 1) * w) / nb, -o.D / 2, -zc);
      for (let i = 0; i < nf; i++) fr(z.x0 + (i * w) / nf, z.x0 + ((i + 1) * w) / nf, zc, o.D / 2);
    } else if (z.kind === "hall") {
      for (let xx = z.x0, i = 0; xx < z.x1; xx += 0.6, i++) for (let zz = -o.D / 2, j = 0; zz < o.D / 2; zz += 0.6, j++) {
        x.fillStyle = (i + j) % 2 ? "#efe9dc" : "#ddd2bd"; x.fillRect(X(xx), Z(zz), 0.6 * k + 1, 0.6 * k + 1);
      }
      txt(z.nome, cx, o.D / 2 - 1.6, 0.8);
    } else if (z.kind === "garagem") {
      x.fillStyle = "#7d828a"; x.fillRect(X(z.x0), 0, w * k, c.height);
      for (let i = 0; i < 600; i++) { x.fillStyle = `rgba(255,255,255,${r() * 0.06})`; x.fillRect(X(z.x0) + r() * w * k, r() * c.height, 2, 2); }
      x.strokeStyle = "#f2f2ee"; x.lineWidth = Math.max(2, 0.1 * k);
      let n = 1;
      for (let xx = z.x0 + 0.3; xx + 2.5 <= z.x1; xx += 2.6) {
        x.strokeRect(X(xx), Z(o.D / 2 - 5.1), 2.5 * k, 5 * k); txt(String(n++), xx + 1.25, o.D / 2 - 0.7, 0.6, "#f2f2ee");
      }
      txt(z.nome, cx, 0, 0.8, "#ffffff");
    } else {
      x.fillStyle = "#d6d2ca"; x.fillRect(X(z.x0), 0, w * k, c.height);
      x.strokeStyle = "#8b8a86"; x.lineWidth = Math.max(1.5, 0.06 * k);
      for (let xx = z.x0 + 0.2; xx + 2 <= z.x1; xx += 2.2) { x.strokeRect(X(xx), Z(o.D / 2 - 3), 2 * k, 2.8 * k); x.strokeRect(X(xx), Z(-o.D / 2 + 0.2), 2 * k, 2.8 * k); }
      txt(z.nome, cx, 0, 0.8);
    }
    x.restore();
  }
  x.fillStyle = "#1f4fa3"; x.fillRect(X(o.ex - 1), Z(o.ez - 1.1), 2 * k, 2.2 * k); txt("Elevador", o.ex, o.ez, 0.42, "#ffffff");
  x.fillStyle = "#f4f1ea"; x.fillRect(X(o.sx - 1.3), Z(o.sz - 1.9), 2.6 * k, 3.8 * k);
  x.strokeStyle = "#8b8a86"; x.lineWidth = 1;
  for (let t = 0; t < 3.8; t += 0.28) { x.beginPath(); x.moveTo(X(o.sx - 1.3), Z(o.sz - 1.9 + t)); x.lineTo(X(o.sx + 1.3), Z(o.sz - 1.9 + t)); x.stroke(); }
  txt("Escadas", o.sx, o.sz, 0.42);
  x.strokeStyle = "rgba(20,30,50,.5)"; x.lineWidth = Math.max(2, 0.12 * k); x.strokeRect(1, 1, c.width - 2, c.height - 2);
  return c;
}

/** Texturas simples que se repetem: calçada, asfalto, telha, ardósia, cascalho; as janelas dos vizinhos e do elétrico (e as acesas). */
export function simplesCanvas(
  tipo: "calcada" | "asfalto" | "telha" | "ardosia" | "cascalho" | "vizinho" | "vizinho-e" | "bonde" | "bonde-e",
  seed: number,
): HTMLCanvasElement {
  const r = rng(seed);
  if (tipo === "vizinho" || tipo === "vizinho-e") {
    const s = 256, c = cv(s, s), x = c.getContext("2d")!, em = tipo === "vizinho-e";
    x.fillStyle = em ? "#000" : "#ffffff"; x.fillRect(0, 0, s, s);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const lit = r() < 0.35;
      if (em) { if (lit) { x.fillStyle = "rgba(255,205,140,.9)"; x.fillRect(i * 64 + 20, j * 64 + 18, 24, 30); } continue; }
      x.fillStyle = "#6f8199"; x.fillRect(i * 64 + 20, j * 64 + 18, 24, 30);
      x.fillStyle = "rgba(0,0,0,.12)"; x.fillRect(i * 64 + 18, j * 64 + 48, 28, 3);
    }
    return c;
  }
  if (tipo === "bonde" || tipo === "bonde-e") {
    const c = cv(512, 64), x = c.getContext("2d")!, em = tipo === "bonde-e";
    x.fillStyle = em ? "#000" : "#f4efe1"; x.fillRect(0, 0, 512, 64);
    for (let i = 0; i < 10; i++) { x.fillStyle = em ? "rgba(255,214,150,.95)" : "#2d3a48"; x.fillRect(18 + i * 49, 10, 38, 40); }
    if (!em) { x.fillStyle = "#ffc21a"; x.fillRect(0, 56, 512, 8); }
    return c;
  }
  if (tipo === "calcada") {
    const s = 512, c = cv(s, s), x = c.getContext("2d")!;
    x.fillStyle = "#d8d2c6"; x.fillRect(0, 0, s, s);
    x.fillStyle = "#2c2e33";
    for (let b = 0; b < 2; b++) {
      x.beginPath(); const y0 = 140 + b * 256; x.moveTo(0, y0);
      for (let xx = 0; xx <= s; xx += 8) x.lineTo(xx, y0 + Math.sin((xx / s) * Math.PI * 2) * 42);
      for (let xx = s; xx >= 0; xx -= 8) x.lineTo(xx, y0 + 34 + Math.sin((xx / s) * Math.PI * 2) * 42);
      x.fill();
    }
    x.strokeStyle = "rgba(110,100,85,.35)"; x.lineWidth = 1;
    for (let yy = 0; yy < s; yy += 11) for (let xx = ((yy / 11) % 2) * 6; xx < s; xx += 12) x.strokeRect(xx + r() * 2, yy + r() * 2, 10 + r() * 2, 9 + r() * 2);
    return c;
  }
  if (tipo === "asfalto") {
    const s = 256, c = cv(s, s), x = c.getContext("2d")!;
    x.fillStyle = "#4a4d53"; x.fillRect(0, 0, s, s);
    for (let i = 0; i < 3000; i++) { x.fillStyle = `rgba(${r() < 0.5 ? "255,255,255" : "0,0,0"},${r() * 0.08})`; x.fillRect(r() * s, r() * s, 2, 2); }
    x.fillStyle = "#ece9df"; x.fillRect(0, s * 0.5 - 2, s * 0.45, 4);
    return c;
  }
  if (tipo === "telha" || tipo === "ardosia") {
    const s = 256, c = cv(s, s), x = c.getContext("2d")!, tel = tipo === "telha";
    x.fillStyle = tel ? "#a8492a" : "#4b5561"; x.fillRect(0, 0, s, s);
    for (let row = 0; row < 8; row++) for (let i = 0; i < 8; i++) {
      const x0 = i * 32 + (row % 2) * 16, y0 = row * 32;
      x.fillStyle = tel ? misturar("#b4552f", "#8e3a20", r()) : misturar("#56616e", "#3f4954", r());
      x.beginPath();
      if (tel) x.ellipse(x0 + 16, y0 + 18, 15, 16, 0, 0, 7); else x.rect(x0 + 1, y0 + 1, 30, 30);
      x.fill();
      x.fillStyle = "rgba(0,0,0,.25)"; x.fillRect(x0, y0 + 28, 32, 4);
    }
    return c;
  }
  const s = 256, c = cv(s, s), x = c.getContext("2d")!;
  x.fillStyle = "#b9b6ae"; x.fillRect(0, 0, s, s);
  for (let i = 0; i < 4000; i++) { x.fillStyle = misturar("#d8d4ca", "#8d8a83", r()); x.fillRect(r() * s, r() * s, 2 + r() * 2, 2 + r() * 2); }
  return c;
}

/** O mapa de normais a partir da luminância de um canvas (Sobel; normalDe do protótipo): o relevo das janelas, frisos e calçada. */
export function normalDe(src: HTMLCanvasElement, forca: number, max = 1024): HTMLCanvasElement {
  const esc = Math.min(1, max / Math.max(src.width, src.height));
  const w = Math.max(2, Math.round(src.width * esc)), h = Math.max(2, Math.round(src.height * esc));
  const a = cv(w, h), ax = a.getContext("2d", { willReadFrequently: true })!;
  ax.filter = `blur(${esc < 0.75 ? 0.6 : 1.1}px)`; ax.drawImage(src, 0, 0, w, h); ax.filter = "none";
  const d = ax.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = (d[i * 4]! * 0.299 + d[i * 4 + 1]! * 0.587 + d[i * 4 + 2]! * 0.114) / 255;
  const lim = (v: number, z: number) => Math.max(0, Math.min(z, v));
  const at = (x: number, y: number) => L[lim(y, h - 1) * w + lim(x, w - 1)]!;
  const o = ax.createImageData(w, h), od = o.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * forca, ny = dy * forca, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * w + x) * 4;
    od[i] = (nx * 0.5 + 0.5) * 255; od[i + 1] = (ny * 0.5 + 0.5) * 255; od[i + 2] = (nz * 0.5 + 0.5) * 255; od[i + 3] = 255;
  }
  ax.putImageData(o, 0, 0);
  return a;
}

/** A sombra de contacto do prédio no chão (um retângulo desfocado; sombraContacto do protótipo). */
export function sombraContacto(W: number, D: number): HTMLCanvasElement {
  const pxm = 16, m = 5, w = Math.round((W + 2 * m) * pxm), h = Math.round((D + 2 * m) * pxm), c = cv(w, h), x = c.getContext("2d")!;
  x.filter = `blur(${Math.round(pxm * 1.4)}px)`;
  x.fillStyle = "rgba(0,0,0,.55)";
  x.fillRect(m * pxm - pxm * 0.6, m * pxm - pxm * 0.6, W * pxm + pxm * 1.2, D * pxm + pxm * 1.2);
  return c;
}
