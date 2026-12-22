// BMG Services, o Mundo: o modelo que veio do levantamento (um .glb feito com vídeo e fotografias do sítio). Só para ver: roda-se e
// aproxima-se. Se o ficheiro não abrir, quem o mostra fica a saber.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { carregadorGlb } from "./motor/pecas";

export default function ModeloLevantamento({ url, nome, aoFalhar }: { url: string; nome: string; aoFalhar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null), falhou = useRef(aoFalhar), [pronto, setPronto] = useState(false); falhou.current = aoFalhar;
  useEffect(() => {
    const div = caixa.current; if (!div) return; let vivo = true, r: THREE.WebGLRenderer; setPronto(false);
    try { r = new THREE.WebGLRenderer({ antialias: true }); } catch { falhou.current(); return; }
    r.setPixelRatio(Math.min(2, devicePixelRatio)); div.appendChild(r.domElement); Object.assign(r.domElement.style, { width: "100%", height: "100%", display: "block" });
    const cena = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 1, 0.05, 2000), ctl = new OrbitControls(cam, r.domElement); cena.background = new THREE.Color("#E8DFD0"); cena.add(new THREE.HemisphereLight("#fff", "#C9B79F", 2)); const sol = new THREE.DirectionalLight("#FFF3DE", 2); sol.position.set(5, 10, 6); cena.add(sol);
    ctl.enableDamping = true; ctl.maxPolarAngle = 1.5; let q = 0; const passo = () => { q = 0; if (ctl.update()) pedir(); r.render(cena, cam); }, pedir = () => { if (vivo && !q) q = requestAnimationFrame(passo); }; ctl.addEventListener("change", pedir);
    const medir = () => { const w = Math.max(1, div.clientWidth), h = Math.max(1, div.clientHeight); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); pedir(); }, o = new ResizeObserver(medir); o.observe(div); medir();
    carregadorGlb().loadAsync(url).then((g) => {
      if (!vivo) return; const b = new THREE.Box3().setFromObject(g.scene), c = b.getCenter(new THREE.Vector3()), t = b.getSize(new THREE.Vector3()).length() || 1; cena.add(g.scene); ctl.target.copy(c); cam.near = t / 500; cam.far = t * 20; cam.position.set(c.x + t * 0.7, c.y + t * 0.6, c.z + t * 0.8); cam.updateProjectionMatrix(); setPronto(true); pedir();
    }, (e: unknown) => { if (!vivo) return; console.warn("BMG 3D: o modelo do levantamento não abriu.", e); falhou.current(); });
    return () => { vivo = false; cancelAnimationFrame(q); o.disconnect(); ctl.dispose(); cena.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((k) => { Object.values(k).forEach((v) => { if (v instanceof THREE.Texture) v.dispose(); }); k.dispose(); }); } }); r.dispose(); r.forceContextLoss(); r.domElement.remove(); };
  }, [url]);
  return <div className="relative h-full w-full"><div ref={caixa} role="img" aria-label={`Modelo do levantamento, ${nome}`} className="h-full w-full" />{pronto ? null : <p role="status" className="absolute inset-0 grid place-items-center text-sm">A abrir o levantamento…</p>}</div>;
}
