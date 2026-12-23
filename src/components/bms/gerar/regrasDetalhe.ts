// O scan em duas voltas (22/12/2026). Na primeira, o Claude vê as imagens todas e mede o espaço: salas, portas e janelas. Na segunda,
// volta às imagens de cada sala, uma ou duas salas de cada vez, e diz tudo o que lá está, com as formas, os tamanhos e as cores de
// verdade: um balcão que não há no catálogo vem descrito em peças simples. Aqui decide-se que salas vão juntas, lê-se o que veio sem
// confiar nele e junta-se tudo ao edifício. Regras puras, com testes.
import { MAX_PECAS, USOS, usarAMedida, type AMedida, type UsoAMedida } from "../tresd/regrasAMedida";
import { modeloPorId, type PecaModelo } from "../tresd/catalogo";
import { CHAOS, PADROES, type IdAcab, type IdChao, type LadosAcab } from "../tresd/regrasConstrucao";
import { eHex, type Hex } from "../tresd/regrasVariantes";
import type { Certeza, EdificioLido, MovelLido, PisoLido, SalaLida } from "./regrasGerado";
import { LADOS } from "./regrasPousar";
import { iguais } from "./regrasRepetidos";

export const MAX_TRABALHOS = 6, MAX_IMAGENS_DETALHE = 18, AO_MESMO_TEMPO = 4;
const MAX_SALAS = 4, AREA_JUNTA = 55, MAX_COISAS = 220, MAX_LUGARES = 60, MAX_APARELHOS = 60;

export interface Trabalho { nivel: number; salas: SalaLida[]; /** As imagens que a mostram, a contar do 0. */ imagens: number[] }
/** A ordem dos lados de uma sala na construção (LadosAcab): trás, direita, frente, esquerda. */
const LADOS_DA_SALA = ["cima", "direita", "baixo", "esquerda"] as const;
const area = (s: SalaLida) => s.larg * s.prof;
/** De uma lista, `n` espalhados por igual. */
const espalhados = (l: readonly number[], n: number): number[] => (l.length <= n ? [...l] : Array.from({ length: n }, (_, i) => l[Math.floor((i * l.length) / n)]!));

/** «a sala e o balcão». */
export const textoDasSalas = (l: readonly Pick<SalaLida, "nome">[]): string => { const n = [...new Set(l.map((s) => `«${txt(s.nome, 40) || "Sala"}»`))]; return n.length < 2 ? n[0] ?? "a sala" : `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}`; };

/** As salas que se viram por dentro, em grupos pequenos: uma sala grande vai sozinha, as pequenas vão com as vizinhas. */
export function trabalhos(lido: EdificioLido, quantas: number): Trabalho[] {
  const grupos: Trabalho[] = [];
  for (const p of lido.pisos) {
    const deste: Trabalho[] = [];
    for (const s of [...p.salas].sort((a, b) => area(b) - area(a))) {
      const im = [...new Set((s.imagens ?? []).map((n) => Math.round(n) - 1).filter((n) => n >= 0 && n < quantas))];
      if (!im.length) continue;
      const cabe = deste.find((g) => g.salas.length < MAX_SALAS && g.salas.reduce((t, x) => t + area(x), 0) + area(s) <= AREA_JUNTA && new Set([...g.imagens, ...im]).size <= MAX_IMAGENS_DETALHE);
      if (cabe) { cabe.salas.push(s); cabe.imagens = [...new Set([...cabe.imagens, ...im])]; }
      else deste.push({ nivel: p.nivel, salas: [s], imagens: im });
    }
    grupos.push(...deste);
  }
  // salas a mais: juntam-se os grupos com menos para ver, para o preço não disparar
  while (grupos.length > MAX_TRABALHOS) {
    grupos.sort((a, b) => b.imagens.length - a.imagens.length);
    // o mais pequeno que tenha com quem ir, no mesmo piso
    const dosPequenos = [...grupos].reverse(), menor = dosPequenos.find((g) => grupos.some((x) => x !== g && x.nivel === g.nivel));
    if (!menor) break;
    grupos.splice(grupos.indexOf(menor), 1);
    const par = dosPequenos.find((g) => g !== menor && g.nivel === menor.nivel)!;
    par.salas.push(...menor.salas); par.imagens = [...new Set([...par.imagens, ...menor.imagens])];
  }
  // cada sala fica com imagens suas, mesmo quando se tem de cortar
  return grupos.slice(0, MAX_TRABALHOS).map(comImagensQueCabem);
}
function comImagensQueCabem(g: Trabalho): Trabalho {
    if (g.imagens.length <= MAX_IMAGENS_DETALHE) return { ...g, imagens: [...g.imagens].sort((a, b) => a - b) };
    const cada = Math.max(2, Math.floor(MAX_IMAGENS_DETALHE / g.salas.length)), ficam = new Set<number>();
    for (const s of g.salas) for (const n of espalhados((s.imagens ?? []).map((x) => Math.round(x) - 1).filter((x) => g.imagens.includes(x)), cada)) if (ficam.size < MAX_IMAGENS_DETALHE) ficam.add(n);
    for (const n of espalhados(g.imagens.filter((x) => !ficam.has(x)), MAX_IMAGENS_DETALHE - ficam.size)) ficam.add(n);
    return { ...g, imagens: [...ficam].sort((a, b) => a - b) };
}
/** Um trabalho com coisas a mais para uma resposta só, partido ao meio. null: já é uma sala só. */
export function partir(t: Trabalho): [Trabalho, Trabalho] | null {
  if (t.salas.length < 2) return null;
  const n = Math.ceil(t.salas.length / 2), parte = (salas: SalaLida[]): Trabalho => comImagensQueCabem({ nivel: t.nivel, salas, imagens: t.imagens.filter((i) => salas.some((s) => (s.imagens ?? []).some((x) => Math.round(x) - 1 === i))) });
  const [a, b] = [parte(t.salas.slice(0, n)), parte(t.salas.slice(n))];
  return a.imagens.length && b.imagens.length ? [a, b] : null;
}

/** As duas partes de uma sala com muita coisa: um pedido põe o que está fixo ou encostado, o outro o resto, ao mesmo tempo. */
export const PARTES = ["fixo", "movel"] as const;
export type Parte = (typeof PARTES)[number];
/** Ver a sala maior em duas partes ao mesmo tempo. Desligado: na geração verdadeira de 23/12/2026 saiu igual de bom (48 de 49 coisas), mas só tirou 26 s (156 em vez de 182) e custou mais 0,24 USD, porque cada parte volta a pensar no espaço todo. */
export const EM_DUAS_PARTES = false;
const MAX_EM_DUAS = 2, AREA_EM_DUAS = 25, IMAGENS_EM_DUAS = 8;
/** As salas que vale a pena ver em duas partes: grandes, sozinhas no pedido e com muitas imagens. São elas que fazem esperar as outras. */
export function paraDuasPartes(l: readonly Trabalho[]): Set<Trabalho> {
  const tamanho = (t: Trabalho) => t.salas.reduce((a, s) => a + area(s), 0);
  return new Set(l.filter((t) => new Set(t.salas.map((s) => s.nome)).size === 1 && tamanho(t) >= AREA_EM_DUAS && t.imagens.length >= IMAGENS_EM_DUAS).sort((a, b) => tamanho(b) - tamanho(a)).slice(0, MAX_EM_DUAS));
}

const txt = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
/** O que a segunda volta precisa de saber da primeira. */
export function planoDe(t: Trabalho, p: PisoLido) {
  const minhas = new Set(t.salas.map((s) => s.chave)), m = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
  return {
    nivel: t.nivel, salas: t.salas.map((s) => ({ chave: txt(s.chave, 40), nome: txt(s.nome, 60), tipo: txt(s.tipo, 30), x: m(s.x), z: m(s.z), larg: m(s.larg), prof: m(s.prof) })),
    portas: p.portas.filter((o) => minhas.has(o.de) || minhas.has(o.para)).slice(0, 60).map((o) => ({ de: txt(o.de, 40), para: txt(o.para, 40), x: m(o.x), z: m(o.z), larg: m(o.larg) || 0.9 })),
    janelas: p.janelas.filter((j) => minhas.has(j.sala)).slice(0, 60).map((j) => ({ sala: txt(j.sala, 40), lado: txt(j.lado, 10), x: m(j.x), z: m(j.z), larg: m(j.larg) || 1.2 })),
  };
}

const MATS = ["mate", "metal", "vidro", "luz"], FORMAS: Record<string, PecaModelo["f"]> = { caixa: "caixa", arredondada: "arr", arr: "arr", cilindro: "cil", cil: "cil", esfera: "esf", esf: "esf", cone: "cone" };
/** «caixa 0 0 0 2.4 1.05 0.6 #3B2A20 metal 0 45 0»: forma, x y z, largura altura fundo, cor, material e as rotações (opcionais). */
export function lerPecaEscrita(v: unknown): Record<string, unknown> | null {
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase().split(/[\s,;]+/), f = FORMAS[t[0] ?? ""], n = t.slice(1, 7).map(Number);
  if (!f || n.length < 6 || !n.every(Number.isFinite)) return null;
  const resto = t.slice(7), cor = resto.find(eHex), mat = resto.find((x) => MATS.includes(x)), g = resto.filter((x) => x !== cor && !MATS.includes(x)).map(Number).filter(Number.isFinite);
  return { f, x: n[0], y: n[1], z: n[2], l: n[3], a: n[4], p: n[5], cor, mat, rx: g[0], ry: g[1], rz: g[2] };
}
/** «3.2 1.55 baixo»: o centro e para onde está virada a frente. */
export function lerLugar(v: unknown): { x: number; z: number; virado: string } | null {
  if (typeof v !== "string") return null;
  const [a, b, c] = v.trim().toLowerCase().split(/[\s,;]+/), x = Number(a), z = Number(b);
  return a && b && Number.isFinite(x) && Number.isFinite(z) ? { x, z, virado: (LADOS as readonly string[]).includes(c ?? "") ? c! : "baixo" } : null;
}

export interface CoisaLida { sala: string; nome: string; /** O modelo que a desenha: do catálogo ou à medida. */ modelo: string; lugares: { x: number; z: number; virado: string }[] }
export interface Detalhe {
  salas: { chave: string; chao: IdChao | null; dentro: LadosAcab | null }[]; coisas: CoisaLida[];
  equipamentos: (PisoLido["equipamentos"][number] & { vista?: AMedida })[]; modelos: Record<string, AMedida>; duvidas: string[]; /** Coisas que vieram sem se perceber como são. */ perdidas: number; /** O que não se conseguiu ver, quando só veio uma das duas partes. */ falta?: string;
}

export const chaoComCor = (base: unknown, cor: unknown): IdChao | null => { const c = CHAOS.find((k) => k.id === base && k.id !== "relva"); return c ? (eHex(cor) ? `${c.id}${cor.toLowerCase() as Hex}` : c.id) : null; };
export const paredeComCor = (padrao: unknown, cor: unknown): IdAcab | null => { const p = PADROES.find((k) => k.id === padrao), h = eHex(cor) ? (cor.toLowerCase() as Hex) : null; return p ? (h ? `${p.id}${h}` : p.id) : h; };

/** O modelo de uma coisa lida: o do catálogo tal e qual, esticado e pintado, ou feito das peças que o Claude descreveu. */
function modeloDaCoisa(o: Record<string, unknown>, nome: string): { id: string; a?: AMedida } | null {
  const uso: UsoAMedida = USOS.find((u) => u === o.uso) ?? "solto", num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined), cor = eHex(o.cor) ? o.cor : undefined;
  const larg = num(o.larg), prof = num(o.prof), alt = num(o.alt), y = num(o.y), m = typeof o.modelo === "string" ? modeloPorId(o.modelo) : undefined;
  const pecas = Array.isArray(o.pecas) ? o.pecas.slice(0, MAX_PECAS).map(lerPecaEscrita).filter((p) => p != null) : [];
  if (pecas.length) return usarAMedida({ nome, uso, pecas });
  if (m) {
    const e = m.elev ?? 0, perto = (a: number | undefined, b: number) => a == null || Math.abs(a - b) <= b * 0.05;
    if (!cor && perto(larg, m.larg) && perto(prof, m.prof) && perto(alt, m.alt - e) && (y == null || Math.abs(y - e) < 0.1)) return { id: m.id };
    return usarAMedida({ nome, uso, base: m.id, larg, prof, alt, cor, ...(y != null && Math.abs(y - e) >= 0.05 ? { y } : {}) });
  }
  // só se sabe o tamanho: mais vale o volume certo, na cor certa, do que nada
  return larg && prof && alt ? usarAMedida({ nome, uso, pecas: [{ f: "arr", x: 0, z: 0, y: y ?? 0, l: larg, a: alt, p: prof, cor: cor ?? "#C8C0B2" }] }) : null;
}

/** Lê a resposta da segunda volta. null: não é o que se esperava. */
export function lerDetalhe(d: unknown): Detalhe | null {
  const o = d as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.coisas)) return null;
  const l = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => !!x && typeof x === "object") : []);
  const modelos: Record<string, AMedida> = {}, coisas: CoisaLida[] = [], equipamentos: Detalhe["equipamentos"] = []; let perdidas = 0;
  const todas = l(o.coisas), aparelhos = l(o.equipamentos);
  perdidas += Math.max(0, todas.length - MAX_COISAS) + Math.max(0, aparelhos.length - MAX_APARELHOS);
  for (const c of todas.slice(0, MAX_COISAS)) {
    const nome = txt(c.nome, 60) || "Objeto", ditos = Array.isArray(c.lugares) ? c.lugares : [], lugares = ditos.slice(0, MAX_LUGARES).map(lerLugar).filter((x) => x != null), m = modeloDaCoisa(c, nome);
    if (!m || !lugares.length) { perdidas++; continue; }
    perdidas += ditos.length - lugares.length;
    if (m.a) modelos[m.id] = m.a;
    coisas.push({ sala: txt(c.sala, 40), nome, modelo: m.id, lugares });
  }
  for (const e of aparelhos.slice(0, MAX_APARELHOS)) {
    const nome = txt(e.nome, 120), onde = lerLugar(e.lugar);
    if (!nome) { perdidas++; continue; }
    const m = modeloDaCoisa(e, nome), certeza = (["alta", "media", "baixa"] as const).find((k) => k === e.certeza) ?? ("media" satisfies Certeza);
    equipamentos.push({ sala: txt(e.sala, 40), nome, marca: txt(e.marca, 80), certeza, ...(m ? { modelo: m.id, ...(m.a ? { vista: m.a } : {}) } : {}), ...(onde ?? {}) });
  }
  return {
    salas: l(o.salas).map((s) => {
      const lados = l(s.paredes).map((p) => [LADOS_DA_SALA.findIndex((k) => k === p.lado), paredeComCor(p.acabamento, p.cor)] as const).filter(([i, a]) => i >= 0 && a);
      return { chave: txt(s.chave, 40), chao: chaoComCor(s.chao, s.chao_cor), dentro: lados.length ? (LADOS_DA_SALA.map((_, i) => lados.find(([k]) => k === i)?.[1] ?? null) as unknown as LadosAcab) : null };
    }),
    coisas, equipamentos, modelos, duvidas: (Array.isArray(o.duvidas) ? o.duvidas : []).map((x) => txt(x, 200)).filter(Boolean).slice(0, 5), perdidas,
  };
}

const FALTA: Record<Parte, string> = { fixo: "as paredes, os balcões, os armários e os equipamentos", movel: "as mesas, as cadeiras e o que está solto" };
/** Até onde duas medidas a olho podem ser a mesma coisa. */
const mesmoSitio = (a: { x?: number; z?: number }, b: { x?: number; z?: number }, modelo: string | undefined) => { const m = modelo ? modeloPorId(modelo) : undefined; return Math.hypot(a.x! - b.x!, a.z! - b.z!) <= Math.min(1, Math.max(0.35, 0.35 * Math.max(m?.larg ?? 0, m?.prof ?? 0))); };
/**
 * As duas partes de uma sala numa só. Cada coisa é de uma delas; se as duas a puseram, fica uma vez, a da parte a que pertence o resto
 * (a de quem viu o que está fixo). Cada uma só apaga uma: duas cadeiras juntas continuam a ser duas.
 */
export function juntarPartes({ fixo, movel }: Partial<Record<Parte, Detalhe>>): Detalhe | null {
  if (!fixo || !movel) { const so = fixo ?? movel; return so ? { ...so, falta: FALTA[fixo ? "movel" : "fixo"] } : null; }
  const doFixo = [...fixo.coisas.flatMap((c) => c.lugares.map((g) => ({ ...c, ...g }))), ...fixo.equipamentos.map((e) => ({ ...e }))].map((o) => ({ o, livre: true }));
  // o código da sala não conta: o sítio é o do piso inteiro, e uma sala em L tem dois
  const jaEsta = (n: { nome: string; modelo?: string; x?: number; z?: number }) => {
    const i = doFixo.find(({ o, livre }) => livre && !!o.modelo && !!n.modelo && iguais({ nome: o.nome, modelo: o.modelo }, { nome: n.nome, modelo: n.modelo }) && mesmoSitio(o, n, n.modelo));
    if (i) i.livre = false;
    return !!i;
  };
  const coisas = movel.coisas.map((c) => ({ ...c, lugares: c.lugares.filter((g) => !jaEsta({ nome: c.nome, modelo: c.modelo, ...g })) })).filter((c) => c.lugares.length);
  return {
    salas: fixo.salas.length ? fixo.salas : movel.salas, coisas: [...fixo.coisas, ...coisas], equipamentos: [...fixo.equipamentos, ...movel.equipamentos.filter((e) => !jaEsta(e))],
    modelos: { ...movel.modelos, ...fixo.modelos }, duvidas: [...new Set([...fixo.duvidas, ...movel.duvidas])].slice(0, 5), perdidas: fixo.perdidas + movel.perdidas,
  };
}

/** `porque`: o que se passou, quando não há detalhe. */
export interface Visto { trabalho: Trabalho; detalhe: Detalhe | null; porque?: string }
/** Uma divisão enquanto se desenha: por ver, já vista ou que não se conseguiu ver. */
export interface SalaAMeio { nome: string; estado: "por_ver" | "vista" | "falhou" }
/** O edifício a meio da segunda volta, para se ir vendo. O que ainda não se viu fica vazio, sem a mobília do costume: não se mostra o que ninguém viu. */
export function aMeio(lido: EdificioLido, todos: readonly Trabalho[], feitos: readonly Visto[]): { lido: EdificioLido; salas: SalaAMeio[] } {
  const r = juntarDetalhe(lido, feitos), estados = new Map<SalaLida, SalaAMeio["estado"]>();
  for (const t of todos) for (const s of t.salas) estados.set(s, "por_ver");
  for (const f of feitos) for (const s of f.trabalho.salas) estados.set(s, f.detalhe ? "vista" : "falhou");
  // uma sala em L são dois retângulos com o mesmo nome: diz-se uma vez, com o que ainda falta
  const nomes = new Map<string, SalaAMeio>();
  for (const p of lido.pisos) for (const s of p.salas) {
    const estado = estados.get(s), nome = txt(s.nome, 40) || "Sala", k = `${p.nivel}|${nome}`, ja = nomes.get(k);
    if (estado && (!ja || estado === "por_ver")) nomes.set(k, { nome, estado });
  }
  return { lido: { ...r, pisos: r.pisos.map((p) => ({ ...p, moveis: p.moveis ?? [], salas: p.salas.map((s) => ({ ...s, vista: true })) })) }, salas: [...nomes.values()] };
}
const nomesDe = (l: readonly SalaLida[]) => l.map((s) => `«${txt(s.nome, 60) || "Sala"}»`).join(", ");
const doCostume = (l: readonly SalaLida[]) => (l.length === 1 ? "Ficou com a mobília do costume." : "Ficaram com a mobília do costume.");
/** O edifício medido na primeira volta com o que se viu na segunda. Uma sala que falhou fica com a mobília do tipo dela, e diz-se. */
export function juntarDetalhe(lido: EdificioLido, feitos: readonly Visto[]): EdificioLido {
  const modelos: Record<string, AMedida> = {}, avisos: string[] = [...(lido.avisos ?? [])], duvidas = [...lido.duvidas];
  const pisos = lido.pisos.map((p) => {
    const destes = feitos.filter((f) => f.trabalho.nivel === p.nivel && f.trabalho.salas.some((s) => p.salas.includes(s))), moveis: MovelLido[] = [], equipamentos: PisoLido["equipamentos"] = [], vistas = new Map<string, Detalhe["salas"][number] | null>();
    const porVer = p.salas.filter((s) => s.imagens?.length && !destes.some((f) => f.trabalho.salas.includes(s)));
    if (porVer.length) avisos.push(`O edifício é grande e não se viu tudo de perto: ${nomesDe(porVer)}. ${doCostume(porVer)}`);
    for (const { trabalho, detalhe: d, porque } of destes) {
      const minhas = trabalho.salas.map((s) => s.chave);
      if (!d) { avisos.push(`Não se conseguiu ver ao pormenor: ${nomesDe(trabalho.salas)}. ${doCostume(trabalho.salas)}${porque ? ` ${porque}` : ""}`); continue; }
      Object.assign(modelos, d.modelos); duvidas.push(...d.duvidas);
      if (d.falta) avisos.push(`Em ${nomesDe(trabalho.salas)} não se conseguiu ver tudo: faltam ${d.falta}.${porque ? ` ${porque}` : ""}`);
      if (d.perdidas) avisos.push(d.perdidas === 1 ? "Viu-se uma coisa que não se percebeu como era." : `Viram-se ${d.perdidas} coisas que não se percebeu como eram.`);
      // com uma só sala, o que vier com outro código só pode ser dela
      const sala = (c: string) => (minhas.includes(c) ? c : minhas.length === 1 ? minhas[0]! : c);
      // uma sala de que não veio nada não está vazia: não se viu
      const ditas = new Set([...d.salas.map((s) => sala(s.chave)), ...d.coisas.map((c) => sala(c.sala)), ...d.equipamentos.map((e) => sala(e.sala))]), caladas = trabalho.salas.filter((s) => !ditas.has(s.chave));
      if (caladas.length) avisos.push(`Não se conseguiu ver ao pormenor: ${nomesDe(caladas)}. ${doCostume(caladas)}`);
      for (const c of minhas) if (ditas.has(c)) vistas.set(c, d.salas.find((s) => sala(s.chave) === c) ?? null);
      for (const c of d.coisas) for (const g of c.lugares) moveis.push({ sala: sala(c.sala), modelo: c.modelo, ...g, exato: true });
      for (const e of d.equipamentos) equipamentos.push({ ...e, sala: sala(e.sala) });
    }
    return { ...p, moveis, equipamentos, salas: p.salas.map((s): SalaLida => { const v = vistas.get(s.chave); return { ...s, vista: vistas.has(s.chave), ...(v?.chao ? { chaoFeito: v.chao } : {}), ...(v?.dentro ? { dentro: v.dentro } : {}) }; }) };
  });
  return { ...lido, pisos, modelos, avisos, duvidas };
}
