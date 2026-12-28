// O mapa vivo: ruas e prédios verdadeiros, e uma coluna de luz em cada edifício que cuidamos. A altura e a cor dizem o que lá se passa nesse minuto.
// Carregado à parte (a biblioteca do mapa só chega a quem abre esta vista).
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Map as Mapa, Marker, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { METROS_PIXEL, ceuDoMapa, coresDaHora, estiloDoMapa, pinturas, roda } from "./estiloMapa";
import { caixaDe } from "./regrasAoVivo";

setWorkerUrl(workerUrl);

export interface PontoMapa { id: string; lat: number; lng: number }
/** `altura` em pixels, `cor` em hexadecimal, `vivo`: está lá alguém (dá ondas), `brilho`: a luz no chão, de 0 a 1. */
export interface AspetoPonto { altura: number; cor: string; vivo: boolean; brilho: number }
/** O que tapa o mapa; `cartao`: até onde vai o cartão das horas, que só conta ao ver um edifício de perto. */
export interface Margens { top: number; right: number; bottom: number; left: number; cartao: number }
export interface ComandosMapa { voar: (id: string) => void; enquadrar: (ids: readonly string[], devagar?: boolean) => void; aproximar: (n: number) => void }
export interface PropsMapa {
  pontos: readonly PontoMapa[]; aspetos: ReadonlyMap<string, AspetoPonto>; minutos: number; margens: Margens; /** A câmara dá a volta devagar. */ rodar: boolean; /** No telemóvel, um dedo rola a página e dois mexem no mapa. */ doisDedos: boolean;
  etiquetas: readonly { id: string; conteudo: ReactNode }[]; aoTocar: (id: string | null) => void; aoPassar: (id: string | null) => void; aoFalhar: (o: "mapa" | "ruas" | null) => void; /** A apresentar: sem nomes de ruas nem de bairros, que davam a morada de um cliente escondido. */ discreto: boolean; aoAbrir: () => void;
}
const PORTUGAL: [number, number] = [-8.6, 39.4], INCLINACAO = 56, RUMO = -18;
const calmo = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const TEXTOS = { "CooperativeGesturesHandler.MobileHelpText": "Usa dois dedos para mexer no mapa", "CooperativeGesturesHandler.WindowsHelpText": "Usa Ctrl e a roda do rato para aproximar", "CooperativeGesturesHandler.MacHelpText": "Usa ⌘ e a roda do rato para aproximar", "Map.Title": "Mapa" };

const MapaVivo = forwardRef<ComandosMapa, PropsMapa>(function MapaVivo(p, ref) {
  const caixa = useRef<HTMLDivElement>(null), mapa = useRef<Mapa | null>(null), [pronto, setPronto] = useState(false), agora = useRef(p), alturas = useRef(new Map<string, number>()), escala = useRef(0), pedido = useRef<(() => void) | null>(null);
  agora.current = p;

  useEffect(() => {
    let m: Mapa; const quieto = calmo();
    try {
      m = new Mapa({ container: caixa.current!, style: estiloDoMapa(coresDaHora(agora.current.minutos)), center: PORTUGAL, zoom: 5.7, pitch: 0, maxPitch: 72, minZoom: 4.5, maxZoom: 18.5, attributionControl: false, cooperativeGestures: agora.current.doisDedos, locale: TEXTOS, fadeDuration: 200 });
    } catch { agora.current.aoFalhar("mapa"); return; }
    mapa.current = m;
    let ruasMal = false, ruasBem = false, fim = false, frame = 0, antes = performance.now(), onda = 0, mostrava = false;
    m.on("error", (e) => { const x = e as unknown as { sourceId?: string; error?: { message?: string } }; const dasRuas = (x.sourceId === "ruas" || /openfreemap/.test(x.error?.message ?? "")); if (!dasRuas) console.error("Mapa ao vivo:", x.error?.message ?? e); else if (!ruasMal && !ruasBem) { ruasMal = true; agora.current.aoFalhar("ruas"); } });
    // basta um bocado do mapa chegar: uma falha solta não é «sem ruas»
    m.on("sourcedata", (e) => { const x = e as unknown as { sourceId?: string; tile?: { state?: string } }; if (ruasBem || x.sourceId !== "ruas" || x.tile?.state !== "loaded") return; ruasBem = true; if (ruasMal) agora.current.aoFalhar(null); });
    m.once("style.load", () => { if (fim) return; setPronto(true); agora.current.aoAbrir(); });
    // toca-se na luz ou no chão à volta: conta o mais perto do dedo, a contar com a altura da coluna
    const perto = (x: number, y: number): string | null => {
      let melhor: string | null = null, d = 30;
      for (const q of agora.current.pontos) { const s = m.project([q.lng, q.lat]), h = (alturas.current.get(q.id) ?? 0) * Math.sin((m.getPitch() * Math.PI) / 180), dy = y > s.y ? y - s.y : y < s.y - h ? s.y - h - y : 0, k = Math.hypot(x - s.x, dy); if (k < d) { d = k; melhor = q.id; } }
      return melhor;
    };
    m.on("click", (e) => agora.current.aoTocar(perto(e.point.x, e.point.y)));
    let passa: string | null = null; const passar = (id: string | null) => { if (id === passa) return; passa = id; m.getCanvas().style.cursor = id ? "pointer" : ""; agora.current.aoPassar(id); };
    m.on("mousemove", (e) => passar(perto(e.point.x, e.point.y))); m.on("mouseout", () => passar(null));
    m.on("zoom", () => { if (Math.abs(m.getZoom() - escala.current) > 0.12) desenharLuzes(m, agora.current.pontos, escala); });

    const passo = (t: number) => {
      if (fim) return;
      frame = requestAnimationFrame(passo);
      const dt = Math.min(0.1, (t - antes) / 1000); antes = t;
      if (!m.getSource("luzes")) return;
      const a = agora.current; let vivos = false;
      for (const q of a.pontos) {
        const x = a.aspetos.get(q.id); if (!x) continue;
        vivos ||= x.vivo;
        const h = alturas.current.get(q.id) ?? 0, nova = quieto ? x.altura : Math.abs(x.altura - h) < 0.4 ? x.altura : h + (x.altura - h) * Math.min(1, dt * 5);
        if (nova !== h) { alturas.current.set(q.id, nova); m.setFeatureState({ source: "luzes", id: q.id }, { h: nova }); }
      }
      if (!quieto && t - onda > 40 && (vivos || mostrava)) {
        onda = t; mostrava = vivos;
        for (const [i, id] of ["onda-1", "onda-2"].entries()) { const f = (t / 2200 + i / 2) % 1, z = Math.min(1.5, Math.max(0.5, (m.getZoom() - 6) / 7)); m.setPaintProperty(id, "circle-radius", 6 + f * 34 * z); m.setPaintProperty(id, "circle-stroke-opacity", ["*", ["coalesce", ["feature-state", "v"], 0], (1 - f) * 0.85]); }
      }
      if (a.rodar && !quieto && !m.isMoving()) m.setBearing(m.getBearing() + dt * 1.6);
    };
    frame = requestAnimationFrame(passo);
    return () => { fim = true; cancelAnimationFrame(frame); mapa.current = null; setPronto(false); m.remove(); };
  }, []);

  // os pontos
  useEffect(() => {
    const m = mapa.current; if (!pronto || !m) return;
    (m.getSource("pontos") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: p.pontos.map((q) => ({ type: "Feature", properties: { id: q.id }, geometry: { type: "Point", coordinates: [q.lng, q.lat] } })) });
    desenharLuzes(m, p.pontos, escala);
    pedido.current?.();
  }, [pronto, p.pontos]);
  // a cor e o brilho de cada um
  useEffect(() => {
    const m = mapa.current; if (!pronto || !m) return;
    for (const [id, x] of p.aspetos) {
      m.setFeatureState({ source: "pontos", id }, { c: x.cor, o: x.brilho, r: x.vivo ? 34 : 15, v: x.vivo ? 1 : 0 });
      m.setFeatureState({ source: "luzes", id }, { c: x.cor });
    }
  }, [pronto, p.aspetos, p.pontos]);
  // a hora do dia, de seis em seis minutos (as cores deslizam entre uma e outra)
  const hora = Math.round(p.minutos / 6) * 6;
  useEffect(() => {
    const m = mapa.current; if (!pronto || !m) return;
    const c = coresDaHora(hora);
    for (const [camada, k, v] of pinturas(c)) m.setPaintProperty(camada, k as never, v as never);
    m.setSky(ceuDoMapa(c)); m.setLight({ anchor: "map", color: "#ffffff", intensity: 0.28 - c.noite * 0.12, position: [1.3, 90 + (hora / 1440) * 240, 40] });
  }, [pronto, hora]);
  useEffect(() => { const m = mapa.current; if (!pronto || !m) return; for (const id of ["nome-rua", "nome-bairro"]) m.setLayoutProperty(id, "visibility", p.discreto ? "none" : "visible"); }, [pronto, p.discreto]);
  useEffect(() => { const g = mapa.current?.cooperativeGestures; if (!g) return; if (p.doisDedos) g.enable(); else g.disable(); }, [p.doisDedos, pronto]);

  useImperativeHandle(ref, () => {
    const parte = (devagar: boolean) => ({ duration: calmo() ? 0 : devagar ? 5200 : 2400, essential: false });
    const enquadrar = (ids: readonly string[], devagar = false) => {
      const m = mapa.current, l = agora.current.pontos.filter((q) => ids.includes(q.id)), c = caixaDe(l); if (!m || !c) { pedido.current = () => { pedido.current = null; enquadrar(ids, devagar); }; return; }
      pedido.current = null; m.resize();
      // o painel, o relógio e a linha do dia tapam o mapa: nunca se pede mais margem do que o ecrã tem
      const { clientWidth: w, clientHeight: h } = m.getContainer(), t = agora.current.margens, poucos = l.length <= 12, g = poucos ? { ...t, left: Math.max(t.left, t.cartao) } : t, k = Math.min(1, (w * 0.7) / (g.left + g.right || 1), (h * 0.7) / (g.top + g.bottom || 1)), padding = { top: g.top * k, bottom: g.bottom * k, left: g.left * k, right: g.right * k };
      const cam = m.cameraForBounds([[c.o, c.s], [c.e, c.n]], { padding, bearing: RUMO, maxZoom: 15.2 }); if (!cam) return;
      // visto de lado, o mapa encolhe na altura: pode chegar-se mais perto do que visto de cima
      const longe = (cam.zoom ?? 0) < 8;
      m.flyTo({ center: [(c.o + c.e) / 2, (c.s + c.n) / 2], zoom: (cam.zoom ?? 11) + (longe || poucos ? 0 : 0.35), offset: [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2], pitch: longe ? 30 : INCLINACAO, bearing: RUMO, curve: 1.35, ...parte(devagar) });
    };
    return {
      enquadrar,
      voar: (id) => { const m = mapa.current, q = agora.current.pontos.find((x) => x.id === id), g = agora.current.margens; if (m && q) m.flyTo({ center: [q.lng, q.lat], zoom: Math.max(16.1, m.getZoom()), pitch: 62, bearing: m.getBearing() + 28, offset: [(g.cartao - g.right) / 2, (g.top - g.bottom) / 2 + 60], curve: 1.3, ...parte(false) }); },
      aproximar: (n) => { mapa.current?.easeTo({ zoom: mapa.current.getZoom() + n, duration: calmo() ? 0 : 350 }); },
    };
  }, []);

  const onde = useMemo(() => new Map(p.pontos.map((q) => [q.id, q])), [p.pontos]);
  return (
    <>
      {/* sem `absolute`: a folha de estilos do mapa manda na posição */}
      <div ref={caixa} className="h-full w-full" />
      {pronto && mapa.current ? p.etiquetas.map((e) => { const q = onde.get(e.id); return q ? <Etiqueta key={e.id} mapa={mapa.current!} lat={q.lat} lng={q.lng}>{e.conteudo}</Etiqueta> : null; }) : null}
    </>
  );
});
export default MapaVivo;

/** As colunas têm sempre a mesma largura no ecrã: ao aproximar, o círculo de base volta a fazer-se. */
function desenharLuzes(m: Mapa, pontos: readonly PontoMapa[], escala: { current: number }) {
  const s = m.getSource("luzes") as GeoJSONSource | undefined; if (!s) return;
  const z = m.getZoom(), raio = (METROS_PIXEL / 2 ** z) * Math.min(9, Math.max(3.2, (z - 5) * 0.75)); escala.current = z;
  s.setData({ type: "FeatureCollection", features: pontos.map((q) => ({ type: "Feature", properties: { id: q.id }, geometry: { type: "Polygon", coordinates: [roda(q.lng, q.lat, raio)] } })) });
}

function Etiqueta({ mapa, lat, lng, children }: { mapa: Mapa; lat: number; lng: number; children: ReactNode }) {
  const [el] = useState(() => { const d = document.createElement("div"); d.style.pointerEvents = "none"; return d; });
  useEffect(() => { const m = new Marker({ element: el, anchor: "bottom" }).setLngLat([lng, lat]).addTo(mapa); el.removeAttribute("role"); el.removeAttribute("aria-label"); el.removeAttribute("tabindex"); return () => { m.remove(); }; }, [el, mapa, lat, lng]);
  return createPortal(children, el);
}
