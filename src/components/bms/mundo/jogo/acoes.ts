// BMG Services, o Mundo: o que cada ferramenta faz à obra. Tudo puro (acoes.test.ts): recebe a obra e devolve a obra nova, ou diz
// por palavras porque não deu.
import {
  LIMITES, cabeNoPiso, encaixar, encaixarAbertura, fecharSalas, lerMedidasDoVao, limparAberturas, medidasDaSala, medidasDoVao, mudarSala, nomeDoPiso, novaAbertura, novaLigacao, novaParede, novaSala, paredeMaisProxima, pisoDaConstrucao, pisoVazio, puxarSala, temConteudo,
  type AberturaC, type IdAcab, type IdChao, type ItemRef, type PisoC, type Rot, type TelhadoC, type TipoAbertura, type TipoLigacao,
} from "../../tresd/regrasConstrucao";
import { pintarFace, pintarFachada, pintarSalaToda, type FaceParede } from "../../tresd/regrasAcabamentos";
import { objetoPousado, textoDoBloqueio, type NaMao } from "../../tresd/regrasConstrutor";
import { mobilarSala } from "../../tresd/regrasSalasProntas";
import { comMedidas, usarAMedida } from "../../tresd/regrasAMedida";
import type { IdCorObjeto } from "../../tresd/regrasVariantes";
import { noPiso, ocupantesDe, pousar, type Mapa, type Obra } from "./obra";

export type Feito = { obra: Obra; novo?: ItemRef; diz?: string } | { erro: string };
type XZ = { x: number; z: number };

/** O retângulo que se desenhou, aparado para encostar às salas que já lá estão (tira-se sempre a fatia mais pequena). Vem null
 *  quando não sobra 1 m de lado. */
export function aparar(p: PisoC, x1: number, z1: number, x2: number, z2: number): { x1: number; z1: number; x2: number; z2: number } | null {
  let r = { x1: Math.min(x1, x2), z1: Math.min(z1, z2), x2: Math.max(x1, x2), z2: Math.max(z1, z2) };
  const area = (q: typeof r) => (q.x2 - q.x1 < 1 || q.z2 - q.z1 < 1 ? 0 : (q.x2 - q.x1) * (q.z2 - q.z1));
  for (let i = 0; i <= p.salas.length && area(r); i++) {
    const s = p.salas.find((q) => Math.min(q.x + q.larg, r.x2) - Math.max(q.x, r.x1) > 0.05 && Math.min(q.z + q.prof, r.z2) - Math.max(q.z, r.z1) > 0.05); if (!s) return r;
    r = [{ ...r, x1: s.x + s.larg }, { ...r, x2: s.x }, { ...r, z1: s.z + s.prof }, { ...r, z2: s.z }].sort((a, b) => area(b) - area(a))[0]!;
  }
  return null;
}
/** Desenhar uma sala com um arrasto. Com `pronta`, nasce já mobilada. */
export function desenharSala(o: Obra, m: Mapa, nivel: number, a: XZ, b: XZ, pronta: string | null): Feito {
  const p = pisoDaConstrucao(o.c, nivel) ?? pisoVazio(nivel), t = aparar(p, encaixar(a.x), encaixar(a.z), encaixar(b.x), encaixar(b.z)), s = t ? novaSala(p, t.x1, t.z1, t.x2, t.z2) : null;
  if (!s && Math.abs(b.x - a.x) >= 1 && Math.abs(b.z - a.z) >= 1 && p.salas.length < LIMITES.salas) return { erro: "Aí já há uma sala. Desenhe ao lado: ela encosta sozinha." };
  if (!s) return { erro: p.salas.length >= LIMITES.salas ? "Este piso já não leva mais salas." : "Uma sala precisa de pelo menos 1 m de lado." };
  const ref = { tipo: "sala" as const, id: s.id }, com = { ...p, salas: [...p.salas, s] }, mob = pronta ? mobilarSala(com, s.id, pronta, ocupantesDe(m, nivel)) : null;
  const med = medidasDaSala(s.larg, s.prof);
  return { obra: noPiso(o, nivel, () => mob?.p ?? com), novo: ref, diz: mob ? `Sala pronta, ${med}.${mob.faltaram ? " Algumas peças não couberam." : ""}` : `Sala nova, ${med}.` };
}
export function desenharParede(o: Obra, nivel: number, a: XZ, b: XZ): Feito {
  const p = pisoDaConstrucao(o.c, nivel) ?? pisoVazio(nivel), w = novaParede(p, a.x, a.z, b.x, b.z);
  if (!w) return { erro: "Arraste um pouco mais para fazer a parede." };
  const f = fecharSalas({ ...p, paredes: [...p.paredes, w] }, w), s = f.novas[0];
  return { obra: noPiso(o, nivel, () => f.piso), novo: s ? { tipo: "sala", id: s.id } : { tipo: "parede", id: w.id }, diz: s ? `As paredes fecharam: nasceu ${s.nome}.` : f.irregulares ? "A área fechou, mas não é um retângulo: não passou a sala." : undefined };
}
/** A porta ou janela mais perto do dedo: na parede em que se tocou, ou na mais próxima (até 3 m), no primeiro sítio livre. */
export function vaoAqui(p: PisoC, tipo: TipoAbertura, x: number, z: number, estilo: string | null): AberturaC | null {
  const a = novaAbertura(p, tipo, x, z, estilo); if (a) return a;
  const perto = paredeMaisProxima(p, x, z, 3); if (!perto) return null;
  const { seg, comp } = perto;
  for (let k = 0; k * 0.25 <= comp; k++) for (const lado of k ? [1, -1] : [1]) {
    const s = perto.s + lado * k * 0.25; if (s < 0 || s > comp) continue;
    const b = novaAbertura(p, tipo, seg.x1 + ((seg.x2 - seg.x1) * s) / comp, seg.z1 + ((seg.z2 - seg.z1) * s) / comp, estilo); if (b) return b;
  }
  return null;
}
export function abrirVao(o: Obra, nivel: number, tipo: TipoAbertura, x: number, z: number, estilo: string | null): Feito {
  const p = pisoDaConstrucao(o.c, nivel), a = p ? vaoAqui(p, tipo, x, z, estilo) : null;
  return a ? { obra: noPiso(o, nivel, (q) => ({ ...q, aberturas: [...q.aberturas, a] })), novo: { tipo: "abertura", id: a.id } } : { erro: `Toque numa parede com espaço para a ${tipo}.` };
}
export const estiloDoVao = (o: Obra, nivel: number, id: string, estilo: string): Obra => noPiso(o, nivel, (p) => ({ ...p, aberturas: p.aberturas.map((a) => (a.id === id ? { ...a, estilo } : a)) }));

/** Pousar um objeto, uma escada ou um elevador. (Os equipamentos passam pela base: ver Mundo.) */
export function pousarNaObra(o: Obra, m: Mapa, nivel: number, mao: NaMao, x: number, z: number, rot: Rot): { obra: Obra; novo?: ItemRef; diz?: string; onde: { x: number; z: number; rot: Rot } } | { erro: string } {
  const a = pousar(m, nivel, mao, x, z, rot), p = pisoDaConstrucao(o.c, nivel) ?? pisoVazio(nivel);
  if (!a.pouso.cabe) return { erro: mao.tipo === "objeto" && p.objetos.length >= LIMITES.objetos ? "Este piso já não leva mais objetos." : textoDoBloqueio(a.bloqueio, (id) => m.equip.get(id)?.nome) };
  const onde = { x: a.pouso.x, z: a.pouso.z, rot: a.pouso.rot };
  if (mao.tipo === "ligacao") {
    const l = novaLigacao(p, mao.qual, onde.x, onde.z, onde.rot); if (!l) return { erro: "Não cabe aqui." };
    const cima = o.c.pisos.filter((q) => q.nivel > nivel).sort((q, r) => q.nivel - r.nivel)[0], nome = mao.qual === "escada" ? "A escada" : "O elevador";
    return { obra: noPiso(o, nivel, (q) => ({ ...q, ligacoes: [...(q.ligacoes ?? []), l] })), novo: { tipo: "ligacao", id: l.id }, onde, diz: cima ? `${nome} sobe para ${nomeDoPiso(cima)}.` : `${nome} fica à espera de um piso por cima.` };
  }
  if (mao.tipo === "equipamento") return { obra: o, onde };
  const ob = objetoPousado(p, mao.modelo, onde, mao.cor ?? null); if (!ob) return { erro: "Este piso já não leva mais objetos." };
  return { obra: noPiso(o, nivel, (q) => ({ ...q, objetos: [...q.objetos, ob] })), novo: { tipo: "objeto", id: ob.id }, onde, diz: a.desviou ? "Ali não cabia: ficou mesmo ao lado." : undefined };
}
/** Largar uma coisa que já existia noutro sítio. */
export const mudarObjeto = (o: Obra, nivel: number, id: string, a: { x: number; z: number; rot: Rot }): Obra => noPiso(o, nivel, (p) => ({ ...p, objetos: p.objetos.map((q) => (q.id === id ? { ...q, x: a.x, z: a.z, rot: a.rot } : q)) }));
export const mudarLigacao = (o: Obra, nivel: number, id: string, a: { x: number; z: number; rot: Rot }): Obra => noPiso(o, nivel, (p) => ({ ...p, ligacoes: p.ligacoes.map((q) => (q.id === id ? { ...q, x: a.x, z: a.z, rot: a.rot } : q)) }));
export const corDoObjeto = (o: Obra, nivel: number, id: string, cor: IdCorObjeto | null): Obra => noPiso(o, nivel, (p) => ({ ...p, objetos: p.objetos.map((q) => { if (q.id !== id) return q; const { cor: _c, ...r } = q; return cor ? { ...r, cor } : r; }) }));
/** Outro tamanho para um móvel: passa a ser uma peça à medida deste edifício. */
export function tamanhoDoObjeto(o: Obra, m: Mapa, nivel: number, id: string, t: { larg: number; prof: number; alt: number }): Feito {
  const p = pisoDaConstrucao(o.c, nivel), ob = p?.objetos.find((q) => q.id === id); if (!p || !ob) return { erro: "Este objeto já não está aqui." };
  const u = usarAMedida(comMedidas(ob.modelo, o.c.modelos?.[ob.modelo], t)); if (!u) return { erro: "Esse tamanho não dá." };
  if (!cabeNoPiso({ ...p, objetos: p.objetos.filter((q) => q.id !== id) }, u.id, ob.x, ob.z, ob.rot, { ocupantes: ocupantesDe(m, nivel) })) return { erro: "Com esse tamanho, não cabe aqui." };
  const com = noPiso(o, nivel, (q) => ({ ...q, objetos: q.objetos.map((x) => (x.id === id ? { ...x, modelo: u.id } : x)) }));
  return { obra: { ...com, c: { ...com.c, modelos: { ...com.c.modelos, [u.id]: u.a } } } };
}
/** Outra largura ou altura para uma porta ou janela. */
export function tamanhoDoVao(o: Obra, nivel: number, id: string, t: { larg: number; base?: number; topo: number }): Feito {
  const p = pisoDaConstrucao(o.c, nivel), a = p?.aberturas.find((q) => q.id === id); if (!p || !a) return { erro: "Já não está aqui." };
  const { larg: _l, base: _b, topo: _t, ...resto } = a, m = lerMedidasDoVao(a.tipo, t), onde = encaixarAbertura(p, a.tipo, a.x, a.z, id, medidasDoVao({ tipo: a.tipo, ...m }).larg);
  return onde ? { obra: noPiso(o, nivel, (q) => ({ ...q, aberturas: q.aberturas.map((x) => (x.id === id ? { ...resto, ...onde, ...m } : x)) })) } : { erro: "Não cabe nesta parede." };
}
export const puxarLado = (o: Obra, nivel: number, id: string, lado: 0 | 1 | 2 | 3, v: number): Obra => noPiso(o, nivel, (p) => puxarSala(p, id, lado, v));
export const nomeDaSala = (o: Obra, nivel: number, id: string, nome: string): Obra => noPiso(o, nivel, (p) => mudarSala(p, id, { nome }));
export const chaoDe = (o: Obra, nivel: number, id: string, chao: IdChao): Obra => noPiso(o, nivel, (p) => (p.salas.find((s) => s.id === id)?.chao === chao ? p : mudarSala(p, id, { chao })));
/** Ao ar livre: a sala fica só com o chão, sem paredes nem telhado (e volta a tê-los). As portas e janelas dela deixam de ter onde estar. */
export const arLivre = (o: Obra, nivel: number, id: string, sim: boolean): Obra => noPiso(o, nivel, (p) => limparAberturas({ ...p, salas: p.salas.map((s) => { if (s.id !== id) return s; const { aberta: _a, ...r } = s; return sim ? { ...r, aberta: true as const } : r; }) }));
export const mobilar = (o: Obra, m: Mapa, nivel: number, id: string, pronta: string): Feito => {
  const p = pisoDaConstrucao(o.c, nivel), r = p ? mobilarSala(p, id, pronta, ocupantesDe(m, nivel)) : null;
  return r ? { obra: noPiso(o, nivel, () => r.p), diz: r.faltaram ? "Mobilada. Algumas peças não couberam." : "Mobilada." } : { erro: "Não deu para mobilar esta sala." };
};
export const pintar = (o: Obra, nivel: number, f: FaceParede, acab: IdAcab): Obra => noPiso(o, nivel, (p) => pintarFace(p, f, acab, o.c.fachada));
export const pintarSala = (o: Obra, nivel: number, id: string, acab: IdAcab): Obra => noPiso(o, nivel, (p) => pintarSalaToda(p, id, acab));
export const fachada = (o: Obra, acab: IdAcab): Obra => { const c = pintarFachada(o.c, acab); return c === o.c ? o : { ...o, c }; };
export const telhado = (o: Obra, t: TelhadoC): Obra => (o.c.telhado?.forma === t.forma && o.c.telhado.cor === t.cor ? o : { ...o, c: { ...o.c, telhado: t } });
/** Quantas coisas se perdem ao tirar um piso (para se perguntar antes). */
export const cheioDe = (o: Obra, nivel: number) => { const p = pisoDaConstrucao(o.c, nivel); return p && temConteudo(p) ? p.salas.length + p.objetos.length + p.ligacoes.length + p.paredes.length : 0; };
export type { TipoLigacao };
