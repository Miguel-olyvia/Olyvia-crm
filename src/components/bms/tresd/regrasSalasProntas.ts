// BMLar Beta (21/12/2026): salas prontas no modo «Construir», como as divisões prontas dos jogos de construção: escolhe-se uma sala
// e um tipo (escritório, cozinha de restaurante, loja, consultório…) e ela fica com o chão, as paredes e a mobília desse tipo,
// arrumada à volta das paredes, sem tapar portas. Para todos os negócios dos clientes. Puras e testadas.
import {
  LIMITES, TINTAS, cabeNoPiso, eMesa, modeloPorId, pegadaDoObjeto, sentarJunto,
  type IdAcab, type IdChao, type Ocupante, type ObjetoC, type PisoC, type Rot, type SalaC,
} from "./regrasConstrucao";
import { objetoPousado, ondePousa } from "./regrasConstrutor";
import type { IdNegocio } from "./catalogoMenus";

/** Onde vai cada peça: encostada a uma parede (de frente para dentro), ao centro, num canto, em grelha pela sala, ou sentada a uma mesa. */
type Como = "parede" | "centro" | "canto" | "grelha" | "assento";
interface Item { modelo: string; como: Como; n?: number | ((areaM2: number) => number); alternativa?: string }
export interface SalaPronta {
  id: string;
  nome: string;
  negocio: IdNegocio;
  chao: IdChao;
  /** As paredes por dentro (tinta ou padrão). */
  paredes: IdAcab;
  itens: readonly Item[];
}

const entre = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const porArea = (m2: number, cada: number, max: number) => entre(Math.floor(m2 / cada), 1, max);
/** Numa sala grande as paredes não chegam: o que se põe a mais no meio (nenhuma até `desde` m²). */
const noMeio = (m2: number, desde: number, cada: number, max: number) => entre(Math.floor((m2 - desde) / cada), 0, max);

export const SALAS_PRONTAS: readonly SalaPronta[] = [
  {
    id: "escritorio", nome: "Escritório", negocio: "escritorio", chao: "madeira", paredes: "branco",
    itens: [
      { modelo: "secretaria", como: "parede", n: (a) => porArea(a, 7, 6) }, { modelo: "secretaria", como: "grelha", n: (a) => noMeio(a, 45, 6, 16) }, { modelo: "cadeira", como: "assento", n: (a) => porArea(a, 7, 6) + noMeio(a, 45, 6, 16) },
      { modelo: "estante", como: "parede" }, { modelo: "planta", como: "canto" }, { modelo: "impressora", como: "canto" },
    ],
  },
  {
    id: "reunioes", nome: "Sala de reuniões", negocio: "escritorio", chao: "alcatifa", paredes: "cinza",
    itens: [{ modelo: "mesa_reuniao", como: "centro", alternativa: "mesa_redonda" }, { modelo: "cadeira", como: "assento", n: 8 }, { modelo: "ecra_reunioes", como: "parede" }, { modelo: "planta", como: "canto" }],
  },
  {
    id: "aula", nome: "Sala de aula", negocio: "escritorio", chao: "madeira", paredes: "verde",
    itens: [
      { modelo: "quadro_branco", como: "parede" }, { modelo: "secretaria", como: "grelha", n: (a) => porArea(a, 5, 15) }, { modelo: "cadeira", como: "assento", n: (a) => porArea(a, 5, 15) },
      { modelo: "estante", como: "parede" }, { modelo: "planta", como: "canto" },
    ],
  },
  {
    id: "rececao", nome: "Receção", negocio: "escritorio", chao: "madeira", paredes: "areia",
    itens: [{ modelo: "balcao_rececao", como: "parede" }, { modelo: "sofa", como: "parede" }, { modelo: "mesa_centro", como: "centro" }, { modelo: "planta", como: "canto", n: 2 }, { modelo: "bebedouro", como: "canto" }],
  },
  {
    id: "copa", nome: "Copa", negocio: "escritorio", chao: "mosaico", paredes: "amarelo",
    itens: [
      { modelo: "bancada_copa", como: "parede" }, { modelo: "frigorifico", como: "parede" }, { modelo: "cafe_expresso", como: "parede" },
      { modelo: "mesa_refeicao", como: "centro" }, { modelo: "cadeira_copa", como: "assento", n: 4 }, { modelo: "planta_pequena", como: "canto" },
    ],
  },
  {
    id: "wc", nome: "Casa de banho", negocio: "escritorio", chao: "azulejo", paredes: "azulejo",
    itens: [{ modelo: "sanita", como: "parede" }, { modelo: "lavatorio", como: "parede" }, { modelo: "espelho", como: "parede" }, { modelo: "dispensador_papel", como: "parede" }, { modelo: "caixote_wc", como: "canto" }],
  },
  {
    id: "sala_refeicoes", nome: "Sala de restaurante", negocio: "restaurante", chao: "madeira", paredes: "terracota",
    itens: [
      { modelo: "balcao_cafe", como: "parede" }, { modelo: "mesa_bistro", como: "grelha", n: (a) => porArea(a, 4, 12) + noMeio(a, 100, 9, 18) },
      { modelo: "cadeira_bistro", como: "assento", n: (a) => (porArea(a, 4, 12) + noMeio(a, 100, 9, 18)) * 2 }, { modelo: "quadro_menu", como: "canto" }, { modelo: "planta", como: "canto" },
    ],
  },
  {
    id: "cozinha", nome: "Cozinha de restaurante", negocio: "restaurante", chao: "mosaico", paredes: "azulejo",
    itens: [
      { modelo: "fogao_industrial", como: "parede" }, { modelo: "fritadeira", como: "parede" }, { modelo: "bancada_inox", como: "parede", n: 2 },
      { modelo: "maquina_loica", como: "parede" }, { modelo: "lava_loica", como: "parede" }, { modelo: "frigorifico", como: "parede" },
    ],
  },
  {
    id: "loja", nome: "Loja", negocio: "loja", chao: "madeira", paredes: "branco",
    itens: [
      { modelo: "balcao_loja", como: "parede" }, { modelo: "expositor_parede", como: "parede", n: 2 }, { modelo: "gondola", como: "grelha", n: (a) => porArea(a, 12, 4) + noMeio(a, 60, 9, 16) },
      { modelo: "arara_roupa", como: "parede", n: (a) => 1 + noMeio(a, 60, 40, 4) }, { modelo: "manequim", como: "canto" }, { modelo: "planta", como: "canto" },
    ],
  },
  {
    id: "imobiliaria", nome: "Atendimento de imobiliária", negocio: "imobiliaria", chao: "madeira", paredes: "azul",
    itens: [
      { modelo: "montra_imoveis", como: "parede" }, { modelo: "secretaria", como: "parede", n: 2 }, { modelo: "cadeira", como: "assento", n: 2 },
      { modelo: "maqueta", como: "centro" }, { modelo: "sofa", como: "parede" }, { modelo: "cafe_expresso", como: "canto" }, { modelo: "planta", como: "canto" },
    ],
  },
  {
    id: "consultorio", nome: "Consultório", negocio: "clinica", chao: "mosaico", paredes: "verde",
    itens: [
      { modelo: "marquesa", como: "parede" }, { modelo: "secretaria", como: "parede" }, { modelo: "cadeira", como: "assento" },
      { modelo: "armario_medicamentos", como: "parede" }, { modelo: "lavatorio", como: "parede" }, { modelo: "cadeira_visita", como: "canto" }, { modelo: "planta_pequena", como: "canto" },
    ],
  },
  {
    id: "ginasio", nome: "Sala de treino", negocio: "ginasio", chao: "cimento", paredes: "cinza",
    itens: [
      { modelo: "passadeira_corrida", como: "parede", n: 2 }, { modelo: "bicicleta_estatica", como: "parede", n: 2 }, { modelo: "suporte_halteres", como: "parede" },
      { modelo: "banco_musculacao", como: "centro" }, { modelo: "colchao_ioga", como: "grelha", n: 2 }, { modelo: "bebedouro", como: "canto" },
    ],
  },
  {
    id: "quarto_hotel", nome: "Quarto de hotel", negocio: "hotel", chao: "alcatifa", paredes: "areia",
    itens: [
      { modelo: "cama", como: "parede" }, { modelo: "mesa_cabeceira", como: "parede", n: 2 }, { modelo: "roupeiro", como: "parede" },
      { modelo: "minibar", como: "parede" }, { modelo: "poltrona", como: "canto" }, { modelo: "planta_pequena", como: "canto" },
    ],
  },
  {
    id: "estar", nome: "Sala de estar", negocio: "hotel", chao: "madeira", paredes: "verde",
    itens: [
      { modelo: "tapete_retangular", como: "centro" }, { modelo: "sofa", como: "parede" }, { modelo: "mesa_centro", como: "centro" },
      { modelo: "poltrona", como: "parede", n: 2 }, { modelo: "tv_movel", como: "parede" }, { modelo: "candeeiro_pe", como: "canto" }, { modelo: "planta", como: "canto" },
    ],
  },
];

/** A distância de um retângulo a um ponto (0 se o ponto está dentro). */
function distRet(x0: number, z0: number, x1: number, z1: number, px: number, pz: number): number {
  const dx = Math.max(x0 - px, 0, px - x1), dz = Math.max(z0 - pz, 0, pz - z1);
  return Math.hypot(dx, dz);
}

/** Folga que se deixa à frente de cada porta (para se passar). */
const FOLGA_PORTA = 0.75;
const PASSO = 0.25;

/** Os sítios a experimentar para uma peça, pela ordem de preferência: [x, z, rot]. */
function candidatos(s: SalaC, modelo: string, como: Como, pos: number, total: number): [number, number, Rot][] {
  const m = modeloPorId(modelo);
  if (!m) return [];
  const cx = s.x + s.larg / 2, cz = s.z + s.prof / 2;
  const out: [number, number, Rot][] = [];
  if (como === "parede") {
    // atrás, à esquerda, à direita, à frente; em cada parede, do meio para as pontas
    const afast = m.encosto === "parede" ? 0.3 : m.prof / 2 + 0.1;
    const lados: { comp: number; ponto: (t: number) => [number, number]; rot: Rot }[] = [
      { comp: s.larg, ponto: (t) => [cx + t, s.z + afast], rot: 0 },
      { comp: s.prof, ponto: (t) => [s.x + afast, cz + t], rot: 270 },
      { comp: s.prof, ponto: (t) => [s.x + s.larg - afast, cz + t], rot: 90 },
      { comp: s.larg, ponto: (t) => [cx + t, s.z + s.prof - afast], rot: 180 },
    ];
    for (const l of lados) {
      const meio = l.comp / 2;
      for (let k = 0; k * PASSO <= meio; k++) for (const t of k ? [k * PASSO, -k * PASSO] : [0]) out.push([...l.ponto(t), l.rot]);
    }
    return out;
  }
  const rot: Rot = s.prof > s.larg + 0.01 ? 90 : 0;
  if (como === "canto") {
    const f = Math.max(m.larg, m.prof) / 2 + 0.12;
    return [[s.x + f, s.z + f, 0], [s.x + s.larg - f, s.z + f, 0], [s.x + f, s.z + s.prof - f, 180], [s.x + s.larg - f, s.z + s.prof - f, 180]];
  }
  if (como === "grelha") {
    // espalhadas por igual, com espaço à volta (para as cadeiras e para passar)
    const passo = Math.max(m.larg, m.prof) + 1.3;
    const cols = Math.max(1, Math.floor((s.larg - 0.4) / passo)), filas = Math.max(1, Math.floor((s.prof - 0.4) / passo));
    const pontos: [number, number, Rot][] = [];
    for (let j = 0; j < filas; j++) for (let i = 0; i < cols; i++) pontos.push([s.x + (s.larg / cols) * (i + 0.5), s.z + (s.prof / filas) * (j + 0.5), rot]);
    // a peça n.º pos fica no seu lugar da grelha; se não couber, experimenta os outros
    const k = total ? pos % pontos.length : 0;
    return [...pontos.slice(k), ...pontos.slice(0, k)];
  }
  // centro: do meio para fora
  for (let gx = s.x + 0.3; gx <= s.x + s.larg - 0.3; gx += PASSO) for (let gz = s.z + 0.3; gz <= s.z + s.prof - 0.3; gz += PASSO) out.push([gx, gz, rot]);
  return out.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
}

/** Se uma peça pousada em (x, z, rot) fica dentro da sala e não tapa nenhuma porta. */
function ficaBem(p: PisoC, s: SalaC, modelo: string, x: number, z: number, rot: Rot): boolean {
  const f = pegadaDoObjeto({ modelo, rot });
  const x0 = x - f.larg / 2, x1 = x + f.larg / 2, z0 = z - f.prof / 2, z1 = z + f.prof / 2;
  if (x0 < s.x - 0.01 || x1 > s.x + s.larg + 0.01 || z0 < s.z - 0.01 || z1 > s.z + s.prof + 0.01) return false;
  if (modeloPorId(modelo)?.tapete) return true;
  return !p.aberturas.some((a) => a.tipo === "porta" && distRet(x0, z0, x1, z1, a.x, a.z) < FOLGA_PORTA);
}

const dentroDaSala = (s: SalaC, o: Pick<ObjetoC, "x" | "z">) => o.x > s.x && o.x < s.x + s.larg && o.z > s.z && o.z < s.z + s.prof;

/** Um assento a uma mesa desta sala: o lugar livre mais perto de cada mesa (null se não houver). */
function lugarAMesa(p: PisoC, s: SalaC, modelo: string, ocupantes: readonly Ocupante[]): { x: number; z: number; rot: Rot } | null {
  const mesas = p.objetos.filter((o) => dentroDaSala(s, o) && eMesa(o.modelo));
  for (const mesa of mesas) {
    for (let dx = -1.5; dx <= 1.5; dx += 0.3) for (let dz = -1.5; dz <= 1.5; dz += 0.3) {
      const l = sentarJunto(p, modelo, mesa.x + dx, mesa.z + dz);
      if (l && ficaBem(p, s, modelo, l.x, l.z, l.rot) && cabeNoPiso(p, modelo, l.x, l.z, l.rot, { ocupantes })) return l;
    }
  }
  return null;
}

export interface Mobilado { p: PisoC; postos: number; faltaram: number }

/**
 * Mobila uma sala com uma sala pronta: tira o que lá estava (só os objetos; os equipamentos ficam e contam como ocupados), muda o
 * chão e as paredes por dentro, dá-lhe o nome se ainda tem o de omissão, e pousa as peças onde cabem. null: a sala ou o tipo não
 * existem. `faltaram`: peças que não couberam (sala pequena).
 */
export function mobilarSala(p: PisoC, salaId: string, idPronta: string, ocupantes: readonly Ocupante[] = []): Mobilado | null {
  const pronta = SALAS_PRONTAS.find((x) => x.id === idPronta);
  const s0 = p.salas.find((x) => x.id === salaId);
  if (!pronta || !s0) return null;
  const nomeDeOmissao = !s0.nome.trim() || /^Sala \d+$/.test(s0.nome);
  const s: SalaC = { ...s0, chao: pronta.chao, ...(nomeDeOmissao ? { nome: pronta.nome } : {}) };
  const { dentro: _d, tinta: _t, ...semAcab } = s;
  const comParedes: SalaC = TINTAS.some((t) => t.id === pronta.paredes) ? { ...semAcab, tinta: pronta.paredes as SalaC["tinta"] } : { ...semAcab, dentro: [pronta.paredes, pronta.paredes, pronta.paredes, pronta.paredes] };
  let atual: PisoC = { ...p, salas: p.salas.map((x) => (x.id === salaId ? comParedes : x)), objetos: p.objetos.filter((o) => !dentroDaSala(s0, o)) };
  const area = s0.larg * s0.prof;
  let postos = 0, faltaram = 0;
  for (const item of pronta.itens) {
    const n = typeof item.n === "function" ? item.n(area) : item.n ?? 1;
    for (let i = 0; i < n; i++) {
      if (atual.objetos.length >= LIMITES.objetos) { faltaram += n - i; break; }
      let pousado: ObjetoC | null = null;
      for (const modelo of [item.modelo, ...(item.alternativa ? [item.alternativa] : [])]) {
        if (!modeloPorId(modelo)) continue;
        if (item.como === "assento") {
          const l = lugarAMesa(atual, comParedes, modelo, ocupantes);
          if (l) pousado = objetoPousado(atual, modelo, l);
        } else {
          for (const [x, z, rot] of candidatos(comParedes, modelo, item.como, i, n)) {
            const pouso = ondePousa(atual, { tipo: "objeto", modelo }, x, z, rot, ocupantes);
            if (!pouso.cabe || !ficaBem(atual, comParedes, modelo, pouso.x, pouso.z, pouso.rot)) continue;
            pousado = objetoPousado(atual, modelo, pouso);
            break;
          }
        }
        if (pousado) break;
      }
      if (pousado) { atual = { ...atual, objetos: [...atual.objetos, pousado] }; postos++; } else faltaram++;
    }
  }
  return { p: atual, postos, faltaram };
}
