// BMLar Beta (18/12/2026): as regras do 3D do edifício (especificação, secções 7.3, 9.2 e 11.2). Puras e testadas; não importam three.
// Sem modelo (.glb) do levantamento, «inventamos» o interior a partir dos ativos: um piso por nível, as divisões (ativos «espaço»)
// numa grelha determinística pela área, os equipamentos e os postos dentro do seu espaço ou junto às paredes do piso.
//
// CONVENÇÃO DAS POSIÇÕES (colunas pos_x, pos_y, pos_z de bmg_beta_ativos), em metros:
//  - x e z no plano do piso, a contar do canto da laje (x = 0, z = 0): x para a direita, z para a frente (para quem entra);
//  - y = altura acima do chão desse piso (0 = pousado no chão);
//  - o piso é o da coluna `piso` do ativo (a posição não muda o piso);
//  - num espaço, a posição é o centro da divisão. Sem pos_x ou sem pos_z, a posição é a automática (esta planta).
import type { Ativo, EstadoAtivo, TipoAtivo } from "@/lib/bms/tipos";
import type { Levantamento, Tarefa, TipoLevantamento } from "@/lib/bms/tiposOperacao";
import { modeloPorId } from "./catalogo";
import { idModeloDoAtivo } from "./modeloDoAtivo";
import { limitesDaConstrucao, limitesDoPiso, nomeDoNivel, rotDoAtivo, temConteudo, type Construcao, type Limites, type PisoC, type Rot, type SalaC } from "./regrasConstrucao";

/** Altura de um piso (laje a laje) e o afastamento extra entre pisos na vista «Todos». */
export const ALTURA_PISO = 3.2;
export const AFASTAMENTO_TODOS = 1.6;
/** A área de um espaço sem área indicada, e os limites (para uma área absurda não estragar a planta). */
export const AREA_POR_OMISSAO = 16;
const AREA_MIN = 4;
const AREA_MAX = 400;
const MARGEM = 1;
const CORREDOR = 1.2;
/** A laje nunca passa disto, mesmo com uma posição gravada absurda (essa fica encostada à parede). */
const LADO_MAX = 200;
/** O que se construiu à mão pode ser um condomínio inteiro: a laje vai até onde vão as coordenadas de uma construção. */
const LADO_MAX_CONSTRUIDO = 620;
const entre = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/**
 * A distância a que a câmara tem de ficar para uma esfera de raio `raio` caber inteira no ecrã, no ângulo mais apertado dos dois
 * (num ecrã ao alto, o horizontal). `fovGraus` é o ângulo vertical da câmara; `aspeto` = largura / altura.
 */
export function distanciaParaCaber(raio: number, fovGraus: number, aspeto: number): number {
  const meioV = (Math.max(1, Math.min(170, fovGraus)) * Math.PI) / 360;
  const meioH = Math.atan(Math.tan(meioV) * Math.max(0.1, aspeto));
  return Math.max(0, raio) / Math.sin(Math.min(meioV, meioH));
}
/** O limite de tamanho do bucket bmg-beta (file_size_limit): acima disto o ficheiro não se carrega. */
export const LIMITE_AVISO_BYTES = 200 * 1024 * 1024;

export type AtivoPlanta = Pick<
  Ativo,
  "id" | "codigo" | "nome" | "tipo" | "categoria" | "subcategoria" | "piso" | "espaco_id" | "pos_x" | "pos_y" | "pos_z" | "area_m2" | "estado"
> & { tipo_posto?: Ativo["tipo_posto"]; incluido_contrato?: boolean };

export type Forma = "espaco" | "avac" | "elevador" | "quadro" | "extintor" | "ups" | "caixa" | "balcao";

// ---------------------------------------------------------------------------------------------------------------- pisos

const semAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const ORDINAIS: Record<string, number> = {
  primeiro: 1, segundo: 2, terceiro: 3, quarto: 4, quinto: 5, sexto: 6, setimo: 7, oitavo: 8, nono: 9, decimo: 10,
};

/**
 * O nível de um piso escrito à mão: «RC», «r/c», «Rés-do-chão», «0» → 0; «Cave» → -1; «Cave 2», «-2» → -2; «1.º andar», «Piso 1»,
 * «primeiro» → 1; «Sobreloja», «Mezanino» → 0,5; «Sótão» → 98; «Cobertura», «Terraço» → 99. Texto que não se percebe → null.
 */
export function nivelDoPiso(texto: string | null | undefined): number | null {
  if (texto == null) return null;
  const t = semAcentos(texto);
  if (t === "") return null;
  const cave = /\b(cave|subcave|garagem|parque|subsolo|sub-solo)\b/.test(t) || /^c\s*-?\d+$/.test(t);
  const num = t.match(/-?\d+(?:[.,]\d+)?/);
  if (num) {
    const n = Number(num[0].replace(",", "."));
    if (Number.isFinite(n)) return cave && n > 0 ? -n : n;
  }
  if (/\bsubcave\b/.test(t)) return -2;
  if (cave) return -1;
  if (/^r\s*[/.\-]?\s*c\b|^rc$|\bres[\s-]*do[\s-]*chao\b|\bterreo\b|\bentrada\b|\bpiso terreo\b/.test(t)) return 0;
  if (/\b(sobreloja|mezanino|mezzanine)\b/.test(t)) return 0.5;
  if (/\b(sotao|aguas furtadas)\b/.test(t)) return 98;
  if (/\b(cobertura|terraco|telhado|rooftop)\b/.test(t)) return 99;
  for (const [palavra, n] of Object.entries(ORDINAIS)) if (new RegExp(`\\b${palavra}\\b`).test(t)) return n;
  return null;
}

export const CHAVE_SEM_PISO = "sem-piso";

/** A chave do piso: o mesmo nível junta-se («RC» e «0»); texto desconhecido junta-se por texto normalizado; vazio → sem piso. */
export function chaveDoPiso(texto: string | null | undefined): string {
  const n = nivelDoPiso(texto);
  if (n != null) return `n:${n}`;
  const t = semAcentos(texto ?? "").replace(/\s+/g, " ");
  return t === "" ? CHAVE_SEM_PISO : `t:${t}`;
}

export interface PisoOrdenado {
  chave: string;
  nome: string;
  nivel: number | null;
}

/** Os pisos distintos, de baixo para cima: os de nível conhecido por nível, depois os de texto (por ordem alfabética), e «Sem piso» no fim. */
export function ordenarPisos(valores: readonly (string | null | undefined)[]): PisoOrdenado[] {
  const nomes = new Map<string, Map<string, number>>();
  for (const v of valores) {
    const chave = chaveDoPiso(v);
    const nome = (v ?? "").trim() || "Sem piso";
    const m = nomes.get(chave) ?? new Map<string, number>();
    m.set(nome, (m.get(nome) ?? 0) + 1);
    nomes.set(chave, m);
  }
  const pisos: PisoOrdenado[] = [...nomes.entries()].map(([chave, m]) => {
    // o nome mais usado, mas um nome escrito («RC», «Piso 1») ganha a um número solto («0», «1») do mesmo nível;
    // empate: o primeiro pela ordem dos caracteres («RC» antes de «rc»; determinístico)
    const porUso = [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const nome = (porUso.find(([n]) => !/^-?\d+(?:[.,]\d+)?$/.test(n)) ?? porUso[0]!)[0];
    return { chave, nome, nivel: chave.startsWith("n:") ? Number(chave.slice(2)) : null };
  });
  return pisos.sort(ordemDosPisos);
}

const pesoDoPiso = (p: PisoOrdenado) => (p.chave === CHAVE_SEM_PISO ? 2 : p.nivel == null ? 1 : 0);
/** De baixo para cima: por nível, depois os de texto (por ordem alfabética), e «Sem piso» no fim. */
export const ordemDosPisos = (a: PisoOrdenado, b: PisoOrdenado) =>
  pesoDoPiso(a) - pesoDoPiso(b) || (a.nivel ?? 0) - (b.nivel ?? 0) || a.nome.localeCompare(b.nome, "pt", { numeric: true });

// ---------------------------------------------------------------------------------------------------------------- formas

/** A forma de um equipamento pela categoria (e subcategoria e nome, se a categoria não disser). */
export function formaDoAtivo(a: Pick<AtivoPlanta, "tipo" | "categoria" | "subcategoria" | "nome">): Forma {
  if (a.tipo === "espaco") return "espaco";
  if (a.tipo === "posto") return "balcao";
  const t = semAcentos([a.categoria, a.subcategoria, a.nome].filter(Boolean).join(" "));
  if (/elevador|ascensor|monta[\s-]?cargas|escada rolante/.test(t)) return "elevador";
  if (/avac|ar condicionado|climatiz|chiller|\buta\b|\bvrv\b|\bvrf\b|bomba de calor|ventila|split|fan[\s-]?coil|caldeira/.test(t)) return "avac";
  if (/extint|incendio|carretel|\bria\b|boca de inc|sprinkler/.test(t)) return "extintor";
  if (/\bups\b|gerador|bateria|no[\s-]?break/.test(t)) return "ups";
  if (/quadro|eletric|\bqe\b|\bqgbt\b|disjunt|contador/.test(t)) return "quadro";
  return "caixa";
}

/** Largura (x), profundidade (z) e altura (y) de cada forma, em metros. */
export const MEDIDAS: Record<Exclude<Forma, "espaco">, { larg: number; prof: number; alt: number }> = {
  avac: { larg: 1.2, prof: 0.8, alt: 1.0 },
  elevador: { larg: 1.6, prof: 1.6, alt: 2.7 },
  quadro: { larg: 0.8, prof: 0.25, alt: 1.8 },
  extintor: { larg: 0.3, prof: 0.3, alt: 0.6 },
  ups: { larg: 0.6, prof: 0.8, alt: 1.2 },
  caixa: { larg: 0.6, prof: 0.6, alt: 0.9 },
  balcao: { larg: 1.8, prof: 0.6, alt: 1.05 },
};

// ---------------------------------------------------------------------------------------------------------------- semente

/** Hash FNV-1a de 32 bits: a mesma semente dá sempre o mesmo número (nada de Math.random). */
export function hashTexto(t: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Um número entre 0 e 1 fixo para a semente. */
const fracao = (semente: string) => hashTexto(semente) / 0xffffffff;

const ordemEstavel = (a: AtivoPlanta, b: AtivoPlanta) =>
  (a.codigo ?? "").localeCompare(b.codigo ?? "", "pt", { numeric: true }) || a.nome.localeCompare(b.nome, "pt", { numeric: true }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// ---------------------------------------------------------------------------------------------------------------- planta

export interface ColocacaoAtivo {
  id: string;
  piso: string; // chave do piso
  tipo: TipoAtivo;
  forma: Forma;
  /** Centro no plano do piso (convenção no topo do ficheiro). */
  x: number;
  z: number;
  /** Altura da base acima do chão do piso. */
  y: number;
  larg: number;
  prof: number;
  alt: number;
  /** true = posição calculada aqui; false = a gravada no ativo (pos_x, pos_z). */
  automatica: boolean;
  /** Estado que pede marcador de alerta (com texto). */
  alerta: boolean;
  /** Um espaço que é uma sala construída à mão: as paredes e o chão desenham-se pela construção, não por aqui. */
  construida?: boolean;
  /**
   * O modelo do catálogo que desenha este equipamento, quando a ficha diz o que ele é (um chiller, um gerador, uma câmara:
   * modeloDoAtivo.ts). Com ele, `larg`, `prof` e `alt` são as medidas desse modelo. Sem ele, desenha-se pela `forma`.
   */
  modelo?: string;
  /**
   * A rotação do ativo à volta do eixo vertical (Construcao.rotacoes; 0 por omissão). ATENÇÃO: com 90 ou 270, `larg` e `prof` NÃO
   * trocam: são sempre as medidas do ativo virado para a frente, e quem desenha (ou mede a pegada no chão) é que roda.
   */
  rot: Rot;
}

export interface PisoPlanta extends PisoOrdenado {
  indice: number;
  /** A entrada do piso (meio da parede da frente, um metro para dentro). */
  entrada: { x: number; z: number };
  ids: string[];
  /** O que foi construído à mão neste piso (modo «Construir»), em coordenadas absolutas. null = piso inventado pelos ativos. */
  construido: PisoC | null;
}

export interface Planta {
  /** De baixo para cima. */
  pisos: PisoPlanta[];
  /** A laje (igual em todos os pisos), em metros. */
  largura: number;
  profundidade: number;
  /** O piso térreo (nível 0; senão o mais baixo com nível ≥ 0; senão o primeiro). */
  terreo: string | null;
  /** As colocações, a contar do canto da laje (x e z entre 0 e a largura e a profundidade). */
  porAtivo: Record<string, ColocacaoAtivo>;
  /**
   * Onde fica o canto da laje nas coordenadas absolutas (as de pos_x e pos_z e as da construção): absoluta = da laje + origem.
   * Sem nada construído é 0 (as duas coincidem, como sempre foi).
   */
  origemX: number;
  origemZ: number;
}

export const ESTADOS_ALERTA: readonly EstadoAtivo[] = ["avaria", "reparacao", "fora_servico"];
export const temAlerta = (estado: EstadoAtivo | null | undefined) => !!estado && ESTADOS_ALERTA.includes(estado);

/** A posição gravada do ativo, se tiver x e z (y vazio = no chão). */
export function posicaoGravada(a: Pick<AtivoPlanta, "pos_x" | "pos_y" | "pos_z">): { x: number; y: number; z: number } | null {
  if (a.pos_x == null || a.pos_z == null || !Number.isFinite(Number(a.pos_x)) || !Number.isFinite(Number(a.pos_z))) return null;
  const y = a.pos_y == null || !Number.isFinite(Number(a.pos_y)) ? 0 : Number(a.pos_y);
  return { x: Number(a.pos_x), y, z: Number(a.pos_z) };
}

/** O piso efetivo: o do ativo; sem piso, o do espaço onde está. */
function pisoEfetivo(a: AtivoPlanta, porId: Map<string, AtivoPlanta>): string | null {
  if ((a.piso ?? "").trim() !== "") return a.piso;
  const e = a.espaco_id ? porId.get(a.espaco_id) : undefined;
  return e && (e.piso ?? "").trim() !== "" ? e.piso : a.piso;
}

interface Retangulo { id: string; x0: number; z0: number; larg: number; prof: number }

/** Arruma os espaços de um piso em prateleiras (linhas), da esquerda para a direita, com corredores entre eles. */
function arrumarEspacos(espacos: AtivoPlanta[], larguraAlvo: number): { rets: Retangulo[]; larg: number; prof: number } {
  const rets: Retangulo[] = [];
  let x = MARGEM, z = MARGEM, fundoLinha = 0, maxX = 0;
  for (const e of espacos) {
    const area = Math.min(AREA_MAX, Math.max(AREA_MIN, Number(e.area_m2) > 0 ? Number(e.area_m2) : AREA_POR_OMISSAO));
    const proporcao = 1 + fracao(`${e.codigo ?? ""}|${e.id}`) * 0.6; // 1 a 1,6: divisões um pouco diferentes, sempre as mesmas
    const larg = Math.round(Math.sqrt(area * proporcao) * 10) / 10;
    const prof = Math.round((area / larg) * 10) / 10;
    if (x > MARGEM && x + larg > larguraAlvo + MARGEM) { x = MARGEM; z += fundoLinha + CORREDOR; fundoLinha = 0; }
    rets.push({ id: e.id, x0: x, z0: z, larg, prof });
    x += larg + CORREDOR;
    maxX = Math.max(maxX, x - CORREDOR);
    fundoLinha = Math.max(fundoLinha, prof);
  }
  return { rets, larg: rets.length ? maxX + MARGEM : 0, prof: rets.length ? z + fundoLinha + MARGEM : 0 };
}

/** Lugares ao longo das paredes de um retângulo (por dentro), a partir da parede do fundo, no sentido dos ponteiros do relógio. */
function lugaresNoPerimetro(x0: number, z0: number, larg: number, prof: number, n: number, recuo: number, passo: number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  let r = recuo;
  while (out.length < n) {
    const a = x0 + r, b = z0 + r, c = x0 + larg - r, d = z0 + prof - r;
    if (c - a < 0.5 || d - b < 0.5) {
      // não cabe mais: empilha no centro, em espiral apertada (raro; só com muitos equipamentos num piso pequeno)
      const k = out.length;
      out.push({ x: x0 + larg / 2 + (k % 5) * 0.7 - 1.4, z: z0 + prof / 2 + Math.floor(k / 5) * 0.7 });
      continue;
    }
    const lados: [number, number, number, number][] = [[a, b, c, b], [c, b, c, d], [c, d, a, d], [a, d, a, b]];
    for (const [xa, za, xb, zb] of lados) {
      const comp = Math.hypot(xb - xa, zb - za);
      const quantos = Math.max(1, Math.floor(comp / passo));
      for (let i = 0; i < quantos && out.length < n; i++) {
        const t = (i + 0.5) / quantos;
        out.push({ x: xa + (xb - xa) * t, z: za + (zb - za) * t });
      }
      if (out.length >= n) break;
    }
    r += passo;
  }
  return out;
}

/** Lugares numa grelha dentro de um retângulo (para os equipamentos e postos de um espaço). */
function lugaresNaGrelha(r: Retangulo, n: number): { x: number; z: number }[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * (r.larg / Math.max(0.1, r.prof)))));
  const linhas = Math.max(1, Math.ceil(n / cols));
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, l = Math.floor(i / cols);
    out.push({ x: r.x0 + (r.larg * (c + 0.5)) / cols, z: r.z0 + (r.prof * (l + 0.5)) / linhas });
  }
  return out;
}

export interface OpcoesPlanta {
  /** Posições ainda não gravadas (modo «Mover ativos»): sobrepõem-se à gravada e à automática. */
  provisorias?: Readonly<Record<string, { x: number; z: number; y?: number } | null>>;
  /**
   * O que foi construído à mão (modo «Construir»). Num piso construído, as divisões são as salas da construção: um ativo «espaço»
   * só aparece se estiver ligado a uma sala; os equipamentos sem posição arrumam-se à volta do que está construído.
   */
  construcao?: Construcao | null;
}

/**
 * A planta determinística: o mesmo conjunto de ativos dá sempre a mesma planta (ordem pelo código, nome e id; proporções pela
 * semente do id). Posições gravadas ganham à automática; a provisória ganha a ambas (`null` provisório = repor a automática).
 */
export function gerarPlanta(ativos: readonly AtivoPlanta[], opcoes: OpcoesPlanta = {}): Planta {
  const provisorias = opcoes.provisorias ?? {};
  const porId = new Map(ativos.map((a) => [a.id, a]));
  const pisoDe = new Map(ativos.map((a) => [a.id, chaveDoPiso(pisoEfetivo(a, porId))]));
  const ordemTodos = [...ativos].sort(ordemEstavel);

  // 0. o que foi construído à mão: os pisos com alguma coisa, e a sala de cada espaço ligado (do mesmo piso)
  const construidos = new Map<string, PisoC>();
  for (const pc of opcoes.construcao?.pisos ?? []) if (temConteudo(pc)) construidos.set(`n:${pc.nivel}`, pc);
  const ordenados = ordenarPisos(ativos.map((a) => pisoEfetivo(a, porId)));
  for (const [chave, pc] of construidos) if (!ordenados.some((p) => p.chave === chave)) ordenados.push({ chave, nome: nomeDoNivel(pc.nivel), nivel: pc.nivel });
  ordenados.sort(ordemDosPisos);
  // um piso construído com nome dado pela equipa mostra-se com esse nome
  for (const [i, p] of ordenados.entries()) {
    const nome = opcoes.construcao?.pisos.find((pc) => `n:${pc.nivel}` === p.chave)?.nome?.trim();
    if (nome) ordenados[i] = { ...p, nome };
  }
  const salaDoEspaco = new Map<string, SalaC>();
  for (const [chave, pc] of construidos) for (const s of pc.salas) {
    const a = s.ativoId ? porId.get(s.ativoId) : undefined;
    if (a && a.tipo === "espaco" && pisoDe.get(a.id) === chave && !salaDoEspaco.has(a.id)) salaDoEspaco.set(a.id, s);
  }

  const posAbsoluta = (a: AtivoPlanta): { x: number; y: number; z: number } | null => {
    if (Object.prototype.hasOwnProperty.call(provisorias, a.id)) {
      const p = provisorias[a.id];
      return p ? { x: p.x, z: p.z, y: p.y ?? 0 } : null;
    }
    return posicaoGravada(a);
  };
  /** Num piso construído, um espaço não tem posição própria: ou é uma sala, ou não aparece. */
  const semPosicaoPropria = (a: AtivoPlanta) => a.tipo === "espaco" && construidos.has(pisoDe.get(a.id)!);

  // a origem: sem nada construído é 0 (como sempre); com construção, o canto do que está construído (e das posições gravadas)
  let limC: Limites | null = construidos.size ? limitesDaConstrucao({ v: 1, pisos: [...construidos.values()] }) : null;
  if (limC) for (const a of ordemTodos) {
    const p = semPosicaoPropria(a) ? null : posAbsoluta(a);
    if (p) limC = { minX: Math.min(limC.minX, p.x - 0.5), minZ: Math.min(limC.minZ, p.z - 0.5), maxX: Math.max(limC.maxX, p.x + 0.5), maxZ: Math.max(limC.maxZ, p.z + 0.5) };
  }
  const LADO_MIN_CONSTRUIDO = 8;
  const folgaX = limC ? Math.max(0, LADO_MIN_CONSTRUIDO - (limC.maxX - limC.minX) - 2 * MARGEM) / 2 : 0;
  const folgaZ = limC ? Math.max(0, LADO_MIN_CONSTRUIDO - (limC.maxZ - limC.minZ) - 2 * MARGEM) / 2 : 0;
  const origemX = limC ? Math.round((limC.minX - MARGEM - folgaX) * 100) / 100 : 0;
  const origemZ = limC ? Math.round((limC.minZ - MARGEM - folgaZ) * 100) / 100 : 0;
  /** A posição final do ativo a contar do canto da laje (a provisória ganha à gravada). */
  const posFinal = (a: AtivoPlanta): { x: number; y: number; z: number } | null => {
    const p = semPosicaoPropria(a) ? null : posAbsoluta(a);
    return p ? { x: p.x - origemX, y: p.y, z: p.z - origemZ } : null;
  };

  // 1. os espaços de cada piso inventado, arrumados; a laje é a maior de todas (o edifício tem a mesma planta em todos os pisos)
  const espacosPorPiso = new Map<string, AtivoPlanta[]>();
  for (const a of ordemTodos) if (a.tipo === "espaco") {
    const k = pisoDe.get(a.id)!;
    if (construidos.has(k)) continue;
    espacosPorPiso.set(k, [...(espacosPorPiso.get(k) ?? []), a]);
  }
  const areaMax = Math.max(0, ...[...espacosPorPiso.values()].map((l) => l.reduce((s, e) => s + Math.min(AREA_MAX, Math.max(AREA_MIN, Number(e.area_m2) > 0 ? Number(e.area_m2) : AREA_POR_OMISSAO)), 0)));
  const larguraAlvo = Math.max(12, Math.sqrt(areaMax) * 1.35);
  const arrumados = new Map<string, Retangulo[]>();
  let largura = limC ? limC.maxX - origemX + MARGEM + folgaX : 14, profundidade = limC ? limC.maxZ - origemZ + MARGEM + folgaZ : 10;
  for (const [k, lista] of espacosPorPiso) {
    const r = arrumarEspacos(lista, larguraAlvo);
    arrumados.set(k, r.rets);
    largura = Math.max(largura, r.larg);
    profundidade = Math.max(profundidade, r.prof);
  }
  // pisos só com equipamentos: a laje cresce para caberem junto às paredes (um lugar a cada 1,4 m)
  for (const p of ordenados) {
    if (construidos.has(p.chave)) continue;
    const n = ordemTodos.filter((a) => a.tipo !== "espaco" && pisoDe.get(a.id) === p.chave).length;
    const perimetro = 2 * (largura + profundidade - 2.4);
    if (n * 1.4 > perimetro * 1.5) {
      const lado = Math.sqrt(n) * 1.6 + 4;
      largura = Math.max(largura, lado);
      profundidade = Math.max(profundidade, lado * 0.7);
    }
  }
  // posições gravadas fora da laje (dados antigos, ou escritas à mão na ficha): a laje cresce para as apanhar, até um limite
  const dimDoEspaco = new Map<string, Retangulo>();
  for (const rets of arrumados.values()) for (const r of rets) dimDoEspaco.set(r.id, r);
  for (const a of ordemTodos) {
    const p = posFinal(a);
    if (!p) continue;
    const r = a.tipo === "espaco" ? dimDoEspaco.get(a.id) : undefined;
    largura = Math.max(largura, p.x + (r ? r.larg / 2 : 0.5) + MARGEM);
    profundidade = Math.max(profundidade, p.z + (r ? r.prof / 2 : 0.5) + MARGEM);
  }
  const ladoMax = limC ? LADO_MAX_CONSTRUIDO : LADO_MAX;
  largura = Math.min(ladoMax, Math.round(largura * 10) / 10);
  profundidade = Math.min(ladoMax, Math.round(profundidade * 10) / 10);
  // centra a arrumação de cada piso na laje comum
  for (const rets of arrumados.values()) {
    const mx = Math.max(...rets.map((r) => r.x0 + r.larg)) + MARGEM, mz = Math.max(...rets.map((r) => r.z0 + r.prof)) + MARGEM;
    const dx = Math.max(0, (largura - mx) / 2), dz = Math.max(0, (profundidade - mz) / 2);
    for (const r of rets) { r.x0 += dx; r.z0 += dz; }
  }

  const porAtivo: Record<string, ColocacaoAtivo> = {};
  const retPorEspaco = new Map<string, Retangulo>();
  for (const rets of arrumados.values()) for (const r of rets) {
    const a = porId.get(r.id)!;
    const p = posFinal(a);
    const ret = p ? { ...r, x0: entre(p.x - r.larg / 2, 0, largura - r.larg), z0: entre(p.z - r.prof / 2, 0, profundidade - r.prof) } : r;
    retPorEspaco.set(r.id, ret);
    porAtivo[r.id] = {
      id: r.id, piso: pisoDe.get(r.id)!, tipo: "espaco", forma: "espaco",
      x: ret.x0 + ret.larg / 2, z: ret.z0 + ret.prof / 2, y: 0, larg: ret.larg, prof: ret.prof, alt: 0,
      automatica: !p, alerta: temAlerta(a.estado), rot: rotDoAtivo(opcoes.construcao, r.id),
    };
  }

  // as salas construídas que são um espaço: o ativo fica com o retângulo da sala (paredes e chão desenham-se pela construção)
  for (const [id, s] of salaDoEspaco) {
    const a = porId.get(id)!;
    const ret: Retangulo = { id, x0: s.x - origemX, z0: s.z - origemZ, larg: s.larg, prof: s.prof };
    retPorEspaco.set(id, ret);
    porAtivo[id] = {
      id, piso: pisoDe.get(id)!, tipo: "espaco", forma: "espaco", x: ret.x0 + ret.larg / 2, z: ret.z0 + ret.prof / 2, y: 0, larg: ret.larg, prof: ret.prof, alt: 0,
      automatica: false, alerta: temAlerta(a.estado), construida: true, rot: rotDoAtivo(opcoes.construcao, id),
    };
  }
  /** O retângulo (a contar do canto da laje) do que está construído num piso; num piso inventado, a laje toda. */
  const zonaDoPiso = (chave: string): { x0: number; z0: number; larg: number; prof: number } => {
    const l = construidos.has(chave) ? limitesDoPiso(construidos.get(chave)!) : null;
    return l ? { x0: l.minX - origemX, z0: l.minZ - origemZ, larg: l.maxX - l.minX, prof: l.maxZ - l.minZ } : { x0: 0, z0: 0, larg: largura, prof: profundidade };
  };

  // 2. equipamentos e postos: no seu espaço (se for do mesmo piso), senão junto às paredes (postos: perto da entrada)
  const dentro = new Map<string, AtivoPlanta[]>();
  const naParede = new Map<string, AtivoPlanta[]>();
  const naEntrada = new Map<string, AtivoPlanta[]>();
  for (const a of ordemTodos) {
    if (a.tipo === "espaco") continue;
    const k = pisoDe.get(a.id)!;
    const e = a.espaco_id ? porId.get(a.espaco_id) : undefined;
    if (e && e.tipo === "espaco" && pisoDe.get(e.id) === k && retPorEspaco.has(e.id)) dentro.set(e.id, [...(dentro.get(e.id) ?? []), a]);
    else if (a.tipo === "posto") naEntrada.set(k, [...(naEntrada.get(k) ?? []), a]);
    else naParede.set(k, [...(naParede.get(k) ?? []), a]);
  }
  const colocar = (a: AtivoPlanta, auto: { x: number; z: number }) => {
    const forma = formaDoAtivo(a);
    const idFino = opcoes.construcao?.vistas?.[a.id] ?? idModeloDoAtivo(a);
    const fino = idFino ? modeloPorId(idFino) : undefined;
    const m = fino ?? MEDIDAS[forma as Exclude<Forma, "espaco">];
    const p = posFinal(a);
    // um monitor encostado à parede fica encostado: só os que não têm desenho próprio guardam 30 cm
    const borda = fino ? Math.min(0.3, Math.min(m.larg, m.prof) / 2) : 0.3;
    // o lugar calculado fica com o equipamento todo dentro da laje, mesmo os grandes (um chiller junto à parede não a atravessa)
    const meio = Math.max(m.larg, m.prof) / 2 + 0.15;
    const dentroDe = (v: number, total: number) => (total > 2 * meio ? entre(v, meio, total - meio) : total / 2);
    porAtivo[a.id] = {
      id: a.id, piso: pisoDe.get(a.id)!, tipo: a.tipo, forma,
      // a posição gravada fica sempre dentro do piso: na laje, e entre o chão e o teto desse piso
      x: p ? entre(p.x, borda, largura - borda) : dentroDe(auto.x, largura), z: p ? entre(p.z, borda, profundidade - borda) : dentroDe(auto.z, profundidade),
      y: p ? entre(p.y, 0, Math.max(0, ALTURA_PISO - m.alt)) : 0, larg: m.larg, prof: m.prof, alt: m.alt,
      automatica: !p, alerta: temAlerta(a.estado), rot: rotDoAtivo(opcoes.construcao, a.id),
      ...(fino ? { modelo: fino.id } : {}),
    };
  };
  for (const [espacoId, lista] of dentro) {
    const r = retPorEspaco.get(espacoId)!;
    const inner: Retangulo = { id: espacoId, x0: r.x0 + 0.5, z0: r.z0 + 0.5, larg: Math.max(0.4, r.larg - 1), prof: Math.max(0.4, r.prof - 1) };
    lugaresNaGrelha(inner, lista.length).forEach((l, i) => colocar(lista[i]!, l));
  }
  for (const [k, lista] of naParede) {
    const zn = zonaDoPiso(k);
    lugaresNoPerimetro(zn.x0, zn.z0, zn.larg, zn.prof, lista.length, 0.6, 1.4).forEach((l, i) => colocar(lista[i]!, l));
  }
  for (const [k, lista] of naEntrada) {
    // à frente, ao meio, dois metros para dentro; vários lado a lado
    const zn = zonaDoPiso(k);
    lista.forEach((a, i) => colocar(a, { x: zn.x0 + zn.larg / 2 + (i - (lista.length - 1) / 2) * 2.4, z: zn.z0 + zn.prof - Math.min(2, zn.prof / 2) }));
  }

  const pisos: PisoPlanta[] = ordenados.map((p, indice) => {
    const zn = zonaDoPiso(p.chave);
    return {
      ...p, indice,
      entrada: { x: zn.x0 + zn.larg / 2, z: zn.z0 + zn.prof - Math.min(1, zn.prof / 2) },
      ids: ordemTodos.filter((a) => pisoDe.get(a.id) === p.chave).map((a) => a.id),
      construido: construidos.get(p.chave) ?? null,
    };
  });
  const terreo = pisos.find((p) => p.nivel === 0) ?? pisos.find((p) => p.nivel != null && p.nivel >= 0) ?? pisos[0] ?? null;
  return { pisos, largura, profundidade, terreo: terreo?.chave ?? null, porAtivo, origemX, origemZ };
}

/** A direção de onde se olha para um piso sozinho: de cima e um pouco de frente (cerca de 56 graus acima do chão). */
export const OLHAR_PISO = { cima: 1.05, frente: 0.72 } as const;

/**
 * A distância a que um piso sozinho (laje `larg` por `prof`, com paredes) cabe inteiro, visto da direção OLHAR_PISO. Mais justa
 * do que a da esfera: a laje vista de cima é mais larga do que alta, e num ecrã ao baixo sobrava metade do quadro.
 */
export function distanciaParaPiso(larg: number, prof: number, fovGraus: number, aspeto: number): number {
  const meioV = (Math.max(1, Math.min(170, fovGraus)) * Math.PI) / 360;
  const meioH = Math.atan(Math.tan(meioV) * Math.max(0.1, aspeto));
  const n = Math.hypot(OLHAR_PISO.cima, OLHAR_PISO.frente);
  const sen = OLHAR_PISO.cima / n, cos = OLHAR_PISO.frente / n;
  const alto = (prof * sen + ALTURA_PISO * cos) / 2; // meia altura do que se vê: a laje inclinada mais as paredes do fundo
  // a aresta da frente fica mais perto da câmara (prof/2 · cos): é ela que tem de caber
  return Math.max(alto / Math.tan(meioV), larg / 2 / Math.tan(meioH)) + (prof / 2) * cos;
}

/** A altura (y do mundo) do chão de um piso: na vista «Todos» os pisos afastam-se um pouco. */
export const alturaDoPiso = (indice: number, todos: boolean) => indice * (ALTURA_PISO + (todos ? AFASTAMENTO_TODOS : 0));

// ---------------------------------------------------------------------------------------------------------------- vista «Todos»

/** A opacidade das superfícies de um piso translúcido (a laje, o chão das divisões e as paredes). 1 = opaco. */
export const VIDRO = { laje: 0.16, chao: 0.24, paredes: 0.4 } as const;
const OPACO = { laje: 1, chao: 1, paredes: 1 } as const;

/**
 * A opacidade das superfícies de um piso. Na vista «Todos» do interior inventado, a laje de cada piso fica por cima do piso de
 * baixo e escondia-o (o técnico na caldeira da cave ficava debaixo da laje do RC). Por isso todos os pisos que têm outro por baixo
 * (índice > 0) ficam de vidro: laje, chão das divisões e paredes translúcidos, sem escrever profundidade; os equipamentos, os
 * bonecos e as linhas de 1 px ficam opacos. O piso de baixo fica opaco (não tapa nada). Um piso sozinho fica sempre opaco; com o
 * modelo do levantamento as lajes já são invisíveis.
 */
export function opacidadesDoPiso(indice: number, todos: boolean, comModelo: boolean): { laje: number; chao: number; paredes: number } {
  return todos && !comModelo && indice > 0 ? VIDRO : OPACO;
}

/**
 * O piso em que o 3D abre quando ninguém escolheu ainda piso nem ativo: o dos técnicos em serviço, se estiverem todos no mesmo
 * piso. Técnicos em mais do que um piso, nenhum técnico ou um edifício só com um piso: null (fica «Todos»).
 */
export function pisoInicialComTecnicos(bonecos: readonly Pick<BonecoPlanta, "piso">[], pisos: readonly Pick<PisoPlanta, "chave">[]): string | null {
  if (pisos.length < 2) return null;
  const onde = new Set(bonecos.map((b) => b.piso).filter((k) => pisos.some((p) => p.chave === k)));
  return onde.size === 1 ? [...onde][0]! : null;
}

/** A direção de onde se olha para o edifício todo (de cima, de lado e de frente; cerca de 32 graus acima do chão). */
export const OLHAR_TODOS = { x: 0.62, y: 0.62, z: 0.78 } as const;

/**
 * A distância a que uma caixa (meias medidas `meia`, centrada no alvo) cabe inteira no ecrã, olhada da direção `dir` (do alvo
 * para a câmara), com a câmara direita (o «cima» é o y do mundo). Exata: projeta os 8 cantos e garante que cada um fica dentro
 * do ângulo vertical e do horizontal; como a caixa é convexa, se os cantos cabem cabe tudo. Muito mais justa do que a esfera
 * envolvente (que num edifício baixo e largo deixava metade do quadro vazio) e nunca corta a laje, nem num ecrã ao alto.
 */
/**
 * Mantém uma etiqueta inteira dentro da moldura do 3D quando o ponto dela está à vista (um técnico junto a uma parede ficava com o
 * nome cortado). Com o ponto fora da moldura não se mexe: sai com o resto da cena, em vez de ficar colada à borda.
 */
export function encostarEtiqueta(x: number, y: number, largura: number, altura: number, meiaLargura: number, meiaAltura = 12): [number, number] {
  if (!(x >= 0 && x <= largura && y >= 0 && y <= altura)) return [x, y];
  const mx = Math.min(meiaLargura, largura / 2);
  const my = Math.min(meiaAltura, altura / 2);
  return [Math.min(Math.max(x, mx), largura - mx), Math.min(Math.max(y, my), altura - my)];
}

/** Meia largura (px) de uma etiqueta de uma linha, pelo texto (letra de 11 px; até à largura máxima da etiqueta). */
export function meiaLarguraEtiqueta(texto: string, maxLargura = 200): number {
  return Math.min(maxLargura, Math.ceil(texto.length * 6.2) + 16) / 2;
}

export function distanciaParaCaixa(
  meia: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  fovGraus: number,
  aspeto: number,
): number {
  const tanV = Math.tan((Math.max(1, Math.min(170, fovGraus)) * Math.PI) / 360);
  const tanH = tanV * Math.max(0.1, aspeto);
  const nd = Math.hypot(dir.x, dir.y, dir.z) || 1;
  const d = { x: dir.x / nd, y: dir.y / nd, z: dir.z / nd };
  // eixos da câmara: f = −d (para onde olha); direita = f × cima(0,1,0); cima da câmara = direita × f
  const nr = Math.hypot(d.z, d.x) || 1;
  const dirt = { x: d.z / nr, y: 0, z: -d.x / nr };
  const cima = { x: -d.x * d.y / nr, y: (d.x * d.x + d.z * d.z) / nr, z: -d.z * d.y / nr };
  let dist = 0;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const c = { x: sx * meia.x, y: sy * meia.y, z: sz * meia.z };
    const frente = c.x * d.x + c.y * d.y + c.z * d.z; // quanto o canto está mais perto da câmara do que o alvo
    const h = Math.abs(c.x * dirt.x + c.z * dirt.z);
    const v = Math.abs(c.x * cima.x + c.y * cima.y + c.z * cima.z);
    dist = Math.max(dist, frente + h / tanH, frente + v / tanV);
  }
  return dist;
}

/**
 * O enquadramento da vista «Todos»: a câmara (direção OLHAR_TODOS) e o alvo (centro da caixa). A caixa vai da laje de baixo
 * (y = −0,2) ao teto do piso de cima, com folga para as etiquetas (nomes dos pisos à esquerda da laje, avisos por cima de um
 * elevador). A distância é a menor de duas que garantem que tudo cabe: a da caixa exata e a da esfera envolvente de antes (com
 * 6% de folga). Num ecrã ao alto (341 por 486) o limite é a largura e as duas dão quase o mesmo: o edifício largo e baixo deixa
 * espaço por cima e por baixo, e aproximar mais cortava a laje dos lados. Ganha-se com muitos pisos e em ecrãs ao baixo.
 */
export function enquadrarTodos(larg: number, prof: number, nPisos: number, separar: boolean, fovGraus: number, aspeto: number): { alvoY: number; distancia: number } {
  const base = -0.2;
  const tetoSemFolga = alturaDoPiso(Math.max(1, nPisos) - 1, separar) + ALTURA_PISO;
  const topo = tetoSemFolga + 0.8;
  const meia = { x: larg / 2 + 0.8, y: (topo - base) / 2, z: prof / 2 + 0.3 };
  const caixa = distanciaParaCaixa(meia, OLHAR_TODOS, fovGraus, aspeto) * 1.06;
  // a esfera de antes, à volta do edifício (centrada no mesmo alvo para continuar a caber)
  const esfera = distanciaParaCaber(Math.hypot(meia.x * 2, meia.y * 2, meia.z * 2) / 2, fovGraus, aspeto) * 1.06;
  return { alvoY: (base + topo) / 2, distancia: Math.min(caixa, esfera) };
}

/** Um objeto do 3D que se pode tocar: o ativo (ou nenhum, na laje), o que é, e se tapa o que está atrás. */
export interface AlvoToque {
  ativoId: string | null;
  tipo: "equipamento" | "espaco" | "laje";
  opaco: boolean;
}

/**
 * O que um toque escolhe, dados os objetos atravessados pelo raio, do mais perto para o mais longe. Uma superfície opaca tapa o
 * que está atrás; uma de vidro (pisos de cima na vista «Todos») não: o equipamento que se vê através da laje do RC é o que se
 * toca. Ganha o primeiro equipamento ou posto; se não houver, a primeira divisão; senão nada (toque no vazio).
 */
export function escolherToque(alvos: readonly (AlvoToque | null | undefined)[]): string | null {
  let espaco: string | null = null;
  for (const a of alvos) {
    if (!a) continue;
    if (a.tipo === "equipamento" && a.ativoId) return a.ativoId;
    if (a.tipo === "espaco" && a.ativoId && espaco == null) espaco = a.ativoId;
    if (a.opaco) break;
  }
  return espaco;
}

// ---------------------------------------------------------------------------------------------------------------- boneco do técnico

export interface BonecoPlanta {
  tarefaId: string;
  piso: string;
  x: number;
  z: number;
  etiqueta: string;
}

/** «10:12» na hora de Lisboa. */
export function horaLisboa(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Lisbon" }).format(d);
}

/**
 * Onde fica o boneco de cada tarefa em curso (secção 11.2, ponto 5; não se segue a posição real): junto ao ativo da tarefa
 * (num espaço, dentro dele; num equipamento ou posto, à frente dele); sem ativo (ou ativo que não está na planta), à entrada do
 * piso térreo. Vários no mesmo sítio ficam lado a lado.
 */
export function bonecosDasTarefas(tarefas: readonly Pick<Tarefa, "id" | "ativo_id" | "estado" | "tecnico_nome" | "checkin_em" | "inicio_previsto">[], planta: Planta): BonecoPlanta[] {
  const out: BonecoPlanta[] = [];
  const ocupados = new Map<string, number>();
  const ordem = [...tarefas].filter((t) => t.estado === "em_curso").sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const t of ordem) {
    const c = t.ativo_id ? planta.porAtivo[t.ativo_id] : undefined;
    let piso: string, x: number, z: number;
    if (c) {
      piso = c.piso;
      if (c.tipo === "espaco") { x = c.x - c.larg / 4; z = c.z + c.prof / 4; }
      else { x = c.x; z = Math.min(planta.profundidade - 0.3, c.z + c.prof / 2 + 0.5); }
    } else {
      const p = planta.pisos.find((q) => q.chave === planta.terreo);
      if (!p) continue;
      piso = p.chave; x = p.entrada.x; z = p.entrada.z;
    }
    const sitio = `${piso}|${x.toFixed(1)}|${z.toFixed(1)}`;
    const k = ocupados.get(sitio) ?? 0;
    ocupados.set(sitio, k + 1);
    const desde = horaLisboa(t.checkin_em ?? t.inicio_previsto);
    out.push({
      tarefaId: t.id, piso, x: x + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * 0.7, z,
      etiqueta: `${(t.tecnico_nome ?? "").trim() || "Técnico"}${desde ? ` · desde as ${desde}` : ""}`,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- levantamento

/** O que o bucket bmg-beta aceita (migração 20270168000000: allowed_mime_types), pela extensão. */
const MIME_POR_EXTENSAO: Record<string, string> = {
  glb: "model/gltf-binary",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", qt: "video/quicktime", webm: "video/webm",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif",
};
const MIMES_ACEITES = new Set(Object.values(MIME_POR_EXTENSAO));
/** Para dizer à pessoa o que se aceita. */
export const FORMATOS_ACEITES = "vídeo MP4, MOV ou WebM; fotos JPG, PNG, WebP ou HEIC; modelo 3D .glb";
/** O atributo `accept` do campo de ficheiro. */
export const ACCEPT_LEVANTAMENTO = [...Object.keys(MIME_POR_EXTENSAO).map((e) => `.${e}`), ...MIMES_ACEITES].join(",");

/**
 * O tipo de conteúdo a mandar ao bucket, ou null se o bucket o recusa. O .glb vai sempre como model/gltf-binary (o browser dá-lhe
 * tipo vazio); sem tipo do browser, vale a extensão.
 */
export function mimeDoFicheiro(nome: string, mime: string | null | undefined): string | null {
  const ext = (nome.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
  if (ext === "glb") return "model/gltf-binary";
  const m = (mime ?? "").toLowerCase();
  if (MIMES_ACEITES.has(m)) return m;
  if (m === "" || m === "application/octet-stream") return MIME_POR_EXTENSAO[ext] ?? null;
  return null;
}

/** O tipo do levantamento pelo ficheiro: .glb → modelo; vídeo → video; imagem → foto; o que o bucket não aceita → null. */
export function tipoLevantamentoDoFicheiro(nome: string, mime: string | null | undefined): TipoLevantamento | null {
  const m = mimeDoFicheiro(nome, mime);
  if (!m) return null;
  if (m === "model/gltf-binary") return "modelo";
  return m.startsWith("video/") ? "video" : "foto";
}

/** O modelo 3D em uso: o levantamento «modelo» mais recente. */
export function modeloMaisRecente<T extends Pick<Levantamento, "tipo" | "created_at">>(lista: readonly T[] | null | undefined): T | null {
  let melhor: T | null = null;
  for (const l of lista ?? []) if (l.tipo === "modelo" && (!melhor || l.created_at > melhor.created_at)) melhor = l;
  return melhor;
}

/** «350 MB», «1,2 GB», «830 kB». */
export function tamanhoLegivel(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "";
  const f = (n: number, casas: number) => n.toLocaleString("pt-PT", { maximumFractionDigits: casas });
  if (bytes >= 1024 ** 3) return `${f(bytes / 1024 ** 3, 1)} GB`;
  if (bytes >= 1024 ** 2) return `${f(bytes / 1024 ** 2, bytes >= 100 * 1024 ** 2 ? 0 : 1)} MB`;
  if (bytes >= 1024) return `${f(bytes / 1024, 0)} kB`;
  return `${bytes} B`;
}

/** «18 de dezembro de 2026, 10:12» (hora de Lisboa). */
export function dataPorExtenso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dia = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Lisbon" }).format(d);
  return `${dia}, ${horaLisboa(iso)}`;
}

/** O caminho no bucket de um ficheiro do levantamento (contrato: `{org}/edificios/{edificio}/levantamento/{uuid}-{nome}`). */
export const caminhoLevantamento = (org: string, edificioId: string, uuid: string, nomeSeguroFicheiro: string) =>
  `${org}/edificios/${edificioId}/levantamento/${uuid}-${nomeSeguroFicheiro}`;

/** A leitura falhou porque a tabela ainda não existe na base (migração por aplicar): 42P01 (Postgres) ou PGRST205 (PostgREST). */
export function tabelaEmFalta(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return code === "42P01" || code === "PGRST205";
}
