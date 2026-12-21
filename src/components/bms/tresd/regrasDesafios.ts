// BMLar Beta (21/12/2026): os desafios do modo «Construir» (equipa BMG), para dar vontade de acabar bem o edifício: cada desafio vale
// pontos, os pontos dão um nível (de Aprendiz a Mestre de obras), e quem cumpre um desafio durante a sessão tem festa. Tudo se calcula
// da própria construção (nada se grava à parte): abrir o mesmo edifício mostra os mesmos desafios cumpridos. Puro e testado.
import { ambienteDaSala } from "./regrasAmbiente";
import type { Forma } from "./regrasPlanta";

/** Os equipamentos reais de cada sala de um piso (por id da sala), quando se sabem: o ambiente conta com eles (a climatização). */
export type EquipamentosDoPiso = (p: PisoC) => ReadonlyMap<string, readonly Forma[]>;
const ambienteCom = (p: PisoC, s: SalaC, eq?: EquipamentosDoPiso) => ambienteDaSala(p, s, eq ? eq(p).get(s.id) ?? [] : undefined);
import { TINTA_POR_OMISSAO, modeloPorId, type Construcao, type PisoC, type SalaC } from "./regrasConstrucao";

export interface Desafio {
  id: string;
  nome: string;
  /** O que é preciso fazer (uma frase). */
  como: string;
  pontos: number;
  /** Quanto falta: [feito, total] (para a barrinha). */
  progresso: (c: Construcao, eq?: EquipamentosDoPiso) => [number, number];
}

const salas = (c: Construcao) => c.pisos.flatMap((p) => p.salas);
const objetos = (c: Construcao) => c.pisos.flatMap((p) => p.objetos);
/** Se uma porta ou janela fica numa das paredes da sala. */
function naParede(s: SalaC, x: number, z: number): boolean {
  const T = 0.2;
  const dentroX = x >= s.x - T && x <= s.x + s.larg + T, dentroZ = z >= s.z - T && z <= s.z + s.prof + T;
  return (dentroX && (Math.abs(z - s.z) < T || Math.abs(z - (s.z + s.prof)) < T)) || (dentroZ && (Math.abs(x - s.x) < T || Math.abs(x - (s.x + s.larg)) < T));
}
const salasCom = (c: Construcao, tipo: "porta" | "janela") =>
  c.pisos.flatMap((p: PisoC) => p.salas.map((s) => p.aberturas.some((a) => a.tipo === tipo && naParede(s, a.x, a.z))));
const pintada = (s: SalaC) => (s.tinta != null && s.tinta !== TINTA_POR_OMISSAO) || (s.dentro ?? []).some((x) => x != null);
const objetosNaSala = (p: PisoC, s: SalaC) => p.objetos.filter((o) => o.x > s.x && o.x < s.x + s.larg && o.z > s.z && o.z < s.z + s.prof).length;
const tem = (id: string, ...tags: string[]) => {
  const m = modeloPorId(id);
  return !!m && tags.some((t) => m.id === t || m.id.startsWith(`${t}_`) || (m.tags ?? []).includes(t));
};
const todas = (lista: boolean[]): [number, number] => [lista.filter(Boolean).length, Math.max(lista.length, 1)];
const ate = (n: number, total: number): [number, number] => [Math.min(n, total), total];

export const DESAFIOS: readonly Desafio[] = [
  { id: "primeira_sala", nome: "A primeira sala", como: "Desenhe uma sala.", pontos: 10, progresso: (c) => ate(salas(c).length, 1) },
  { id: "portas", nome: "Tudo com porta", como: "Todas as salas com uma porta (pelo menos 2 salas).", pontos: 20, progresso: (c) => { const l = salasCom(c, "porta"); return l.length < 2 ? ate(l.filter(Boolean).length, 2) : todas(l); } },
  { id: "janelas", nome: "Luz natural", como: "Todas as salas com uma janela (pelo menos 2 salas).", pontos: 20, progresso: (c) => { const l = salasCom(c, "janela"); return l.length < 2 ? ate(l.filter(Boolean).length, 2) : todas(l); } },
  { id: "mobilada", nome: "Sala recheada", como: "Uma sala com 5 ou mais objetos.", pontos: 20, progresso: (c) => ate(Math.max(0, ...c.pisos.flatMap((p) => p.salas.map((s) => objetosNaSala(p, s)))), 5) },
  { id: "cores", nome: "Cor nas paredes", como: "Pinte 3 salas por dentro.", pontos: 20, progresso: (c) => ate(salas(c).filter(pintada).length, 3) },
  { id: "fachada", nome: "Cara nova", como: "Escolha a fachada do edifício.", pontos: 15, progresso: (c) => ate(c.fachada ? 1 : 0, 1) },
  { id: "telhado", nome: "Telhado à medida", como: "Escolha a forma ou a cor do telhado.", pontos: 15, progresso: (c) => ate(c.telhado ? 1 : 0, 1) },
  { id: "andares", nome: "Mais um andar", como: "Dois pisos com salas e uma escada ou elevador entre eles.", pontos: 30, progresso: (c) => [(c.pisos.filter((p) => p.salas.length).length >= 2 ? 1 : 0) + (c.pisos.some((p) => p.ligacoes.length) ? 1 : 0), 2] },
  { id: "cave", nome: "Lá em baixo", como: "Uma sala na cave.", pontos: 20, progresso: (c) => ate(c.pisos.some((p) => p.nivel < 0 && p.salas.length) ? 1 : 0, 1) },
  { id: "postos", nome: "Equipa sentada", como: "4 secretárias, cada uma com a sua cadeira.", pontos: 25, progresso: (c) => ate(Math.min(objetos(c).filter((o) => tem(o.modelo, "secretaria")).length, objetos(c).filter((o) => tem(o.modelo, "cadeira")).length), 4) },
  { id: "plantas", nome: "Mão verde", como: "Ponha 3 plantas.", pontos: 10, progresso: (c) => ate(objetos(c).filter((o) => tem(o.modelo, "planta", "palmeira", "cato", "vaso", "floreira")).length, 3) },
  { id: "cinco_estrelas", nome: "Cinco corações", como: "Uma sala com o ambiente nos 5 corações.", pontos: 40, progresso: (c, eq) => ate(Math.max(0, ...c.pisos.flatMap((p) => p.salas.map((s) => ambienteCom(p, s, eq).estrelas))), 5) },
  { id: "acolhedor", nome: "Edifício acolhedor", como: "Todas as salas com 3 corações ou mais (pelo menos 3 salas).", pontos: 30, progresso: (c, eq) => { const l = c.pisos.flatMap((p) => p.salas.map((s) => ambienteCom(p, s, eq).estrelas >= 3)); return l.length < 3 ? ate(l.filter(Boolean).length, 3) : todas(l); } },
  { id: "area", nome: "Obra grande", como: "Chegue aos 150 m² de salas.", pontos: 30, progresso: (c) => ate(Math.floor(salas(c).reduce((t, s) => t + s.larg * s.prof, 0)), 150) },
];

export const NIVEIS: readonly { nome: string; desde: number }[] = [
  { nome: "Aprendiz", desde: 0 },
  { nome: "Construtor", desde: 60 },
  { nome: "Arquiteto", desde: 140 },
  { nome: "Mestre de obras", desde: 220 },
  { nome: "Lenda da BMG", desde: 300 },
];

export interface EstadoDesafios {
  feitos: string[];
  pontos: number;
  total: number;
  nivel: string;
  /** O nível seguinte e os pontos que faltam (null no último). */
  seguinte: { nome: string; faltam: number } | null;
}

export const desafioFeito = (d: Desafio, c: Construcao, eq?: EquipamentosDoPiso) => { const [f, t] = d.progresso(c, eq); return f >= t; };

export function estadoDosDesafios(c: Construcao, eq?: EquipamentosDoPiso): EstadoDesafios {
  const feitos = DESAFIOS.filter((d) => desafioFeito(d, c, eq));
  const pontos = feitos.reduce((t, d) => t + d.pontos, 0);
  const total = DESAFIOS.reduce((t, d) => t + d.pontos, 0);
  let i = 0;
  NIVEIS.forEach((n, k) => { if (pontos >= n.desde) i = k; });
  const prox = NIVEIS[i + 1];
  return { feitos: feitos.map((d) => d.id), pontos, total, nivel: NIVEIS[i]!.nome, seguinte: prox ? { nome: prox.nome, faltam: prox.desde - pontos } : null };
}

/** Os desafios que passaram a cumpridos de uma versão da construção para a seguinte (para a festa). */
export function desafiosNovos(antes: readonly string[], agora: readonly string[]): Desafio[] {
  return DESAFIOS.filter((d) => agora.includes(d.id) && !antes.includes(d.id));
}

// ---------------------------------------------------------------------------------------------------------------- primeiros passos

/** Os primeiros passos de um edifício novo: uma sala, com porta, com janela e com ambiente (3 estrelas). */
export type IdPasso = "sala" | "porta" | "janela" | "mobilar";
export interface PrimeirosPassos {
  passos: { id: IdPasso; texto: string; feito: boolean }[];
  /** O passo a fazer agora (o primeiro por fazer), ou null se estão todos feitos. */
  seguinte: IdPasso | null;
  /** A sala a que os passos se referem (a primeira do piso). */
  salaId: string | null;
}
/**
 * Os primeiros passos do piso à vista. Só fazem sentido num edifício a começar: com 3 ou mais salas no edifício, já não se mostram
 * (devolve null). Puro.
 */
export function primeirosPassos(c: Construcao, p: PisoC, eq?: EquipamentosDoPiso): PrimeirosPassos | null {
  if (salas(c).length >= 3) return null;
  const s = p.salas[0] ?? null;
  const com = (tipo: "porta" | "janela") => !!s && p.aberturas.some((a) => a.tipo === tipo && naParede(s, a.x, a.z));
  const nome = s?.nome || "a sala";
  const passos: PrimeirosPassos["passos"] = [
    { id: "sala", texto: "Desenhe a primeira sala: arraste no chão.", feito: !!s },
    { id: "porta", texto: `Ponha uma porta em ${nome}: toque numa parede.`, feito: com("porta") },
    { id: "janela", texto: `Ponha uma janela em ${nome}.`, feito: com("janela") },
    { id: "mobilar", texto: `Mobile ${nome} até aos 3 corações.`, feito: !!s && ambienteCom(p, s, eq).estrelas >= 3 },
  ];
  return { passos, seguinte: passos.find((x) => !x.feito)?.id ?? null, salaId: s?.id ?? null };
}
