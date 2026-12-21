// BMLar Beta (21/12/2026): «Ver a viver» no modo Construir: pessoas que andam pelo edifício como nos jogos de vida. Cada pessoa vive
// numa sala: vai até um sítio com interesse (a frente de uma secretária, de um balcão, de um frigorífico), fica lá uns segundos
// virada para ele e segue; de vez em quando passa por uma porta para a sala ao lado. Puro (sem three nem React): o 3D só lê as
// posições. As pessoas são de enfeite: não se gravam.
import { modeloPorId } from "./catalogo";
import type { PisoC, SalaC } from "./regrasConstrucao";

export interface Ponto2 { x: number; z: number }
export interface Visual { roupa: string; calca: string; cabelo: string }
export interface Pessoa {
  id: string;
  salaId: string;
  x: number;
  z: number;
  /** Para onde está virada (radianos, rotação em y: 0 olha para z positivo). */
  ang: number;
  /** Os pontos que ainda tem de percorrer (o último é o destino). */
  caminho: Ponto2[];
  /** Segundos que ainda fica parada (no destino). */
  espera: number;
  /** Para onde se vira quando chega (a frente do que foi ver), ou null. */
  olhar: number | null;
  tecnico: boolean;
  visual: Visual;
  /** A andar agora (para o balançar dos passos). */
  anda: boolean;
}

/** Metros por segundo a andar. */
export const VELOCIDADE = 1.1;
/** A folga das paredes por dentro de uma sala. */
const MARGEM = 0.35;
/** No máximo, quantas pessoas num piso (cada uma é desenhada à parte). */
export const MAX_PESSOAS = 14;

const ROUPAS = ["#3E6FB0", "#C8553D", "#5E8C61", "#E0B043", "#7B5EA7", "#2F3A4A", "#D97A9A", "#4A9DB5"];
const CALCAS = ["#2E3440", "#3B4A63", "#6B5442", "#55585E"];
const CABELOS = ["#2B1D14", "#6B4226", "#C99A5B", "#1C1C1C", "#9A5A35", "#D8C7A8"];

/** Um gerador de números aleatórios com semente (as mesmas pessoas para o mesmo piso, nos testes e entre desenhos). */
export function aleatorio(semente: number): () => number {
  let s = semente >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

const dentro = (s: SalaC, x: number, z: number) => x > s.x && x < s.x + s.larg && z > s.z && z < s.z + s.prof;
const prender = (s: SalaC, x: number, z: number): Ponto2 => ({
  x: Math.min(s.x + s.larg - MARGEM, Math.max(s.x + MARGEM, x)),
  z: Math.min(s.z + s.prof - MARGEM, Math.max(s.z + MARGEM, z)),
});

/** Os sítios com interesse de uma sala: a frente de cada objeto (virado para ele). Sem objetos, uns pontos soltos. */
export function sitiosDaSala(p: PisoC, s: SalaC): { x: number; z: number; olhar: number | null }[] {
  const out: { x: number; z: number; olhar: number | null }[] = [];
  for (const o of p.objetos) {
    if (!dentro(s, o.x, o.z)) continue;
    const m = modeloPorId(o.modelo);
    if (!m || m.tapete) continue;
    const r = (o.rot * Math.PI) / 180;
    // a frente de um objeto com rot 0 é z positivo; roda com ele (a rotação no 3D é -rot em y)
    const fx = -Math.sin(r), fz = Math.cos(r);
    const meio = (o.rot % 180 === 0 ? m.prof : m.larg) / 2 + 0.45;
    const q = prender(s, o.x + fx * meio, o.z + fz * meio);
    out.push({ ...q, olhar: Math.atan2(o.x - q.x, o.z - q.z) });
  }
  if (out.length < 2) {
    out.push({ ...prender(s, s.x + s.larg * 0.3, s.z + s.prof * 0.4), olhar: null });
    out.push({ ...prender(s, s.x + s.larg * 0.7, s.z + s.prof * 0.6), olhar: null });
  }
  return out;
}

/** Meio metro para dentro de uma sala a partir de uma porta numa das suas paredes (de lado, se a parede é em x; de frente, em z). */
function entrar(s: SalaC, porta: Ponto2): Ponto2 {
  const naParedeX = Math.abs(porta.x - s.x) < 0.05 || Math.abs(porta.x - (s.x + s.larg)) < 0.05;
  const dx = naParedeX ? Math.sign(s.x + s.larg / 2 - porta.x) * 0.5 : 0, dz = naParedeX ? 0 : Math.sign(s.z + s.prof / 2 - porta.z) * 0.5;
  return prender(s, porta.x + dx, porta.z + dz);
}

/** As portas que ligam duas salas: o ponto da porta e um ponto de cada lado (meio metro para dentro de cada sala). */
export function passagens(p: PisoC): { a: string; b: string; porta: Ponto2; ladoA: Ponto2; ladoB: Ponto2 }[] {
  const out: { a: string; b: string; porta: Ponto2; ladoA: Ponto2; ladoB: Ponto2 }[] = [];
  for (const ab of p.aberturas) {
    if (ab.tipo !== "porta") continue;
    const perto = (s: SalaC) => ab.x >= s.x - 0.05 && ab.x <= s.x + s.larg + 0.05 && ab.z >= s.z - 0.05 && ab.z <= s.z + s.prof + 0.05;
    const salas = p.salas.filter(perto);
    for (let i = 0; i < salas.length; i++) for (let j = i + 1; j < salas.length; j++) {
      const sa = salas[i]!, sb = salas[j]!;
      out.push({ a: sa.id, b: sb.id, porta: { x: ab.x, z: ab.z }, ladoA: entrar(sa, ab), ladoB: entrar(sb, ab) });
    }
  }
  return out;
}

/** Quantas pessoas numa sala, pelo tamanho: 1 até 6 m², 2 até 15 m², 3 a partir daí. */
export const pessoasPorSala = (s: SalaC) => { const a = s.larg * s.prof; return a < 6 ? 1 : a < 15 ? 2 : 3; };

/** As pessoas de um piso, cada uma num sítio com interesse da sua sala. */
export function pessoasIniciais(p: PisoC, semente = 7): Pessoa[] {
  const rnd = aleatorio(semente);
  const out: Pessoa[] = [];
  for (const s of p.salas) {
    const sitios = sitiosDaSala(p, s);
    for (let i = 0; i < pessoasPorSala(s) && out.length < MAX_PESSOAS; i++) {
      const q = sitios[Math.floor(rnd() * sitios.length)]!;
      out.push({
        id: `${s.id}:${i}`, salaId: s.id, x: q.x, z: q.z, ang: q.olhar ?? rnd() * Math.PI * 2, caminho: [], espera: 1 + rnd() * 4,
        // os técnicos de farda são só os verdadeiros (com check-in, fase C): quem vive na sala nunca vai de farda
        olhar: q.olhar, tecnico: (rnd(), false), anda: false,
        visual: { roupa: ROUPAS[Math.floor(rnd() * ROUPAS.length)]!, calca: CALCAS[Math.floor(rnd() * CALCAS.length)]!, cabelo: CABELOS[Math.floor(rnd() * CABELOS.length)]! },
      });
    }
  }
  return out;
}

/** O passo seguinte de uma pessoa: escolhe outro sítio (às vezes noutra sala, pela porta) e põe o caminho. */
function proximoDestino(p: PisoC, pe: Pessoa, rnd: () => number, portas: ReturnType<typeof passagens>): void {
  const daqui = portas.filter((q) => q.a === pe.salaId || q.b === pe.salaId);
  if (daqui.length && rnd() < 0.3) {
    const q = daqui[Math.floor(rnd() * daqui.length)]!;
    const [meu, outro, outraSala] = q.a === pe.salaId ? [q.ladoA, q.ladoB, q.b] : [q.ladoB, q.ladoA, q.a];
    const s2 = p.salas.find((s) => s.id === outraSala);
    if (s2) {
      const sitios = sitiosDaSala(p, s2), alvo = sitios[Math.floor(rnd() * sitios.length)]!;
      pe.caminho = [meu, q.porta, outro, { x: alvo.x, z: alvo.z }];
      pe.olhar = alvo.olhar;
      pe.salaId = outraSala;
      return;
    }
  }
  const s = p.salas.find((i) => i.id === pe.salaId);
  if (!s) return;
  const sitios = sitiosDaSala(p, s), alvo = sitios[Math.floor(rnd() * sitios.length)]!;
  pe.caminho = [{ x: alvo.x, z: alvo.z }];
  pe.olhar = alvo.olhar;
}

/**
 * Faz andar as pessoas `dt` segundos (muda-as no sítio: corre em cada quadro). Quem está parado espera; quem acabou de esperar
 * escolhe outro destino; quem anda vai a VELOCIDADE pelo caminho e vira-se para onde vai. Quem ficou sem sala (apagada) sai da lista.
 */
export function passoDaVida(p: PisoC, pessoas: Pessoa[], dt: number, rnd: () => number): Pessoa[] {
  const portas = passagens(p);
  const salas = new Set(p.salas.map((s) => s.id));
  const vivas = pessoas.filter((pe) => salas.has(pe.salaId));
  const d = Math.min(dt, 0.1); // um separador escondido não faz ninguém saltar meio edifício
  for (const pe of vivas) {
    if (!pe.caminho.length) {
      pe.anda = false;
      if (pe.olhar != null) pe.ang = virar(pe.ang, pe.olhar, d * 6);
      pe.espera -= d;
      if (pe.espera <= 0) { proximoDestino(p, pe, rnd, portas); pe.espera = 2 + rnd() * 5; }
      continue;
    }
    const alvo = pe.caminho[0]!;
    const dx = alvo.x - pe.x, dz = alvo.z - pe.z, dist = Math.hypot(dx, dz);
    const passo = VELOCIDADE * d;
    pe.anda = true;
    if (dist <= passo) { pe.x = alvo.x; pe.z = alvo.z; pe.caminho.shift(); continue; }
    pe.x += (dx / dist) * passo;
    pe.z += (dz / dist) * passo;
    pe.ang = virar(pe.ang, Math.atan2(dx, dz), d * 10);
  }
  return vivas;
}

/** Vira um ângulo para outro pelo lado mais curto, no máximo `max` radianos. */
function virar(de: number, para: number, max: number): number {
  let dif = ((para - de + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (Math.abs(dif) > max) dif = Math.sign(dif) * max;
  return de + dif;
}
