// As cores do dia no planeta da Olyvia: amanhece na entrada, passa o dia com o scroll e é noite à porta de casa (o login).
import * as THREE from "three";

export interface Hora { topo: THREE.Color; meio: THREE.Color; horizonte: THREE.Color; sol: THREE.Color; ceu: THREE.Color; chao: THREE.Color; orla: THREE.Color; nuvem: THREE.Color; nuvemSombra: THREE.Color; dir: THREE.Vector3; noite: number; discoY: number }
const h = (t: number, topo: string, meio: string, horizonte: string, sol: string, fs: number, ceu: string, chao: string, orla: string, nuvem: string, nuvemSombra: string, dir: [number, number, number], noite: number, discoY: number) =>
  ({ t, v: { topo: new THREE.Color(topo), meio: new THREE.Color(meio), horizonte: new THREE.Color(horizonte), sol: new THREE.Color(sol).multiplyScalar(fs), ceu: new THREE.Color(ceu), chao: new THREE.Color(chao), orla: new THREE.Color(orla), nuvem: new THREE.Color(nuvem), nuvemSombra: new THREE.Color(nuvemSombra), dir: new THREE.Vector3(...dir).normalize(), noite, discoY } satisfies Hora });

const HORAS = [
  h(0.0, "#8f86ea", "#f0b4e4", "#ffe2cf", "#ffd9bd", 0.82, "#a79bee", "#c08cc6", "#ffd3e6", "#ffeef0", "#c9a2e6", [-0.75, 0.62, 0.55], 0.0, 0.10),
  h(0.3, "#7fa4ff", "#b9ccff", "#fdf0ff", "#fff2dd", 0.8, "#aebcf7", "#b6a0dd", "#ffffff", "#ffffff", "#b9b8f2", [-0.45, 0.95, 0.5], 0.0, 0.52),
  h(0.55, "#8a90f5", "#cfc2ff", "#ffe9e0", "#ffeacb", 0.82, "#b3aef2", "#bb98d6", "#fff1e0", "#fff7f4", "#b9a8ee", [0.1, 0.95, 0.6], 0.0, 0.55),
  h(0.8, "#5a45c4", "#f08fb4", "#ffc48f", "#ffb27d", 0.95, "#8f7be0", "#b56c9e", "#ffb88f", "#ffd2c4", "#9a74d0", [0.8, 0.5, 0.5], 0.25, 0.08),
  h(1.0, "#120833", "#33197a", "#8a53d6", "#b3b0ff", 0.66, "#7564d6", "#4c2f94", "#b9a6ff", "#a48df0", "#43299a", [0.55, 0.8, 0.35], 1.0, -0.4),
];

const novaHora = (): Hora => ({ ...HORAS[0].v, topo: new THREE.Color(), meio: new THREE.Color(), horizonte: new THREE.Color(), sol: new THREE.Color(), ceu: new THREE.Color(), chao: new THREE.Color(), orla: new THREE.Color(), nuvem: new THREE.Color(), nuvemSombra: new THREE.Color(), dir: new THREE.Vector3() });
const guardada = novaHora();
/** A hora do dia no momento `t` (0 amanhecer, 1 noite). Devolve sempre o mesmo objeto. */
export function horaDoDia(t: number): Hora {
  const x = Math.min(1, Math.max(0, t));
  let i = 0; while (i < HORAS.length - 2 && x > HORAS[i + 1].t) i++;
  const a = HORAS[i], b = HORAS[i + 1], bruto = (x - a.t) / (b.t - a.t), k = bruto * bruto * (3 - 2 * bruto);
  for (const c of ["topo", "meio", "horizonte", "sol", "ceu", "chao", "orla", "nuvem", "nuvemSombra"] as const) guardada[c].lerpColors(a.v[c], b.v[c], k);
  guardada.dir.lerpVectors(a.v.dir, b.v.dir, k).normalize();
  guardada.noite = a.v.noite + (b.v.noite - a.v.noite) * k; guardada.discoY = a.v.discoY + (b.v.discoY - a.v.discoY) * k;
  return guardada;
}
