// Do que o Claude leu nas imagens (função bmg-edificio-3d) para um edifício em 3D. O Claude diz que salas há, as medidas e onde viu
// cada coisa; aqui fazem-se as contas: alinha as paredes, tira sobreposições, põe portas e janelas no sítio (e as portas que faltam
// para se andar no edifício), escadas, equipamentos e móveis. Uma sala que não se viu por dentro leva a mobília do tipo dela.
// Uma leitura sem posições (a função antiga) continua a servir. Regras puras, com testes.
import {
  GRELHA, LADO_SALA_MAX, LADO_SALA_MIN, LIMITES, TINTAS, cabeLigacao, cabeOcupante, eAcabamento, encaixar, lerConstrucao, modeloPorId, nomeDoNivel, novaAbertura, novaLigacao, novoId, pegadaDoObjeto, pisoVazio, pisosSemLigacao,
  type Construcao, type IdChao, type LadosAcab, type Ocupante, type PisoC, type Ret, type Rot, type SalaC, type TipoLigacao,
} from "../tresd/regrasConstrucao";
import { categoriaDeAparelho, categoriaDoModelo, categoriaRegistavel, idModeloDoAtivo, nomeLivre } from "../tresd/modeloDoAtivo";
import type { AtivoPlanta } from "../tresd/regrasPlanta";
import { salaNoPonto } from "../tresd/regrasAcabamentos";
import { eAMedida, idAMedida, type AMedida } from "../tresd/regrasAMedida";
import { mobilarSala } from "../tresd/regrasSalasProntas";
import { eHex } from "../tresd/regrasVariantes";
import { chaoComCor, paredeComCor } from "./regrasDetalhe";
import { arrumarDivisorias, juntarSalasRepetidas, semRepetidas } from "./regrasRepetidos";
import { eDivisoria } from "../tresd/regrasDivisorias";
import { LADOS, alinhar, pontoNaSala, pousar, pousarMoveis, rotDoLado, type Desviado, type MovelNaSala } from "./regrasPousar";
import { assentar } from "./regrasAssentar";

export type Certeza = "alta" | "media" | "baixa";
export interface SalaLida { chave: string; nome: string; tipo: string; x: number; z: number; larg: number; prof: number; certeza: Certeza;
  /** Viu-se por dentro (há imagens dela): fica com os móveis que se viram. */
  vista?: boolean; chao?: string; parede?: string; chao_cor?: string; parede_cor?: string;
  /** Os números das imagens que a mostram, a contar do 1. */
  imagens?: number[];
  /** O que se viu na segunda volta, sala a sala (regrasDetalhe): vale mais do que o de cima. */
  chaoFeito?: IdChao; dentro?: LadosAcab }
/** `exato`: veio da segunda volta, com o tamanho certo; fica onde se viu, mesmo que toque um pouco no do lado. */
export interface MovelLido { sala: string; modelo: string; x: number; z: number; virado: string; exato?: boolean }
/** `x` e `z`: o centro, em metros, nas mesmas coordenadas das salas. Faltam nas leituras da função antiga. */
export interface PisoLido {
  nivel: number; salas: SalaLida[];
  portas: { de: string; para: string; x?: number; z?: number; estilo?: string; larg?: number; topo?: number }[];
  janelas: { sala: string; lado: string; quantas: number; x?: number; z?: number; estilo?: string; larg?: number; base?: number; topo?: number }[];
  equipamentos: { sala: string; nome: string; marca: string; certeza: Certeza; modelo?: string; x?: number; z?: number; virado?: string; vista?: AMedida }[];
  moveis?: MovelLido[];
}
export interface EdificioLido { resumo: string; medidas: "da_planta" | "das_notas" | "estimadas"; pisos: PisoLido[]; duvidas: string[];
  /** A leitura da legenda (graus) que corresponde a olhar para cima na planta. */
  rumo_cima?: number;
  /** As peças à medida que os móveis usam. */
  modelos?: Record<string, AMedida>;
  /** O que correu mal na segunda volta. */
  avisos?: string[] }
export interface EquipamentoVisto { chave: string; nome: string; marca: string | null; categoria: string | null; sala: string; nivel: number; piso: string; x: number; z: number; rot: Rot; certeza: Certeza;
  /** O modelo do catálogo que o desenha. */
  modelo: string | null;
  /** O aspeto dele, quando não é o do catálogo. */
  vista?: AMedida;
  /** Já está no desenho como objeto (um monitor em cima da mesa): se se juntar, sai de lá e passa a ativo; se não, fica. */
  objeto?: string }
export interface EdificioGerado { construcao: Construcao; equipamentos: EquipamentoVisto[]; confirmar: string[]; salas: number; area: number }

const PRONTA: Record<string, string> = {
  escritorio: "escritorio", reunioes: "reunioes", rececao: "rececao", copa: "copa", wc: "wc", sala_refeicoes: "sala_refeicoes", cozinha: "cozinha",
  loja: "loja", consultorio: "consultorio", ginasio: "ginasio", quarto: "quarto_hotel", estar: "estar", aula: "aula",
};
/** Uma sala de aula lida numa planta vem como sala de reuniões (ou «outro»): reconhece-se pelo nome. */
const prontaDe = (s: { tipo: string; nome: string }) => (["reunioes", "outro"].includes(s.tipo) && /\baulas?\b/i.test(s.nome) ? "aula" : PRONTA[s.tipo]);
const CHAO: Record<string, IdChao> = { corredor: "madeira", garagem: "cimento", tecnica: "cimento", arrumos: "cimento", escadas: "mosaico", elevador: "mosaico" };
const PASSAGEM = ["corredor", "rececao", "escadas", "estar"];
/** O comprimento de parede que chega para uma porta (0,9 m e as folgas). */
const PARA_PORTA = 1.5;

interface Sala extends Ret { id: string; chave: string; nome: string; tipo: string; certeza: Certeza; lida: SalaLida }
const area = (r: Ret) => (r.x1 - r.x0) * (r.z1 - r.z0);
const serve = (r: Ret) => r.x1 - r.x0 >= LADO_SALA_MIN && r.z1 - r.z0 >= LADO_SALA_MIN;
const sobrepostas = (a: Ret, b: Ret) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-6;
const finito = (...v: number[]) => v.every((n) => typeof n === "number" && Number.isFinite(n));
const curto = (t: string, n: number) => t.replace(/\s+/g, " ").trim().slice(0, n);

/** O maior retângulo que sobra de `a` depois de lhe tirar `b`. */
function semOPedaco(a: Ret, b: Ret): Ret | null {
  return [{ ...a, x1: b.x0 }, { ...a, x0: b.x1 }, { ...a, z1: b.z0 }, { ...a, z0: b.z1 }].filter(serve).sort((p, q) => area(q) - area(p))[0] ?? null;
}

/** Até onde uma faixa entre duas salas, que nenhuma imagem mostra, é medida a olho que falhou e não um sítio a sério. */
const FAIXA_MAX = 1;
/**
 * Uma faixa estreita e vazia entre duas salas fecha-se ao meio: ficava ali uma parede de fora, alta, a tapar a sala de trás. Só com
 * medidas estimadas (numa planta com medidas pode ser uma courette), e só se não houver outra sala no meio. Diz-se sempre.
 */
function fecharFaixas(salas: Sala[], passo: number, confirmar: string[]): void {
  for (const a of salas) for (const b of salas) {
    if (a === b) continue;
    for (const [i, f, p0, p1] of [["x0", "x1", "z0", "z1"], ["z0", "z1", "x0", "x1"]] as const) {
      const falta = b[i] - a[f], de = Math.max(a[p0], b[p0]), ate = Math.min(a[p1], b[p1]);
      if (falta <= 1e-6 || falta > FAIXA_MAX + 1e-6 || ate - de < 1) continue;
      const faixa = { [i]: a[f], [f]: b[i], [p0]: Math.min(a[p0], b[p0]), [p1]: Math.max(a[p1], b[p1]) } as unknown as Ret;
      if (salas.some((s) => s !== a && s !== b && sobrepostas(s, { x0: Math.min(faixa.x0, faixa.x1), x1: Math.max(faixa.x0, faixa.x1), z0: Math.min(faixa.z0, faixa.z1), z1: Math.max(faixa.z0, faixa.z1) }))) continue;
      const meio = Math.round((a[f] + b[i]) / 2 / passo) * passo;
      a[f] = meio; b[i] = meio;
      confirmar.push(`Entre «${a.nome}» e «${b.nome}» sobrava uma faixa de ${falta.toFixed(1).replace(".", ",")} m que não se via: fechou-se.`);
    }
  }
}

/** As salas de um piso, na grelha e sem se sobreporem. Da maior tira-se o bocado da mais pequena. */
function arrumarSalas(lidas: readonly SalaLida[], certas: boolean, confirmar: string[]): Sala[] {
  let salas: Sala[] = [];
  // com medidas da planta não se mexe nelas; as estimadas arredondam-se a 25 cm, com as paredes quase alinhadas a ficarem direitas
  const boas = lidas.filter((s) => finito(s.x, s.z, s.larg, s.prof) && s.larg > 0 && s.prof > 0), junta = certas ? 0.12 : 0.3, passo = certas ? 0.05 : 0.25;
  const emX = alinhar(boas.flatMap((s) => [s.x, s.x + s.larg]), junta, passo), emZ = alinhar(boas.flatMap((s) => [s.z, s.z + s.prof]), junta, passo);
  if (lidas.length > LIMITES.salas) confirmar.push(`Só couberam ${LIMITES.salas} salas num piso: ficaram ${lidas.length - LIMITES.salas} de fora.`);
  for (const s of lidas.slice(0, LIMITES.salas)) {
    if (!finito(s.x, s.z, s.larg, s.prof) || s.larg <= 0 || s.prof <= 0) { confirmar.push(`«${curto(s.nome, 60) || "Sala"}» ficou de fora: não se percebeu o tamanho.`); continue; }
    if (s.larg > LADO_SALA_MAX + GRELHA || s.prof > LADO_SALA_MAX + GRELHA) confirmar.push(`«${curto(s.nome, 60) || "Sala"}» ficou com ${LADO_SALA_MAX} m, o máximo de uma sala: parecia maior.`);
    // encaixam-se as duas pontas e não o tamanho: assim a parede de duas salas vizinhas continua a ser a mesma
    const x0 = emX(s.x), z0 = emZ(s.z);
    const x1 = Math.min(Math.max(emX(s.x + s.larg), x0 + LADO_SALA_MIN), x0 + LADO_SALA_MAX), z1 = Math.min(Math.max(emZ(s.z + s.prof), z0 + LADO_SALA_MIN), z0 + LADO_SALA_MAX);
    salas.push({ id: novoId("s"), chave: s.chave, nome: curto(s.nome, 60) || "Sala", tipo: s.tipo, certeza: s.certeza, lida: s, x0, z0, x1, z1 });
  }
  // folgas de meio metro entre duas salas (a espessura da parede, mal medida) fecham-se
  for (const a of salas) for (const b of salas) {
    if (a === b) continue;
    if (Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) >= 1 && b.x0 - a.x1 > 0 && b.x0 - a.x1 <= GRELHA) a.x1 = b.x0;
    if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) >= 1 && b.z0 - a.z1 > 0 && b.z0 - a.z1 <= GRELHA) a.z1 = b.z0;
  }
  if (!certas) fecharFaixas(salas, passo, confirmar);
  const pequenas = [...salas].sort((a, b) => area(a) - area(b)), fora = new Set<Sala>();
  for (let i = 0; i < pequenas.length; i++) for (let j = i + 1; j < pequenas.length; j++) {
    const b = pequenas[i]!, a = pequenas[j]!;
    if (fora.has(a) || fora.has(b) || !sobrepostas(a, b)) continue;
    const resto = semOPedaco(a, b);
    if (resto) {
      // meio metro a menos é a parede mal medida; mais do que isso diz-se
      if (area(resto) < area(a) * 0.8) confirmar.push(`«${a.nome}» ficou mais pequena: sobrepunha-se a «${b.nome}».`);
      Object.assign(a, resto);
    }
    else { fora.add(a); confirmar.push(`«${a.nome}» ficou de fora: ocupava o mesmo sítio que «${b.nome}».`); }
  }
  salas = salas.filter((s) => !fora.has(s));
  return salas;
}

interface Troco { x0: number; z0: number; x1: number; z1: number; comp: number }
/** Os bocados de parede que duas salas partilham, do maior para o menor. */
function paredesComuns(a: Ret, b: Ret): Troco[] {
  const z0 = Math.max(a.z0, b.z0), z1 = Math.min(a.z1, b.z1), x0 = Math.max(a.x0, b.x0), x1 = Math.min(a.x1, b.x1), t: Troco[] = [];
  for (const x of [a.x0 === b.x1 ? a.x0 : null, a.x1 === b.x0 ? a.x1 : null]) if (x != null && z1 > z0) t.push({ x0: x, x1: x, z0, z1, comp: z1 - z0 });
  for (const z of [a.z0 === b.z1 ? a.z0 : null, a.z1 === b.z0 ? a.z1 : null]) if (z != null && x1 > x0) t.push({ x0, x1, z0: z, z1: z, comp: x1 - x0 });
  return t.sort((p, q) => q.comp - p.comp);
}
const paredeComum = (a: Ret, b: Ret): Troco | null => paredesComuns(a, b)[0] ?? null;

/** Os bocados de um lado de uma sala que dão para fora. */
function paraFora(s: Ret, lado: string, todas: readonly Ret[]): Troco[] {
  const deitado = lado === "cima" || lado === "baixo", fixo = lado === "cima" ? s.z0 : lado === "baixo" ? s.z1 : lado === "esquerda" ? s.x0 : s.x1;
  const [ini, fim] = deitado ? [s.x0, s.x1] : [s.z0, s.z1];
  const dentro = lado === "cima" || lado === "esquerda" ? -0.1 : 0.1; // um passo para lá da parede: se estiver outra sala, não é fora
  const tapado = todas.filter((o) => o !== s && (deitado ? fixo + dentro > o.z0 && fixo + dentro < o.z1 : fixo + dentro > o.x0 && fixo + dentro < o.x1))
    .map((o) => (deitado ? [o.x0, o.x1] : [o.z0, o.z1]) as [number, number]).sort((a, b) => a[0] - b[0]);
  const livres: [number, number][] = [];
  let de = ini;
  for (const [a, b] of tapado) { if (a > de) livres.push([de, Math.min(a, fim)]); de = Math.max(de, b); if (de >= fim) break; }
  if (de < fim) livres.push([de, fim]);
  return livres.filter(([a, b]) => b - a > 0).map(([a, b]) => (deitado ? { x0: a, x1: b, z0: fixo, z1: fixo, comp: b - a } : { x0: fixo, x1: fixo, z0: a, z1: b, comp: b - a }));
}

type Medidas = { larg?: number; base?: number; topo?: number };
/** As medidas de um vão que se leram (0 ou nada: as de sempre), sem passar do bocado de parede onde está. */
function medidasLidas(o: Medidas, comp: number): Medidas {
  const v = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined), larg = v(o.larg);
  return { ...(larg ? { larg: Math.min(larg, Math.max(0.6, comp - 0.2)) } : {}), ...(finito(o.base!) ? { base: Math.max(0, o.base!) } : {}), ...(v(o.topo) ? { topo: o.topo } : {}) };
}
function porVao(p: PisoC, tipo: "porta" | "janela", t: Troco, onde = 0.5, estilo?: string, medidas: Medidas = {}): PisoC | null {
  const v = novaAbertura(p, tipo, t.x0 + (t.x1 - t.x0) * onde, t.z0 + (t.z1 - t.z0) * onde, estilo, medidasLidas(medidas, t.comp));
  return v ? { ...p, aberturas: [...p.aberturas, v] } : null;
}
interface Sitio { x: number; z: number }
/** Em que parte de um troço (0 a 1) fica o ponto dele mais perto de `s`, e a que distância está. */
function noTroco(t: Troco, s: Sitio): { parte: number; dist: number } {
  const parte = Math.min(1, Math.max(0, t.x1 > t.x0 ? (s.x - t.x0) / (t.x1 - t.x0) : (s.z - t.z0) / (t.z1 - t.z0)));
  return { parte, dist: Math.hypot(t.x0 + (t.x1 - t.x0) * parte - s.x, t.z0 + (t.z1 - t.z0) * parte - s.z) };
}
/** Põe um vão no sítio dito, no troço mais perto. O meio do vão nunca passa das pontas do troço: senão ia parar à sala do lado. */
function porVaoEm(p: PisoC, tipo: "porta" | "janela", ts: readonly Troco[], s: Sitio, estilo?: string, medidas: Medidas = {}): PisoC | null {
  const pouco = !!medidas.larg && medidas.larg < (tipo === "porta" ? 0.8 : 1.2), minimo = pouco ? medidas.larg! + 0.2 : tipo === "porta" ? 1 : 1.4;
  for (const { t, parte } of ts.filter((x) => x.comp >= minimo - 1e-6).map((t) => ({ t, ...noTroco(t, s) })).sort((a, b) => a.dist - b.dist)) {
    const larg = medidasLidas(medidas, t.comp).larg ?? (tipo === "porta" ? 0.9 : 1.2), f = Math.min(0.5, (larg / 2 + 0.1) / t.comp), novo = porVao(p, tipo, t, Math.min(1 - f, Math.max(f, parte)), estilo, medidas);
    if (novo) return novo;
  }
  return null;
}
/** O sítio de uma coisa lida, na sala já arrumada. null: a leitura não o diz. */
const sitioLido = (s: Sala, o: { x?: number; z?: number }): Sitio | null => (finito(o.x!, o.z!) ? pontoNaSala(s.lida, s, o.x!, o.z!) : null);

function porPortas(p: PisoC, salas: Sala[], lido: PisoLido, confirmar: string[]): PisoC {
  const porChave = new Map(salas.map((s) => [s.chave, s])), grupo = new Map(salas.map((s) => [s.id, s.id])), feitas = new Set<string>();
  const raiz = (id: string): string => { let r = id; while (grupo.get(r) !== r) r = grupo.get(r)!; return r; };
  const ligar = (a: Sala, b: Sala, onde: Sitio | null = null, estilo?: string, medidas?: Medidas): boolean => {
    const par = [a.id, b.id].sort().join("|");
    // a mesma porta dita duas vezes é uma só; com sítios diferentes, são duas
    if (feitas.has(par) && !onde) return true;
    const t = paredeComum(a, b), noSitio = onde ? porVaoEm(p, "porta", paredesComuns(a, b), onde, estilo, medidas) : null;
    if (feitas.has(par) && !noSitio) return true;
    const novo = noSitio ?? (t && t.comp >= PARA_PORTA - 0.5 ? porVao(p, "porta", t, 0.5, estilo) ?? porVao(p, "porta", t, 0.25, estilo) : null);
    if (!novo) return false;
    p = novo; feitas.add(par); grupo.set(raiz(a.id), raiz(b.id));
    return true;
  };
  const rua = (s: Sala, onde: Sitio | null = null, estilo?: string, medidas?: Medidas): boolean => {
    const noSitio = onde ? porVaoEm(p, "porta", LADOS.flatMap((l) => paraFora(s, l, salas)), onde, estilo, medidas) : null;
    if (noSitio) { p = noSitio; return true; }
    const t = LADOS.flatMap((l) => paraFora(s, l, salas)).filter((x) => x.comp >= PARA_PORTA - 0.5).sort((a, b) => b.comp - a.comp);
    for (const x of t) { const novo = porVao(p, "porta", x, 0.5, estilo); if (novo) { p = novo; return true; } }
    return false;
  };
  let haRua = false;
  for (const o of lido.portas) {
    const a = porChave.get(o.de), b = porChave.get(o.para);
    if (a && b && a !== b) ligar(a, b, sitioLido(a, o), o.estilo, o);
    else if ((a && o.para === "rua") || (b && o.de === "rua")) haRua = rua((a ?? b)!, sitioLido((a ?? b)!, o), o.estilo, o) || haRua;
  }
  // as salas a que não se chegava ligam-se à vizinha: primeiro às de passagem, depois pela parede maior
  const pares = salas.flatMap((a, i) => salas.slice(i + 1).map((b) => ({ a, b, comp: paredeComum(a, b)?.comp ?? 0, passa: PASSAGEM.includes(a.tipo) || PASSAGEM.includes(b.tipo) })))
    .filter((x) => x.comp > 0).sort((x, y) => Number(y.passa) - Number(x.passa) || y.comp - x.comp);
  for (const { a, b } of pares) if (raiz(a.id) !== raiz(b.id)) ligar(a, b);
  const grupos = new Set(salas.map((s) => raiz(s.id)));
  if (grupos.size > 1) confirmar.push(`No ${nomeDoNivel(lido.nivel)} há salas sem ligação às outras: vê onde são as portas.`);
  if (lido.nivel === 0 && !haRua) {
    const ordem = [...salas].sort((a, b) => Number(b.tipo === "rececao") - Number(a.tipo === "rececao") || Number(PASSAGEM.includes(b.tipo)) - Number(PASSAGEM.includes(a.tipo)) || area(b) - area(a));
    if (ordem.some((s) => rua(s))) confirmar.push("Não se via a porta da rua: ficou onde parecia fazer mais sentido.");
  }
  return p;
}

function porJanelas(p: PisoC, salas: Sala[], lido: PisoLido): PisoC {
  const porChave = new Map(salas.map((s) => [s.chave, s]));
  for (const j of lido.janelas) {
    const s = porChave.get(j.sala);
    if (!s || !(LADOS as readonly string[]).includes(j.lado) || !finito(j.quantas)) continue;
    const onde = sitioLido(s, j);
    if (onde) { p = porVaoEm(p, "janela", paraFora(s, j.lado, salas), onde, j.estilo, j) ?? p; continue; }
    const t = paraFora(s, j.lado, salas).sort((a, b) => b.comp - a.comp)[0];
    if (!t || t.comp < 1.5) continue;
    const n = Math.min(Math.max(1, Math.round(j.quantas)), Math.floor(t.comp / 1.5));
    for (let i = 0; i < n; i++) p = porVao(p, "janela", t, (i + 0.5) / n) ?? p;
  }
  return p;
}

const categoriaDe = (nome: string): string | null => { const m = idModeloDoAtivo({ tipo: "equipamento", nome }); return m ? categoriaDoModelo(m) : null; };
const PEGADA_EQUIPAMENTO = { larg: 0.8, prof: 0.6 };
/** O modelo do catálogo que desenha um equipamento: o que o Claude disse, se existir; senão, pelo nome. */
const modeloDoEquipamento = (e: { nome: string; modelo?: string }): string | null => (e.modelo && modeloPorId(e.modelo) ? e.modelo : idModeloDoAtivo({ tipo: "equipamento", nome: e.nome }));
/** Um sítio livre, encostado a uma parede da sala, para um equipamento. Sem nenhum, o meio da sala. */
function sitioDoEquipamento(p: PisoC, s: Sala, ocupados: readonly Ocupante[]): { x: number; z: number } {
  const c: { x: number; z: number }[] = [];
  for (let x = s.x0 + 0.5; x <= s.x1 - 0.5; x += GRELHA) c.push({ x, z: s.z0 + 0.5 }, { x, z: s.z1 - 0.5 });
  for (let z = s.z0 + 1; z <= s.z1 - 1; z += GRELHA) c.push({ x: s.x0 + 0.5, z }, { x: s.x1 - 0.5, z });
  const livre = c.find((q) => cabeOcupante(p, { id: "novo", ...q, ...PEGADA_EQUIPAMENTO })
    && !ocupados.some((o) => Math.abs(o.x - q.x) < 1 && Math.abs(o.z - q.z) < 1)
    && !p.aberturas.some((a) => a.tipo === "porta" && Math.hypot(a.x - q.x, a.z - q.z) < 1.2));
  return livre ?? { x: encaixar((s.x0 + s.x1) / 2), z: encaixar((s.z0 + s.z1) / 2) };
}

const chaoLido = (s: SalaLida): IdChao | null => s.chaoFeito ?? chaoComCor(s.chao, s.chao_cor);
/** A cor (ou o padrão) das paredes de uma sala, como se viu. */
function paredeLida(s: SalaLida): Partial<Pick<SalaC, "tinta" | "dentro">> {
  const v = eHex(s.parede_cor) ? paredeComCor(s.parede, s.parede_cor) : s.parede, tinta = TINTAS.find((t) => t.id === v)?.id;
  const base = tinta ? { tinta } : eAcabamento(v) ? { dentro: [v, v, v, v] as LadosAcab } : {};
  // um lado que não se viu de perto fica com a cor que se viu de longe
  return s.dentro ? { ...base, dentro: s.dentro.map((d, i) => d ?? base.dentro?.[i] ?? null) as unknown as LadosAcab } : base;
}

/** Primeiro o que ficou de fora ou mudou, depois as dúvidas do Claude. Se forem muitas, diz-se quantas faltam. */
const resumir = (l: string[], max = 12) => (l.length > max ? [...l.slice(0, max - 1), `E mais ${l.length - max + 1} pontos: confirma o edifício todo.`] : l);

/** Monta o edifício. null: nas imagens não havia nenhuma sala que se aproveitasse. */
export function montarEdificio(lidoAssim: EdificioLido): EdificioGerado | null {
  const lido = juntarSalasRepetidas(lidoAssim);
  const confirmar: string[] = [...(lido.avisos ?? [])];
  // dois pisos com o mesmo nível juntam-se num só (não se perde nenhum)
  if (lido.pisos.length > LIMITES.pisos) confirmar.push(`Só couberam ${LIMITES.pisos} pisos: ficaram ${lido.pisos.length - LIMITES.pisos} de fora.`);
  const niveis = new Map<number, PisoLido>();
  for (const p of lido.pisos.slice(0, LIMITES.pisos)) {
    if (!finito(p.nivel)) continue;
    const nivel = Math.min(Math.max(Math.round(p.nivel), -5), 60), ja = niveis.get(nivel);
    niveis.set(nivel, ja ? { nivel, salas: [...ja.salas, ...p.salas], portas: [...ja.portas, ...p.portas], janelas: [...ja.janelas, ...p.janelas], equipamentos: [...ja.equipamentos, ...p.equipamentos], moveis: [...(ja.moveis ?? []), ...(p.moveis ?? [])] } : { ...p, nivel });
  }
  for (const p of niveis.values()) if (!p.salas.length) confirmar.push(`${nomeDoNivel(p.nivel)}: ficou de fora, não se viu nenhuma sala.`);
  const pisos = [...niveis.values()].sort((a, b) => a.nivel - b.nivel).map((l) => ({ ...semRepetidas(l), salas: arrumarSalas(l.salas, lido.medidas !== "estimadas", confirmar) })).map(({ piso, ...x }) => ({ lido: piso, ...x })).filter((x) => x.salas.length);
  if (!pisos.length) return null;

  // o canto do edifício fica no (0, 0); todos os pisos andam o mesmo, para continuarem uns por cima dos outros
  const todas = pisos.flatMap((x) => x.salas), dx = Math.min(...todas.map((s) => s.x0)), dz = Math.min(...todas.map((s) => s.z0));
  for (const s of todas) { s.x0 -= dx; s.x1 -= dx; s.z0 -= dz; s.z1 -= dz; }

  const equipamentos: EquipamentoVisto[] = [], feitos: PisoC[] = [], modelos: Record<string, AMedida> = { ...lido.modelos };
  let repetidas = pisos.reduce((t, x) => t + x.quantas, 0);
  for (const { lido: l, salas } of pisos) {
    let p: PisoC = {
      ...pisoVazio(l.nivel),
      salas: salas.map((s): SalaC => ({ id: s.id, nome: s.nome, x: s.x0, z: s.z0, larg: s.x1 - s.x0, prof: s.z1 - s.z0, chao: chaoLido(s.lida) ?? CHAO[s.tipo] ?? "mosaico", ativoId: null, ...paredeLida(s.lida) })),
    };
    p = porJanelas(porPortas(p, salas, l, confirmar), salas, l);
    if (pisos.some((x) => x.lido.nivel === l.nivel + 1)) for (const s of salas) {
      const tipo: TipoLigacao | null = s.tipo === "escadas" ? "escada" : s.tipo === "elevador" ? "elevador" : null;
      if (!tipo) continue;
      const x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2;
      for (const rot of (s.z1 - s.z0 >= s.x1 - s.x0 ? [0, 90] : [90, 0]) as (0 | 90)[]) {
        const nova = cabeLigacao(p, tipo, encaixar(x), encaixar(z), rot) ? novaLigacao(p, tipo, x, z, rot) : null;
        if (nova) { p = { ...p, ligacoes: [...p.ligacoes, nova] }; break; }
      }
    }
    // primeiro os equipamentos, depois os móveis: os móveis é que se desviam
    const ocupados: Ocupante[] = [], desviados: Desviado[] = [], porChave = new Map(salas.map((s) => [s.chave, s]));
    if (l.equipamentos.length > 60) confirmar.push(`${nomeDoNivel(l.nivel)}: só se juntam 60 equipamentos de cada vez, ficaram ${l.equipamentos.length - 60} de fora.`);
    for (const e of l.equipamentos.slice(0, 60)) {
      const nome = curto(e.nome, 120), s = porChave.get(e.sala) ?? salas[0]!;
      if (!nome) continue;
      if (!porChave.has(e.sala)) confirmar.push(`«${nome}»: não se percebeu em que sala está, ficou em «${s.nome}».`);
      const modelo = modeloDoEquipamento(e), visto = porChave.has(e.sala) ? sitioLido(s, e) : null;
      const posto = visto && modelo ? pousar(p, s, modelo, visto.x, visto.z, rotDoLado(e.virado), ocupados, false, false) ?? pousar(p, s, modelo, visto.x, visto.z, rotDoLado(e.virado), ocupados, true) : null;
      const onde = posto ?? { ...sitioDoEquipamento(p, s, ocupados), rot: 0 as Rot }, chave = `e${equipamentos.length + 1}`;
      const pegada = posto && modelo ? pegadaDoObjeto({ modelo, rot: posto.rot }) : PEGADA_EQUIPAMENTO;
      // o que está em cima de um balcão não ocupa o chão
      if (!(posto && modelo && modeloPorId(modelo)?.tapete)) {
        ocupados.push({ id: chave, x: onde.x, z: onde.z, larg: pegada.larg, prof: pegada.prof });
        if (visto && posto) desviados.push({ x0: visto.x - pegada.larg / 2, x1: visto.x + pegada.larg / 2, z0: visto.z - pegada.prof / 2, z1: visto.z + pegada.prof / 2, dx: posto.x - visto.x, dz: posto.z - visto.z });
      }
      equipamentos.push({ chave, nome, marca: curto(e.marca, 80) || null, categoria: (modelo && categoriaDoModelo(modelo)) ?? categoriaDe(nome) ?? (modelo ? categoriaRegistavel(modelo) : null), sala: s.nome, nivel: l.nivel, piso: nomeDoNivel(l.nivel), ...onde, certeza: e.certeza, modelo, ...(e.vista ? { vista: e.vista } : {}) });
    }
    // uma sala que se viu por dentro fica como se viu; as outras levam a mobília do tipo delas
    const viuSe = (s: Sala) => !!l.moveis && s.lida.vista === true;
    for (const s of salas) {
      const pronta = prontaDe(s), nova = pronta && !viuSe(s) ? mobilarSala(p, s.id, pronta, ocupados)?.p : null;
      // a sala-tipo só traz os móveis: o chão e as paredes lidos ficam
      if (nova) p = l.moveis ? { ...nova, salas: p.salas } : nova;
    }
    const lidos = (l.moveis ?? []).flatMap((m): MovelNaSala[] => {
      const s = porChave.get(m.sala), onde = s && modeloPorId(m.modelo) ? sitioLido(s, m) : null;
      // numa sala-tipo, o que a planta mostra troca de lugar com o igual que lá se pôs
      if (s && onde && !viuSe(s)) { const igual = p.objetos.find((o) => o.modelo === m.modelo && o.x > s.x0 && o.x < s.x1 && o.z > s.z0 && o.z < s.z1); if (igual) p = { ...p, objetos: p.objetos.filter((o) => o !== igual) }; }
      return s && onde ? [{ modelo: m.modelo, ...onde, rot: rotDoLado(m.virado), sala: s, exato: m.exato }] : [];
    });
    // uma divisória é a parede: vai para a linha dela, uma vez só, por mais lados de onde se tenha visto
    const div = arrumarDivisorias(p.salas, p.aberturas, lidos.filter((m) => m.exato && eDivisoria(m.modelo))), moveis = [...lidos.filter((m) => !(m.exato && eDivisoria(m.modelo))), ...(div.soltas as MovelNaSala[])];
    repetidas += div.fora;
    p = { ...p, objetos: [...p.objetos, ...div.postas.map((o) => ({ id: novoId("o"), modelo: o.modelo, x: o.x, z: o.z, rot: o.rot }))].slice(0, LIMITES.objetos) };
    const feitosMoveis = pousarMoveis(p, moveis, ocupados, desviados);
    p = feitosMoveis.p;
    // a máquina de café vai atrás do balcão, se ele teve de se desviar
    for (const e of equipamentos) if (e.nivel === l.nivel && e.modelo && modeloPorId(e.modelo)?.tapete) { const d = feitosMoveis.desvio(e.x, e.z); e.x += d.x; e.z += d.z; }
    // o que está em cima de um móvel fica todo em cima dele, à altura do tampo
    const pousadas = assentar(p, modelos, equipamentos.flatMap((e) => (e.nivel === l.nivel && e.modelo ? [{ modelo: e.modelo, x: e.x, z: e.z, rot: e.rot }] : [])));
    p = pousadas.p; Object.assign(modelos, pousadas.modelos);
    const semModelo = (l.moveis ?? []).filter((m) => !porChave.has(m.sala) || !modeloPorId(m.modelo)).length;
    if (semModelo) confirmar.push(`${nomeDoNivel(l.nivel)}: ${semModelo === 1 ? "viu-se um móvel que a maquete não sabe desenhar" : `viram-se ${semModelo} móveis que a maquete não sabe desenhar`}.`);
    if (feitosMoveis.faltaram) confirmar.push(`${nomeDoNivel(l.nivel)}: ${feitosMoveis.faltaram === 1 ? "um móvel não coube" : `${feitosMoveis.faltaram} móveis não couberam`}, vê se as medidas estão certas.`);
    feitos.push(p);
  }

  const construcao = lerConstrucao({ v: 1, pisos: feitos, ...(lido.modelos ? { modelos } : {}) });
  if (!construcao) return null;
  if (pisosSemLigacao(construcao).length) confirmar.push("Há pisos sem escada nem elevador: junta onde se sobe.");
  if (repetidas) confirmar.push(repetidas === 1 ? "Uma coisa tinha sido vista duas vezes: ficou uma." : `${repetidas} coisas tinham sido vistas mais do que uma vez: ficou uma de cada.`);
  const incertas = todas.filter((s) => s.certeza === "baixa").map((s) => `«${s.nome}»`);
  if (incertas.length) confirmar.push(`Medidas pouco certas: ${incertas.slice(0, 6).join(", ")}${incertas.length > 6 ? ` e mais ${incertas.length - 6}` : ""}.`);
  for (const o of aparelhosNoDesenho(construcao)) {
    const nome = nomeLivre(o.nome, equipamentos.map((e) => e.nome)), vista = construcao.modelos?.[o.modelo];
    equipamentos.push({ chave: `o${equipamentos.length + 1}`, nome, marca: null, categoria: o.categoria, sala: o.sala, nivel: o.nivel, piso: nomeDoNivel(o.nivel), x: o.x, z: o.z, rot: o.rot, certeza: "media", modelo: o.modelo, objeto: o.id, ...(vista ? { vista } : {}) });
  }
  return {
    construcao, equipamentos, salas: todas.length, area: Math.round(todas.reduce((t, s) => t + area(s), 0)),
    confirmar: resumir([...new Set([...confirmar, ...lido.duvidas.map((d) => curto(d, 200)).filter(Boolean)])]),
  };
}

export interface AparelhoNoDesenho { id: string; nome: string; modelo: string; categoria: string; sala: string; nivel: number; x: number; z: number; rot: Rot }
/** Os aparelhos que se viram e estão no desenho só como objetos. A mobília das salas-tipo não conta: essa ninguém a viu. */
export const aparelhosNoDesenho = (c: Construcao): AparelhoNoDesenho[] => c.pisos.flatMap((p) => p.objetos.flatMap((o) => {
  const categoria = eAMedida(o.modelo) ? categoriaDeAparelho(o.modelo) : null, s = categoria ? salaNoPonto(p, o.x, o.z) : null;
  return categoria ? [{ id: o.id, nome: modeloPorId(o.modelo)!.nome, modelo: o.modelo, categoria, sala: s?.nome ?? "", nivel: p.nivel, x: o.x, z: o.z, rot: o.rot }] : [];
}));
/** O desenho sem os objetos que passaram a ativos. */
export function semOsJuntos(c: Construcao, vistos: readonly EquipamentoVisto[]): Construcao {
  const fora = new Set(vistos.flatMap((e) => (e.objeto ? [e.objeto] : [])));
  return fora.size ? { ...c, pisos: c.pisos.map((p) => ({ ...p, objetos: p.objetos.filter((o) => !fora.has(o.id)) })) } : c;
}
/** O desenho novo com o aspeto que os ativos já registados tinham no antigo. */
export function comAspetosDe(c: Construcao, antiga: Construcao | null): Construcao {
  if (!antiga?.vistas) return c;
  const usados = new Set(Object.values(antiga.vistas));
  return { ...c, vistas: { ...antiga.vistas, ...c.vistas }, modelos: { ...Object.fromEntries(Object.entries(antiga.modelos ?? {}).filter(([id]) => usados.has(id))), ...c.modelos } };
}

/** Os equipamentos vistos como ativos a fingir, para se verem na maquete antes de guardar. Os que já lá estão como objetos não se repetem. */
export const ativosDoDesenho = (vistos: readonly EquipamentoVisto[]): AtivoPlanta[] => vistos.filter((e) => !e.objeto).map((e) => ({ id: e.chave, codigo: null, subcategoria: null, espaco_id: null, pos_y: null, area_m2: null, estado: "ok" as const, ...ativoDoVisto(e) }));
/** O edifício com cada equipamento virado para onde se viu e com o aspeto que tinha. `idDe`: o id com que o ativo fica (undefined: não se junta). */
export function comRotacoes(c: Construcao, vistos: readonly EquipamentoVisto[], idDe: (e: EquipamentoVisto) => string | undefined): Construcao {
  const pares = vistos.flatMap((e) => { const id = idDe(e); return id && e.rot ? [[id, e.rot] as const] : []; });
  const vistas = vistos.flatMap((e) => { const id = idDe(e); return id && e.vista ? [{ id, a: e.vista, m: idAMedida(e.vista) }] : []; });
  if (!pares.length && !vistas.length) return c;
  return {
    ...c, ...(pares.length ? { rotacoes: { ...c.rotacoes, ...Object.fromEntries(pares) } } : {}),
    ...(vistas.length ? { vistas: { ...c.vistas, ...Object.fromEntries(vistas.map((v) => [v.id, v.m])) }, modelos: { ...c.modelos, ...Object.fromEntries(vistas.map((v) => [v.m, v.a])) } } : {}),
  };
}

/** A ficha do ativo de um equipamento que se viu nas imagens. */
export function ativoDoVisto(e: EquipamentoVisto) {
  return { nome: e.nome, tipo: "equipamento" as const, categoria: e.categoria, marca: e.marca, piso: e.piso, pos_x: e.x, pos_z: e.z };
}

const semAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** Os que têm o nome de um ativo que o edifício já tem. */
export function jaNaLista(vistos: readonly EquipamentoVisto[], ativos: readonly { nome: string }[]): Set<string> {
  const ja = new Set(ativos.map((a) => semAcentos(a.nome)));
  return new Set(vistos.filter((e) => ja.has(semAcentos(e.nome))).map((e) => e.chave));
}
/** Os que vêm escolhidos para juntar. Sem a lista de ativos (null) não se escolhe nenhum: podiam entrar repetidos. */
export function porJuntar(vistos: readonly EquipamentoVisto[], ativos: readonly { nome: string }[] | null): Set<string> {
  if (!ativos) return new Set();
  const ja = jaNaLista(vistos, ativos);
  return new Set(vistos.filter((e) => e.certeza !== "baixa" && !ja.has(e.chave)).map((e) => e.chave));
}

/** Lê a resposta da função sem confiar nela. null: não é o que se esperava. */
export function lerResposta(d: unknown): EdificioLido | null {
  const o = d as Partial<EdificioLido> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.pisos)) return null;
  const lista = <T,>(v: unknown, ok: (x: T) => boolean): T[] => (Array.isArray(v) ? (v as T[]).filter((x) => !!x && typeof x === "object" && ok(x)) : []);
  const t = (v: unknown) => typeof v === "string";
  return {
    resumo: t(o.resumo) ? o.resumo! : "", medidas: o.medidas === "da_planta" || o.medidas === "das_notas" ? o.medidas : "estimadas",
    ...(finito(o.rumo_cima!) ? { rumo_cima: o.rumo_cima } : {}),
    duvidas: Array.isArray(o.duvidas) ? o.duvidas.filter((x) => t(x)) : [],
    pisos: lista<PisoLido>(o.pisos, (p) => finito(p.nivel)).map((p) => ({
      nivel: p.nivel,
      salas: lista<SalaLida>(p.salas, (s) => t(s.chave) && t(s.nome) && t(s.tipo) && finito(s.x, s.z, s.larg, s.prof)).map((s) => ({ ...s, ...(s.imagens ? { imagens: Array.isArray(s.imagens) ? s.imagens.filter((n) => finito(n)) : [] } : {}) })),
      ...(Array.isArray(p.moveis) ? { moveis: lista<MovelLido>(p.moveis, (x) => t(x.sala) && t(x.modelo) && finito(x.x, x.z)) } : {}),
      portas: lista(p.portas, (x: PisoLido["portas"][number]) => t(x.de) && t(x.para)),
      janelas: lista(p.janelas, (x: PisoLido["janelas"][number]) => t(x.sala) && t(x.lado)).map((x) => ({ ...x, quantas: finito(x.quantas) ? x.quantas : 1 })),
      equipamentos: lista(p.equipamentos, (x: PisoLido["equipamentos"][number]) => t(x.sala) && t(x.nome) && t(x.marca)),
    })),
  };
}
