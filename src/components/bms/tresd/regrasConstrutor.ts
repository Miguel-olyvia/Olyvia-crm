// BMLar Beta (18/12/2026): as regras do ECRÃ do modo «Construir» (a «mão de jogo»). Puras e testadas; não importam React nem three.
// O contrato das peças (salas, paredes, objetos, ligações, colisões) está em regrasConstrucao.ts e não se mexe; aqui fica o que o
// ecrã precisa por cima dele: quem pode mexer em quê (equipa ou cliente), onde pousa o que está na mão, se o que se arrastou cabe
// onde ficou, o que o cliente pode gravar, as dicas e os contadores.
import { FORMAS_PEDIVEIS } from "../jogo/regrasAlteracoes";
import type { IdCorObjeto } from "./regrasVariantes";
import {
  LIMITES, MAX_LIGACOES, MODELOS, TINTA_POR_OMISSAO, cabeLigacao, oQueBloqueia, cabeNoPiso, cabeOcupante, encaixar, encostarObjeto, modeloDoAtivo, sentarJunto, modeloPorId, nomeDoNivel, novoId,
  pegadaDaLigacao, pisosSemLigacao, temConteudo,
  type Bloqueio, type Construcao, type IdTinta, type ItemRef, type ModeloC, type ModoParedes, type ObjetoC, type Ocupante, type PisoC, type Ret, type Rot, type TipoItem,
  type TipoLigacao,
} from "./regrasConstrucao";

// ---------------------------------------------------------------------------------------------------------------- papéis

/** Quem está a usar o editor: a equipa da BMG (constrói tudo) ou o cliente (decora e arruma; especificação 20.2). */
export type Papel = "equipa" | "cliente";
export type Ferramenta = "mao" | "sala" | "parede" | "porta" | "janela" | "objeto" | "escadas" | "pintar" | "apagar";
/**
 * As ferramentas de cada papel, pela ordem da barra (e das teclas 1 a 8). A porta e a janela partilham um botão («Portas e
 * janelas»: escolhe-se uma ou outra na barra que abre), para caberem oito botões de 44 px num telemóvel.
 */
export const FERRAMENTAS_DO_PAPEL: Record<Papel, readonly Ferramenta[]> = {
  equipa: ["mao", "sala", "parede", "porta", "objeto", "escadas", "pintar", "apagar"],
  cliente: ["mao", "objeto", "apagar"],
};
/** O botão da barra de uma ferramenta (a janela usa o da porta). */
export const botaoDaFerramenta = (f: Ferramenta): Ferramenta => (f === "janela" ? "porta" : f);
/** Se o papel pode usar a ferramenta (a janela vem com a porta). */
export const temFerramenta = (papel: Papel, f: Ferramenta): boolean => FERRAMENTAS_DO_PAPEL[papel].includes(botaoDaFerramenta(f));
export type AcaoItem = "escolher" | "criar" | "mover" | "rodar" | "duplicar" | "apagar" | "mudar";
/** O que se pode querer mexer: um item do piso ou o próprio piso (juntar, copiar, tirar). */
export type AlvoItem = TipoItem | "piso";

const ESTRUTURA: readonly AlvoItem[] = ["sala", "parede", "abertura", "ligacao", "piso"];
/** A infraestrutura do edifício: salas, paredes, portas, janelas, escadas, elevadores e pisos. */
export const eEstrutura = (tipo: AlvoItem): boolean => ESTRUTURA.includes(tipo);
export const SO_A_EQUIPA = "Só a equipa da BMG muda a estrutura.";

/**
 * Se este papel pode fazer esta ação a este tipo de item.
 *  - objetos de decoração: os dois fazem tudo;
 *  - equipamentos e postos (ativos): os dois escolhem, mudam de sítio e rodam; só a equipa junta um novo aqui (o cliente pede);
 *    ninguém os apaga nem duplica no editor (a equipa tira na ficha; o cliente pede para tirar);
 *  - estrutura (salas, paredes, portas, janelas, escadas, elevadores, pisos): só a equipa.
 */
export function podeMexer(papel: Papel, item: AlvoItem | Pick<ItemRef, "tipo"> | null | undefined, acao: AcaoItem): boolean {
  if (!item) return false;
  const tipo = typeof item === "string" ? item : item.tipo;
  if (tipo === "objeto") return true;
  if (tipo === "ativo") {
    // a equipa junta e tira equipamentos (tirar é retirar o ativo da lista, na base); o cliente pede as duas coisas à BMG
    if (acao === "criar" || acao === "apagar") return papel === "equipa";
    return acao === "escolher" || acao === "mover" || acao === "rodar";
  }
  return papel === "equipa" && eEstrutura(tipo);
}

const mesmoRegisto = (a: object, b: object): boolean => {
  const ra = a as Record<string, unknown>, rb = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) if (ra[k] !== rb[k]) return false;
  return true;
};
/** As mesmas peças (pelo id, com os mesmos valores), em qualquer ordem. */
function mesmasPecas(a: readonly { id: string }[] | undefined, b: readonly { id: string }[] | undefined): boolean {
  const la = a ?? [], lb = b ?? [];
  if (la.length !== lb.length) return false;
  const porId = new Map(lb.map((x) => [x.id, x]));
  if (porId.size !== lb.length) return false;
  return la.every((x) => { const y = porId.get(x.id); return !!y && mesmoRegisto(x, y); });
}

/**
 * O que o cliente pode gravar: a estrutura fica IGUAL à inicial (os mesmos pisos, e em cada um as mesmas salas com o nome, o
 * chão, a tinta e o espaço, as mesmas paredes, portas, janelas, escadas e elevadores). Só mudam os objetos de decoração e a
 * rotação dos equipamentos.
 */
export function soMudouOPermitido(inicial: Construcao, nova: Construcao): boolean {
  if (inicial.pisos.length !== nova.pisos.length) return false;
  const porNivel = new Map(nova.pisos.map((p) => [p.nivel, p]));
  if (porNivel.size !== nova.pisos.length) return false;
  // o telhado e a fachada são da equipa
  if (JSON.stringify(inicial.telhado ?? null) !== JSON.stringify(nova.telhado ?? null) || (inicial.fachada ?? null) !== (nova.fachada ?? null)) return false;
  if ((inicial.tema ?? null) !== (nova.tema ?? null)) return false;
  return inicial.pisos.every((a) => {
    const b = porNivel.get(a.nivel);
    return !!b && mesmasPecas(a.salas, b.salas) && mesmasPecas(a.paredes, b.paredes) && mesmasPecas(a.aberturas, b.aberturas) && mesmasPecas(a.ligacoes, b.ligacoes);
  });
}

// ---------------------------------------------------------------------------------------------------------------- salas

/** Pinta as paredes de uma sala por dentro, todas (as faces pintadas à parte voltam à tinta). Devolve o mesmo piso se nada muda. */
export function pintarSala(p: PisoC, id: string, tinta: IdTinta): PisoC {
  const s = p.salas.find((i) => i.id === id);
  if (!s || ((s.tinta ?? TINTA_POR_OMISSAO) === tinta && !s.dentro)) return p;
  return { ...p, salas: p.salas.map((i) => { if (i.id !== id) return i; const { dentro: _d, ...resto } = i; return { ...resto, tinta }; }) };
}

// ---------------------------------------------------------------------------------------------------------------- ocupantes

/** Um buraco no chão (a pegada de uma escada ou de um elevador do piso de baixo) conta como ocupante com este prefixo no id. */
export const PREFIXO_BURACO = "buraco:";
/** O mínimo que o ecrã sabe de um ativo para lhe medir a pegada. */
export interface AtivoComPegada { id: string; x: number; z: number; forma: string; larg: number; prof: number; rot?: Rot; modelo?: string }

/** A pegada de um ativo no chão, já rodada. Se o catálogo tem um modelo para a forma, as medidas são as do modelo (é ele que se desenha). */
export function pegadaDoAtivo(forma: string, larg: number, prof: number, rot: Rot = 0, modelo?: string): { larg: number; prof: number } {
  // o modelo que a ficha pede (ColocacaoAtivo.modelo: um chiller, um gerador) ou, sem ele, o da forma: o mesmo que se desenha
  const m = (modelo ? modeloPorId(modelo) : undefined) ?? modeloDoAtivo(forma);
  const l = m?.larg ?? larg, p = m?.prof ?? prof;
  return rot === 90 || rot === 270 ? { larg: p, prof: l } : { larg: l, prof: p };
}

/** O que ocupa lugar num piso além da construção: os ativos (com a pegada já rodada) e os buracos das ligações do piso de baixo. */
export function ocupantesDoPiso(ativos: readonly AtivoComPegada[], buracos: readonly Ret[] = []): Ocupante[] {
  return [
    ...ativos.map((a) => ({ id: a.id, x: a.x, z: a.z, ...pegadaDoAtivo(a.forma, a.larg, a.prof, a.rot ?? 0, a.modelo) })),
    ...buracos.map((b, i) => ({ id: `${PREFIXO_BURACO}${i}`, x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, larg: b.x1 - b.x0, prof: b.z1 - b.z0 })),
  ];
}

const FOLGA = 0.02;
const retDe = (o: Pick<Ocupante, "x" | "z" | "larg" | "prof">, folga = 0): Ret => ({ x0: o.x - o.larg / 2 + folga, z0: o.z - o.prof / 2 + folga, x1: o.x + o.larg / 2 - folga, z1: o.z + o.prof / 2 - folga });
const sobrepoe = (a: Ret, b: Ret) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6;

/**
 * Se uma escada ou um elevador cabe aqui: as regras do contrato (outra ligação, objetos) e ainda os ativos do piso. Os buracos
 * não contam: uma escada pode ficar por cima da de baixo, e um elevador tem de ficar.
 */
export function cabeALigacao(p: PisoC, tipo: TipoLigacao, x: number, z: number, rot: Rot, ocupantes: readonly Ocupante[], ignorar?: string): boolean {
  if (!cabeLigacao(p, tipo, x, z, rot, ignorar)) return false;
  const r = pegadaDaLigacao({ tipo, x, z, rot });
  const menor: Ret = { x0: r.x0 + FOLGA, z0: r.z0 + FOLGA, x1: r.x1 - FOLGA, z1: r.z1 - FOLGA };
  return !ocupantes.some((o) => !o.id.startsWith(PREFIXO_BURACO) && sobrepoe(menor, retDe(o)));
}

/** Se um ativo cabe onde está `o`: as regras do contrato (objetos, ligações, paredes) e ainda os outros ocupantes (ativos e buracos). */
export function cabeOAtivo(p: PisoC, o: Ocupante, ocupantes: readonly Ocupante[]): boolean {
  if (!cabeOcupante(p, o)) return false;
  const menor = retDe(o, FOLGA);
  return !ocupantes.some((x) => x.id !== o.id && sobrepoe(menor, retDe(x)));
}

// ---------------------------------------------------------------------------------------------------------------- a mão

/** O que está «na mão», pronto a pousar: um objeto do catálogo, um equipamento novo (com o modelo que o desenha) ou uma ligação. */
export type NaMao =
  | { tipo: "objeto"; modelo: string; cor?: IdCorObjeto }
  | { tipo: "equipamento"; modelo: string }
  | { tipo: "ligacao"; qual: TipoLigacao };
/** Onde fica de facto o que está na mão, e se cabe. `encostado`: colou-se a uma parede e virou-se sozinho (a rotação manual não conta). */
export interface Pouso { x: number; z: number; rot: Rot; cabe: boolean; encostado: boolean }

/** Onde pousa o que está na mão quando o dedo (ou o rato) está em (x, z): encaixa na grelha, encosta à parede se for caso disso, e diz se cabe. */
export function ondePousa(p: PisoC, mao: NaMao, x: number, z: number, rot: Rot, ocupantes: readonly Ocupante[]): Pouso {
  if (mao.tipo === "ligacao") {
    const nx = encaixar(x), nz = encaixar(z);
    const cheio = (p.ligacoes ?? []).length >= MAX_LIGACOES;
    return { x: nx, z: nz, rot, encostado: false, cabe: !cheio && cabeALigacao(p, mao.qual, nx, nz, rot, ocupantes) };
  }
  // uma cadeira perto de uma mesa senta-se a ela; os que se encostam vão para a parede
  const encostado = encostarObjeto(p, mao.modelo, x, z, rot);
  const sentado = encostado.encostado ? null : sentarJunto(p, mao.modelo, x, z);
  const e = sentado ? { ...encostado, ...sentado } : encostado;
  const cheio = mao.tipo === "objeto" && p.objetos.length >= LIMITES.objetos;
  return { ...e, cabe: !cheio && cabeNoPiso(p, mao.modelo, e.x, e.z, e.rot, { ocupantes }) };
}

/**
 * O sítio livre mais perto de (x, z) para pousar o que está na mão: o próprio ponto se couber; senão procura à volta, em anéis de
 * meio em meio metro até `raio` metros. Devolve o ponto a dar a `ondePousa`, ou null se não houver lugar. É o que faz o botão
 * «Pousar ao centro» (o centro de um piso construído costuma estar ocupado por uma parede ou por um móvel).
 */
export function sitioLivrePerto(p: PisoC, mao: NaMao, x: number, z: number, rot: Rot, ocupantes: readonly Ocupante[], raio = 12): { x: number; z: number } | null {
  if (ondePousa(p, mao, x, z, rot, ocupantes).cabe) return { x, z };
  const PASSO = 0.5;
  for (let r = 1; r <= Math.round(raio / PASSO); r += 1) {
    // o contorno do quadrado de lado 2r, a começar pela frente (z maior, o lado de quem olha)
    for (let i = -r; i <= r; i += 1) {
      for (const [dx, dz] of [[i, r], [i, -r], [r, i], [-r, i]] as const) {
        const px = x + dx * PASSO, pz = z + dz * PASSO;
        if (ondePousa(p, mao, px, pz, rot, ocupantes).cabe) return { x: px, z: pz };
      }
    }
  }
  return null;
}

/** A sala onde está um ponto (a mais pequena), ou null se for fora de todas. */
const salaDoPonto = (p: PisoC, x: number, z: number) => {
  let melhor: PisoC["salas"][number] | null = null;
  for (const s of p.salas) {
    if (x < s.x || x > s.x + s.larg || z < s.z || z > s.z + s.prof) continue;
    if (!melhor || s.larg * s.prof < melhor.larg * melhor.prof) melhor = s;
  }
  return melhor;
};

/** Um pouso com ajuda: se não cabe no sítio do dedo, mas cabe ali perto (até `raio` m, na mesma sala), fica ali perto. */
export interface PousoAjudado { pouso: Pouso; desviou: boolean; bloqueio: Bloqueio | null }
export function pousoComAjuda(p: PisoC, mao: NaMao, x: number, z: number, rot: Rot, ocupantes: readonly Ocupante[], raio = 1.5): PousoAjudado {
  const aqui = ondePousa(p, mao, x, z, rot, ocupantes);
  if (aqui.cabe) return { pouso: aqui, desviou: false, bloqueio: null };
  const bloqueio = mao.tipo === "ligacao" ? null : oQueBloqueia(p, mao.modelo, aqui.x, aqui.z, aqui.rot, ocupantes);
  // cheio: não há pouso perto que valha
  if (mao.tipo === "objeto" && p.objetos.length >= LIMITES.objetos) return { pouso: aqui, desviou: false, bloqueio };
  const sala = salaDoPonto(p, x, z);
  const perto = sitioLivrePerto(p, mao, x, z, rot, ocupantes, raio);
  if (perto) {
    const ali = ondePousa(p, mao, perto.x, perto.z, rot, ocupantes);
    const salaAli = salaDoPonto(p, ali.x, ali.z);
    if (ali.cabe && (salaAli?.id ?? null) === (sala?.id ?? null)) return { pouso: ali, desviou: true, bloqueio };
  }
  return { pouso: aqui, desviou: false, bloqueio };
}

/** Porque não coube, em palavras («Bate na secretária.»). */
export function textoDoBloqueio(b: Bloqueio | null, nomeAtivo?: (id: string) => string | undefined): string {
  if (!b) return "Não cabe aqui.";
  if (b.tipo === "parede") return "Não cabe aqui: fica atravessado numa parede.";
  if (b.tipo === "ligacao") return b.qual === "elevador" ? "Não cabe aqui: bate no elevador." : "Não cabe aqui: bate na escada.";
  if (b.tipo === "ativo") return `Não cabe aqui: bate em ${nomeAtivo?.(b.id) ?? "um equipamento"}.`;
  const nome = modeloPorId(b.modelo)?.nome ?? "outro objeto";
  return `Não cabe aqui: bate em «${nome}».`;
}

/** O objeto que nasce de um pouso (as coordenadas são as do pouso: um objeto encostado à parede não volta a encaixar na grelha). */
export function objetoPousado(p: PisoC, modelo: string, pouso: Pick<Pouso, "x" | "z" | "rot">, cor?: IdCorObjeto | null): ObjetoC | null {
  if (p.objetos.length >= LIMITES.objetos || !modeloPorId(modelo)) return null;
  return { id: novoId("o"), modelo, x: pouso.x, z: pouso.z, rot: pouso.rot, ...(cor ? { cor } : {}) };
}

/** Muda um objeto de sítio como se pousa: na grelha fina e, se for dos que se encostam, colado à parede e virado por ela. */
export function moverObjeto(p: PisoC, id: string, x: number, z: number): PisoC {
  const o = p.objetos.find((i) => i.id === id);
  if (!o) return p;
  const encostado = encostarObjeto(p, o.modelo, x, z, o.rot);
  const sentado = encostado.encostado ? null : sentarJunto(p, o.modelo, x, z, o.id);
  const e = sentado ? { ...encostado, ...sentado } : encostado;
  if (e.x === o.x && e.z === o.z && e.rot === o.rot) return p;
  return { ...p, objetos: p.objetos.map((i) => (i.id === id ? { ...o, x: e.x, z: e.z, rot: e.rot } : i)) };
}

/**
 * Se um item do piso cabe onde está agora (para saber se o arrasto pode acabar ali). Os ativos vêm nos `ocupantes` (com a posição
 * de agora). A estrutura (salas, paredes, portas, janelas) cabe sempre.
 */
export function itemCabe(p: PisoC, item: ItemRef, ocupantes: readonly Ocupante[]): boolean {
  if (item.tipo === "objeto") {
    const o = p.objetos.find((i) => i.id === item.id);
    return !o || cabeNoPiso(p, o.modelo, o.x, o.z, o.rot, { ignorar: o.id, ocupantes });
  }
  if (item.tipo === "ligacao") {
    const l = (p.ligacoes ?? []).find((i) => i.id === item.id);
    return !l || cabeALigacao(p, l.tipo, l.x, l.z, l.rot, ocupantes, l.id);
  }
  if (item.tipo === "ativo") {
    const o = ocupantes.find((i) => i.id === item.id);
    return !o || cabeOAtivo(p, o, ocupantes);
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------- pisos e ligações

export const NOME_LIGACAO: Record<TipoLigacao, string> = { escada: "Escada", elevador: "Elevador" };

/**
 * O piso onde se põe a escada (ou o elevador) que liga `nivel` ao resto do edifício. Uma ligação fica no piso de BAIXO e sobe:
 * para chegar a um piso acima do ponto de partida, põe-se no piso que existe logo abaixo dele; para chegar a uma cave, põe-se
 * na própria cave.
 */
export function ondePorALigacao(c: Construcao, nivel: number): number {
  const comConteudo = c.pisos.filter(temConteudo).map((p) => p.nivel);
  const inicio = comConteudo.includes(0) ? 0 : Math.min(...(comConteudo.length ? comConteudo : [0]));
  if (nivel <= inicio) return nivel;
  const abaixo = c.pisos.map((p) => p.nivel).filter((n) => n < nivel).sort((a, b) => b - a)[0];
  return abaixo ?? nivel;
}

/** O aviso de pisos soltos, ou null se todos se ligam: «O Piso 2 não tem escadas nem elevador». */
export function avisoDePisosSoltos(c: Construcao): { nivel: number; irPara: number; texto: string } | null {
  const soltos = pisosSemLigacao(c);
  if (!soltos.length) return null;
  // primeiro o mais perto do rés-do-chão: ligado esse, os de cima podem já estar
  const nivel = [...soltos].sort((a, b) => Math.abs(a) - Math.abs(b))[0]!;
  const nome = nomeDoNivel(nivel);
  const artigo = nivel < 0 || nivel === 0.5 || nivel === 99 ? "A" : "O";
  const mais = soltos.length > 1 ? ` (e mais ${soltos.length - 1})` : "";
  return { nivel, irPara: ondePorALigacao(c, nivel), texto: `${artigo} ${nome} não tem escadas nem elevador${mais}` };
}

// ---------------------------------------------------------------------------------------------------------------- pequenas coisas do ecrã

const MODOS: readonly ModoParedes[] = ["recorte", "cima", "meio", "baixo"];
export const NOME_PAREDES: Record<ModoParedes, string> = { recorte: "recortadas", cima: "em cima", meio: "a meio", baixo: "em baixo" };
/** A altura das paredes que a pessoa escolheu da última vez (guardada no navegador); «a meio» se nunca escolheu ou o valor não presta. */
export const lerModoParedes = (v: unknown): ModoParedes => (MODOS.includes(v as ModoParedes) ? (v as ModoParedes) : "recorte");
/** O estado seguinte do botão das paredes: em cima → a meio → em baixo → em cima. */
export const seguinteModoParedes = (m: ModoParedes): ModoParedes => MODOS[(MODOS.indexOf(m) + 1) % MODOS.length]!;

/** Os últimos modelos usados, o mais recente primeiro, sem repetidos. */
export function juntarRecente(lista: readonly string[], id: string, max = 8): string[] {
  return [id, ...lista.filter((x) => x !== id)].slice(0, max);
}

/**
 * Os modelos do catálogo que desenham um equipamento que se pode juntar (ou pedir): todos os técnicos à vista. Os que não têm
 * forma própria vão como «caixa» no pedido (a forma só reserva o lugar; o desenho é o do modelo). O posto de atendimento não é
 * equipamento (é um posto) e fica de fora.
 */
export function modelosDeEquipamento(): ModeloC[] {
  const pediveis = FORMAS_PEDIVEIS as readonly string[];
  return MODELOS.filter((m) => m.categoria === "tecnico" && !m.oculto && pediveis.includes(m.forma ?? "caixa"));
}

export const NOME_EQUIPAMENTO_MAX = 120;
/** O nome de um equipamento novo, limpo; null se ficou vazio. */
export function nomeDeEquipamento(texto: string): string | null {
  const t = texto.replace(/\s+/g, " ").trim().slice(0, NOME_EQUIPAMENTO_MAX);
  return t === "" ? null : t;
}

const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-PT")} ${n === 1 ? um : varios}`;
/** «3 salas · 12 objetos · 2 equipamentos» (o que há no piso à vista). */
export function contadores(p: Pick<PisoC, "salas" | "objetos">, equipamentos: number): string {
  return [plural(p.salas.length, "sala", "salas"), plural(p.objetos.length, "objeto", "objetos"), plural(equipamentos, "equipamento", "equipamentos")].join(" · ");
}

export interface Momento {
  ferramenta: Ferramenta;
  papel: Papel;
  /** O que está na mão, se houver. */
  naMao: NaMao["tipo"] | null;
  /** O tipo do que está escolhido, se houver. */
  sel: TipoItem | null;
}

/** A dica de uma linha: o que fazer a seguir com a ferramenta e o estado de agora. */
export function dicaDoMomento(m: Momento): string {
  if (m.naMao === "equipamento") return "Toque no chão para pousar o equipamento. Rode antes, se quiser.";
  switch (m.ferramenta) {
    case "sala": return "Arraste no chão para desenhar uma sala.";
    case "parede": return "Arraste no chão para fazer uma parede.";
    case "porta": return "Toque numa parede para pôr uma porta.";
    case "janela": return "Toque numa parede para pôr uma janela.";
    case "objeto": return m.naMao ? "Toque ou arraste no chão para pousar. Verde cabe, vermelho não." : "Escolha um objeto no catálogo.";
    case "escadas": return "Toque no chão para pousar. A ligação sobe para o piso de cima.";
    case "pintar": return "Escolha a tinta e toque numa parede. No chão de uma sala, pinta a sala toda.";
    case "apagar": return m.papel === "cliente" ? "Toque no objeto que quer tirar." : "Toque no que quer tirar.";
    default:
      if (m.sel === "objeto" || m.sel === "ativo" || m.sel === "ligacao") return "Arraste para mudar de sítio. Rode com o botão.";
      if (m.sel === "sala") return "Arraste a sala para a mudar de sítio, ou mude-a no painel.";
      if (m.sel) return "Arraste para mudar de sítio.";
      return m.papel === "cliente" ? "Arraste um objeto ou um equipamento para o mudar de sítio." : "Toque para escolher. Arraste um objeto para o mudar de sítio.";
  }
}

/**
 * Se neste piso se pode juntar (ou pedir) um equipamento: o pedido só aceita níveis inteiros entre a cave 5 e o piso 60
 * (regrasAlteracoes.lerDadosJuntar); a sobreloja, o sótão e a cobertura ficam de fora.
 */
export const nivelAceitaEquipamento = (nivel: number): boolean => Number.isInteger(nivel) && nivel >= -5 && nivel <= 60;
