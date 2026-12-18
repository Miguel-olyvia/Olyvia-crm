// 18/12: a câmara da app, tirada de HojeTecnico.tsx para servir também a «Área do técnico» dos Edifícios (BMG). Sem mudanças.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/* ------------------------------------------------------------------ a câmara na app (21/10) */
/** Há câmara ao vivo? (precisa de https ou localhost; sem ela, o botão abre a câmara do telemóvel pelo seletor de ficheiros) */
export const temCamara = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

/** A câmara dentro da app: vê-se o que se vai fotografar, tira-se num toque (várias seguidas) e volta-se ao registo. */
export function Camara({ titulo, fechar, tirar, semCamara }: { titulo: string; fechar: () => void; tirar: (dataUrl: string) => void; semCamara: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [pronta, setPronta] = useState(false);
  const [flash, setFlash] = useState(0);
  const [n, setN] = useState(0);
  useEffect(() => {
    let fluxo: MediaStream | null = null, vivo = true;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false })
      .then((s) => {
        if (!vivo) { s.getTracks().forEach((x) => x.stop()); return; }
        fluxo = s;
        if (video.current) { video.current.srcObject = s; void video.current.play().then(() => setPronta(true)).catch(() => setPronta(true)); }
      })
      .catch(() => { if (vivo) semCamara(); });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    window.addEventListener("keydown", esc);
    return () => { vivo = false; fluxo?.getTracks().forEach((x) => x.stop()); window.removeEventListener("keydown", esc); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const disparar = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    // 20/11 (auditoria, Lote 3): até 1600 px, como as fotografias da visita (é prova para o auto de receção); sem a base, reduz-se ao juntar
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    tirar(c.toDataURL("image/jpeg", 0.8));
    setN((x) => x + 1); setFlash((x) => x + 1);
  };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Câmara" className="fixed inset-0 z-[1000] flex flex-col bg-black text-white animate-in fade-in-0">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <p className="min-w-0 truncate text-[15px]"><span className="text-white/70">Fotografia de</span> {titulo}</p>
        <button type="button" onClick={fechar} aria-label="Fechar a câmara" className="grid h-11 w-11 place-items-center rounded-full bg-white/15 hover:bg-white/25"><X className="h-5 w-5" /></button>
      </div>
      <div className="relative min-h-0 flex-1">
        <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-contain" />
        {!pronta && <p className="absolute inset-0 grid place-items-center text-white/70">A abrir a câmara…</p>}
        {flash > 0 && <span key={flash} className="pointer-events-none absolute inset-0 bg-white animate-out fade-out-0 duration-300 fill-mode-forwards" aria-hidden="true" />}
      </div>
      <div className="flex items-center justify-between px-6 pb-8 pt-4">
        <span className="w-24 text-sm text-white/80">{n ? `${n} ${n === 1 ? "tirada" : "tiradas"}` : ""}</span>
        <button type="button" onClick={disparar} disabled={!pronta} aria-label="Tirar a fotografia"
          className="grid h-20 w-20 place-items-center rounded-full border-4 border-white transition-transform active:scale-90 disabled:opacity-40"><span className="h-16 w-16 rounded-full bg-white" /></button>
        <button type="button" onClick={fechar} className="w-24 text-right text-[15px] font-semibold">{n ? "Concluído" : "Cancelar"}</button>
      </div>
    </div>,
    document.body,
  );
}
