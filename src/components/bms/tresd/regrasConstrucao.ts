// BMLar Beta (18/12/2026): as regras do modo «Construir» do 3D do edifício. Puras e testadas; não importam three.
// A pessoa constrói o edifício à mão, numa grelha: salas (retângulos com paredes), paredes soltas, portas e janelas (ficam na
// parede mais próxima), objetos genéricos de um catálogo (peças simples: caixas e cilindros) e vários pisos, com caves.
// Guarda-se em bmg_beta_plantas.dados (um JSON por edifício). O que se lê da base passa sempre por lerConstrucao (nunca se confia).
//
// COORDENADAS: metros, absolutas, no mesmo referencial das posições dos ativos (pos_x, pos_z): x para a direita, z para a frente.
// Podem ser negativas (constrói-se para qualquer lado); a planta (regrasPlanta.ts) calcula a origem e a laje a partir do que existe.
import type { AtivoPlanta, Planta } from "./regrasPlanta";

export const VERSAO_CONSTRUCAO = 1;
/** Salas e paredes encaixam de meio em meio metro; objetos, portas e janelas de 25 em 25 cm. */
export const GRELHA = 0.5;
export const GRELHA_FINA = 0.25;
/** Paredes baixas (vê-se o interior de cima, como numa maquete). */
export const ALT_PAREDE = 1.3;
export const ESP_PAREDE = 0.1;
/**
 * As três alturas das paredes que a pessoa pode escolher para ver o edifício: em baixo (só o rodapé, vê-se tudo), a meio (a maquete
 * de sempre) e em cima (a altura inteira de um piso, com lintéis por cima das portas e das janelas). Em cima, a parede chega à
 * laje do piso de cima (ALTURA_ANDAR menos a laje): os andares ficam juntos, sem fresta.
 */
export const ALTURAS_PAREDE = { baixo: 0.15, meio: 1.3, cima: 2.8 } as const;
/** A espessura da laje de um piso (por baixo do chão de cada sala). */
export const ESP_LAJE = 0.2;
/** Como se veem as paredes: a uma altura fixa, ou «recorte» (as do fundo inteiras, as da frente em baixo, como nos jogos). */
export type ModoParedes = keyof typeof ALTURAS_PAREDE | "recorte";
/** A altura de uma porta e do topo de uma janela: acima disto, numa parede alta, há lintel. */
export const ALT_PORTA = 2.1;
/** Quantas escadas e elevadores pode ter um piso. */
export const MAX_LIGACOES = 40;
/** Quantas rotações de ativos se guardam numa planta. */
export const MAX_ROTACOES = 2000;
/** Altura do peitoril de uma janela. */
export const PEITORIL = 0.8;
export const NIVEL_MIN = -5;
export const NIVEL_MAX = 60;
/** Nenhuma coordenada passa disto (uma planta lida da base com um número absurdo não estraga a cena). */
export const COORD_MAX = 300;
export const LADO_SALA_MIN = 1;
export const LADO_SALA_MAX = 80;
export const LIMITES = { pisos: 40, salas: 200, paredes: 400, aberturas: 400, objetos: 1500, cores: 80 } as const;

const arred = (v: number) => Math.round(v * 1000) / 1000 + 0; // «+ 0»: nunca devolve o zero negativo
const entre = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
/** Encaixa um valor na grelha (e nunca sai dos limites). */
export const encaixar = (v: number, passo: number = GRELHA) => arred(entre(Math.round(v / passo) * passo, -COORD_MAX, COORD_MAX));

// ---------------------------------------------------------------------------------------------------------------- tipos

/** Um acabamento pode levar outra cor colada ao nome: «madeira#5A3A22». `partesDoAcab` separa os dois. */
export const partesDoAcab = (id: string): { base: string; cor: Hex | null } => { const i = id.indexOf("#"), c = i < 0 ? null : id.slice(i); return { base: i < 0 ? id : id.slice(0, i), cor: eHex(c) ? c : null }; };
export type IdChaoBase = "madeira" | "tabuas" | "alcatifa" | "mosaico" | "xadrez" | "hidraulico" | "cimento" | "granito" | "azulejo" | "relva";
export type IdChao = IdChaoBase | `${IdChaoBase}${Hex}`;
export const CHAOS: readonly { id: IdChaoBase; nome: string; cor: string }[] = [
  { id: "mosaico", nome: "Mosaico", cor: "#ECE8E0" },
  { id: "madeira", nome: "Madeira", cor: "#D8B98C" },
  { id: "tabuas", nome: "Soalho", cor: "#C9A070" },
  { id: "xadrez", nome: "Xadrez", cor: "#3B3E46" },
  { id: "hidraulico", nome: "Hidráulico", cor: "#6F8FA8" },
  { id: "granito", nome: "Granito", cor: "#C9C6C0" },
  { id: "alcatifa", nome: "Alcatifa", cor: "#B7C0CE" },
  { id: "cimento", nome: "Cimento", cor: "#BEBEB8" },
  { id: "azulejo", nome: "Azulejo", cor: "#CFE4E8" },
  { id: "relva", nome: "Relva", cor: "#A9CB9B" },
];
export const CHAO_POR_OMISSAO: IdChao = "mosaico";
export const eChao = (v: unknown): v is IdChao => { if (typeof v !== "string") return false; const { base, cor } = partesDoAcab(v); return CHAOS.some((c) => c.id === base) && (cor != null || !v.includes("#")); };
export const corDoChao = (id: IdChao): string => { const { base, cor } = partesDoAcab(id); return cor ?? CHAOS.find((c) => c.id === base)?.cor ?? CHAOS[0]!.cor; };

export type Rot = 0 | 90 | 180 | 270;
/** As cores de tinta das paredes de uma sala. */
export type IdTinta = "branco" | "areia" | "azul" | "verde" | "terracota" | "cinza" | "amarelo" | "rosa";
export const TINTAS: readonly { id: IdTinta; nome: string; cor: string }[] = [
  { id: "branco", nome: "Branco", cor: "#F4F1EA" },
  { id: "areia", nome: "Areia", cor: "#E6D7BC" },
  { id: "azul", nome: "Azul", cor: "#BFD3EE" },
  { id: "verde", nome: "Verde", cor: "#C5DDC3" },
  { id: "terracota", nome: "Terracota", cor: "#E2B49A" },
  { id: "cinza", nome: "Cinza", cor: "#C9CCD1" },
  { id: "amarelo", nome: "Amarelo", cor: "#F3E3A3" },
  { id: "rosa", nome: "Rosa", cor: "#EFC9CF" },
];
export const TINTA_POR_OMISSAO: IdTinta = "branco";
export const corDaTinta = (id: IdTinta | undefined): string => TINTAS.find((t) => t.id === id)?.cor ?? TINTAS[0]!.cor;

/** Os acabamentos com desenho (papel de parede, tijolo, pedra...): além da cor, levam uma textura. */
export type IdPadrao = "tijolo" | "pedra" | "madeira" | "riscas" | "flores" | "azulejo" | "metro" | "betao" | "azulejo_pt" | "marmore";
export const PADROES: readonly { id: IdPadrao; nome: string; cor: string }[] = [
  { id: "tijolo", nome: "Tijolo", cor: "#B7664A" },
  { id: "pedra", nome: "Pedra", cor: "#B9B0A1" },
  { id: "madeira", nome: "Madeira", cor: "#B88A5B" },
  { id: "riscas", nome: "Papel às riscas", cor: "#C9D7EA" },
  { id: "flores", nome: "Papel com flores", cor: "#EFD9CF" },
  { id: "azulejo", nome: "Azulejo", cor: "#D4E6EC" },
  { id: "metro", nome: "Azulejo metro", cor: "#F2F1EC" },
  { id: "betao", nome: "Betão", cor: "#B3B2AC" },
  // da coleção (fase D): ganham-se com conquistas (regrasColecao)
  { id: "azulejo_pt", nome: "Azulejo português", cor: "#2F5DA8" },
  { id: "marmore", nome: "Mármore", cor: "#ECE9E3" },
];
/** O acabamento de uma face de parede: uma tinta lisa, um padrão, uma cor qualquer («#7A1F2B») ou um padrão com outra cor. */
export type IdAcab = IdTinta | IdPadrao | Hex | `${IdPadrao}${Hex}`;
export const ACABAMENTOS_PAREDE: readonly { id: IdAcab; nome: string; cor: string }[] = [...TINTAS, ...PADROES];
export const ePadrao = (id: IdAcab | null | undefined): boolean => !!id && PADROES.some((p) => p.id === partesDoAcab(id).base);
export const eAcabamento = (v: unknown): v is IdAcab => typeof v === "string" && (eHex(v) || ACABAMENTOS_PAREDE.some((a) => a.id === v) || (partesDoAcab(v).cor != null && PADROES.some((p) => p.id === partesDoAcab(v).base)));
export const corDoAcabamento = (id: IdAcab | null | undefined): string => { const p = id ? partesDoAcab(id) : null; return p?.cor ?? ACABAMENTOS_PAREDE.find((a) => a.id === p?.base)?.cor ?? TINTAS[0]!.cor; };
export const nomeDoAcabamento = (id: IdAcab | null | undefined): string => { const p = id ? partesDoAcab(id) : null, n = ACABAMENTOS_PAREDE.find((a) => a.id === p?.base)?.nome; return p?.cor ? (n ? `${n}, outra cor` : "Outra cor") : n ?? "Branco"; };
/** O acabamento de cada lado de uma sala (0 trás, 1 direita, 2 frente, 3 esquerda; null = o da sala ou o da fachada). */
export type LadosAcab = readonly [IdAcab | null, IdAcab | null, IdAcab | null, IdAcab | null];
/** A cor de fora das paredes, quando a fachada não tem acabamento. */
export const COR_FORA = "#EEE6D6";

/** O telhado do edifício (especificação 20: o 3D como jogo). Cobre o que não tem um piso por cima. */
export type FormaTelhado = "duas_aguas" | "quatro_aguas" | "plano";
export type IdTelha = "telha" | "ardosia" | "zinco" | "verde" | "cobre";
export const FORMAS_TELHADO: readonly { id: FormaTelhado; nome: string }[] = [
  { id: "duas_aguas", nome: "Duas águas" },
  { id: "quatro_aguas", nome: "Quatro águas" },
  { id: "plano", nome: "Plano" },
];
export const TELHAS: readonly { id: IdTelha; nome: string; cor: string }[] = [
  { id: "telha", nome: "Telha", cor: "#B4553B" },
  { id: "ardosia", nome: "Ardósia", cor: "#4F5663" },
  { id: "zinco", nome: "Zinco", cor: "#9CA6B0" },
  { id: "verde", nome: "Verde", cor: "#5F805B" },
  { id: "cobre", nome: "Cobre", cor: "#D9894A" },
];
/** Os temas da época (coleção, fase D): enfeites só de ver, por cima do edifício. */
export type IdTema = "natal";
export const TEMAS: readonly { id: IdTema; nome: string }[] = [{ id: "natal", nome: "Natal" }];
export interface TelhadoC { forma: FormaTelhado; cor: IdTelha }
export const TELHADO_POR_OMISSAO: TelhadoC = { forma: "duas_aguas", cor: "telha" };
export const corDaTelha = (id: IdTelha | undefined): string => TELHAS.find((t) => t.id === id)?.cor ?? TELHAS[0]!.cor;
export interface SalaC {
  id: string;
  nome: string;
  /** O canto de trás, à esquerda (o menor x e o menor z). */
  x: number;
  z: number;
  larg: number;
  prof: number;
  chao: IdChao;
  /** O ativo «espaço» que esta sala é (para as avarias, as tarefas e o boneco do técnico). */
  ativoId: string | null;
  /** A cor das paredes desta sala (sem ela, a tinta por omissão). */
  tinta?: IdTinta;
  /** O acabamento de dentro de cada lado, por cima da tinta da sala (ferramenta Pintar). */
  dentro?: LadosAcab;
  /** O acabamento de fora de cada lado, por cima do da fachada. */
  fora?: LadosAcab;
  /** Uma zona ao ar livre (piscina, campo, terraço, estacionamento, jardim): tem chão e nome, mas não tem paredes nem telhado. */
  aberta?: true;
}
export interface ParedeC {
  id: string; x1: number; z1: number; x2: number; z2: number;
  /** O acabamento de cada face de uma parede solta: [a do lado da normal (z1 - z2, x2 - x1), a do outro lado]. */
  acab?: readonly [IdAcab | null, IdAcab | null];
}
export type TipoAbertura = "porta" | "janela";
/** Uma porta ou uma janela: um ponto (o centro) em cima de uma parede. */
/** Uma porta ou uma janela. `estilo`: o aspeto (regrasVariantes: madeira, vidro…; sem ele, o de omissão). */
export interface AberturaC {
  id: string; tipo: TipoAbertura; x: number; z: number; estilo?: string;
  /** A largura, a altura a que começa e a altura a que acaba, quando não são as de sempre (montras, portas duplas, passagens). */
  larg?: number; base?: number; topo?: number;
}
/** Um objeto do catálogo. `cor`: a variante de cor (regrasVariantes.CORES_OBJETO; sem ela, a do modelo). */
export interface ObjetoC { id: string; modelo: string; x: number; z: number; rot: Rot; cor?: IdCorObjeto }
/** O que liga um piso ao de cima: escada ou elevador. Fica no piso de BAIXO; no de cima abre um buraco no chão com a mesma pegada. */
export type TipoLigacao = "escada" | "elevador";
/** (x, z) é o centro. Com rot 0 a escada sobe para z positivo (entra-se pelo lado de z menor). */
export interface LigacaoC { id: string; tipo: TipoLigacao; x: number; z: number; rot: Rot }
/** A pegada (x por z) com rot 0, em metros. */
export const MEDIDAS_LIGACAO: Record<TipoLigacao, { larg: number; prof: number }> = { escada: { larg: 1.5, prof: 3 }, elevador: { larg: 2, prof: 2 } };
export interface PisoC {
  nivel: number; salas: SalaC[]; paredes: ParedeC[]; aberturas: AberturaC[]; objetos: ObjetoC[]; ligacoes: LigacaoC[];
  /** O nome que a equipa deu ao piso («Receção», «Open space»); sem ele, o do nível (RC, Piso 1, Cave). */
  nome?: string;
}
export interface Construcao {
  v: 1;
  pisos: PisoC[];
  /** A rotação de cada ativo (equipamento ou posto) pelo id; os que não estão aqui ficam a 0. */
  rotacoes?: Record<string, Rot>;
  /** As peças à medida deste edifício, pelo id (regrasAMedida). */
  modelos?: Record<string, AMedida>;
  /** O aspeto próprio de um equipamento, pelo id do ativo: o id de uma peça à medida. */
  vistas?: Record<string, string>;
  /** O telhado (sem ele, TELHADO_POR_OMISSAO). */
  telhado?: TelhadoC;
  /** O acabamento de fora de todas as paredes (sem ele, COR_FORA); cada face pode ter o seu (SalaC.fora). */
  fachada?: IdAcab;
  /** O tema da época ligado (luzes e árvore de Natal): só se vê na época dele. */
  tema?: IdTema;
}
/** Um retângulo no chão, em metros absolutos. */
export interface Ret { x0: number; z0: number; x1: number; z1: number }
/** O que já ocupa lugar num piso além do que está na construção: os equipamentos e os postos (ativos). */
export interface Ocupante { id: string; x: number; z: number; larg: number; prof: number }

export const LARGURA_ABERTURA: Record<TipoAbertura, number> = { porta: 0.9, janela: 1.2 };
/** O vão de verdade: a largura e entre que alturas abre. */
export const medidasDoVao = (a: Pick<AberturaC, "tipo" | "larg" | "base" | "topo">): { larg: number; base: number; topo: number } =>
  ({ larg: a.larg ?? LARGURA_ABERTURA[a.tipo], base: a.tipo === "porta" ? 0 : a.base ?? PEITORIL, topo: a.topo ?? ALT_PORTA });
/** As medidas de um vão lidas de fora: só ficam as que mudam alguma coisa, dentro do que uma parede aguenta. */
export function lerMedidasDoVao(tipo: TipoAbertura, o: { larg?: unknown; base?: unknown; topo?: unknown }): Pick<AberturaC, "larg" | "base" | "topo"> {
  const n = (v: unknown, a: number, b: number) => (typeof v === "number" && Number.isFinite(v) ? arred(entre(v, a, b)) : null);
  const larg = n(o.larg, 0.4, 14), base = tipo === "janela" ? n(o.base, 0, 2.3) : null, topo = n(o.topo, Math.max(tipo === "porta" ? 1.8 : 0.5, (base ?? (tipo === "janela" ? PEITORIL : 0)) + 0.3), 2.8);
  return { ...(larg != null && larg !== LARGURA_ABERTURA[tipo] ? { larg } : {}), ...(base != null && base !== PEITORIL ? { base } : {}), ...(topo != null && topo !== ALT_PORTA ? { topo } : {}) };
}

export type TipoItem = "sala" | "parede" | "abertura" | "objeto" | "ativo" | "ligacao";
export interface ItemRef { tipo: TipoItem; id: string }

let contador = 0;
/** Um id curto e único (dentro de uma planta chega). */
export function novoId(prefixo: string): string {
  contador += 1;
  const acaso = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefixo}_${acaso}${contador.toString(36)}`;
}

// ---------------------------------------------------------------------------------------------------------------- catálogo

export * from "./catalogo";
import { modeloPorId } from "./catalogo";
import { eCorObjeto, eHex, estiloLido, type Hex, type IdCorObjeto } from "./regrasVariantes";
import { eAMedida, lerModelos, meiaCaixa, type AMedida } from "./regrasAMedida";

/** A pegada do objeto no chão, já rodado. */
export function pegadaDoObjeto(o: Pick<ObjetoC, "modelo" | "rot">): { larg: number; prof: number; alt: number } {
  const m = modeloPorId(o.modelo);
  if (!m) return { larg: 0.6, prof: 0.6, alt: 0.6 };
  return o.rot === 90 || o.rot === 270 ? { larg: m.prof, prof: m.larg, alt: m.alt } : { larg: m.larg, prof: m.prof, alt: m.alt };
}
export const rodar = (r: Rot): Rot => (((r + 90) % 360) as Rot);

// ---------------------------------------------------------------------------------------------------------------- pisos

/** Um nível aceite: de meio em meio (a sobreloja é 0,5), entre a cave mais funda e a cobertura (99). */
export const nivelValido = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= NIVEL_MIN && n <= 99 && Number.isInteger(n * 2);

export function nomeDoNivel(n: number): string {
  if (n === 0) return "RC";
  if (n === 0.5) return "Sobreloja";
  if (n === -1) return "Cave";
  if (n < 0) return `Cave ${-n}`;
  if (n === 98) return "Sótão";
  if (n === 99) return "Cobertura";
  return `Piso ${n}`;
}

/** A distância entre dois andares seguidos, no 3D (a altura a que sobem as escadas). */
export const ALTURA_ANDAR = 3;
/** O nome de um piso pode ter até 40 letras. */
export const NOME_PISO_MAX = 40;
/** O nome que se mostra de um piso: o que a equipa lhe deu ou, sem ele, o do nível. */
export const nomeDoPiso = (p: Pick<PisoC, "nivel" | "nome">): string => p.nome?.trim() || nomeDoNivel(p.nivel);
/** Dá (ou tira, com o texto vazio ou igual ao do nível) um nome a um piso. Devolve a mesma construção se nada mudou. */
export function mudarNomeDoPiso(c: Construcao, nivel: number, texto: string): Construcao {
  const p = pisoDaConstrucao(c, nivel);
  if (!p) return c;
  const t = texto.replace(/\s+/g, " ").trim().slice(0, NOME_PISO_MAX);
  const novo = t && t !== nomeDoNivel(nivel) ? t : undefined;
  if (novo === p.nome) return c;
  return mudarPiso(c, nivel, (x) => {
    const { nome: _antigo, ...resto } = x;
    return novo ? { ...resto, nome: novo } : resto;
  });
}

export const pisoVazio = (nivel: number): PisoC => ({ nivel, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [] });
export const construcaoVazia = (): Construcao => ({ v: VERSAO_CONSTRUCAO, pisos: [pisoVazio(0)] });
/** Um piso com alguma coisa construída (salas, paredes, objetos, escadas ou elevadores). */
export const temConteudo = (p: PisoC | null | undefined): boolean => !!p && p.salas.length + p.paredes.length + p.objetos.length + (p.ligacoes?.length ?? 0) > 0;
export const pisoDaConstrucao = (c: Construcao, nivel: number): PisoC | undefined => c.pisos.find((p) => p.nivel === nivel);
const ordenar = (pisos: PisoC[]) => [...pisos].sort((a, b) => a.nivel - b.nivel);

/** Aplica uma mudança a um piso (os outros ficam como estão). */
export function mudarPiso(c: Construcao, nivel: number, fn: (p: PisoC) => PisoC): Construcao {
  return { ...c, pisos: c.pisos.map((p) => (p.nivel === nivel ? fn(p) : p)) };
}

/** O nível que «mais um andar» ou «mais uma cave» criava, ou null se já não dá. */
export function nivelNovo(c: Construcao, para: "cima" | "baixo"): number | null {
  if (c.pisos.length >= LIMITES.pisos) return null;
  const inteiros = c.pisos.map((p) => p.nivel).filter((n) => Number.isInteger(n) && n < 90);
  if (!inteiros.length) return 0;
  const n = para === "cima" ? Math.max(...inteiros) + 1 : Math.min(...inteiros) - 1;
  return n > NIVEL_MAX || n < NIVEL_MIN ? null : n;
}

/** Junta um piso por cima do mais alto ou por baixo do mais baixo (uma cave). */
export function adicionarPiso(c: Construcao, para: "cima" | "baixo"): { c: Construcao; nivel: number } | null {
  const nivel = nivelNovo(c, para);
  if (nivel == null || pisoDaConstrucao(c, nivel)) return null;
  return { c: { ...c, pisos: ordenar([...c.pisos, pisoVazio(nivel)]) }, nivel };
}

/** Copia as salas, as paredes, as portas, as janelas e os objetos de um piso para outro (por cima do que lá estiver). */
export function copiarPiso(c: Construcao, de: number, para: number): Construcao {
  const origem = pisoDaConstrucao(c, de);
  if (!origem || de === para || !pisoDaConstrucao(c, para)) return c;
  return mudarPiso(c, para, (destino) => ({
    nivel: para,
    // o nome fica o do piso de destino
    ...(destino.nome ? { nome: destino.nome } : {}),
    // as escadas e os elevadores não se copiam: ficam os que o piso de destino já tem
    ligacoes: destino.ligacoes ?? [],
    // as ligações aos ativos não se copiam: cada espaço só pode ser uma sala
    salas: origem.salas.map((s) => ({ ...s, id: novoId("s"), ativoId: null })),
    paredes: origem.paredes.map((p) => ({ ...p, id: novoId("p") })),
    aberturas: origem.aberturas.map((a) => ({ ...a, id: novoId("a") })),
    objetos: origem.objetos.map((o) => ({ ...o, id: novoId("o") })),
  }));
}

/**
 * Tira um piso (nunca o último), com as escadas e os elevadores que tinha. As ligações do piso de baixo passam a dar para o piso
 * seguinte que exista (vê pisosSemLigacao); as rotações dos ativos ficam.
 */
export function removerPiso(c: Construcao, nivel: number): Construcao {
  if (c.pisos.length <= 1 || !pisoDaConstrucao(c, nivel)) return c;
  return { ...c, pisos: c.pisos.filter((p) => p.nivel !== nivel) };
}

// ---------------------------------------------------------------------------------------------------------------- paredes

export interface Segmento { x1: number; z1: number; x2: number; z2: number; salaId: string | null; paredeId: string | null }

/** Todas as paredes de um piso: os quatro lados de cada sala e as paredes soltas. */
export function segmentosDoPiso(p: PisoC): Segmento[] {
  const out: Segmento[] = [];
  for (const s of p.salas) {
    if (s.aberta) continue; // ao ar livre não há paredes
    const x0 = s.x, z0 = s.z, x1 = s.x + s.larg, z1 = s.z + s.prof;
    out.push(
      { x1: x0, z1: z0, x2: x1, z2: z0, salaId: s.id, paredeId: null },
      { x1: x1, z1: z0, x2: x1, z2: z1, salaId: s.id, paredeId: null },
      { x1: x1, z1: z1, x2: x0, z2: z1, salaId: s.id, paredeId: null },
      { x1: x0, z1: z1, x2: x0, z2: z0, salaId: s.id, paredeId: null },
    );
  }
  for (const w of p.paredes) out.push({ x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2, salaId: null, paredeId: w.id });
  return out;
}

/** O ponto de um segmento mais perto de (x, z): a distância ao longo dele (`s`), a distância a ele e o comprimento. */
export function projetar(seg: Pick<Segmento, "x1" | "z1" | "x2" | "z2">, x: number, z: number): { s: number; dist: number; px: number; pz: number; comp: number } {
  const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
  const comp = Math.hypot(dx, dz);
  if (comp < 1e-6) return { s: 0, dist: Math.hypot(x - seg.x1, z - seg.z1), px: seg.x1, pz: seg.z1, comp: 0 };
  const s = entre(((x - seg.x1) * dx + (z - seg.z1) * dz) / comp, 0, comp);
  const px = seg.x1 + (dx / comp) * s, pz = seg.z1 + (dz / comp) * s;
  return { s, dist: Math.hypot(x - px, z - pz), px, pz, comp };
}

/** A parede mais perto de um ponto (até `max` metros), para lá pôr uma porta ou uma janela. */
export function paredeMaisProxima(p: PisoC, x: number, z: number, max = 0.8): { seg: Segmento; s: number; dist: number; comp: number } | null {
  let melhor: { seg: Segmento; s: number; dist: number; comp: number } | null = null;
  for (const seg of segmentosDoPiso(p)) {
    const r = projetar(seg, x, z);
    if (r.comp < 0.5 || r.dist > max) continue;
    if (!melhor || r.dist < melhor.dist - 1e-9) melhor = { seg, s: r.s, dist: r.dist, comp: r.comp };
  }
  return melhor;
}

/** Tolerância para dizer que uma porta ou janela está em cima de uma parede. */
const EM_CIMA = 0.15;

/**
 * Onde fica uma porta ou janela posta perto de (x, z): em cima da parede mais próxima, de 25 em 25 cm ao longo dela, inteira dentro
 * da parede e sem pisar outra abertura. null = não há parede perto, a parede é curta de mais ou o sítio está ocupado.
 */
export function encaixarAbertura(p: PisoC, tipo: TipoAbertura, x: number, z: number, ignorarId?: string, largura?: number): { x: number; z: number } | null {
  const perto = paredeMaisProxima(p, x, z);
  if (!perto) return null;
  const larg = largura ?? medidasDoVao(p.aberturas.find((a) => a.id === ignorarId) ?? { tipo }).larg;
  const folga = larg / 2 + 0.1;
  if (perto.comp < larg + 0.2) return null;
  const s = entre(Math.round(perto.s / GRELHA_FINA) * GRELHA_FINA, folga, perto.comp - folga);
  const { seg, comp } = perto;
  const px = arred(seg.x1 + ((seg.x2 - seg.x1) / comp) * s), pz = arred(seg.z1 + ((seg.z2 - seg.z1) / comp) * s);
  for (const a of p.aberturas) {
    if (a.id === ignorarId) continue;
    if (Math.hypot(a.x - px, a.z - pz) < (medidasDoVao(a).larg + larg) / 2) return null;
  }
  return { x: px, z: pz };
}

export interface PecaParede {
  tipo: "parede" | "vidro" | "folha";
  /** O centro da peça, no chão. */
  x: number;
  z: number;
  comp: number;
  /** O ângulo da peça no plano do piso (radianos, de x para z). */
  angulo: number;
  y0: number;
  alt: number;
  esp: number;
}

/**
 * As peças de uma parede já com as aberturas: troços de parede inteira, o peitoril e o vidro de cada janela, e a folha de cada
 * porta (aberta, presa a um dos lados do vão).
 */
export function pecasDaParede(seg: Pick<Segmento, "x1" | "z1" | "x2" | "z2">, aberturas: readonly AberturaC[], alt: number = ALT_PAREDE): PecaParede[] {
  const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
  const comp = Math.hypot(dx, dz);
  if (comp < 0.05) return [];
  const ux = dx / comp, uz = dz / comp, angulo = Math.atan2(dz, dx);
  const cortes = aberturas
    .map((a) => ({ a, r: projetar(seg, a.x, a.z) }))
    .filter(({ r }) => r.dist <= EM_CIMA && r.s > 0.01 && r.s < comp - 0.01)
    .map(({ a, r }) => ({ tipo: a.tipo, m: medidasDoVao(a), de: Math.max(0, r.s - medidasDoVao(a).larg / 2), ate: Math.min(comp, r.s + medidasDoVao(a).larg / 2) }))
    .sort((p, q) => p.de - q.de);
  const out: PecaParede[] = [];
  const troco = (de: number, ate: number, tipo: PecaParede["tipo"], y0: number, h: number, esp: number) => {
    if (ate - de < 0.02 || h <= 0) return;
    const m = (de + ate) / 2;
    out.push({ tipo, x: arred(seg.x1 + ux * m), z: arred(seg.z1 + uz * m), comp: arred(ate - de), angulo, y0, alt: h, esp });
  };
  let cursor = 0;
  for (const c of cortes) {
    const de = Math.max(cursor, c.de);
    if (c.ate <= de) continue;
    troco(cursor, de, "parede", 0, alt, ESP_PAREDE);
    // numa parede alta, o vão acaba à altura da porta e por cima fica o lintel; numa parede baixa não há lintel (troco ignora h ≤ 0)
    const topo = Math.min(alt, c.m.topo);
    if (c.tipo === "janela") {
      troco(de, c.ate, "parede", 0, Math.min(c.m.base, alt), ESP_PAREDE);
      troco(de, c.ate, "vidro", c.m.base, arred(topo - c.m.base), 0.04);
    } else if (topo > 0) {
      // a folha: presa no início do vão e aberta 70 graus para um dos lados
      const larg = c.ate - de, a2 = angulo + (70 * Math.PI) / 180;
      out.push({ tipo: "folha", x: arred(seg.x1 + ux * de + (Math.cos(a2) * larg) / 2), z: arred(seg.z1 + uz * de + (Math.sin(a2) * larg) / 2), comp: arred(larg), angulo: a2, y0: 0, alt: topo, esp: 0.05 });
    }
    troco(de, c.ate, "parede", c.m.topo, arred(alt - c.m.topo), ESP_PAREDE);
    cursor = c.ate;
  }
  troco(cursor, comp, "parede", 0, alt, ESP_PAREDE);
  return out;
}

/** Tira as portas e janelas que ficaram sem parede (depois de mover, encolher ou apagar uma sala ou uma parede). */
export function limparAberturas(p: PisoC): PisoC {
  const segs = segmentosDoPiso(p);
  const fica = p.aberturas.filter((a) => segs.some((s) => { const r = projetar(s, a.x, a.z); return r.comp >= 0.5 && r.dist <= EM_CIMA; }));
  return fica.length === p.aberturas.length ? p : { ...p, aberturas: fica };
}

// ---------------------------------------------------------------------------------------------------------------- criar

/** Uma sala nova pelos dois cantos de um arrasto (encaixada na grelha, com pelo menos 1 m de lado). null = pequena de mais. */
export function novaSala(p: PisoC, ax: number, az: number, bx: number, bz: number): SalaC | null {
  if (p.salas.length >= LIMITES.salas) return null;
  const x0 = encaixar(Math.min(ax, bx)), z0 = encaixar(Math.min(az, bz));
  const larg = arred(Math.min(LADO_SALA_MAX, encaixar(Math.max(ax, bx)) - x0)), prof = arred(Math.min(LADO_SALA_MAX, encaixar(Math.max(az, bz)) - z0));
  if (larg < LADO_SALA_MIN || prof < LADO_SALA_MIN) return null;
  return { id: novoId("s"), nome: nomeSalaSeguinte(p), x: x0, z: z0, larg, prof, chao: CHAO_POR_OMISSAO, ativoId: null };
}

/** «Sala 1», «Sala 2»…: o primeiro número que ainda não está em uso neste piso. */
export function nomeSalaSeguinte(p: PisoC): string {
  const usados = new Set(p.salas.map((s) => s.nome.trim().toLowerCase()));
  for (let i = 1; ; i++) if (!usados.has(`sala ${i}`)) return `Sala ${i}`;
}

/** Uma parede solta pelos dois pontos de um arrasto (encaixada na grelha, com pelo menos meio metro). */
/**
 * As pontas de uma parede desenhada com o dedo, na grelha. Um traço quase direito (até cerca de 10 graus de um eixo) fica mesmo
 * direito: ninguém consegue arrastar perfeitamente na horizontal. Mais inclinado do que isso, fica na diagonal que se desenhou.
 */
export function pontasDaParede(ax: number, az: number, bx: number, bz: number): { x1: number; z1: number; x2: number; z2: number } {
  const x1 = encaixar(ax), z1 = encaixar(az);
  let x2 = encaixar(bx), z2 = encaixar(bz);
  const dx = Math.abs(bx - ax), dz = Math.abs(bz - az);
  if (dz <= dx * 0.18) z2 = z1;
  else if (dx <= dz * 0.18) x2 = x1;
  return { x1, z1, x2, z2 };
}

export function novaParede(p: PisoC, ax: number, az: number, bx: number, bz: number): ParedeC | null {
  if (p.paredes.length >= LIMITES.paredes) return null;
  const w = { id: novoId("p"), ...pontasDaParede(ax, az, bx, bz) };
  return Math.hypot(w.x2 - w.x1, w.z2 - w.z1) < GRELHA ? null : w;
}

/**
 * As paredes soltas que fecham uma área passam a sala (como no jogo: fecha-se o quarto e ele fica com chão). Olha só para as paredes
 * direitas (as diagonais não fecham nada) e para os lados das salas que já existem; uma área já dentro de uma sala não conta.
 *  - uma área fechada retangular passa a sala, e as paredes soltas que ficam no contorno dela deixam de ser precisas (a sala já tem
 *    as suas; um bocado que passe do canto fica como parede solta);
 *  - uma área fechada que não é retangular não vira sala (as salas são retângulos): conta em `irregulares`, para se avisar.
 * `junto`: a parede que acabou de se desenhar ou de mudar; só contam as áreas em que ela toca (um pátio entre salas que já lá
 * estava não passa a sala por se desenhar uma parede noutro sítio). Devolve o mesmo piso se nada fechou.
 */
export function fecharSalas(p: PisoC, junto?: Pick<ParedeC, "x1" | "z1" | "x2" | "z2">): { piso: PisoC; novas: SalaC[]; irregulares: number } {
  const nada = { piso: p, novas: [] as SalaC[], irregulares: 0 };
  const direitas = p.paredes.filter((w) => Math.abs(w.x1 - w.x2) < 1e-6 || Math.abs(w.z1 - w.z2) < 1e-6);
  if (direitas.length < 2 || p.salas.length >= LIMITES.salas) return nada;
  const lados: { x1: number; z1: number; x2: number; z2: number }[] = [...direitas];
  for (const s of p.salas) {
    const x1 = s.x + s.larg, z1 = s.z + s.prof;
    lados.push({ x1: s.x, z1: s.z, x2: x1, z2: s.z }, { x1, z1: s.z, x2: x1, z2: z1 }, { x1: s.x, z1, x2: x1, z2: z1 }, { x1: s.x, z1: s.z, x2: s.x, z2: z1 });
  }
  // a grelha comprimida: uma coluna (e uma linha) entre cada par de coordenadas seguidas, com uma margem de fora à volta
  const unicos = (v: number[]) => [...new Set(v.map(arred))].sort((a, b) => a - b);
  const xs0 = unicos(lados.flatMap((l) => [l.x1, l.x2])), zs0 = unicos(lados.flatMap((l) => [l.z1, l.z2]));
  const xs = [xs0[0]! - 1, ...xs0, xs0[xs0.length - 1]! + 1], zs = [zs0[0]! - 1, ...zs0, zs0[zs0.length - 1]! + 1];
  const nx = xs.length - 1, nz = zs.length - 1;
  if (nx * nz > 250_000) return nada; // um piso enorme e muito recortado: não se tenta
  const ix = new Map(xs.map((v, i) => [v, i])), iz = new Map(zs.map((v, i) => [v, i]));
  // fechoV[i * nz + j]: há parede na linha x = xs[i], na faixa da linha j; fechoH[i * (nz + 1) + j]: há parede em z = zs[j], na coluna i
  const fechoV = new Uint8Array((nx + 1) * nz), fechoH = new Uint8Array(nx * (nz + 1));
  for (const l of lados) {
    if (Math.abs(l.x1 - l.x2) < 1e-6) {
      const i = ix.get(arred(l.x1))!, a = iz.get(arred(Math.min(l.z1, l.z2)))!, b = iz.get(arred(Math.max(l.z1, l.z2)))!;
      for (let j = a; j < b; j++) fechoV[i * nz + j] = 1;
    } else {
      const j = iz.get(arred(l.z1))!, a = ix.get(arred(Math.min(l.x1, l.x2)))!, b = ix.get(arred(Math.max(l.x1, l.x2)))!;
      for (let i = a; i < b; i++) fechoH[i * (nz + 1) + j] = 1;
    }
  }
  const vizinhos = (c: number): number[] => {
    const i = Math.floor(c / nz), j = c % nz, out: number[] = [];
    if (i > 0 && !fechoV[i * nz + j]) out.push(c - nz);
    if (i < nx - 1 && !fechoV[(i + 1) * nz + j]) out.push(c + nz);
    if (j > 0 && !fechoH[i * (nz + 1) + j]) out.push(c - 1);
    if (j < nz - 1 && !fechoH[i * (nz + 1) + j + 1]) out.push(c + 1);
    return out;
  };
  // de fora para dentro: o que não se alcança a partir da margem está fechado
  const visto = new Uint8Array(nx * nz);
  const fila = [0];
  visto[0] = 1;
  while (fila.length) for (const v of vizinhos(fila.pop()!)) if (!visto[v]) { visto[v] = 1; fila.push(v); }
  const dentroDeSala = (c: number) => {
    const i = Math.floor(c / nz), j = c % nz, mx = (xs[i]! + xs[i + 1]!) / 2, mz = (zs[j]! + zs[j + 1]!) / 2;
    return p.salas.some((s) => mx > s.x && mx < s.x + s.larg && mz > s.z && mz < s.z + s.prof);
  };
  const novas: SalaC[] = [];
  let irregulares = 0;
  let piso = p;
  for (let c0 = 0; c0 < nx * nz; c0++) {
    if (visto[c0] || dentroDeSala(c0)) continue;
    // a área fechada inteira (as células ligadas entre si)
    const area: number[] = [];
    visto[c0] = 1;
    const f = [c0];
    while (f.length) { const c = f.pop()!; area.push(c); for (const v of vizinhos(c)) if (!visto[v]) { visto[v] = 1; f.push(v); } }
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, soma = 0;
    for (const c of area) {
      const i = Math.floor(c / nz), j = c % nz;
      x0 = Math.min(x0, xs[i]!); x1 = Math.max(x1, xs[i + 1]!); z0 = Math.min(z0, zs[j]!); z1 = Math.max(z1, zs[j + 1]!);
      soma += (xs[i + 1]! - xs[i]!) * (zs[j + 1]! - zs[j]!);
    }
    const larg = arred(x1 - x0), prof = arred(z1 - z0);
    if (junto && (Math.max(junto.x1, junto.x2) < x0 - 1e-6 || Math.min(junto.x1, junto.x2) > x1 + 1e-6 || Math.max(junto.z1, junto.z2) < z0 - 1e-6 || Math.min(junto.z1, junto.z2) > z1 + 1e-6)) continue;
    if (larg < LADO_SALA_MIN || prof < LADO_SALA_MIN) continue; // um cantinho: não é uma sala
    if (Math.abs(soma - larg * prof) > 1e-3 || larg > LADO_SALA_MAX || prof > LADO_SALA_MAX) { irregulares++; continue; }
    if (piso.salas.length >= LIMITES.salas) break;
    const s: SalaC = { id: novoId("s"), nome: nomeSalaSeguinte(piso), x: arred(x0), z: arred(z0), larg, prof, chao: CHAO_POR_OMISSAO, ativoId: null };
    piso = { ...piso, salas: [...piso.salas, s], paredes: tirarContorno(piso.paredes, s) };
    novas.push(s);
  }
  return novas.length || irregulares ? { piso, novas, irregulares } : nada;
}

/** As paredes soltas sem o bocado que fica em cima do contorno de uma sala (o que sobra, se tiver meio metro, fica). */
function tirarContorno(paredes: readonly ParedeC[], s: Pick<SalaC, "x" | "z" | "larg" | "prof">): ParedeC[] {
  const out: ParedeC[] = [];
  const x1 = s.x + s.larg, z1 = s.z + s.prof;
  for (const w of paredes) {
    const vertical = Math.abs(w.x1 - w.x2) < 1e-6, horizontal = Math.abs(w.z1 - w.z2) < 1e-6;
    // o lado da sala com que a parede está alinhada (intervalo ao longo dela), se houver
    let lado: [number, number] | null = null;
    if (vertical && (Math.abs(w.x1 - s.x) < 1e-6 || Math.abs(w.x1 - x1) < 1e-6)) lado = [s.z, z1];
    else if (horizontal && (Math.abs(w.z1 - s.z) < 1e-6 || Math.abs(w.z1 - z1) < 1e-6)) lado = [s.x, x1];
    if (!lado) { out.push(w); continue; }
    const a = vertical ? Math.min(w.z1, w.z2) : Math.min(w.x1, w.x2), b = vertical ? Math.max(w.z1, w.z2) : Math.max(w.x1, w.x2);
    if (b <= lado[0] + 1e-6 || a >= lado[1] - 1e-6) { out.push(w); continue; }
    const restos = [[a, Math.min(b, lado[0])], [Math.max(a, lado[1]), b]].filter(([u, v]) => v! - u! >= GRELHA - 1e-6);
    restos.forEach(([u, v], k) => {
      const id = k === 0 ? w.id : novoId("p");
      out.push(vertical ? { id, x1: w.x1, z1: arred(u!), x2: w.x1, z2: arred(v!) } : { id, x1: arred(u!), z1: w.z1, x2: arred(v!), z2: w.z1 });
    });
  }
  return out;
}

export function novaAbertura(p: PisoC, tipo: TipoAbertura, x: number, z: number, estilo?: string | null, medidas: { larg?: number; base?: number; topo?: number } = {}): AberturaC | null {
  if (p.aberturas.length >= LIMITES.aberturas) return null;
  const m = lerMedidasDoVao(tipo, medidas), onde = encaixarAbertura(p, tipo, x, z, undefined, m.larg);
  const e = estiloLido(tipo, estilo);
  return onde ? { id: novoId("a"), tipo, ...onde, ...(e ? { estilo: e } : {}), ...m } : null;
}

export function novoObjeto(p: PisoC, modelo: string, x: number, z: number, rot: Rot): ObjetoC | null {
  if (p.objetos.length >= LIMITES.objetos || !modeloPorId(modelo)) return null;
  return { id: novoId("o"), modelo, x: encaixar(x, GRELHA_FINA), z: encaixar(z, GRELHA_FINA), rot };
}

// ---------------------------------------------------------------------------------------------------------------- mexer

/** O ponto de um item que anda com o arrasto: o canto da sala, a primeira ponta da parede, o centro do resto. */
export function ancoraDoItem(p: PisoC, ref: ItemRef): { x: number; z: number } | null {
  if (ref.tipo === "sala") { const s = p.salas.find((i) => i.id === ref.id); return s ? { x: s.x, z: s.z } : null; }
  if (ref.tipo === "parede") { const w = p.paredes.find((i) => i.id === ref.id); return w ? { x: w.x1, z: w.z1 } : null; }
  if (ref.tipo === "abertura") { const a = p.aberturas.find((i) => i.id === ref.id); return a ? { x: a.x, z: a.z } : null; }
  if (ref.tipo === "objeto") { const o = p.objetos.find((i) => i.id === ref.id); return o ? { x: o.x, z: o.z } : null; }
  if (ref.tipo === "ligacao") { const l = p.ligacoes.find((i) => i.id === ref.id); return l ? { x: l.x, z: l.z } : null; }
  return null;
}

const naLinha = (seg: Pick<Segmento, "x1" | "z1" | "x2" | "z2">, a: AberturaC) => { const r = projetar(seg, a.x, a.z); return r.comp >= 0.5 && r.dist <= EM_CIMA; };

/**
 * Põe a âncora de um item em (x, z). Uma sala ou uma parede levam consigo as suas portas e janelas; uma porta ou janela volta a
 * encaixar na parede mais próxima (se não houver, fica onde estava).
 */
export function moverItem(p: PisoC, ref: ItemRef, x: number, z: number): PisoC {
  if (ref.tipo === "sala") {
    const s = p.salas.find((i) => i.id === ref.id);
    if (!s) return p;
    const nx = encaixar(x), nz = encaixar(z), dx = nx - s.x, dz = nz - s.z;
    if (!dx && !dz) return p;
    const lados = segmentosDoPiso({ ...p, salas: [s], paredes: [] });
    const aberturas = p.aberturas.map((a) => (lados.some((l) => naLinha(l, a)) ? { ...a, x: arred(a.x + dx), z: arred(a.z + dz) } : a));
    return limparAberturas({ ...p, salas: p.salas.map((i) => (i.id === s.id ? { ...s, x: nx, z: nz } : i)), aberturas });
  }
  if (ref.tipo === "parede") {
    const w = p.paredes.find((i) => i.id === ref.id);
    if (!w) return p;
    const nx = encaixar(x), nz = encaixar(z), dx = nx - w.x1, dz = nz - w.z1;
    if (!dx && !dz) return p;
    const aberturas = p.aberturas.map((a) => (naLinha(w, a) ? { ...a, x: arred(a.x + dx), z: arred(a.z + dz) } : a));
    return limparAberturas({ ...p, paredes: p.paredes.map((i) => (i.id === w.id ? { ...w, x1: nx, z1: nz, x2: encaixar(w.x2 + dx), z2: encaixar(w.z2 + dz) } : i)), aberturas });
  }
  if (ref.tipo === "abertura") {
    const a = p.aberturas.find((i) => i.id === ref.id);
    const onde = a ? encaixarAbertura(p, a.tipo, x, z, a.id) : null;
    if (!a || !onde || (onde.x === a.x && onde.z === a.z)) return p;
    return { ...p, aberturas: p.aberturas.map((i) => (i.id === a.id ? { ...a, ...onde } : i)) };
  }
  if (ref.tipo === "objeto") {
    const nx = encaixar(x, GRELHA_FINA), nz = encaixar(z, GRELHA_FINA);
    return { ...p, objetos: p.objetos.map((o) => (o.id === ref.id && (o.x !== nx || o.z !== nz) ? { ...o, x: nx, z: nz } : o)) };
  }
  if (ref.tipo === "ligacao") {
    // uma escada ou um elevador anda de meio em meio metro e não pode ficar em cima de outra ligação (senão fica onde estava)
    const l = p.ligacoes.find((i) => i.id === ref.id);
    if (!l) return p;
    const nx = encaixar(x), nz = encaixar(z);
    if ((nx === l.x && nz === l.z) || ligacaoPorCima(p, { ...l, x: nx, z: nz }, l.id)) return p;
    return { ...p, ligacoes: p.ligacoes.map((i) => (i.id === l.id ? { ...l, x: nx, z: nz } : i)) };
  }
  return p;
}

/** Muda a largura e a profundidade de uma sala (o canto de trás, à esquerda, fica no sítio). */
export function redimensionarSala(p: PisoC, id: string, larg: number, prof: number): PisoC {
  const l = entre(encaixar(larg), LADO_SALA_MIN, LADO_SALA_MAX), f = entre(encaixar(prof), LADO_SALA_MIN, LADO_SALA_MAX);
  return limparAberturas({ ...p, salas: p.salas.map((s) => (s.id === id ? { ...s, larg: l, prof: f } : s)) });
}

/** Os quatro lados de uma sala: trás, direita, frente, esquerda (como regrasAcabamentos.ladosDaSala, que importa daqui). */
function ladosRet(s: Pick<SalaC, "x" | "z" | "larg" | "prof">): Segmento[] {
  const x0 = s.x, z0 = s.z, x1 = s.x + s.larg, z1 = s.z + s.prof;
  return [
    { x1: x0, z1: z0, x2: x1, z2: z0 }, { x1: x1, z1: z0, x2: x1, z2: z1 },
    { x1: x1, z1: z1, x2: x0, z2: z1 }, { x1: x0, z1: z1, x2: x0, z2: z0 },
  ] as Segmento[];
}

/**
 * Puxa um lado de uma sala para outro sítio (como puxar a parede nos jogos de construção): `lado` 0 atrás (z menor), 1 à direita
 * (x maior), 2 à frente (z maior), 3 à esquerda (x menor); `valor` é a coordenada nova desse lado (encaixa na grelha). O lado oposto
 * fica; a sala não fica mais pequena do que o mínimo nem maior do que o máximo. As portas e as janelas da parede puxada vão com ela.
 * Devolve o mesmo piso se nada muda.
 */
export function puxarSala(p: PisoC, id: string, lado: 0 | 1 | 2 | 3, valor: number): PisoC {
  const s = p.salas.find((i) => i.id === id);
  if (!s) return p;
  const v = encaixar(valor);
  let { x, z, larg, prof } = s;
  if (lado === 1) larg = entre(v - s.x, LADO_SALA_MIN, LADO_SALA_MAX);
  else if (lado === 3) { const fim = s.x + s.larg; larg = entre(fim - v, LADO_SALA_MIN, LADO_SALA_MAX); x = arred(fim - larg); }
  else if (lado === 2) prof = entre(v - s.z, LADO_SALA_MIN, LADO_SALA_MAX);
  else { const fim = s.z + s.prof; prof = entre(fim - v, LADO_SALA_MIN, LADO_SALA_MAX); z = arred(fim - prof); }
  if (x === s.x && z === s.z && larg === s.larg && prof === s.prof) return p;
  // a parede que se puxa e quanto anda
  const antes = ladosRet(s)[lado]!, depois = ladosRet({ x, z, larg, prof })[lado]!;
  const dx = lado === 1 || lado === 3 ? depois.x1 - antes.x1 : 0, dz = lado === 0 || lado === 2 ? depois.z1 - antes.z1 : 0;
  const nova = { ...s, x, z, larg, prof };
  const aberturas = p.aberturas.map((a) => {
    if (!naLinha(antes, a)) return a;
    // fica na parede nova, sem sair das pontas dela
    const nx = arred(entre(a.x + dx, Math.min(depois.x1, depois.x2), Math.max(depois.x1, depois.x2)));
    const nz = arred(entre(a.z + dz, Math.min(depois.z1, depois.z2), Math.max(depois.z1, depois.z2)));
    return { ...a, x: nx, z: nz };
  });
  return limparAberturas({ ...p, salas: p.salas.map((i) => (i.id === id ? nova : i)), aberturas });
}

export function mudarSala(p: PisoC, id: string, dados: Partial<Pick<SalaC, "nome" | "chao" | "ativoId">>): PisoC {
  return {
    ...p,
    salas: p.salas.map((s) => {
      if (s.id === id) return { ...s, ...dados, nome: (dados.nome ?? s.nome).slice(0, 60) };
      // um espaço só pode ser uma sala: ligar noutra sala desliga desta
      return dados.ativoId && s.ativoId === dados.ativoId ? { ...s, ativoId: null } : s;
    }),
  };
}

export function rodarObjeto(p: PisoC, id: string): PisoC {
  return { ...p, objetos: p.objetos.map((o) => (o.id === id ? { ...o, rot: rodar(o.rot) } : o)) };
}

/** Uma cópia do objeto, meio metro ao lado. Devolve também o id novo (para ficar escolhido). */
export function duplicarObjeto(p: PisoC, id: string): { p: PisoC; id: string } | null {
  const o = p.objetos.find((i) => i.id === id);
  if (!o || p.objetos.length >= LIMITES.objetos) return null;
  const novo = { ...o, id: novoId("o"), x: encaixar(o.x + GRELHA, GRELHA_FINA), z: encaixar(o.z + GRELHA, GRELHA_FINA) };
  return { p: { ...p, objetos: [...p.objetos, novo] }, id: novo.id };
}

export function apagarItem(p: PisoC, ref: ItemRef): PisoC {
  if (ref.tipo === "sala") return limparAberturas({ ...p, salas: p.salas.filter((s) => s.id !== ref.id) });
  if (ref.tipo === "parede") return limparAberturas({ ...p, paredes: p.paredes.filter((w) => w.id !== ref.id) });
  if (ref.tipo === "abertura") return { ...p, aberturas: p.aberturas.filter((a) => a.id !== ref.id) };
  if (ref.tipo === "objeto") return { ...p, objetos: p.objetos.filter((o) => o.id !== ref.id) };
  if (ref.tipo === "ligacao") return { ...p, ligacoes: p.ligacoes.filter((l) => l.id !== ref.id) };
  return p;
}

// ---------------------------------------------------------------------------------------------------------------- escolher com o dedo

export interface Raio { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number }
/** Um volume tocável (um objeto do catálogo ou um ativo): centro no chão, pegada e altura. */
export interface CaixaAlvo { ref: ItemRef; x: number; z: number; larg: number; prof: number; alt: number; y?: number; /** O que se vê mesmo, peça a peça: o vazio entre elas deixa tocar no que está atrás. */ partes?: ParteAlvo[] }
export interface ParteAlvo { x: number; z: number; larg: number; prof: number; y0: number; y1: number }

/** As peças de um modelo no sítio, já rodadas. undefined = conta a caixa inteira (coisas pequenas, para o dedo lhes acertar, e modelos 3D de ficheiro). */
export function partesDoModelo(modelo: string | undefined, x: number, z: number, rot: number): ParteAlvo[] | undefined {
  const m = modelo ? modeloPorId(modelo) : undefined;
  if (!m || m.glb || !m.pecas.length || Math.max(m.larg, m.prof) < 0.35) return undefined;
  const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return m.pecas.map((p) => {
    const [mx, my, mz] = meiaCaixa(p), meio = p.y + p.a / 2;
    return { x: x + p.x * c - p.z * s, z: z + p.x * s + p.z * c, larg: Math.max(0.06, 2 * (mx * Math.abs(c) + mz * Math.abs(s))), prof: Math.max(0.06, 2 * (mx * Math.abs(s) + mz * Math.abs(c))), y0: meio - Math.max(0.03, my), y1: meio + Math.max(0.03, my) };
  });
}

/** Onde o raio toca no plano do chão (y = `y`), ou null se não toca (a olhar para cima ou de lado). */
export function pontoNoChao(r: Raio, y = 0): { x: number; z: number } | null {
  if (Math.abs(r.dy) < 1e-6) return null;
  const t = (y - r.oy) / r.dy;
  return t <= 0 ? null : { x: r.ox + r.dx * t, z: r.oz + r.dz * t };
}

/** A distância ao longo do raio a que ele entra numa caixa alinhada aos eixos, ou null se não lhe toca. */
export function raioNaCaixa(r: Raio, cxm: number, czm: number, larg: number, prof: number, y0: number, y1: number): number | null {
  let tMin = 0, tMax = Infinity;
  const eixos: [number, number, number, number][] = [[r.ox, r.dx, cxm - larg / 2, cxm + larg / 2], [r.oy, r.dy, y0, y1], [r.oz, r.dz, czm - prof / 2, czm + prof / 2]];
  for (const [o, d, min, max] of eixos) {
    if (Math.abs(d) < 1e-9) { if (o < min || o > max) return null; continue; }
    const t1 = (min - o) / d, t2 = (max - o) / d;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin > tMax) return null;
  }
  return tMin;
}

/** Os volumes tocáveis dos objetos de um piso (um objeto pequeno ou raso tem um alvo maior do que ele: dedo num telemóvel). */
export function alvosDosObjetos(p: PisoC): CaixaAlvo[] {
  return p.objetos.map((o) => {
    const f = pegadaDoObjeto(o), partes = partesDoModelo(o.modelo, o.x, o.z, o.rot);
    // o que está em cima de um balcão ou no teto toca-se onde está, e não no que fica por baixo
    if (eAMedida(o.modelo)) { const y = modeloPorId(o.modelo)?.elev ?? 0; if (y > 0.3) return { ref: { tipo: "objeto" as const, id: o.id }, x: o.x, z: o.z, larg: Math.max(0.25, f.larg), prof: Math.max(0.25, f.prof), alt: Math.max(0.2, f.alt - y), y, partes }; }
    return { ref: { tipo: "objeto" as const, id: o.id }, x: o.x, z: o.z, larg: Math.max(0.7, f.larg), prof: Math.max(0.7, f.prof), alt: Math.max(0.5, f.alt), partes };
  });
}

/** Os volumes tocáveis das escadas e dos elevadores de um piso (a pegada inteira, até 1,2 m de altura). */
export function alvosDasLigacoes(p: PisoC): CaixaAlvo[] {
  return (p.ligacoes ?? []).map((l) => {
    const r = pegadaDaLigacao(l);
    return { ref: { tipo: "ligacao" as const, id: l.id }, x: l.x, z: l.z, larg: r.x1 - r.x0, prof: r.z1 - r.z0, alt: 1.2 };
  });
}

/**
 * O que o dedo escolheu: primeiro os volumes (objetos, ativos e ligações, o mais perto da câmara; antes o que se vê mesmo e só
 * depois a caixa à volta, que é maior para o dedo), depois, pelo ponto no chão, uma
 * porta ou janela, uma parede solta, uma escada ou um elevador e por fim a sala (a mais pequena, se houver salas dentro de salas).
 */
export function escolherItem(p: PisoC, alvos: readonly CaixaAlvo[], r: Raio): ItemRef | null {
  let melhor: { ref: ItemRef; t: number } | null = null;
  for (const exato of [true, false]) {
    for (const a of alvos) for (const b of (exato ? a.partes : undefined) ?? [{ ...a, y0: a.y ?? 0, y1: (a.y ?? 0) + a.alt }]) {
      const t = raioNaCaixa(r, b.x, b.z, b.larg, b.prof, b.y0, b.y1);
      if (t != null && (!melhor || t < melhor.t)) melhor = { ref: a.ref, t };
    }
    if (melhor) break;
  }
  if (melhor) return melhor.ref;
  const chao = pontoNoChao(r);
  if (!chao) return null;
  let perto: { ref: ItemRef; d: number } | null = null;
  for (const a of p.aberturas) {
    const d = Math.hypot(a.x - chao.x, a.z - chao.z);
    if (d <= 0.55 && (!perto || d < perto.d)) perto = { ref: { tipo: "abertura", id: a.id }, d };
  }
  if (perto) return perto.ref;
  for (const w of p.paredes) {
    const d = projetar(w, chao.x, chao.z).dist;
    if (d <= 0.3 && (!perto || d < perto.d)) perto = { ref: { tipo: "parede", id: w.id }, d };
  }
  if (perto) return perto.ref;
  // uma escada ou um elevador (para quem não passou os alvosDasLigacoes)
  const lig = (p.ligacoes ?? []).find((l) => dentroDe(pegadaDaLigacao(l), chao.x, chao.z));
  if (lig) return { tipo: "ligacao", id: lig.id };
  const dentro = p.salas.filter((s) => chao.x >= s.x && chao.x <= s.x + s.larg && chao.z >= s.z && chao.z <= s.z + s.prof).sort((a, b) => a.larg * a.prof - b.larg * b.prof);
  return dentro[0] ? { tipo: "sala", id: dentro[0].id } : null;
}

// ---------------------------------------------------------------------------------------------------------------- medidas

export interface Limites { minX: number; minZ: number; maxX: number; maxZ: number }

function alargar(l: Limites | null, x0: number, z0: number, x1: number, z1: number): Limites {
  return l
    ? { minX: Math.min(l.minX, x0, x1), minZ: Math.min(l.minZ, z0, z1), maxX: Math.max(l.maxX, x0, x1), maxZ: Math.max(l.maxZ, z0, z1) }
    : { minX: Math.min(x0, x1), minZ: Math.min(z0, z1), maxX: Math.max(x0, x1), maxZ: Math.max(z0, z1) };
}

export function limitesDoPiso(p: PisoC, base: Limites | null = null): Limites | null {
  let l = base;
  for (const s of p.salas) l = alargar(l, s.x, s.z, s.x + s.larg, s.z + s.prof);
  for (const w of p.paredes) l = alargar(l, w.x1, w.z1, w.x2, w.z2);
  for (const o of p.objetos) { const f = pegadaDoObjeto(o); l = alargar(l, o.x - f.larg / 2, o.z - f.prof / 2, o.x + f.larg / 2, o.z + f.prof / 2); }
  for (const g of p.ligacoes ?? []) { const r = pegadaDaLigacao(g); l = alargar(l, r.x0, r.z0, r.x1, r.z1); }
  return l;
}

/** O retângulo que apanha tudo o que está construído, em todos os pisos. null = nada construído. */
export function limitesDaConstrucao(c: Construcao | null | undefined): Limites | null {
  let l: Limites | null = null;
  for (const p of c?.pisos ?? []) l = limitesDoPiso(p, l);
  return l;
}

/** «4,5 × 3 m · 13,5 m²» */
export function medidasDaSala(larg: number, prof: number): string {
  const n = (v: number) => (Math.round(v * 100) / 100).toLocaleString("pt-PT", { maximumFractionDigits: 2 });
  return `${n(larg)} × ${n(prof)} m · ${n(larg * prof)} m²`;
}

/** Quantas coisas há construídas (para o resumo e para o texto do 3D). */
export function contarConstrucao(c: Construcao | null | undefined): { pisos: number; salas: number; objetos: number } {
  const pisos = (c?.pisos ?? []).filter(temConteudo);
  return { pisos: pisos.length, salas: pisos.reduce((s, p) => s + p.salas.length, 0), objetos: pisos.reduce((s, p) => s + p.objetos.length, 0) };
}

// ---------------------------------------------------------------------------------------------------------------- ler e começar

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? arred(entre(v, -COORD_MAX, COORD_MAX)) : null);
const texto = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const lista = (v: unknown, max: number): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((i): i is Record<string, unknown> => !!i && typeof i === "object").slice(0, max) : []);

/**
 * A planta construída lida da base (JSON de fora): só passa o que tem a forma certa; o resto cai, sem rebentar. Números fora dos
 * limites encostam aos limites; modelos que já não existem no catálogo saem. null = não é uma planta.
 */
/** Quantas peças (pisos, salas, paredes, aberturas, objetos e ligações) tem um JSON de planta, lido ou por ler: serve para saber se a leitura deixou alguma de fora. */
export function contarPecas(json: unknown): number {
  const pisos = (json as { pisos?: unknown } | null)?.pisos;
  if (!Array.isArray(pisos)) return 0;
  let n = pisos.length;
  for (const p of pisos) for (const k of ["salas", "paredes", "aberturas", "objetos", "ligacoes"] as const) {
    const l = (p as Record<string, unknown> | null)?.[k];
    if (Array.isArray(l)) n += l.length;
  }
  return n;
}

const rotLida = (v: unknown): Rot => (v === 90 || v === 180 || v === 270 ? v : 0);

/** As rotações dos ativos lidas da base: um objeto id → 0, 90, 180 ou 270 (ids até 40 letras, no máximo MAX_ROTACOES). */
function lerRotacoes(v: unknown): Record<string, Rot> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, Rot> = {};
  let n = 0;
  for (const [k, r] of Object.entries(v as Record<string, unknown>)) {
    if (n >= MAX_ROTACOES) break;
    // «__proto__», «constructor» e afins como chave confundiam-se com o que o objeto já tem: nunca entram
    if (!texto(k, 40) || k in Object.prototype || (r !== 0 && r !== 90 && r !== 180 && r !== 270)) continue;
    out[k] = r;
    n += 1;
  }
  return n ? out : null;
}

/** O aspeto próprio dos equipamentos (id do ativo → peça à medida). */
function lerVistas(v: unknown, certo: ReadonlyMap<string, string>): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const l = Object.entries(v as Record<string, unknown>).slice(0, MAX_ROTACOES).flatMap(([k, m]) => { const id = typeof m === "string" ? certo.get(m) : undefined; return id && texto(k, 40) && !(k in Object.prototype) ? [[k, id] as const] : []; });
  return l.length ? Object.fromEntries(l) : null;
}

const acabLido = (v: unknown): IdAcab | null => (eAcabamento(v) ? v : null);
/** Os acabamentos dos quatro lados de uma sala, lidos da base (null = nenhum lado tem acabamento próprio). */
function lerLados(v: unknown): LadosAcab | null {
  if (!Array.isArray(v)) return null;
  const l: LadosAcab = [acabLido(v[0]), acabLido(v[1]), acabLido(v[2]), acabLido(v[3])];
  return l.some(Boolean) ? l : null;
}
/** O telhado lido da base (o que faltar fica o de omissão; null = não há). */
function lerTelhado(v: unknown): TelhadoC | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const forma = FORMAS_TELHADO.find((f) => f.id === o.forma)?.id ?? null, cor = TELHAS.find((t) => t.id === o.cor)?.id ?? null;
  return forma || cor ? { forma: forma ?? TELHADO_POR_OMISSAO.forma, cor: cor ?? TELHADO_POR_OMISSAO.cor } : null;
}

export function lerConstrucao(json: unknown): Construcao | null {
  if (!json || typeof json !== "object" || (json as { v?: unknown }).v !== VERSAO_CONSTRUCAO) return null;
  const pisos: PisoC[] = [];
  const vistos = new Set<number>(), { modelos, certo } = lerModelos((json as { modelos?: unknown }).modelos), usados = new Set<string>(), cores = new Set<string>();
  // cada cor é uma forma a mais para o computador guardar: há um limite, e o que passa fica com a cor de origem
  const corLida = (v: unknown): IdCorObjeto | null => { if (!eCorObjeto(v)) return null; if (!cores.has(v)) { if (cores.size >= LIMITES.cores) return null; cores.add(v); } return v; };
  for (const bruto of lista((json as { pisos?: unknown }).pisos, LIMITES.pisos)) {
    const nivel = bruto.nivel;
    if (!nivelValido(nivel) || vistos.has(nivel)) continue;
    vistos.add(nivel);
    const ids = new Set<string>();
    const id = (v: unknown): string | null => { const t = texto(v, 40); if (!t || ids.has(t)) return null; ids.add(t); return t; };
    const piso: PisoC = pisoVazio(nivel);
    const nomeLido = texto(bruto.nome, 200)?.replace(/\s+/g, " ").trim().slice(0, NOME_PISO_MAX);
    if (nomeLido) piso.nome = nomeLido;
    const ligados = new Set<string>();
    for (const s of lista(bruto.salas, LIMITES.salas)) {
      const i = id(s.id), x = num(s.x), z = num(s.z), larg = num(s.larg), prof = num(s.prof);
      if (!i || x == null || z == null || larg == null || prof == null || larg < LADO_SALA_MIN || prof < LADO_SALA_MIN) continue;
      const ativo = texto(s.ativoId, 40);
      const ativoId = ativo && !ligados.has(ativo) ? ativo : null;
      if (ativoId) ligados.add(ativoId);
      const dentro = lerLados(s.dentro), fora = lerLados(s.fora);
      piso.salas.push({
        id: i, nome: (texto(s.nome, 200) ?? "Sala").slice(0, 60), x, z, larg: Math.min(larg, LADO_SALA_MAX), prof: Math.min(prof, LADO_SALA_MAX),
        chao: eChao(s.chao) ? s.chao : CHAO_POR_OMISSAO, ativoId,
        ...(TINTAS.some((t) => t.id === s.tinta) ? { tinta: s.tinta as IdTinta } : {}),
        ...(dentro ? { dentro } : {}),
        ...(fora ? { fora } : {}),
        ...(s.aberta === true ? { aberta: true as const } : {}),
      });
    }
    for (const w of lista(bruto.paredes, LIMITES.paredes)) {
      const i = id(w.id), x1 = num(w.x1), z1 = num(w.z1), x2 = num(w.x2), z2 = num(w.z2);
      if (!i || x1 == null || z1 == null || x2 == null || z2 == null || Math.hypot(x2 - x1, z2 - z1) < GRELHA) continue;
      const acab = Array.isArray(w.acab) ? ([acabLido(w.acab[0]), acabLido(w.acab[1])] as const) : null;
      piso.paredes.push({ id: i, x1, z1, x2, z2, ...(acab && (acab[0] || acab[1]) ? { acab } : {}) });
    }
    for (const a of lista(bruto.aberturas, LIMITES.aberturas)) {
      const i = id(a.id), x = num(a.x), z = num(a.z);
      if (!i || x == null || z == null || (a.tipo !== "porta" && a.tipo !== "janela")) continue;
      const estilo = estiloLido(a.tipo, a.estilo);
      piso.aberturas.push({ id: i, tipo: a.tipo, x, z, ...(estilo ? { estilo } : {}), ...lerMedidasDoVao(a.tipo, a) });
    }
    for (const o of lista(bruto.objetos, LIMITES.objetos)) {
      const i = id(o.id), x = num(o.x), z = num(o.z), lido = texto(o.modelo, 40), modelo = lido && eAMedida(lido) ? certo.get(lido) : lido;
      if (!i || x == null || z == null || !modelo || !modeloPorId(modelo)) continue;
      usados.add(modelo);
      const cor = corLida(o.cor);
      piso.objetos.push({ id: i, modelo, x, z, rot: rotLida(o.rot), ...(cor ? { cor } : {}) });
    }
    for (const l of lista(bruto.ligacoes, MAX_LIGACOES)) {
      const i = id(l.id), x = num(l.x), z = num(l.z);
      if (!i || x == null || z == null || (l.tipo !== "escada" && l.tipo !== "elevador")) continue;
      const lig: LigacaoC = { id: i, tipo: l.tipo, x, z, rot: rotLida(l.rot) };
      // duas ligações uma em cima da outra: fica a primeira
      if (!ligacaoPorCima(piso, lig)) piso.ligacoes.push(lig);
    }
    pisos.push(limparAberturas(piso));
  }
  if (!pisos.length) return null;
  const rotacoes = lerRotacoes((json as { rotacoes?: unknown }).rotacoes);
  const vistas = lerVistas((json as { vistas?: unknown }).vistas, certo);
  Object.values(vistas ?? {}).forEach((id) => usados.add(id));
  // só ficam as peças que ainda estão em algum lado
  const ficam = Object.fromEntries(Object.entries(modelos).filter(([id]) => usados.has(id)));
  const telhado = lerTelhado((json as { telhado?: unknown }).telhado), fachada = acabLido((json as { fachada?: unknown }).fachada);
  const tema = TEMAS.find((t) => t.id === (json as { tema?: unknown }).tema)?.id ?? null;
  return {
    v: VERSAO_CONSTRUCAO, pisos: ordenar(pisos), ...(rotacoes ? { rotacoes } : {}), ...(Object.keys(ficam).length ? { modelos: ficam } : {}), ...(vistas ? { vistas } : {}), ...(telhado ? { telhado } : {}), ...(fachada ? { fachada } : {}),
    ...(tema ? { tema } : {}),
  };
}

/**
 * O ponto de partida de quem constrói pela primeira vez: a planta automática que o 3D já mostrava (um piso por nível, uma sala por
 * cada ativo «espaço», já ligada a ele). Sem ativos, um rés-do-chão vazio.
 */
export function construcaoDaPlanta(planta: Planta, ativos: readonly Pick<AtivoPlanta, "id" | "nome">[]): Construcao {
  const nome = new Map(ativos.map((a) => [a.id, a.nome]));
  const pisos: PisoC[] = [];
  for (const p of planta.pisos) {
    if (!nivelValido(p.nivel) || pisos.length >= LIMITES.pisos) continue;
    const piso = pisoVazio(p.nivel);
    for (const id of p.ids) {
      const c = planta.porAtivo[id];
      if (!c || c.tipo !== "espaco" || piso.salas.length >= LIMITES.salas) continue;
      const larg = Math.max(LADO_SALA_MIN, encaixar(c.larg)), prof = Math.max(LADO_SALA_MIN, encaixar(c.prof));
      piso.salas.push({
        id: novoId("s"), nome: (nome.get(id) ?? "Sala").slice(0, 60), x: encaixar(c.x - c.larg / 2 + planta.origemX), z: encaixar(c.z - c.prof / 2 + planta.origemZ),
        larg, prof, chao: CHAO_POR_OMISSAO, ativoId: id,
      });
    }
    // a porta que a planta automática já desenhava: a meio da parede da frente de cada sala
    for (const s of piso.salas) {
      const onde = encaixarAbertura({ ...piso, salas: [s] }, "porta", s.x + s.larg / 2, s.z + s.prof);
      if (onde && !piso.aberturas.some((a) => Math.hypot(a.x - onde.x, a.z - onde.z) < 1)) piso.aberturas.push({ id: novoId("a"), tipo: "porta", ...onde });
    }
    pisos.push(piso);
  }
  return pisos.length ? { v: VERSAO_CONSTRUCAO, pisos: ordenar(pisos) } : construcaoVazia();
}

// ---------------------------------------------------------------------------------------------------------------- jogo (fase 1 a 3)
// CONTRATO (18/12/2026): as assinaturas abaixo estão fixas; a cena, o ecrã e o desenho 3D já contam com elas.

/** A pegada de uma ligação (escada ou elevador) no chão, já rodada. */
export function pegadaDaLigacao(l: Pick<LigacaoC, "tipo" | "x" | "z" | "rot">): Ret {
  const m = MEDIDAS_LIGACAO[l.tipo];
  const deitada = l.rot === 90 || l.rot === 270;
  const larg = deitada ? m.prof : m.larg, prof = deitada ? m.larg : m.prof;
  return { x0: l.x - larg / 2, z0: l.z - prof / 2, x1: l.x + larg / 2, z1: l.z + prof / 2 };
}

/** Sobreposição com área (encostar não conta). */
const sobrepoe = (a: Ret, b: Ret) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6;
const dentroDe = (r: Ret, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const encolher = (r: Ret, d: number): Ret => ({ x0: r.x0 + d, z0: r.z0 + d, x1: r.x1 - d, z1: r.z1 - d });
const retCentrado = (x: number, z: number, larg: number, prof: number): Ret => ({ x0: x - larg / 2, z0: z - prof / 2, x1: x + larg / 2, z1: z + prof / 2 });
/** Quanto duas pegadas se podem tocar sem contar como choque (os modelos não medem múltiplos da grelha). */
const FOLGA = 0.02;
/** Quanto a pegada encolhe contra as paredes: um objeto encostado (costas na face da parede) não a atravessa. */
const FOLGA_PAREDE = 0.06;

/** Se uma ligação ficava em cima de outra do mesmo piso (fora a `ignorar`). */
function ligacaoPorCima(p: PisoC, l: Pick<LigacaoC, "tipo" | "x" | "z" | "rot">, ignorar?: string): boolean {
  const r = pegadaDaLigacao(l);
  return (p.ligacoes ?? []).some((o) => o.id !== ignorar && sobrepoe(r, pegadaDaLigacao(o)));
}

/** Se um segmento passa pelo interior de um retângulo (tocar na borda ou num canto não conta). */
function segmentoAtravessa(seg: Pick<Segmento, "x1" | "z1" | "x2" | "z2">, r: Ret): boolean {
  if (r.x1 <= r.x0 || r.z1 <= r.z0) return false;
  const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
  let t0 = 0, t1 = 1;
  // Liang-Barsky: recorta o segmento ao retângulo; sobra um troço com comprimento = atravessa
  const lados: [number, number][] = [[-dx, seg.x1 - r.x0], [dx, r.x1 - seg.x1], [-dz, seg.z1 - r.z0], [dz, r.z1 - seg.z1]];
  for (const [pp, q] of lados) {
    if (Math.abs(pp) < 1e-12) { if (q <= 1e-9) return false; continue; }
    const t = q / pp;
    if (pp < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 >= t1) return false;
  }
  return (t1 - t0) * Math.hypot(dx, dz) > 1e-6;
}

/**
 * O que ocupa o chão de um piso fora as ligações: os objetos que não são tapetes, com a pegada já rodada. `assento`: quem pede é
 * uma cadeira ou um banco, que entra por baixo das mesas e das secretárias (essas não contam).
 */
function pegadasDosObjetos(p: PisoC, ignorar?: string, assento = false): Ret[] {
  const out: Ret[] = [];
  for (const o of p.objetos) {
    if (o.id === ignorar || modeloPorId(o.modelo)?.tapete) continue;
    if (assento && eMesa(o.modelo)) continue;
    const f = pegadaDoObjeto(o);
    out.push(retCentrado(o.x, o.z, f.larg, f.prof));
  }
  return out;
}

const atravessaParede = (p: PisoC, r: Ret) => { const dentro = encolher(r, FOLGA_PAREDE); return segmentosDoPiso(p).some((s) => segmentoAtravessa(s, dentro)); };

/** Uma escada ou um elevador novo neste piso (sobe para o piso de cima), na grelha de meio metro. null = limite ou em cima de outra ligação. */
export function novaLigacao(p: PisoC, tipo: TipoLigacao, x: number, z: number, rot: Rot): LigacaoC | null {
  if ((p.ligacoes ?? []).length >= MAX_LIGACOES || !MEDIDAS_LIGACAO[tipo]) return null;
  const l: LigacaoC = { id: novoId("l"), tipo, x: encaixar(x), z: encaixar(z), rot };
  return ligacaoPorCima(p, l) ? null : l;
}

/** Roda uma escada ou um elevador 90 graus à volta do centro (se rodada ficava em cima de outra ligação, não roda). */
export function rodarLigacao(p: PisoC, id: string): PisoC {
  const l = p.ligacoes.find((i) => i.id === id);
  if (!l) return p;
  const rodada = { ...l, rot: rodar(l.rot) };
  if (ligacaoPorCima(p, rodada, id)) return p;
  return { ...p, ligacoes: p.ligacoes.map((i) => (i.id === id ? rodada : i)) };
}

/** Se uma escada ou um elevador cabe aqui: não fica em cima de outra ligação nem de um objeto (os tapetes não contam). */
export function cabeLigacao(p: PisoC, tipo: TipoLigacao, x: number, z: number, rot: Rot, ignorar?: string): boolean {
  if (!MEDIDAS_LIGACAO[tipo]) return false;
  const r = encolher(pegadaDaLigacao({ tipo, x, z, rot }), FOLGA);
  if (ligacaoPorCima(p, { tipo, x, z, rot }, ignorar)) return false;
  if (pegadasDosObjetos(p, ignorar).some((o) => sobrepoe(r, o))) return false;
  // uma escada ou um elevador não ficam atravessados numa parede (encostados a ela, sim)
  return !atravessaParede(p, r);
}

/**
 * Se um ativo (equipamento ou posto) cabe onde está `o`: não fica em cima de um objeto (fora os tapetes), de uma escada ou elevador,
 * nem atravessado numa parede. `o.larg` e `o.prof` já vêm rodados. `ignorarId`: um objeto ou ligação que não conta.
 */
export function cabeOcupante(p: PisoC, o: Ocupante, ignorarId?: string): boolean {
  const r = retCentrado(o.x, o.z, o.larg, o.prof);
  const menor = encolher(r, FOLGA);
  if (pegadasDosObjetos(p, ignorarId).some((x) => sobrepoe(menor, x))) return false;
  if ((p.ligacoes ?? []).some((l) => l.id !== ignorarId && sobrepoe(menor, pegadaDaLigacao(l)))) return false;
  return !atravessaParede(p, r);
}

/** Os buracos no chão do piso `nivel`: a pegada das ligações do piso imediatamente abaixo que exista. */
export function buracosDoPiso(c: Construcao, nivel: number): Ret[] {
  const abaixo = ordenar(c.pisos.filter((p) => p.nivel < nivel)).pop();
  return (abaixo?.ligacoes ?? []).map(pegadaDaLigacao);
}

/**
 * O chão de uma sala em retângulos, já sem os buracos: não se sobrepõem e cobrem tudo o que não é buraco. Sem buracos, um só
 * retângulo (a sala inteira); um buraco que tapa a sala toda deixa a lista vazia.
 */
export function chaoDaSala(s: Pick<SalaC, "x" | "z" | "larg" | "prof">, buracos: readonly Ret[]): Ret[] {
  let pecas: Ret[] = [{ x0: s.x, z0: s.z, x1: s.x + s.larg, z1: s.z + s.prof }];
  for (const b of buracos) {
    const seguinte: Ret[] = [];
    for (const r of pecas) {
      if (!sobrepoe(r, b)) { seguinte.push(r); continue; }
      const zi0 = Math.max(r.z0, b.z0), zi1 = Math.min(r.z1, b.z1);
      // uma faixa à frente e outra atrás (a largura toda), e os dois lados do buraco na faixa do meio
      const cortes: Ret[] = [
        { x0: r.x0, z0: r.z0, x1: r.x1, z1: zi0 },
        { x0: r.x0, z0: zi1, x1: r.x1, z1: r.z1 },
        { x0: r.x0, z0: zi0, x1: Math.max(r.x0, b.x0), z1: zi1 },
        { x0: Math.min(r.x1, b.x1), z0: zi0, x1: r.x1, z1: zi1 },
      ];
      for (const k of cortes) if (k.x1 - k.x0 > 1e-6 && k.z1 - k.z0 > 1e-6) seguinte.push(k);
    }
    pecas = seguinte;
  }
  return pecas.map((r) => ({ x0: arred(r.x0), z0: arred(r.z0), x1: arred(r.x1), z1: arred(r.z1) }));
}

/**
 * Os níveis com conteúdo a que não se chega por escada nem elevador. Parte-se do rés-do-chão (se tiver conteúdo) ou do piso mais
 * baixo com conteúdo; uma ligação no piso N liga-o ao piso imediatamente acima que exista na construção, nos dois sentidos.
 */
export function pisosSemLigacao(c: Construcao): number[] {
  const todos = ordenar(c.pisos);
  const comConteudo = todos.filter(temConteudo);
  if (!comConteudo.length) return [];
  const inicio = comConteudo.some((p) => p.nivel === 0) ? 0 : comConteudo[0]!.nivel;
  const chega = new Set<number>([inicio]);
  const fila = [todos.findIndex((p) => p.nivel === inicio)];
  while (fila.length) {
    const i = fila.shift()!;
    const vizinhos: number[] = [];
    if (i + 1 < todos.length && (todos[i]!.ligacoes ?? []).length) vizinhos.push(i + 1);
    if (i > 0 && (todos[i - 1]!.ligacoes ?? []).length) vizinhos.push(i - 1);
    for (const v of vizinhos) if (!chega.has(todos[v]!.nivel)) { chega.add(todos[v]!.nivel); fila.push(v); }
  }
  return comConteudo.map((p) => p.nivel).filter((n) => !chega.has(n));
}

/**
 * Se um objeto do catálogo cabe em (x, z) com esta rotação: não fica em cima de outro objeto, de uma ligação, de um ativo, nem
 * atravessado numa parede. Os tapetes cabem sempre. `ignorar` é o id do próprio objeto, quando se está a mudá-lo de sítio.
 * Os ocupantes (ativos) trazem a pegada já rodada.
 */
export function cabeNoPiso(p: PisoC, modelo: string, x: number, z: number, rot: Rot, opcoes: { ignorar?: string; ocupantes?: readonly Ocupante[] } = {}): boolean {
  const m = modeloPorId(modelo);
  if (!m) return false;
  if (m.tapete) return true;
  const f = pegadaDoObjeto({ modelo, rot });
  const r = retCentrado(x, z, f.larg, f.prof);
  const menor = encolher(r, FOLGA);
  if (pegadasDosObjetos(p, opcoes.ignorar, eAssento(modelo)).some((o) => sobrepoe(menor, o))) return false;
  if ((p.ligacoes ?? []).some((l) => sobrepoe(menor, pegadaDaLigacao(l)))) return false;
  if ((opcoes.ocupantes ?? []).some((o) => sobrepoe(menor, retCentrado(o.x, o.z, o.larg, o.prof)))) return false;
  return !atravessaParede(p, r);
}

/** O que impede um objeto de caber em (x, z): o primeiro que se encontra (objeto, escada ou elevador, equipamento, parede), ou null se cabe. */
export type Bloqueio = { tipo: "objeto"; id: string; modelo: string } | { tipo: "ligacao"; qual: TipoLigacao } | { tipo: "ativo"; id: string } | { tipo: "parede" };
export function oQueBloqueia(p: PisoC, modelo: string, x: number, z: number, rot: Rot, ocupantes: readonly Ocupante[] = []): Bloqueio | null {
  const m = modeloPorId(modelo);
  if (!m || m.tapete) return null;
  const f = pegadaDoObjeto({ modelo, rot });
  const r = retCentrado(x, z, f.larg, f.prof);
  const menor = encolher(r, FOLGA);
  const assento = eAssento(modelo);
  for (const o of p.objetos) {
    if (modeloPorId(o.modelo)?.tapete || (assento && eMesa(o.modelo))) continue;
    const g = pegadaDoObjeto(o);
    if (sobrepoe(menor, retCentrado(o.x, o.z, g.larg, g.prof))) return { tipo: "objeto", id: o.id, modelo: o.modelo };
  }
  const l = (p.ligacoes ?? []).find((i) => sobrepoe(menor, pegadaDaLigacao(i)));
  if (l) return { tipo: "ligacao", qual: l.tipo };
  const a = ocupantes.find((o) => sobrepoe(menor, retCentrado(o.x, o.z, o.larg, o.prof)));
  if (a) return { tipo: "ativo", id: a.id };
  return atravessaParede(p, r) ? { tipo: "parede" } : null;
}

// ---------------------------------------------------------------------------------------------------------------- sentar à mesa

const temTag = (id: string, ...t: string[]) => { const m = modeloPorId(id); return !!m && t.some((x) => m.id === x || m.id.startsWith(`${x}_`) || (m.tags ?? []).includes(x)); };
/** Uma cadeira ou um banco alto (não um sofá, uma poltrona nem um banco corrido): encaixa à frente de uma mesa ou secretária. */
export const eAssento = (id: string) => temTag(id, "cadeira", "banco_alto") && !temTag(id, "cadeirao", "sofa", "poltrona");
/** Uma mesa ou secretária onde se senta alguém (não as de centro, de apoio, de cabeceira, nem as que já trazem bancos ou cadeiras). */
export const eMesa = (id: string) => temTag(id, "mesa", "secretaria") && !temTag(id, "centro", "cabeceira", "apoio", "mesinha", "bancos", "esplanada", "cadeiras");

/** Os lugares à volta de uma mesa, no referencial dela (frente em z positivo): o centro da cadeira e a rotação dela, vista da mesa. */
export function lugaresDaMesa(modelo: string): { x: number; z: number; rot: Rot }[] {
  const m = modeloPorId(modelo);
  if (!m || !eMesa(modelo)) return [];
  const FORA = 0.1; // o centro da cadeira fica 10 cm fora da borda: o assento entra por baixo do tampo
  const fr = m.prof / 2 + FORA, lado = m.larg / 2 + FORA;
  // uma secretária tem um lugar só, à frente (a de canto: em frente ao tampo comprido)
  if (temTag(modelo, "secretaria") && !temTag(modelo, "partilhada")) {
    return m.larg > 1.5 && m.prof > 1.2 ? [{ x: -m.larg / 4, z: FORA, rot: 180 }] : [{ x: 0, z: fr, rot: 180 }];
  }
  const out: { x: number; z: number; rot: Rot }[] = [];
  // dos dois lados compridos, de 75 em 75 cm; nas cabeceiras de uma mesa grande (ou redonda), um em cada
  const n = Math.max(1, Math.floor(m.larg / 0.75));
  for (let i = 0; i < n; i++) {
    const x = arred(-m.larg / 2 + (m.larg / n) * (i + 0.5));
    out.push({ x, z: arred(fr), rot: 180 }, { x, z: arred(-fr), rot: 0 });
  }
  if ((m.larg >= 1.6 && m.prof >= 0.8) || temTag(modelo, "redonda")) out.push({ x: arred(lado), z: 0, rot: 90 }, { x: arred(-lado), z: 0, rot: 270 });
  return out;
}

/** Roda um ponto do referencial de um objeto para o do piso (como o desenha pecas3d: rotation y = -rot). */
function doObjeto(o: Pick<ObjetoC, "x" | "z" | "rot">, lx: number, lz: number): { x: number; z: number } {
  const a = (o.rot * Math.PI) / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  return { x: arred(o.x + lx * c - lz * s), z: arred(o.z + lx * s + lz * c) };
}

/** Até onde (do sítio do dedo ao lugar) uma cadeira procura um lugar livre à mesa. */
const PERTO_DA_MESA = 0.9;

/**
 * Uma cadeira (ou banco alto) largada perto de uma mesa ou secretária vai para o lugar livre mais perto, virada para a mesa e com
 * o assento por baixo do tampo. null = não é um assento, ou não há mesa com lugar livre perto. `ignorar`: a própria cadeira.
 */
export function sentarJunto(p: PisoC, modelo: string, x: number, z: number, ignorar?: string): { x: number; z: number; rot: Rot } | null {
  if (!eAssento(modelo)) return null;
  const cadeiras = p.objetos.filter((o) => o.id !== ignorar && eAssento(o.modelo));
  let melhor: { x: number; z: number; rot: Rot; d: number } | null = null;
  for (const mesa of p.objetos) {
    if (mesa.id === ignorar || !eMesa(mesa.modelo)) continue;
    for (const l of lugaresDaMesa(mesa.modelo)) {
      const w = doObjeto(mesa, l.x, l.z);
      const d = Math.hypot(w.x - x, w.z - z);
      if (d > PERTO_DA_MESA || (melhor && d >= melhor.d)) continue;
      if (cadeiras.some((c) => Math.hypot(c.x - w.x, c.z - w.z) < 0.35)) continue; // o lugar já tem cadeira
      melhor = { ...w, rot: (((mesa.rot + l.rot) % 360) as Rot), d };
    }
  }
  return melhor ? { x: melhor.x, z: melhor.z, rot: melhor.rot } : null;
}

/** A que distância (do ponto à parede) um objeto que se encosta procura uma parede. */
const PERTO_DA_PAREDE = 0.6;

/**
 * Onde o objeto fica de facto ao pousar perto de (x, z): na grelha fina e, se o modelo se encosta à parede (ModeloC.encosto) e há
 * uma perto, encostado a ela e de costas para ela (a rotação muda sozinha).
 *
 * Rotação (como o desenha pecas3d, rotation y = -rot): a frente de um modelo com rot 0 é z positivo; com 90 é x negativo; com 180 é
 * z negativo; com 270 é x positivo. Só contam paredes alinhadas com os eixos; nas diagonais não encosta.
 */
export function encostarObjeto(p: PisoC, modelo: string, x: number, z: number, rot: Rot): { x: number; z: number; rot: Rot; encostado: boolean } {
  const solto = { x: encaixar(x, GRELHA_FINA), z: encaixar(z, GRELHA_FINA), rot, encostado: false };
  const m = modeloPorId(modelo);
  if (!m || m.encosto !== "parede") return solto;
  let melhor: { seg: Segmento; dist: number } | null = null;
  for (const seg of segmentosDoPiso(p)) {
    const aoLongoX = Math.abs(seg.z2 - seg.z1) < 1e-6, aoLongoZ = Math.abs(seg.x2 - seg.x1) < 1e-6;
    if (aoLongoX === aoLongoZ) continue; // diagonal (ou um ponto)
    const r = projetar(seg, x, z);
    if (r.comp < 0.5 || r.dist > PERTO_DA_PAREDE) continue;
    if (!melhor || r.dist < melhor.dist - 1e-9) melhor = { seg, dist: r.dist };
  }
  if (!melhor) return solto;
  const { seg } = melhor;
  /** Desliza ao longo da parede, na grelha fina, sem passar das pontas (se a parede for mais curta do que o objeto, fica ao meio). */
  const aoLongo = (v: number, a: number, b: number, meia: number) => {
    const lo = Math.min(a, b) + meia, hi = Math.max(a, b) - meia;
    return lo > hi ? arred((a + b) / 2) : arred(entre(encaixar(v, GRELHA_FINA), lo, hi));
  };
  if (Math.abs(seg.z2 - seg.z1) < 1e-6) {
    // parede ao longo de x: as costas para ela, a frente para o lado onde está o ponto
    const lado = z >= seg.z1 ? 1 : -1;
    return { x: aoLongo(x, seg.x1, seg.x2, m.larg / 2), z: arred(seg.z1 + lado * (ESP_PAREDE / 2 + m.prof / 2)), rot: lado > 0 ? 0 : 180, encostado: true };
  }
  const lado = x >= seg.x1 ? 1 : -1;
  return { x: arred(seg.x1 + lado * (ESP_PAREDE / 2 + m.prof / 2)), z: aoLongo(z, seg.z1, seg.z2, m.larg / 2), rot: lado > 0 ? 270 : 90, encostado: true };
}

/** A rotação de um ativo (equipamento ou posto) nesta construção. */
export const rotDoAtivo = (c: Pick<Construcao, "rotacoes"> | null | undefined, id: string): Rot => c?.rotacoes?.[id] ?? 0;

/** Roda um ativo 90 graus. */
export function rodarAtivo(c: Construcao, id: string): Construcao {
  return { ...c, rotacoes: { ...(c.rotacoes ?? {}), [id]: rodar(rotDoAtivo(c, id)) } };
}
