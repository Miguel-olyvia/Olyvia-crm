// Ajuda dos testes da vista de pré-visualização: uma câmara pinhole (a do three, perspetiva simétrica) calculada à parte da função que se testa.
// Só usa a posição e o alvo da câmara (não os ângulos), por isso confirma o resultado de enquadrarCaixa e de cenaDoProduto em vez de repetir a sua conta.
export type Ponto = readonly [number, number, number];
const sub = (a: Ponto, b: Ponto): Ponto => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Ponto, b: Ponto): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cruz = (a: Ponto, b: Ponto): Ponto => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Ponto): Ponto => { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n]; };

export interface PontoNoEcra { x: number; y: number; profundidade: number }
/** Onde um ponto do mundo cai no ecrã (coordenadas normalizadas, -1 a 1) para uma câmara em `pos` a olhar para `alvo`, com o fov vertical dado e o aspeto largura/altura. */
export function projetar(p: Ponto, pos: Ponto, alvo: Ponto, fovGraus: number, aspeto = 1): PontoNoEcra {
  const f = norm(sub(alvo, pos)), r = norm(cruz(f, [0, 1, 0])), u = cruz(r, f);
  const rel = sub(p, pos), z = dot(rel, f), tanV = Math.tan((fovGraus * Math.PI) / 360), tanH = tanV * aspeto;
  return { x: dot(rel, r) / (z * tanH), y: dot(rel, u) / (z * tanV), profundidade: z };
}

/** Os 8 cantos de uma caixa (centro e meias-medidas, em m). */
export function cantos(centro: Ponto, meia: Ponto): Ponto[] {
  const r: Ponto[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) r.push([centro[0] + sx * meia[0], centro[1] + sy * meia[1], centro[2] + sz * meia[2]]);
  return r;
}

/** O segmento a-b toca a caixa (centro e meias-medidas)? Teste das lajes, eixo a eixo. */
export function segmentoTocaCaixa(a: Ponto, b: Ponto, centro: Ponto, meia: Ponto): boolean {
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i]! - a[i]!, lo = centro[i]! - meia[i]!, hi = centro[i]! + meia[i]!;
    if (Math.abs(d) < 1e-12) { if (a[i]! < lo || a[i]! > hi) return false; continue; }
    const ta = (lo - a[i]!) / d, tb = (hi - a[i]!) / d;
    t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
    if (t0 > t1) return false;
  }
  return true;
}
