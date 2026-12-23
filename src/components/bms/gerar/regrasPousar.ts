// Pôr as coisas onde o Claude as viu (22/12/2026): alinhar as paredes lidas, e pousar equipamentos e móveis no sítio deles, a caber e
// sem atravessar paredes nem portas. Regras puras, com testes; quem monta o edifício é regrasGerado.ts.
import {
  ESP_PAREDE, GRELHA_FINA, LIMITES, cabeNoPiso, eAssento, eMesa, encostarObjeto, medidasDoVao, modeloPorId, novoObjeto, pegadaDoObjeto, sentarJunto,
  type Ocupante, type PisoC, type Ret, type Rot,
} from "../tresd/regrasConstrucao";

export const LADOS = ["baixo", "cima", "esquerda", "direita"] as const;
/** Para onde fica virado um modelo: com rot 0 a frente é para baixo (z a crescer); 90, para a esquerda. */
export const rotDoLado = (l: string | undefined): Rot => (l === "esquerda" ? 90 : l === "cima" ? 180 : l === "direita" ? 270 : 0);

const arred = (v: number) => Math.round(v * 100) / 100;
/**
 * As linhas de parede que são a mesma (duas salas medidas em separado nunca dão exatamente o mesmo número) juntam-se numa só, e essa
 * é que se arredonda ao `passo`. Devolve onde fica cada valor.
 */
export function alinhar(valores: readonly number[], junta: number, passo: number): (v: number) => number {
  const ord = [...new Set(valores)].sort((a, b) => a - b), novo = new Map<number, number>();
  for (let i = 0; i < ord.length; ) {
    let j = i;
    while (j + 1 < ord.length && ord[j + 1]! - ord[i]! <= junta + 1e-9) j++;
    const grupo = ord.slice(i, j + 1), pesos = grupo.map((g) => valores.filter((v) => v === g).length);
    const meio = grupo.reduce((t, g, k) => t + g * pesos[k]!, 0) / pesos.reduce((a, b) => a + b, 0);
    for (const g of grupo) novo.set(g, arred(Math.round(meio / passo) * passo));
    i = j + 1;
  }
  return (v) => novo.get(v) ?? arred(Math.round(v / passo) * passo);
}

/** Um ponto lido numa sala, na sala já arrumada: à mesma parte dela, e dentro. */
export function pontoNaSala(lida: { x: number; z: number; larg: number; prof: number }, feita: Ret, x: number, z: number): { x: number; z: number } {
  const p = (v: number, a: number, l: number, b0: number, b1: number) => b0 + Math.min(1, Math.max(0, (v - a) / l)) * (b1 - b0);
  return { x: p(x, lida.x, lida.larg, feita.x0, feita.x1), z: p(z, lida.z, lida.prof, feita.z0, feita.z1) };
}

const tapaPorta = (p: PisoC, modelo: string, x: number, z: number, rot: Rot): boolean => {
  const m = modeloPorId(modelo);
  // um cartaz ou um autocolante pode estar na própria porta
  if (!m || m.tapete || eAssento(modelo) || (m.encosto && m.prof <= 0.06)) return false;
  const f = pegadaDoObjeto({ modelo, rot });
  return p.aberturas.some((a) => a.tipo === "porta" && Math.abs(a.x - x) < f.larg / 2 + medidasDoVao(a).larg / 2 - 0.05 && Math.abs(a.z - z) < f.prof / 2 + medidasDoVao(a).larg / 2 - 0.05);
};

/** Os desvios a experimentar, do mais perto para o mais longe (até `max` metros). */
function desvios(max: number): { x: number; z: number }[] {
  const n = Math.round(max / GRELHA_FINA), out: { x: number; z: number }[] = [];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if (Math.hypot(i, j) <= n) out.push({ x: i * GRELHA_FINA, z: j * GRELHA_FINA });
  return out.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
}
const PERTO = desvios(1), LONGE = desvios(2);

/** O sítio livre mais perto de (x, z), dentro da sala: encostado se o modelo se encosta. null: não cabe por perto. */
export function pousar(p: PisoC, sala: Ret, modelo: string, x: number, z: number, rot: Rot, ocupados: readonly Ocupante[] = [], longe = false, /** Se pode ficar virado para outro lado para caber: o que se viu de perto, não. */ roda = true): { x: number; z: number; rot: Rot } | null {
  const m = modeloPorId(modelo);
  if (!m) return null;
  // o que se encosta desliza primeiro ao longo da parede; só vai para o meio da sala se não houver parede livre perto
  // e o que não pode rodar procura primeiro uma parede para o lado de que já está virado
  for (const [soEncostado, direito] of m.encosto ? (roda ? [[true, false], [false, false]] : [[true, true], [true, false], [false, false]]) : [[false, false]]) for (const d of longe ? LONGE : PERTO) {
    for (const r of roda ? [rot, ((rot + 90) % 360) as Rot] : [rot]) {
      const f = pegadaDoObjeto({ modelo, rot: r }), bx = ESP_PAREDE / 2 + f.larg / 2, bz = ESP_PAREDE / 2 + f.prof / 2;
      if (sala.x1 - sala.x0 < 2 * bx || sala.z1 - sala.z0 < 2 * bz) continue;
      const cx = Math.min(sala.x1 - bx, Math.max(sala.x0 + bx, x + d.x)), cz = Math.min(sala.z1 - bz, Math.max(sala.z0 + bz, z + d.z));
      const e = encostarObjeto(p, modelo, cx, cz, r), q = e.encostado ? e : { x: arred(cx), z: arred(cz), rot: r };
      if ((soEncostado && !e.encostado) || (direito && e.rot !== r)) continue;
      if (q.x < sala.x0 || q.x > sala.x1 || q.z < sala.z0 || q.z > sala.z1) continue;
      if (cabeNoPiso(p, modelo, q.x, q.z, q.rot, { ocupantes: ocupados }) && !tapaPorta(p, modelo, q.x, q.z, q.rot)) return { x: q.x, z: q.z, rot: q.rot };
      if (e.encostado) break; // encostado, a rotação é a da parede: experimentar outra não muda nada
    }
  }
  return null;
}

/** Quanto da pegada de uma coisa fica por cima das que já lá estão (0 a 1). */
function porCima(p: PisoC, modelo: string, x: number, z: number, rot: Rot, ocupados: readonly Ocupante[]): number {
  const f = pegadaDoObjeto({ modelo, rot }), senta = eAssento(modelo);
  const outras = [...p.objetos.filter((o) => !modeloPorId(o.modelo)?.tapete && !(senta && eMesa(o.modelo)) && !(eMesa(modelo) && eAssento(o.modelo))).map((o) => ({ x: o.x, z: o.z, ...pegadaDoObjeto(o) })), ...ocupados];
  return outras.reduce((t, o) => t + Math.max(0, Math.min(x + f.larg / 2, o.x + o.larg / 2) - Math.max(x - f.larg / 2, o.x - o.larg / 2)) * Math.max(0, Math.min(z + f.prof / 2, o.z + o.prof / 2) - Math.max(z - f.prof / 2, o.z - o.prof / 2)), 0) / Math.max(0.01, f.larg * f.prof);
}
/** Até onde uma coisa vista de perto pode tocar na do lado: as medidas a olho falham por uns centímetros, e ela está mesmo lá. */
const TOCA = 0.35;
/** Onde fica uma coisa que se viu com o tamanho certo: onde se viu, encostada se é de encostar, dentro da sala. */
function pousarExato(p: PisoC, m: MovelNaSala, ocupados: readonly Ocupante[]): { x: number; z: number; rot: Rot } | null {
  const md = modeloPorId(m.modelo);
  if (!md) return null;
  const dentro = (x: number, z: number, rot: Rot) => {
    const f = pegadaDoObjeto({ modelo: m.modelo, rot }), eixo = (v: number, a: number, b: number, l: number) => { const meia = l / 2 + ESP_PAREDE / 2; return b - a < 2 * meia ? (a + b) / 2 : Math.min(b - meia, Math.max(a + meia, v)); };
    return { x: arred(eixo(x, m.sala.x0, m.sala.x1, f.larg)), z: arred(eixo(z, m.sala.z0, m.sala.z1, f.prof)), rot };
  };
  const e = md.encosto ? encostarObjeto(p, m.modelo, m.x, m.z, m.rot) : null;
  // encosta-se à parede por trás dela, não à do lado
  const c = e?.encostado && e.rot === m.rot ? dentro(e.x, e.z, e.rot) : dentro(m.x, m.z, m.rot);
  if (md.tapete) return c;
  const paredes = { ...p, objetos: [] }, cabe = cabeNoPiso(paredes, m.modelo, c.x, c.z, c.rot) && !tapaPorta(p, m.modelo, c.x, c.z, c.rot);
  if (cabe && cabeNoPiso(p, m.modelo, c.x, c.z, c.rot, { ocupantes: ocupados })) return c;
  const perto = pousar(p, m.sala, m.modelo, c.x, c.z, c.rot, ocupados, false, false);
  if (perto && Math.hypot(perto.x - c.x, perto.z - c.z) <= 0.4) return perto;
  return cabe && porCima(p, m.modelo, c.x, c.z, c.rot, ocupados) <= TOCA ? c : perto;
}

export interface MovelNaSala { modelo: string; x: number; z: number; rot: Rot; sala: Ret; /** Viu-se de perto, com o tamanho certo. */ exato?: boolean }
/** Onde uma coisa se viu, e quanto andou para caber. */
export type Desviado = Ret & { dx: number; dz: number };
/**
 * Pousa os móveis que se viram: primeiro os que encostam, as mesas e o resto; depois as cadeiras, à mesa; no fim, o que está em cima
 * dos outros. Devolve quantos não couberam e quanto se desviou o que estava num ponto (o que está em cima vai atrás).
 */
export function pousarMoveis(p: PisoC, moveis: readonly MovelNaSala[], ocupados: readonly Ocupante[], /** Os equipamentos que se desviaram: o que tinham em cima vai atrás. */ desviados: readonly Desviado[] = []): { p: PisoC; faltaram: number; desvio: (x: number, z: number) => { x: number; z: number } } {
  const ordem = (m: MovelNaSala) => (m.exato && modeloPorId(m.modelo)?.tapete ? 4 : eAssento(m.modelo) ? 3 : modeloPorId(m.modelo)?.encosto ? 0 : eMesa(m.modelo) ? 1 : 2);
  const mexidos: Desviado[] = [...desviados];
  const desvio = (x: number, z: number) => { const h = mexidos.find((q) => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1); return { x: h?.dx ?? 0, z: h?.dz ?? 0 }; };
  let faltaram = 0;
  for (const m of [...moveis].sort((a, b) => ordem(a) - ordem(b))) {
    if (p.objetos.length >= LIMITES.objetos) { faltaram++; continue; }
    if (m.exato) {
      const f = pegadaDoObjeto(m), solto = !!modeloPorId(m.modelo)?.tapete, d = solto ? desvio(m.x, m.z) : { x: 0, z: 0 }, s = eAssento(m.modelo) ? sentarJunto(p, m.modelo, m.x, m.z) : null;
      const q = s && s.rot === m.rot && Math.hypot(s.x - m.x, s.z - m.z) < 0.45 && cabeNoPiso(p, m.modelo, s.x, s.z, s.rot, { ocupantes: ocupados }) ? s : pousarExato(p, { ...m, x: m.x + d.x, z: m.z + d.z }, ocupados), o = q ? novoObjeto(p, m.modelo, q.x, q.z, q.rot) : null;
      if (!o || !q) { faltaram++; continue; }
      p = { ...p, objetos: [...p.objetos, { ...o, x: arred(q.x), z: arred(q.z) }] };
      if (!solto) mexidos.push({ x0: m.x - f.larg / 2, x1: m.x + f.larg / 2, z0: m.z - f.prof / 2, z1: m.z + f.prof / 2, dx: q.x - m.x, dz: q.z - m.z });
      continue;
    }
    const mesa = sentarJunto(p, m.modelo, m.x, m.z), onde = mesa && cabeNoPiso(p, m.modelo, mesa.x, mesa.z, mesa.rot, { ocupantes: ocupados }) ? mesa : pousar(p, m.sala, m.modelo, m.x, m.z, m.rot, ocupados);
    const o = onde ? novoObjeto(p, m.modelo, onde.x, onde.z, onde.rot) : null;
    // novoObjeto põe na grelha; o sítio encostado à parede ou à mesa é mais certo do que ela
    if (o && onde) p = { ...p, objetos: [...p.objetos, { ...o, x: onde.x, z: onde.z }] }; else faltaram++;
  }
  return { p, faltaram, desvio };
}
