// BMG Services, o Mundo: a obra em curso. O que está construído, o que mudou de sítio e o que se pode desfazer. Puro (obra.test.ts).
import {
  apagarItem, buracosDoPiso, cabeNoPiso, construcaoDaPlanta, duplicarObjeto, modeloDoAtivo, moverItem, mudarPiso, pisoDaConstrucao, pisoVazio, rodar, rodarAtivo, rodarLigacao, rodarObjeto,
  type Construcao, type ItemRef, type Ocupante, type PisoC,
} from "../../tresd/regrasConstrucao";
import { ocupantesDoPiso, pousoComAjuda, sitioLivrePerto, type NaMao } from "../../tresd/regrasConstrutor";
import { modeloPorId } from "../../tresd/catalogo";
import { gerarPlanta, type AtivoPlanta } from "../../tresd/regrasPlanta";
import type { Coisa } from "../motor/motor";

export interface Obra { c: Construcao; mov: Readonly<Record<string, { x: number; z: number }>> }
export interface Historia { agora: Obra; antes: readonly Obra[]; depois: readonly Obra[]; guardada: Obra }
const MAX = 100;
export const comecar = (o: Obra): Historia => ({ agora: o, antes: [], depois: [], guardada: o });
export const fazer = (h: Historia, o: Obra): Historia => (o === h.agora || (o.c === h.agora.c && o.mov === h.agora.mov) ? h : { ...h, agora: o, antes: [...h.antes.slice(-MAX + 1), h.agora], depois: [] });
export const desfazer = (h: Historia): Historia => (h.antes.length ? { ...h, agora: h.antes[h.antes.length - 1]!, antes: h.antes.slice(0, -1), depois: [h.agora, ...h.depois] } : h);
export const refazer = (h: Historia): Historia => (h.depois.length ? { ...h, agora: h.depois[0]!, antes: [...h.antes, h.agora], depois: h.depois.slice(1) } : h);
export const mudou = (h: Historia) => h.agora.c !== h.guardada.c || h.agora.mov !== h.guardada.mov;

/** Um equipamento ou posto do edifício, já no seu lugar. */
export interface Equip { id: string; nome: string; nivel: number; x: number; z: number; rot: 0 | 90 | 180 | 270; larg: number; prof: number; alt: number; forma: string; modelo: string; ativo: AtivoPlanta }
/** Um espaço da lista de ativos (sala, copa, garagem…) e a sala do 3D que é dele: é lá que se vai quando a tarefa é no espaço. */
export interface Espaco { id: string; nome: string; nivel: number; x: number; z: number; larg: number; prof: number; ativo: AtivoPlanta }
export interface Mapa { construcao: Construcao; equip: ReadonlyMap<string, Equip>; espacos: ReadonlyMap<string, Espaco>; semLugar: number }
/** Onde fica um ativo no 3D, seja equipamento ou espaço. */
export const sitioDoAtivo = (m: Mapa, id: string): Equip | Espaco | undefined => m.equip.get(id) ?? m.espacos.get(id);
/** Onde fica quem fez check-in numa tarefa do edifício todo (sem ativo, ou com um que não está no desenho): a sala da entrada. */
export function sitioDeEntrada(c: Construcao, quantos = 0): { nivel: number; x: number; z: number } | null {
  const piso = [...c.pisos].filter((p) => p.salas.length).sort((a, b) => Math.abs(a.nivel) - Math.abs(b.nivel) || b.nivel - a.nivel)[0]; if (!piso) return null;
  const porta = piso.aberturas.filter((b) => b.tipo === "porta").sort((p, q) => q.z - p.z)[0], area = (s: { larg: number; prof: number }) => s.larg * s.prof;
  const longe = (s: { x: number; z: number; larg: number; prof: number }) => (porta ? Math.hypot(Math.max(s.x - porta.x, 0, porta.x - s.x - s.larg), Math.max(s.z - porta.z, 0, porta.z - s.z - s.prof)) : 0);
  const s = [...piso.salas].sort((a, b) => Math.round((longe(a) - longe(b)) * 2) || area(b) - area(a))[0]!;
  // dois técnicos na mesma sala não ficam um em cima do outro
  const passo = Math.min(1, s.larg / 4), lado = quantos ? (quantos % 2 ? 1 : -1) * Math.ceil(quantos / 2) * passo : 0;
  return { nivel: piso.nivel, x: Math.min(s.x + s.larg - 0.4, Math.max(s.x + 0.4, s.x + s.larg / 2 + lado)), z: s.z + s.prof / 2 };
}

/** Onde estavam, ao abrir, os equipamentos que ainda não têm posição gravada: enquanto se constrói não saltam de sítio. */
export type Fixos = Readonly<Record<string, { x: number; z: number }>>;
export function fixosAoAbrir(m: Mapa): Fixos {
  const comEspaco = new Set(m.construcao.pisos.flatMap((p) => p.salas.map((s) => s.ativoId)).filter(Boolean)), out: Record<string, { x: number; z: number }> = {};
  m.equip.forEach((e) => { if ((e.ativo.pos_x == null || e.ativo.pos_z == null) && !(e.ativo.espaco_id && comEspaco.has(e.ativo.espaco_id))) out[e.id] = { x: Math.round(e.x * 100) / 100, z: Math.round(e.z * 100) / 100 }; });
  return out;
}

/**
 * O edifício inteiro: a construção e os equipamentos no sítio. Um piso que só existe na lista de ativos (ainda ninguém o construiu)
 * aparece com a planta automática, para nada ficar de fora.
 */
export function mapaDoEdificio(o: Obra, ativos: readonly AtivoPlanta[], fixos: Fixos = {}): Mapa {
  const l = ativos.map((a) => { const p = o.mov[a.id] ?? (a.pos_x == null || a.pos_z == null ? fixos[a.id] : undefined); return p ? { ...a, pos_x: p.x, pos_z: p.z } : a; }), planta = gerarPlanta(l, { construcao: o.c });
  const faltam = planta.pisos.filter((p) => p.ids.length && p.nivel != null && !pisoDaConstrucao(o.c, p.nivel));
  let c = o.c;
  if (faltam.length) { const auto = construcaoDaPlanta(gerarPlanta(l), l), novos = faltam.map((p) => pisoDaConstrucao(auto, p.nivel!) ?? pisoVazio(p.nivel!)); c = { ...c, pisos: [...c.pisos, ...novos].sort((a, b) => a.nivel - b.nivel) }; }
  const equip = new Map<string, Equip>(), por = new Map(l.map((a) => [a.id, a])); let semLugar = 0;
  for (const p of planta.pisos) for (const id of p.ids) {
    const q = planta.porAtivo[id], a = por.get(id);
    if (!q || !a || q.tipo === "espaco") continue;
    if (p.nivel == null || !pisoDaConstrucao(c, p.nivel)) { semLugar++; continue; }
    equip.set(id, { id, nome: a.nome, nivel: p.nivel, x: q.x + planta.origemX, z: q.z + planta.origemZ, rot: q.rot, larg: q.larg, prof: q.prof, alt: q.alt, forma: q.forma, modelo: q.modelo ?? modeloDoAtivo(q.forma)?.id ?? "caixa", ativo: a });
  }
  const espacos = new Map<string, Espaco>();
  for (const p of c.pisos) for (const q of p.salas) { const a = q.ativoId ? por.get(q.ativoId) : undefined; if (a?.tipo === "espaco" && !espacos.has(a.id)) espacos.set(a.id, { id: a.id, nome: a.nome, nivel: p.nivel, x: q.x + q.larg / 2, z: q.z + q.prof / 2, larg: q.larg, prof: q.prof, ativo: a }); }
  return { construcao: c, equip, espacos, semLugar };
}

export function coisasPorPiso(m: Mapa, esperaSair: ReadonlySet<string> = new Set()): Map<number, Coisa[]> {
  const out = new Map<number, Coisa[]>(m.construcao.pisos.map((p) => [p.nivel, p.objetos.map((o) => ({ id: o.id, modelo: o.modelo, cor: o.cor ?? null, x: o.x, z: o.z, rot: o.rot }))]));
  m.equip.forEach((e) => out.get(e.nivel)?.push({ id: e.id, modelo: e.modelo, x: e.x, z: e.z, rot: e.rot, espera: esperaSair.has(e.id) }));
  return out;
}
export const ocupantesDe = (m: Mapa, nivel: number, menos?: string): Ocupante[] => ocupantesDoPiso([...m.equip.values()].filter((e) => e.nivel === nivel && e.id !== menos && !modeloPorId(e.modelo)?.tapete), buracosDoPiso(m.construcao, nivel));

/** Pousar o que está na mão perto de um ponto. `eu`: a própria coisa, quando se está a mudar de sítio. */
export function pousar(m: Mapa, nivel: number, mao: NaMao, x: number, z: number, rot: 0 | 90 | 180 | 270, eu?: ItemRef, ajuda = 0.75) {
  let p = pisoDaConstrucao(m.construcao, nivel) ?? pisoVazio(nivel);
  if (eu?.tipo === "objeto") p = { ...p, objetos: p.objetos.filter((o) => o.id !== eu.id) };
  if (eu?.tipo === "ligacao") p = { ...p, ligacoes: p.ligacoes.filter((l) => l.id !== eu.id) };
  return pousoComAjuda(p, mao, x, z, rot, ocupantesDe(m, nivel, eu?.tipo === "ativo" ? eu.id : undefined), ajuda);
}

const noPiso = (o: Obra, n: number, f: (p: PisoC) => PisoC): Obra => { const p = pisoDaConstrucao(o.c, n); if (!p) return o; const q = f(p); return q === p ? o : { ...o, c: mudarPiso(o.c, n, () => q) }; };
export { noPiso };
export const porAtivo = (o: Obra, id: string, x: number, z: number, rot: 0 | 90 | 180 | 270): Obra => ({ mov: { ...o.mov, [id]: { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 } }, c: (o.c.rotacoes?.[id] ?? 0) === rot ? o.c : { ...o.c, rotacoes: { ...o.c.rotacoes, [id]: rot } } });

export type Resultado = { obra: Obra } | { erro: string };
/** Roda o que está escolhido um quarto de volta (se rodado não cabe, encosta-se ao lado livre mais perto). */
export function rodarEscolhido(o: Obra, m: Mapa, nivel: number, ref: ItemRef): Resultado {
  if (ref.tipo === "ligacao") { const n = noPiso(o, nivel, (p) => rodarLigacao(p, ref.id)); return n === o ? { erro: "Rodada, ficava em cima de outra." } : { obra: n }; }
  if (ref.tipo === "ativo") {
    const e = m.equip.get(ref.id); if (!e) return { erro: "Este equipamento já não está aqui." };
    if (e.larg === e.prof || pousar(m, nivel, { tipo: "equipamento", modelo: e.modelo }, e.x, e.z, rodar(e.rot), ref).pouso.cabe) return { obra: { ...o, c: rodarAtivo(o.c, ref.id) } };
    return { obra: { ...o, c: rodarAtivo(o.c, ref.id) } };
  }
  if (ref.tipo !== "objeto") return { erro: "Isto não se roda." };
  const p = pisoDaConstrucao(o.c, nivel), ob = p?.objetos.find((x) => x.id === ref.id); if (!p || !ob) return { erro: "Este objeto já não está aqui." };
  const rot = rodar(ob.rot), sem = { ...p, objetos: p.objetos.filter((x) => x.id !== ob.id) }, oc = ocupantesDe(m, nivel);
  if (cabeNoPiso(sem, ob.modelo, ob.x, ob.z, rot, { ocupantes: oc })) return { obra: noPiso(o, nivel, (q) => rodarObjeto(q, ref.id)) };
  for (const d of [0.25, 0.5, 0.75, 1]) for (const [dx, dz] of [[d, 0], [-d, 0], [0, d], [0, -d]] as const) if (cabeNoPiso(sem, ob.modelo, ob.x + dx, ob.z + dz, rot, { ocupantes: oc })) return { obra: noPiso(o, nivel, (q) => ({ ...q, objetos: q.objetos.map((x) => (x.id === ob.id ? { ...x, x: ob.x + dx, z: ob.z + dz, rot } : x)) })) };
  return { erro: "Rodado, não cabe aqui." };
}
export function duplicarEscolhido(o: Obra, m: Mapa, nivel: number, id: string): { obra: Obra; id: string } | { erro: string } {
  const p = pisoDaConstrucao(o.c, nivel), ob = p?.objetos.find((x) => x.id === id), r = p ? duplicarObjeto(p, id) : null; if (!p || !ob || !r) return { erro: "Já não cabem mais objetos neste piso." };
  const s = sitioLivrePerto(p, { tipo: "objeto", modelo: ob.modelo }, ob.x + 0.5, ob.z, ob.rot, ocupantesDe(m, nivel), 5); if (!s) return { erro: "Não há lugar livre aqui perto." };
  return { obra: noPiso(o, nivel, () => ({ ...r.p, objetos: r.p.objetos.map((x) => (x.id === r.id ? { ...x, x: s.x, z: s.z, rot: ob.rot, ...(ob.cor ? { cor: ob.cor } : {}) } : x)) })), id: r.id };
}
export const tirarEscolhido = (o: Obra, nivel: number, ref: ItemRef): Obra => noPiso(o, nivel, (p) => apagarItem(p, ref));
export const moverSala = (o: Obra, nivel: number, id: string, x: number, z: number): Obra => noPiso(o, nivel, (p) => moverItem(p, { tipo: "sala", id }, x, z));
