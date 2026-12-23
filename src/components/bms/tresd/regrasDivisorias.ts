// As divisórias (23/12/2026): os painéis envidraçados ou de escritório que fazem de parede entre duas salas. São objetos à medida, mas
// em cima da linha de uma parede ocupam o lugar dela: a parede lisa não se desenha por trás. Puro, com testes.
import { eAMedida } from "./regrasAMedida";
import { modeloPorId, pegadaDoObjeto, type PisoC } from "./regrasConstrucao";

const NOME = /^(divisoria|tabique|vidraca|envidracad[oa]|parede (de vidro|envidracada)|painel (de vidro|envidracado))/;
const semAcentos = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Um painel de parede (ou só a parte envidraçada dele), pelo nome e pela forma. */
export function eDivisoria(modelo: string): boolean {
  const m = eAMedida(modelo) ? modeloPorId(modelo) : undefined;
  return !!m && NOME.test(semAcentos(m.nome)) && m.prof <= 0.3 && m.larg >= 0.6 && (m.elev ?? 0) <= 1.2 && m.alt >= 1.6;
}
/** A parte cheia do painel (o vidro, a tábua), em altura: é aí que a parede lisa sai. Por baixo e por cima fica a da sala. */
export function faixaCheia(modelo: string): readonly [number, number] {
  const m = modeloPorId(modelo)!, l = m.pecas.filter((p) => p.l >= 0.7 * m.larg).map((p) => [p.y, p.y + p.a] as [number, number]).sort((a, b) => a[0] - b[0]), juntas: [number, number][] = [];
  for (const [a, b] of l) { const u = juntas[juntas.length - 1]; if (u && a <= u[1] + 0.08) u[1] = Math.max(u[1], b); else juntas.push([a, b]); }
  return juntas.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] ?? [m.elev ?? 0, m.alt];
}
/** Vê-se o caixilho dos dois lados, ou só do lado de onde a descreveram? */
export function temDuasFaces(modelo: string): boolean {
  const ps = modeloPorId(modelo)!.pecas, painel = [...ps].sort((a, b) => b.l * b.a - a.l * a.a)[0];
  if (!painel) return false;
  const [z0, z1] = [painel.z - painel.p / 2 - 0.003, painel.z + painel.p / 2 + 0.003];
  return ps.some((p) => p.z - p.p / 2 < z0 && p.z + p.p / 2 > z1);
}

export interface Tapa { eixo: "x" | "z"; c: number; de: number; ate: number; y0: number; y1: number }
/** Os bocados de parede que uma divisória substitui: só as que estão mesmo em cima da linha. */
export function paredesTapadas(p: Pick<PisoC, "salas" | "objetos">): Tapa[] {
  return p.objetos.flatMap((o): Tapa[] => {
    if (!eDivisoria(o.modelo)) return [];
    const eixo = o.rot === 0 || o.rot === 180 ? "x" : "z", c = eixo === "x" ? o.z : o.x, ao = eixo === "x" ? o.x : o.z, f = pegadaDoObjeto(o), meia = (eixo === "x" ? f.larg : f.prof) / 2;
    const linha = p.salas.some((s) => (eixo === "x" ? [s.z, s.z + s.prof] : [s.x, s.x + s.larg]).some((k) => Math.abs(k - c) < 0.03)), [y0, y1] = faixaCheia(o.modelo);
    return linha ? [{ eixo, c, de: ao - meia, ate: ao + meia, y0, y1 }] : [];
  });
}
