// BMG Services, o Mundo: as fotografias do catálogo, tiradas pelo mesmo desenho do mundo (o que se vê na prateleira é o que pousa).
// Uma máquina só, que revela uma de cada vez e guarda; fecha-se sozinha quando não há mais pedidos.
import * as THREE from "three";
import type { IdCorObjeto } from "../../tresd/regrasVariantes";
import { materialPeca, novosUniformes } from "./materiais";
import { Estante } from "./pecas";

const L = 176, prontas = new Map<string, string>(), espera = new Map<string, Set<(u: string) => void>>();
let maq: { r: THREE.WebGLRenderer; cena: THREE.Scene; cam: THREE.OrthographicCamera; mat: THREE.MeshStandardMaterial; matMapa: THREE.MeshStandardMaterial; est: Estante } | null = null, aAndar = false, fecho = 0;

function abrir() {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(L, L, false); r.toneMapping = THREE.NeutralToneMapping;
  const cena = new THREE.Scene(), sol = new THREE.DirectionalLight("#FFF3DE", 3); sol.position.set(2.2, 4, 3); cena.add(sol, new THREE.HemisphereLight("#E6EEFC", "#D3C4AC", 1.7));
  const u = novosUniformes(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50), matMapa = materialPeca(u, { value: 0 }); matMapa.customProgramCacheKey = () => "maquete-peca-mapa";
  return { r, cena, cam, mat: materialPeca(u, { value: 0 }), matMapa, est: new Estante(() => { void andar(); }) };
}
function tirar(k: string): boolean {
  const m = (maq ??= abrir()), [modelo, cor] = k.split("|") as [string, string], p = m.est.ver(modelo, (cor || null) as IdCorObjeto | null);
  if (p.reserva && m.est.aEspera) return false;
  if (p.mapa) { m.matMapa.map = p.mapa; m.matMapa.needsUpdate = true; }
  const malha = new THREE.Mesh(p.geo, p.mapa ? m.matMapa : m.mat); p.geo.computeBoundingBox();
  const b = p.geo.boundingBox!, c = b.getCenter(new THREE.Vector3()), d = new THREE.Vector3(0.75, 0.62, 1).normalize(); m.cena.add(malha);
  m.cam.position.copy(c).addScaledVector(d, 12); m.cam.up.set(0, 1, 0); m.cam.lookAt(c); m.cam.updateMatrixWorld();
  let e = 0.05; for (let i = 0; i < 8; i++) { const v = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.cam.matrixWorldInverse); e = Math.max(e, Math.abs(v.x), Math.abs(v.y)); }
  m.cam.left = m.cam.bottom = -e * 1.08; m.cam.right = m.cam.top = e * 1.08; m.cam.updateProjectionMatrix(); m.r.render(m.cena, m.cam); m.cena.remove(malha);
  const url = m.r.domElement.toDataURL("image/webp", 0.88); prontas.set(k, url); espera.get(k)?.forEach((f) => f(url)); espera.delete(k); return true;
}
async function andar() {
  if (aAndar) return; aAndar = true; window.clearTimeout(fecho);
  try { let n = 0; for (const k of [...espera.keys()]) { if (!espera.has(k)) continue; tirar(k); if (++n % 4 === 0) await new Promise((r) => requestAnimationFrame(r)); } }
  catch (e) { console.warn("BMG 3D: uma miniatura não saiu.", e instanceof Error ? e.message : e); }
  finally { aAndar = false; fecho = window.setTimeout(() => { if (!espera.size && maq) { maq.est.largar(); maq.mat.dispose(); maq.matMapa.dispose(); maq.r.dispose(); maq.r.forceContextLoss(); maq = null; } }, 8000); }
}
/** Pede a fotografia de um modelo. Chama `f` logo (se já existe) ou quando estiver pronta. Devolve o desistir. */
export function pedirMiniatura(modelo: string, cor: string | null, f: (url: string) => void): () => void {
  const k = `${modelo}|${cor ?? ""}`, ja = prontas.get(k);
  if (ja) { f(ja); return () => {}; }
  const l = espera.get(k) ?? new Set(); l.add(f); espera.set(k, l); void andar();
  return () => { l.delete(f); if (!l.size && espera.get(k) === l) espera.delete(k); };
}
export const miniaturaPronta = (modelo: string, cor: string | null = null) => prontas.get(`${modelo}|${cor ?? ""}`) ?? null;
