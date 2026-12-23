// O que está em cima de uma coisa fica mesmo em cima dela (23/12/2026, Rúben: «coisas fora do sítio», «melhorar sem comprometer o custo»).
// As coisas de cima e os móveis são medidos a olho, cada um por si: uma garrafa ficava com metade fora da mesa, ou a flutuar um palmo
// acima do tampo, e um aparador que rodou para caber deixava no ar o que tinha em cima. Aqui só se fazem contas: não se pede nada ao
// Claude. Serve ao gerar e para arrumar um 3D já feito. Regras puras, com testes.
import { cabeNoPiso, modeloPorId, pegadaDoObjeto, rotDoAtivo, type Construcao, type ObjetoC, type PisoC, type Ret, type Rot } from "../tresd/regrasConstrucao";
import { meiaCaixa, usarAMedida, type AMedida } from "../tresd/regrasAMedida";
import { idModeloDoAtivo } from "../tresd/modeloDoAtivo";
import { nivelDoPiso, posicaoGravada, type AtivoPlanta } from "../tresd/regrasPlanta";

const arred = (v: number) => Math.round(v * 100) / 100;
const comum = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
const areaComum = (a: Ret, b: Ret) => comum(a.x0, a.x1, b.x0, b.x1) * comum(a.z0, a.z1, b.z0, b.z1);
const area = (r: Ret) => (r.x1 - r.x0) * (r.z1 - r.z0);
type Posto = Pick<ObjetoC, "modelo" | "x" | "z" | "rot">;
const retDe = (o: Posto): Ret => { const f = pegadaDoObjeto(o); return { x0: o.x - f.larg / 2, x1: o.x + f.larg / 2, z0: o.z - f.prof / 2, z1: o.z + f.prof / 2 }; };

export type PostoNoPiso = Posto & { nivel: number };
/** Os ativos do edifício que têm sítio marcado: num 3D já guardado, o frigorífico é um deles e não um objeto do piso. */
export const postosDosAtivos = (c: Construcao, ativos: readonly AtivoPlanta[]): PostoNoPiso[] => ativos.flatMap((a) => {
  const q = a.tipo === "equipamento" ? posicaoGravada(a) : null, nivel = nivelDoPiso(a.piso), modelo = c.vistas?.[a.id] ?? idModeloDoAtivo(a);
  return q && nivel != null && modelo && modeloPorId(modelo) ? [{ nivel, modelo, x: q.x, z: q.z, rot: rotDoAtivo(c, a.id) }] : [];
});

type Tampo = Ret & { y: number };
/** As superfícies de um móvel onde se pousa alguma coisa: o topo de cada peça direita e larga (o tampo, as prateleiras). */
export function tampos(o: Posto): Tampo[] {
  const m = modeloPorId(o.modelo);
  if (!m) return [];
  const c = [1, 0, -1, 0][o.rot / 90]!, s = [0, 1, 0, -1][o.rot / 90]!;
  // um modelo em ficheiro não diz onde tem o tampo: conta a altura toda
  if (m.glb) return [{ ...retDe(o), y: m.alt }];
  return m.pecas.flatMap((p): Tampo[] => {
    if (p.rx || p.rz || p.f === "esf" || p.f === "cone") return [];
    const [mx, , mz] = meiaCaixa(p);
    if (mx < 0.1 || mz < 0.1) return [];
    const x = o.x + p.x * c - p.z * s, z = o.z + p.x * s + p.z * c, [lx, lz] = s ? [mz, mx] : [mx, mz];
    return [{ x0: x - lx, x1: x + lx, z0: z - lz, z1: z + lz, y: p.y + p.a }];
  });
}

/** Até onde a altura lida de uma coisa e a do tampo são a mesma, medida a olho. */
const ALTURA = 0.16;
/** Quanto desliza uma coisa para ficar toda em cima. */
const DESLIZA = 0.4;
/** A parte de uma coisa que já chega para estar pousada: um tabuleiro pode sair um pouco da mesa. */
const CHEGA = 0.9;
const desliza = (a: number, b: number, t0: number, t1: number) => (b - a >= t1 - t0 ? (t0 + t1) / 2 - (a + b) / 2 : a < t0 ? t0 - a : b > t1 ? t1 - b : 0);

/** A parte de uma coisa que tem tampo por baixo, à altura dela (0 a 1): pode estar em cima de duas mesas encostadas uma à outra. */
function pousada(r: Ret, y: number, ts: readonly Tampo[], /** Duas mesas encostadas têm uma frincha entre os tampos: até onde não conta como vazio. */ F = 0): number {
  const N = 8, aqui = ts.filter((t) => Math.abs(t.y - y) <= ALTURA && areaComum(r, t) > 0);
  if (!aqui.length) return 0;
  let n = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const x = r.x0 + ((i + 0.5) / N) * (r.x1 - r.x0), z = r.z0 + ((j + 0.5) / N) * (r.z1 - r.z0); if (aqui.some((t) => x >= t.x0 - F && x <= t.x1 + F && z >= t.z0 - F && z <= t.z1 + F)) n++; }
  return n / (N * N);
}

interface Apoio { t: Tampo; parte: number; dx: number; dz: number }
/** O tampo em que uma coisa está, e quanto tem de andar para ficar toda nele. null: não há nenhum por perto. */
function apoioDe(r: Ret, y: number, ts: readonly Tampo[]): Apoio | null {
  let melhor: (Apoio & { nota: number }) | null = null;
  for (const t of ts) {
    const parte = areaComum(r, t) / Math.max(1e-6, area(r)), alto = Math.abs(t.y - y);
    // sem lhe tocar, só conta se a altura for a certa: senão era de outra coisa
    if (alto > (parte >= 0.3 ? ALTURA : 0.05)) continue;
    const dx = desliza(r.x0, r.x1, t.x0, t.x1), dz = desliza(r.z0, r.z1, t.z0, t.z1), anda = Math.hypot(dx, dz);
    if (parte < CHEGA && anda > DESLIZA) continue;
    const nota = parte - alto * 4 - anda;
    if (!melhor || nota > melhor.nota) melhor = { t, parte, dx, dz, nota };
  }
  return melhor;
}

/** A mesma peça à medida, com a base noutra altura. */
function comAltura(a: AMedida, sobe: number): { id: string; a: AMedida } | null {
  return usarAMedida(a.pecas ? { ...a, pecas: a.pecas.map((p) => ({ ...p, y: p.y + sobe })) } : { ...a, y: (a.y ?? 0) + sobe });
}

/** O que está pousado em cima de outra coisa, e não no chão, na parede nem no teto. */
const emCima = (o: Posto, modelos: Readonly<Record<string, AMedida>>) => modelos[o.modelo]?.uso === "em_cima" && (modeloPorId(o.modelo)?.elev ?? 0) > 0.2;

/** Quanto do que está à volta de um móvel, à altura dele, fica mesmo em cima (0 a 1). */
const apoiado = (movel: Posto, coisas: readonly Posto[]): number => { const ts = tampos(movel); return coisas.reduce((t, o) => t + pousada(retDe(o), modeloPorId(o.modelo)!.elev!, ts), 0) / Math.max(1, coisas.length); };

export interface Assentado { p: PisoC; /** As peças novas: as mesmas, com a altura do tampo. */ modelos: Record<string, AMedida>; mexidos: number }
/**
 * Pousa as coisas de cima. `outros`: os equipamentos, que não são objetos do piso mas também têm coisas em cima. O que não tem nada por
 * perto fica onde se viu: pode estar em cima de um ativo que aqui não se conhece.
 */
export function assentar(p: PisoC, modelos: Readonly<Record<string, AMedida>>, outros: readonly Posto[] = []): Assentado {
  const novos: Record<string, AMedida> = {}, coisas = p.objetos.filter((o) => emCima(o, modelos));
  if (!coisas.length) return { p, modelos: novos, mexidos: 0 };
  let mexidos = 0;
  const chao = (o: Posto) => !modeloPorId(o.modelo)?.tapete;
  // um móvel comprido que ficou atravessado: o que tem em cima diz para que lado ele estava
  const virados = p.objetos.map((o) => {
    const m = modeloPorId(o.modelo);
    if (!modelos[o.modelo] || !m || !chao(o) || Math.abs(m.larg - m.prof) < 0.3) return o;
    const perto = coisas.filter((k) => Math.hypot(k.x - o.x, k.z - o.z) < Math.max(m.larg, m.prof) / 2 && tampos(o).some((t) => Math.abs(t.y - modeloPorId(k.modelo)!.elev!) <= 0.05));
    if (perto.length < 2) return o;
    // vira-se para onde estão viradas as coisas que tem em cima
    const v = { ...o, rot: perto.find((k) => k.rot % 180 !== o.rot % 180)?.rot ?? (((o.rot + 90) % 360) as Rot) };
    if (apoiado(v, perto) < Math.max(CHEGA, apoiado(o, perto) + 0.2) || !cabeNoPiso({ ...p, objetos: [] }, v.modelo, v.x, v.z, v.rot)) return o;
    const r = retDe(v), antes = retDe(o), pisa = (q: Ret) => p.objetos.reduce((t, k) => (k === o || !chao(k) ? t : t + areaComum(q, retDe(k))), 0);
    if (pisa(r) > pisa(antes) + 0.05) return o;
    mexidos++; return v;
  });
  const ts = [...virados.filter((o) => chao(o)), ...outros].flatMap(tampos);
  const objetos = virados.map((o) => {
    if (!emCima(o, modelos)) return o;
    const y = modeloPorId(o.modelo)!.elev!, r = retDe(o), a = apoioDe(r, y, ts);
    if (!a) return o;
    const anda = Math.hypot(a.dx, a.dz) > 0.015 && pousada(r, y, ts, 0.05) < CHEGA, sobe = a.t.y - y, alto = Math.abs(sobe) > 0.03 ? comAltura(modelos[o.modelo]!, sobe) : null;
    if (!anda && !alto) return o;
    if (alto) novos[alto.id] = alto.a;
    mexidos++;
    return { ...o, ...(alto ? { modelo: alto.id } : {}), ...(anda ? { x: arred(o.x + a.dx), z: arred(o.z + a.dz) } : {}) };
  });
  return mexidos ? { p: { ...p, objetos }, modelos: novos, mexidos } : { p, modelos: novos, mexidos: 0 };
}
