// BMG-Services (fase 1): a posição do sol para a luz da maquete 3D, portada do protótipo (j3x.js: posSol, horaAgora, dataDaHora,
// dirSol). Sem three.js: só números, para se poder testar e para o ecrã da ficha não carregar o 3D só por causa disto.
// Convenção da cena: norte = −z, este = +x (a fachada principal fica virada a sul, +z).

/** Lisboa: a referência quando o edifício não tem coordenadas. */
export const LISBOA = { lat: 38.7223, lng: -9.1393 } as const;

const R = Math.PI / 180;

/**
 * Elevação e azimute do sol (graus) numa data e local. Aproximação de baixa precisão (~0,5°), a do protótipo: chega para a luz.
 * `az` em graus a partir do norte, no sentido dos ponteiros do relógio (90 = este, 180 = sul).
 */
export function posSol(data: Date, lat: number, lng: number): { el: number; az: number } {
  const n = data.getTime() / 864e5 + 2440587.5 - 2451545;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * R;
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R;
  const eps = (23.439 - 4e-7 * n) * R;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = (((18.697374558 + 24.06570982441908 * n) % 24) + 24) % 24;
  const ha = (gmst * 15 + lng) * R - ra;
  const la = lat * R;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { el: el / R, az: (az / R + 360) % 360 };
}

const limitar = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** A hora do controlo (6h–22h, em quartos de hora) para agora. */
export function horaAgora(agora: Date = new Date()): number {
  return limitar(agora.getHours() + Math.round(agora.getMinutes() / 15) / 4, 6, 22);
}

/** A data de hoje à hora `h` (decimal: 14.25 = 14:15), na hora local. */
export function dataDaHora(h: number, base: Date = new Date()): Date {
  const d = new Date(base);
  d.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0);
  return d;
}

/** «14:15» para 14.25. */
export function horaTexto(h: number): string {
  const hh = Math.floor(h);
  const mm = Math.round((h % 1) * 60) % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** A direção (vetor unitário x, y, z da cena) do sol com elevação e azimute em graus. */
export function dirSol(el: number, az: number): [number, number, number] {
  const ce = Math.cos(el * R);
  return [ce * Math.sin(az * R), Math.sin(el * R), -ce * Math.cos(az * R)];
}

/** Passo suave (smoothstep) de a para b. */
export function passoSuave(a: number, b: number, x: number): number {
  const t = limitar((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export interface LuzDoDia {
  /** Elevação do sol (graus; negativa de noite). */
  el: number;
  az: number;
  /** 0 = noite, 1 = dia pleno. */
  dia: number;
  /** 0 = dia, 1 = noite fechada (as janelas acendem-se). */
  noite: number;
  /** Direção da luz principal (o sol, ou a lua de noite). */
  direcao: [number, number, number];
  /** Intensidade da luz direcional. */
  intensidade: number;
  /** Cor da luz direcional (#rrggbb): laranja ao nascer/pôr, branca a meio do dia, azulada de noite. */
  cor: string;
  /** Intensidade da luz ambiente (hemisfério). */
  ambiente: number;
  /** «Sol a 42° de altura», «Crepúsculo» ou «Noite». */
  descricao: string;
}

function misturarHex(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i]! - v) * limitar(t, 0, 1)).toString(16).padStart(2, "0")).join("")}`;
}

/** A luz da cena para a hora `h` de hoje no local (aplicarHora do protótipo, sem three.js). */
export function luzDoDia(h: number, lat: number = LISBOA.lat, lng: number = LISBOA.lng, base: Date = new Date()): LuzDoDia {
  const { el, az } = posSol(dataDaHora(h, base), lat, lng);
  const dia = passoSuave(-6, 6, el);
  const noite = 1 - passoSuave(-7, 3, el);
  const baixo = 1 - passoSuave(2, 28, el);
  const lua = el < -2;
  const direcao = lua ? dirSol(38, (az + 180) % 360) : dirSol(Math.max(el, 4), az);
  return {
    el, az, dia, noite, direcao,
    intensidade: lua ? 0.32 : 2.15 * passoSuave(-1, 12, el) + 0.05,
    cor: lua ? "#9fb6ff" : misturarHex("#ffa860", "#fff2de", 1 - baixo),
    ambiente: 0.22 + 0.38 * dia,
    descricao: el > 0 ? `Sol a ${Math.round(el)}° de altura` : el > -6 ? "Crepúsculo" : "Noite",
  };
}
