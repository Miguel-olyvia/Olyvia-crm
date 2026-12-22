// Pôr as coisas onde o Claude as viu (22/12/2026): alinhar as paredes lidas, e pousar equipamentos e móveis no sítio deles, a caber e
// sem atravessar paredes nem portas. Regras puras, com testes; quem monta o edifício é regrasGerado.ts.
import {
  ESP_PAREDE, GRELHA_FINA, LARGURA_ABERTURA, LIMITES, cabeNoPiso, eAssento, eMesa, encostarObjeto, modeloPorId, novoObjeto, pegadaDoObjeto, sentarJunto,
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
  if (!m || m.tapete || eAssento(modelo)) return false;
  const f = pegadaDoObjeto({ modelo, rot }), meia = LARGURA_ABERTURA.porta / 2;
  return p.aberturas.some((a) => a.tipo === "porta" && Math.abs(a.x - x) < f.larg / 2 + meia - 0.05 && Math.abs(a.z - z) < f.prof / 2 + meia - 0.05);
};

/** Os desvios a experimentar, do mais perto para o mais longe (até `max` metros). */
function desvios(max: number): { x: number; z: number }[] {
  const n = Math.round(max / GRELHA_FINA), out: { x: number; z: number }[] = [];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if (Math.hypot(i, j) <= n) out.push({ x: i * GRELHA_FINA, z: j * GRELHA_FINA });
  return out.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
}
const PERTO = desvios(1), LONGE = desvios(2);

/** O sítio livre mais perto de (x, z), dentro da sala: encostado se o modelo se encosta. null: não cabe por perto. */
export function pousar(p: PisoC, sala: Ret, modelo: string, x: number, z: number, rot: Rot, ocupados: readonly Ocupante[] = [], longe = false): { x: number; z: number; rot: Rot } | null {
  const m = modeloPorId(modelo);
  if (!m) return null;
  // o que se encosta desliza primeiro ao longo da parede; só vai para o meio da sala se não houver parede livre perto
  for (const soEncostado of m.encosto ? [true, false] : [false]) for (const d of longe ? LONGE : PERTO) {
    for (const r of [rot, ((rot + 90) % 360) as Rot]) {
      const f = pegadaDoObjeto({ modelo, rot: r }), bx = ESP_PAREDE / 2 + f.larg / 2, bz = ESP_PAREDE / 2 + f.prof / 2;
      if (sala.x1 - sala.x0 < 2 * bx || sala.z1 - sala.z0 < 2 * bz) continue;
      const cx = Math.min(sala.x1 - bx, Math.max(sala.x0 + bx, x + d.x)), cz = Math.min(sala.z1 - bz, Math.max(sala.z0 + bz, z + d.z));
      const e = encostarObjeto(p, modelo, cx, cz, r), q = e.encostado ? e : { x: arred(cx), z: arred(cz), rot: r };
      if (soEncostado && !e.encostado) continue;
      if (q.x < sala.x0 || q.x > sala.x1 || q.z < sala.z0 || q.z > sala.z1) continue;
      if (cabeNoPiso(p, modelo, q.x, q.z, q.rot, { ocupantes: ocupados }) && !tapaPorta(p, modelo, q.x, q.z, q.rot)) return { x: q.x, z: q.z, rot: q.rot };
      if (e.encostado) break; // encostado, a rotação é a da parede: experimentar outra não muda nada
    }
  }
  return null;
}

export interface MovelNaSala { modelo: string; x: number; z: number; rot: Rot; sala: Ret }
/** Pousa os móveis que se viram: primeiro os que encostam, as mesas e o resto; as cadeiras no fim, à mesa. Devolve quantos não couberam. */
export function pousarMoveis(p: PisoC, moveis: readonly MovelNaSala[], ocupados: readonly Ocupante[]): { p: PisoC; faltaram: number } {
  const ordem = (m: MovelNaSala) => (eAssento(m.modelo) ? 3 : modeloPorId(m.modelo)?.encosto ? 0 : eMesa(m.modelo) ? 1 : 2);
  let faltaram = 0;
  for (const m of [...moveis].sort((a, b) => ordem(a) - ordem(b))) {
    if (p.objetos.length >= LIMITES.objetos) { faltaram++; continue; }
    const mesa = sentarJunto(p, m.modelo, m.x, m.z), onde = mesa && cabeNoPiso(p, m.modelo, mesa.x, mesa.z, mesa.rot, { ocupantes: ocupados }) ? mesa : pousar(p, m.sala, m.modelo, m.x, m.z, m.rot, ocupados);
    const o = onde ? novoObjeto(p, m.modelo, onde.x, onde.z, onde.rot) : null;
    // novoObjeto põe na grelha; o sítio encostado à parede ou à mesa é mais certo do que ela
    if (o && onde) p = { ...p, objetos: [...p.objetos, { ...o, x: onde.x, z: onde.z }] }; else faltaram++;
  }
  return { p, faltaram };
}
