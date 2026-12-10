// 10/12/2026 (Rúben: «um botão no 3D da obra, "gerar 3D realista", liga ao Blender do meu PC e gera tudo, depois mostra em 360»).
// O visualizador das duas fotos 360 (equiretangulares, 2:1) que o Blender desenha: uma esfera vista por dentro. Arrasta-se com o dedo
// ou o rato para olhar à volta, a roda (ou dois dedos) aproxima, as setas também rodam. «Antes» e «Depois» trocam a foto sem mexer
// para onde se está a olhar. O three já vem com o 3D da obra; aqui carrega-se só quando a janela abre.
import { useEffect, useRef, useState } from "react";
import { Loader2, Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FotosRender } from "./renderReal";

type Lado = "antes" | "depois";
interface Motor { mostrar: (l: Lado) => void; rodar: (dLon: number, dLat: number) => void; zoom: (d: number) => void; destruir: () => void }

const FOV_MIN = 35, FOV_MAX = 110;
/** Ao abrir, mostra-se uns 85° de lado a lado, seja qual for o ecrã (num telemóvel ao alto, o ângulo vertical abre mais). */
const fovInicial = (aspeto: number) => Math.max(70, Math.min(105, (2 * Math.atan(Math.tan((42.5 * Math.PI) / 180) / aspeto) * 180) / Math.PI));

export function Panorama360({ fotos }: { fotos: FotosRender }) {
  const caixa = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLDivElement>(null);
  const motor = useRef<Motor | null>(null);
  const [lado, setLado] = useState<Lado>("depois");
  const [estado, setEstado] = useState<"a_carregar" | "pronto" | "erro_imagem" | "erro_webgl">("a_carregar");
  const [inteiro, setInteiro] = useState(false);
  const ladoRef = useRef(lado);
  ladoRef.current = lado;

  useEffect(() => {
    let vivo = true;
    let m: Motor | null = null;
    const limpar: Array<() => void> = []; // o que já se criou, para soltar se algo falhar a meio (os contextos WebGL são poucos)
    (async () => {
      let fase: "webgl" | "imagem" = "webgl";
      try {
        const THREE = await import("three");
        const el = tela.current;
        if (!vivo || !el) return;
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        limpar.push(() => { renderer.dispose(); renderer.domElement.remove(); });
        el.appendChild(renderer.domElement);
        renderer.domElement.style.display = "block";
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        const cena = new THREE.Scene();
        const camara = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
        const geo = new THREE.SphereGeometry(50, 96, 48);
        geo.scale(-1, 1, 1); // vista por dentro, sem ficar ao espelho
        const mat = new THREE.MeshBasicMaterial();
        limpar.push(() => { geo.dispose(); mat.dispose(); });
        cena.add(new THREE.Mesh(geo, mat));

        const carregar = (url: string) => new Promise<InstanceType<typeof THREE.Texture>>((ok, falha) => {
          const l = new THREE.TextureLoader();
          l.setCrossOrigin("anonymous");
          l.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); ok(t); }, undefined, falha);
        });
        fase = "imagem";
        const [tAntes, tDepois] = await Promise.all([carregar(fotos.antes), carregar(fotos.depois)]);
        limpar.push(() => { tAntes.dispose(); tDepois.dispose(); });
        if (!vivo) { limpar.forEach((f) => f()); return; }
        fase = "webgl";
        const tex = { antes: tAntes, depois: tDepois };

        // o meio da foto é para onde a câmara do Blender olhava (as peças): começa-se aí
        let lon = 180, lat = -8;
        const desenhar = () => {
          lat = Math.max(-85, Math.min(85, lat));
          const f = THREE.MathUtils.degToRad(90 - lat), t = THREE.MathUtils.degToRad(lon);
          camara.lookAt(Math.sin(f) * Math.cos(t), Math.cos(f), Math.sin(f) * Math.sin(t));
          renderer.render(cena, camara);
        };
        let primeiraVez = true;
        const medir = () => {
          const w = el.clientWidth, h = el.clientHeight;
          if (!w || !h) return;
          renderer.setSize(w, h, false);
          camara.aspect = w / h;
          if (primeiraVez) { camara.fov = fovInicial(w / h); primeiraVez = false; }
          camara.updateProjectionMatrix();
          desenhar();
        };
        const ro = new ResizeObserver(medir);
        ro.observe(el);

        // arrastar (um dedo ou o rato) e aproximar (dois dedos)
        const toques = new Map<number, { x: number; y: number }>();
        let distancia = 0;
        const graus = () => camara.fov / el.clientHeight; // um píxel de arrasto = o que um píxel mostra
        const baixo = (e: PointerEvent) => { el.setPointerCapture(e.pointerId); toques.set(e.pointerId, { x: e.clientX, y: e.clientY }); distancia = 0; };
        const mover = (e: PointerEvent) => {
          const antes = toques.get(e.pointerId);
          if (!antes) return;
          toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (toques.size === 1) {
            lon -= (e.clientX - antes.x) * graus();
            lat += (e.clientY - antes.y) * graus();
            desenhar();
          } else if (toques.size === 2) {
            const [a, b] = [...toques.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (distancia) { camara.fov = Math.max(FOV_MIN, Math.min(FOV_MAX, camara.fov * (distancia / d))); camara.updateProjectionMatrix(); desenhar(); }
            distancia = d;
          }
        };
        const cima = (e: PointerEvent) => { toques.delete(e.pointerId); distancia = 0; };
        const roda = (e: WheelEvent) => { e.preventDefault(); camara.fov = Math.max(FOV_MIN, Math.min(FOV_MAX, camara.fov + e.deltaY * 0.04)); camara.updateProjectionMatrix(); desenhar(); };
        el.addEventListener("pointerdown", baixo);
        el.addEventListener("pointermove", mover);
        el.addEventListener("pointerup", cima);
        el.addEventListener("pointercancel", cima);
        el.addEventListener("wheel", roda, { passive: false });

        mat.map = tex[ladoRef.current];
        mat.needsUpdate = true;
        medir();
        m = {
          mostrar: (l) => { mat.map = tex[l]; mat.needsUpdate = true; desenhar(); },
          rodar: (a, b) => { lon += a; lat += b; desenhar(); },
          zoom: (d) => { camara.fov = Math.max(FOV_MIN, Math.min(FOV_MAX, camara.fov + d)); camara.updateProjectionMatrix(); desenhar(); },
          destruir: () => {
            ro.disconnect();
            el.removeEventListener("pointerdown", baixo); el.removeEventListener("pointermove", mover);
            el.removeEventListener("pointerup", cima); el.removeEventListener("pointercancel", cima); el.removeEventListener("wheel", roda);
            limpar.forEach((f) => f());
          },
        };
        motor.current = m;
        setEstado("pronto");
      } catch (err) {
        console.error(`Panorama360: não abriu (${fase})`, err);
        limpar.forEach((f) => f());
        if (vivo) setEstado(fase === "imagem" ? "erro_imagem" : "erro_webgl");
      }
    })();
    return () => { vivo = false; motor.current = null; m?.destruir(); };
  }, [fotos.antes, fotos.depois]);

  useEffect(() => { motor.current?.mostrar(lado); }, [lado]);

  // ecrã inteiro: o do browser quando existe (no iPhone não há, fica a ocupar a janela)
  useEffect(() => {
    const f = () => setInteiro(document.fullscreenElement === caixa.current);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const alternarInteiro = () => {
    const c = caixa.current;
    if (!c) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (c.requestFullscreen) c.requestFullscreen().catch(() => setInteiro((v) => !v));
    else setInteiro((v) => !v);
  };

  const teclas = (e: React.KeyboardEvent) => {
    const passo = e.shiftKey ? 30 : 10;
    const m = motor.current;
    if (!m) return;
    const acoes: Record<string, () => void> = {
      ArrowLeft: () => m.rodar(-passo, 0), ArrowRight: () => m.rodar(passo, 0), ArrowUp: () => m.rodar(0, passo / 2), ArrowDown: () => m.rodar(0, -passo / 2),
      "+": () => m.zoom(-5), "=": () => m.zoom(-5), "-": () => m.zoom(5),
    };
    const a = acoes[e.key];
    if (a) { e.preventDefault(); a(); }
  };

  return (
    <div ref={caixa} className={inteiro ? "fixed inset-0 z-[100] flex flex-col bg-black" : "relative space-y-2"}>
      <div className={inteiro ? "relative min-h-0 flex-1" : "relative h-[min(62vh,560px)] min-h-[280px] w-full overflow-hidden rounded-xl bg-muted"}>
        <div ref={tela} tabIndex={0} onKeyDown={teclas} role="img"
          aria-label={`Vista 360 do ${lado === "antes" ? "antes, como está" : "depois, como vai ficar"}. Arraste para olhar à volta; as setas também rodam.`}
          className="absolute inset-0 cursor-grab touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing" />
        {estado === "a_carregar" && (
          <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-[15px] text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />A abrir a vista 360…
          </p>
        )}
        {estado === "erro_imagem" && <p role="alert" className="absolute inset-0 flex items-center justify-center px-6 text-center text-[15px] text-destructive">As imagens da vista 360 não abriram (o link pode ter expirado). Feche e volte a abrir esta janela.</p>}
        {estado === "erro_webgl" && <p role="alert" className="absolute inset-0 flex items-center justify-center px-6 text-center text-[15px] text-destructive">Este browser não conseguiu mostrar a vista 360 (sem 3D disponível).</p>}
        {estado === "pronto" && (
          <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
            {lado === "antes" ? "Antes: como está" : "Depois: como vai ficar"}
          </span>
        )}
        <Button type="button" size="icon" variant="secondary" onClick={alternarInteiro} className="absolute right-2 top-2 h-11 w-11 rounded-full bg-black/55 text-white hover:bg-black/70"
          aria-label={inteiro ? "Sair do ecrã inteiro" : "Ecrã inteiro"}>
          {inteiro ? <Minimize2 className="h-5 w-5" aria-hidden="true" /> : <Maximize2 className="h-5 w-5" aria-hidden="true" />}
        </Button>
      </div>
      <div className={`flex flex-wrap items-center gap-2 ${inteiro ? "justify-center p-3" : ""}`}>
        <div role="group" aria-label="Que vista mostrar" className="inline-flex rounded-full bg-muted p-1">
          {(["antes", "depois"] as const).map((l) => (
            <button key={l} type="button" aria-pressed={lado === l} onClick={() => setLado(l)}
              className={`min-h-11 rounded-full px-5 text-[15px] font-medium transition-colors ${lado === l ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
              {l === "antes" ? "Antes" : "Depois"}
            </button>
          ))}
        </div>
        {!inteiro && <span className="text-sm text-muted-foreground">Arraste para olhar à volta.</span>}
      </div>
    </div>
  );
}
