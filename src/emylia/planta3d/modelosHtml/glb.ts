// Os modelos detalhados do HTML como GLB pré-gerados (scripts/gerar-modelos-glb.mjs → public/modelos3d/): carregam-se só quando a peça entra
// na planta, ficam em cache por URL (peças iguais partilham a geometria) e libertam-se pouco depois de a última peça sair. O GLB não traz
// materiais: cada malha diz o nome do seu (metal, trim, aco, vidro…) e recebe aqui o material do acabamento, o MESMO que o construtor procedural
// usa (materiaisDaTorneira, materiaisDaLavaLoica, materiaisDaPlaca). As opções que mexem na geometria (rodar e extrair a bica, tirar as tampas
// dos ralos, escorredor à esquerda) ligam-se aos nós do GLB (bica, cabeca, tampas). Sem React: o visualizador usa `lerGlb` com o Suspense.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "meshoptimizer/decoder";
import { aplicarExtracao, criarFlexivel, materiaisDaTorneira, type ModeloTorneira } from "./torneiras";
import { materiaisDaLavaLoica } from "./index";
import { materiaisDaPlaca } from "./placas";
import { KERAN_SPECS } from "./specs";
import { V, nomearMateriais } from "./util";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { CategoriaGlb, FormaGlb, MaterialGlb, ParamsGenerico } from "../categoriasGlb";
import { noDaParte } from "../noDaParte";
import { validarGlb } from "../glbValidar";
import { BUCKET_MODELOS_3D } from "../../glbProprioFormato";

/** O interruptor único: `false` volta aos construtores procedurais em todo o lado (peças soltas e bancada). */
export const USAR_GLB = true;
export type FamiliaGlb = "torneira" | "lava_loica" | "placa";
/** O GLB de um modelo do HTML (servido pelo Vite a partir de public/modelos3d, URL estável). */
export const urlDoModeloHtml = (familia: FamiliaGlb, modelo: string): string => `/modelos3d/${familia}-${modelo}.glb`;
/** Quanto tempo um GLB fica em memória depois de a última peça que o usa sair (para voltar a pôr a peça sem o recarregar). */
export const LIBERTAR_APOS_MS = 30_000;

/* ------------------------------------------------------------------ cache por URL, com contagem de peças */
interface Entrada { promessa: Promise<void>; cena?: THREE.Group; erro?: unknown; falhouEm?: number; pecas: number; temporizador?: ReturnType<typeof setTimeout> }
/** 25/11: um GLB que falhou (rede, servidor) volta a pedir-se passado este tempo (ms), na próxima peça que o monte. Antes a falha ficava na
 *  cache para sempre (nenhuma peça chega a reter um GLB que falha, por isso nada a soltava): a peça ficava no modelo de reserva até recarregar. */
export const TENTAR_GLB_APOS_MS = 5_000;
const cache = new Map<string, Entrada>();
/** Os URL dos GLB PRÓPRIOS (os que a empresa carrega): validam-se (validarGlb) antes de o carregador os ler. Os do próprio sítio (genéricos, modelos do HTML) não. */
const validados = new Set<string>();
/** O URL (público) de um ficheiro do bucket dos GLB próprios: vem do armazém, onde quem tem `products.edit` pode pôr bytes quaisquer. */
const ehGlbProprio = (url: string): boolean => url.includes(`/${BUCKET_MODELOS_3D}/`);
let carregador: GLTFLoader | null = null;
const obterCarregador = (): GLTFLoader => {
  if (!carregador) { carregador = new GLTFLoader(); carregador.setMeshoptDecoder(MeshoptDecoder); }
  return carregador;
};
/**
 * 27/11: o GLB próprio vem do armazém de ficheiros e qualquer pessoa com `products.edit` pode lá pôr bytes quaisquer pela API (a validação do ecrã só corre no browser de quem carrega).
 * O GLTFLoader segue os URI que o ficheiro mandar e faria pedidos externos em nome de quem abre a ficha; por isso pedem-se os bytes, corre-se `validarGlb` (autocontido, um bloco JSON e
 * um binário, sem Draco, até 200 000 triângulos) e só então se lê, com `parse`, sem voltar a pedir nada.
 */
async function carregarValidado(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`GLB ${url}: ${r.status}`);
  const dados = await r.arrayBuffer();
  const rel = validarGlb(dados);
  if (!rel.ok) throw new Error(`O GLB próprio não passou na validação: ${rel.erros.join(" ")}`);
  return obterCarregador().parseAsync(dados, "");
}
function entradaDe(url: string): Entrada {
  const tida = cache.get(url);
  // a falha não fica para sempre: passado um bocado, a próxima peça volta a pedir o ficheiro (não logo: o React volta a desenhar a peça que
  // falhou uma vez antes de pôr a reserva, e um pedido novo a cada desenho seria um ciclo)
  if (tida && !(tida.erro !== undefined && Date.now() - (tida.falhouEm ?? 0) >= TENTAR_GLB_APOS_MS)) return tida;
  const nova: Entrada = { pecas: 0, promessa: Promise.resolve() };
  // 30/11: um URL do bucket dos GLB próprios valida-se SEMPRE, mesmo que ninguém o tenha marcado antes (quem abre a entrada primeiro, `reterGlb` por exemplo, não decide a validação)
  const abrir = validados.has(url) || ehGlbProprio(url) ? carregarValidado(url) : obterCarregador().loadAsync(url);
  nova.promessa = abrir.then((g) => { nova.cena = g.scene; }, (e: unknown) => { nova.erro = e ?? new Error(`GLB ${url}`); nova.falhouEm = Date.now(); });
  cache.set(url, nova);
  return nova;
}
/**
 * A cena de um GLB para o Suspense do React: devolve-a (partilhada: montar com `montarModelo`, que clona) ou suspende enquanto carrega.
 * Um GLB que falhe lança o erro, para o ErrorBoundary pôr o construtor procedural no lugar.
 * `validar`: é um GLB próprio (de fora): valida-se antes de o ler (ver carregarValidado). Fica marcado para o URL, também para `reterGlb`.
 */
export function lerGlb(url: string, opcoes: { validar?: boolean } = {}): THREE.Group {
  if (opcoes.validar) validados.add(url);
  const e = entradaDe(url);
  if (e.erro) throw e.erro instanceof Error ? e.erro : new Error(`GLB ${url}: ${String(e.erro)}`);
  if (!e.cena) throw e.promessa;
  return e.cena;
}
/**
 * 30/11: o mesmo que `lerGlb` (mesma cache, mesma validação dos GLB próprios), mas em promessa em vez de suspender: para quem não é um componente React (o renderizador das
 * miniaturas 3D). Resolve com a cena partilhada (montar com um clone) e rejeita se o GLB falhar. Quem a usa retém e solta o GLB (`reterGlb`, `soltarGlb`).
 */
export async function carregarGlb(url: string, opcoes: { validar?: boolean } = {}): Promise<THREE.Group> {
  if (opcoes.validar) validados.add(url);
  const e = entradaDe(url);
  await e.promessa;
  if (e.erro) throw e.erro instanceof Error ? e.erro : new Error(`GLB ${url}: ${String(e.erro)}`);
  if (!e.cena) throw new Error(`GLB ${url}: sem cena`);
  return e.cena;
}
/**
 * 27/11: põe na cache um GLB que já está em memória (os bytes do ficheiro que a pessoa acabou de escolher), por uma chave que não é um URL de verdade: `lerGlb(chave)` passa a
 * encontrá-lo sem pedir nada à rede (um `blob:` seria bloqueado pela CSP da aplicação, que não o tem no connect-src). Se a chave já existe, não faz nada; liberta-se como os outros.
 */
export function semearGlb(chave: string, dados: ArrayBuffer): void {
  if (cache.has(chave)) return;
  const nova: Entrada = { pecas: 0, promessa: Promise.resolve() };
  nova.promessa = new Promise<void>((resolver) => {
    const falhar = (e: unknown) => { nova.erro = e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e)); nova.falhouEm = Date.now(); resolver(); };
    try { obterCarregador().parse(dados, "", (g) => { nova.cena = g.scene; resolver(); }, falhar); } catch (e) { falhar(e); }
  });
  cache.set(chave, nova);
}
/** As texturas (mapas) de um material: qualquer propriedade que seja uma textura (map, normalMap, emissiveMap…). */
const texturasDe = (m: THREE.Material): THREE.Texture[] => Object.values(m).filter((v): v is THREE.Texture => (v as THREE.Texture | null)?.isTexture === true);
/** Liberta o que a cena em cache prendeu na GPU: a geometria, os materiais e as texturas embebidas (as instâncias têm materiais clonados à parte e libertam-nos elas). */
function libertarCena(cena: THREE.Object3D): void {
  cena.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mats = m.material === undefined ? [] : Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) { texturasDe(mat).forEach((t) => t.dispose()); mat.dispose(); }
  });
}
/**
 * Uma peça passou a usar o GLB (não o liberta enquanto houver peças). `validar`: é um GLB próprio: marca-se ANTES de a entrada se abrir (reter pode ser a primeira chamada; sem a marca a
 * entrada abria-se sem validação e `carregarGlb`/`lerGlb` recebiam-na assim). Os URL do bucket dos GLB próprios validam-se sempre (entradaDe).
 */
export function reterGlb(url: string, opcoes: { validar?: boolean } = {}): void {
  if (opcoes.validar) validados.add(url);
  const e = entradaDe(url);
  e.pecas++;
  if (e.temporizador) { clearTimeout(e.temporizador); e.temporizador = undefined; }
}
/** Uma peça deixou de o usar: sem peças, liberta a geometria passado `LIBERTAR_APOS_MS`. */
export function soltarGlb(url: string, esperaMs = LIBERTAR_APOS_MS): void {
  const e = cache.get(url);
  if (!e) return;
  e.pecas = Math.max(0, e.pecas - 1);
  if (e.pecas > 0) return;
  e.temporizador = setTimeout(() => {
    if (e.pecas > 0 || cache.get(url) !== e) return;
    if (e.cena) libertarCena(e.cena);
    cache.delete(url);
    validados.delete(url);
  }, esperaMs);
}
/** Para os testes e as medições: quantos GLB estão em memória. */
export const glbEmCache = (): string[] => [...cache.keys()];

/* ------------------------------------------------------------------ montagem: materiais do acabamento e opções da peça */
export interface OpcoesGlb { bica?: number; extraido?: boolean; tampas?: boolean; reverso?: boolean }
export interface ModeloMontado { grupo: THREE.Group; libertar: () => void }

/** O nome do material de uma malha do GLB (as malhas repetidas ganham «_1», «_2» no carregador; o extra `material` é o nome certo). */
const materialDaMalha = (m: THREE.Object3D): string => (typeof m.userData.material === "string" ? m.userData.material : m.name.replace(/_\d+$/, ""));

/** Uma cópia da cena (a geometria fica partilhada) com o material de cada malha tirado de `materiais` pelo nome; falha se faltar algum. */
export function vestir(cena: THREE.Object3D, materiais: Readonly<Record<string, THREE.Material>>): THREE.Group {
  const copia = cena.clone(true) as THREE.Group;
  copia.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const nome = materialDaMalha(m), mat = materiais[nome];
    if (!mat) throw new Error(`O GLB pede o material «${nome}», que este modelo não tem`);
    m.material = mat; m.castShadow = true; m.receiveShadow = true;
  });
  return copia;
}

/* ------------------------------------------------------------------ o espelho: um reflexo falso (neutro) para parecer espelho em qualquer divisão */
let reflexoEspelho: THREE.Texture | null = null;
/**
 * O «mundo» que o espelho reflecte: um panorama neutro (claro em cima, escuro em baixo) com duas faixas de luz verticais. O ambiente de estúdio é
 * cinzento e uniforme, e um espelho que só o reflecte parece cinzento-mate; com isto vê-se o brilho e as faixas a mudar com a câmara, sem tom azul.
 */
function texturaReflexoEspelho(): THREE.Texture | null {
  if (reflexoEspelho || typeof document === "undefined") return reflexoEspelho;
  const c = document.createElement("canvas"); c.width = 512; c.height = 256;
  const g = c.getContext("2d");
  if (!g) return null;
  const v = g.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, "#fbfbf9"); v.addColorStop(0.45, "#d9d9d6"); v.addColorStop(0.55, "#8d8e8b"); v.addColorStop(1, "#3d3e3c");
  g.fillStyle = v; g.fillRect(0, 0, 512, 256);
  for (const [x, w] of [[120, 26], [330, 14]]) { const h = g.createLinearGradient(x - w, 0, x + w, 0); h.addColorStop(0, "rgba(255,255,255,0)"); h.addColorStop(0.5, "rgba(255,255,255,0.95)"); h.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = h; g.fillRect(x - w, 0, 2 * w, 200); }
  reflexoEspelho = new THREE.CanvasTexture(c);
  reflexoEspelho.mapping = THREE.EquirectangularReflectionMapping; reflexoEspelho.colorSpace = THREE.SRGBColorSpace;
  return reflexoEspelho;
}
/** O material do espelho (genéricos e mockups de reserva): prata neutra, metálica e lisa, com o reflexo falso acima. */
export function criarMaterialEspelho(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: "#f4f4f2", roughness: 0.02, metalness: 1, envMapIntensity: 1.15 });
  const t = texturaReflexoEspelho();
  if (t) m.envMap = t;
  return m;
}

/* ------------------------------------------------------------------ genéricos por categoria (categoriasGlb.ts) */
/** Os materiais dos genéricos: `corpo` leva a cor e o acabamento do produto; os outros são fixos. */
export function materiaisGenericos(cor: string, acab?: { metalness: number; roughness: number }): Record<MaterialGlb, THREE.Material> {
  return nomearMateriais({
    corpo: new THREE.MeshStandardMaterial({ color: cor, roughness: acab?.roughness ?? 0.4, metalness: acab?.metalness ?? 0 }),
    branco: new THREE.MeshStandardMaterial({ color: "#f7f7f5", roughness: 0.22 }),
    metal: new THREE.MeshStandardMaterial({ color: "#c9ced1", roughness: 0.2, metalness: 1 }),
    // vidro claro neutro (resguardo, portas de vidro) e espelho prateado neutro: sem tom azulado; o reflexo é o do ambiente de estúdio (neutro)
    vidro: new THREE.MeshPhysicalMaterial({ color: "#e9ecea", roughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false }),
    espelho: criarMaterialEspelho(),
    escuro: new THREE.MeshStandardMaterial({ color: "#2b2f33", roughness: 0.6 }),
    interior: new THREE.MeshStandardMaterial({ color: "#e3e9eb", roughness: 0.3 }),
    // vidro escuro com reflexo (forno, placa), plástico dos painéis e botões, a luz dos mostradores, a água/fundo das louças
    vidroEscuro: new THREE.MeshPhysicalMaterial({ color: "#14181b", roughness: 0.08, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }),
    plastico: new THREE.MeshStandardMaterial({ color: "#2a2d30", roughness: 0.55 }),
    luz: new THREE.MeshStandardMaterial({ color: "#9fe3ff", emissive: "#6fd0ff", emissiveIntensity: 0.9, roughness: 0.3 }),
    agua: new THREE.MeshPhysicalMaterial({ color: "#b9d3db", roughness: 0.05, transmission: 0, clearcoat: 1, opacity: 0.85, transparent: true }),
  });
}
/** As formas unitárias (centradas, de lado 1), as mesmas do gerador dos GLB; partilhadas por todas as peças e nunca libertadas (são 4). */
const formasUnitarias = new Map<FormaGlb, THREE.BufferGeometry>();
function formaUnitaria(f: FormaGlb): THREE.BufferGeometry {
  const tida = formasUnitarias.get(f);
  if (tida) return tida;
  const g = f === "caixa" ? new THREE.BoxGeometry(1, 1, 1) : f === "caixaR" ? new RoundedBoxGeometry(1, 1, 1, 2, 0.12) : f === "cilindro" ? new THREE.CylinderGeometry(0.5, 0.5, 1, 24) : new THREE.SphereGeometry(0.5, 20, 12);
  formasUnitarias.set(f, g);
  return g;
}
/**
 * Uma parte marcada `emRuntime` que o GLB (gerado antes dela) não tem: constrói-se aqui, com a forma unitária e o material da parte. Assim uma
 * parte nova de uma categoria antiga (os pés do móvel de lavatório) não obriga a refazer o GLB. Qualquer outra parte em falta continua a ser erro.
 */
function parteConstruida(parte: CategoriaGlb["partes"][number], mats: Readonly<Record<MaterialGlb, THREE.Material>>): THREE.Mesh {
  const m = new THREE.Mesh(formaUnitaria(parte.forma), mats[parte.mat]);
  m.name = parte.nome; m.userData.material = parte.mat; m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** Monta o genérico de uma categoria: cada parte (nó do GLB) vai para a posição e a escala que a tabela dá para estas medidas e opções. */
export function montarGenerico(cena: THREE.Object3D, c: CategoriaGlb, p: ParamsGenerico, cor: string, acab?: { metalness: number; roughness: number }): ModeloMontado {
  const mats = materiaisGenericos(cor, acab), grupo = vestir(cena, mats);
  for (const parte of c.partes) {
    let no = noDaParte(grupo, parte.nome);
    if (!no && parte.emRuntime) { no = parteConstruida(parte, mats); grupo.add(no); }
    if (!no) throw new Error(`O GLB genérico «${c.id}» não tem a parte «${parte.nome}»`);
    const k = parte.colocar(p);
    no.position.set(...k.pos); no.scale.set(...k.esc); no.rotation.set(...(k.rot ?? [0, 0, 0]));
    no.visible = parte.ver ? parte.ver(p) : true;
  }
  return { grupo, libertar: () => Object.values(mats).forEach((m) => m.dispose()) };
}

/** Monta um modelo do HTML a partir do GLB, com os materiais do acabamento e as opções da peça. Em mm, como o construtor procedural. */
export function montarModelo(familia: FamiliaGlb, cena: THREE.Object3D, modelo: string, acab: string, o: OpcoesGlb = {}): ModeloMontado {
  if (familia === "torneira") {
    const mats = materiaisDaTorneira(modelo as ModeloTorneira, acab), grupo = vestir(cena, { ...mats });
    const bica = grupo.getObjectByName("bica"), cabeca = grupo.getObjectByName("cabeca");
    if (bica) bica.rotation.y = ((o.bica ?? 0) * Math.PI) / 180;
    const geos: THREE.BufferGeometry[] = [];
    if (bica && cabeca && o.extraido) {
      const [dx, dy, dz] = cabeca.userData.dock as number[], [rx, ry, rz] = cabeca.userData.direction as number[];
      const fx = criarFlexivel(mats, bica, "");
      aplicarExtracao({ dock: V(dx, dy, dz), direction: V(rx, ry, rz), head: cabeca as THREE.Group, ...fx }, 1);
      geos.push(fx.core.geometry, fx.spiral.geometry);
    }
    return { grupo, libertar: () => { geos.forEach((g) => g.dispose()); Object.values(mats).forEach((m) => m.dispose()); } };
  }
  const mats = familia === "lava_loica" ? materiaisDaLavaLoica(modelo, acab) : materiaisDaPlaca(modelo, acab), grupo = vestir(cena, { ...mats });
  if (familia === "lava_loica") {
    const tampas = grupo.getObjectByName("tampas");
    if (tampas) tampas.visible = !o.tampas;
    // como o construtor: só a Keran tem escorredor reversível (a lava-loiça roda meia volta)
    if (o.reverso && KERAN_SPECS.some((s) => s.id === modelo)) grupo.rotation.y = Math.PI;
  }
  return { grupo, libertar: () => Object.values(mats).forEach((m) => m.dispose()) };
}
