// BMG-Services (fase 1): o estado dos controlos da maquete 3D (vista, hora do dia, corte, explodir, raio-X, apresentação e qualidade)
// e as contas que dependem do edifício (dimensões, âncoras dos espaços, luz do dia). Sem three.js: serve a MaqueteEdificio
// (carregada à parte). A qualidade escolhida fica guardada no navegador (qualidadeInicial/definirQualidade do protótipo).
import { useMemo, useState } from "react";
import { ancoras, dimensoes, type EdificioMaquete, type EspacoMaquete, type Vista } from "./geometria";
import { horaAgora, LISBOA, luzDoDia } from "./sol";

export type Qualidade = "alta" | "media" | "baixa";
export const QUALIDADES: readonly { v: Qualidade; l: string }[] = [{ v: "alta", l: "Alta" }, { v: "media", l: "Média" }, { v: "baixa", l: "Baixa" }];
export const CHAVE_QUALIDADE = "bmg.maquete.qualidade";

const eMovel = (): boolean => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches && Math.min(window.innerWidth, window.innerHeight) < 820;

/** A qualidade guardada; sem escolha: Alta (Baixa nos telemóveis), marcada como automática. */
export function qualidadeInicial(): { q: Qualidade; auto: boolean } {
  let q: string | null = null;
  try { q = localStorage.getItem(CHAVE_QUALIDADE); } catch { q = null; }
  return q === "alta" || q === "media" || q === "baixa" ? { q, auto: false } : { q: eMovel() ? "baixa" : "alta", auto: true };
}

export function useMaquete3D(edificio: EdificioMaquete, espacos: readonly EspacoMaquete[]) {
  const [vista, setVista] = useState<{ tipo: Vista; n: number }>({ tipo: "geral", n: 0 });
  const [hora, setHora] = useState(() => horaAgora());
  const [corte, setCorte] = useState<number | null>(null);
  const [explodir, setExplodir] = useState(false);
  const [raioX, setRaioX] = useState(false);
  const [apresentacao, setApresentacao] = useState(false);
  const [qual, setQual] = useState(qualidadeInicial);

  const d = useMemo(() => dimensoes(edificio), [edificio]);
  const ancs = useMemo(() => ancoras(d, espacos), [d, espacos]);
  const lat = Number.isFinite(edificio.lat ?? NaN) ? (edificio.lat as number) : LISBOA.lat;
  const lng = Number.isFinite(edificio.lng ?? NaN) ? (edificio.lng as number) : LISBOA.lng;
  const luz = useMemo(() => luzDoDia(hora, lat, lng), [hora, lat, lng]);

  return {
    d, ancoras: ancs, luz,
    vista, verVista: (tipo: Vista) => { setApresentacao(false); setVista((v) => ({ tipo, n: v.n + 1 })); },
    hora, setHora, agora: () => setHora(horaAgora()),
    corte, setCorte,
    explodir, setExplodir: (v: boolean) => { setExplodir(v); if (v) setVista((x) => ({ tipo: "geral", n: x.n + 1 })); },
    raioX, setRaioX,
    apresentacao, setApresentacao,
    qualidade: qual.q, qualidadeAuto: qual.auto,
    setQualidade: (q: Qualidade) => {
      try { localStorage.setItem(CHAVE_QUALIDADE, q); } catch { /* sem localStorage */ }
      setQual({ q, auto: false });
    },
  };
}
