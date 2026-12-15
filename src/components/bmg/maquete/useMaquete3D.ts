// BMG-Services (fase 1): o estado dos controlos da maquete 3D (vista, hora do dia, corte, explodir, raio-X) e as contas que dependem
// do edifício (dimensões, âncoras dos espaços, luz do dia). Sem three.js: serve a MaqueteEdificio (carregada à parte).
import { useMemo, useState } from "react";
import { ancoras, dimensoes, type EdificioMaquete, type EspacoMaquete, type Vista } from "./geometria";
import { horaAgora, LISBOA, luzDoDia } from "./sol";

export function useMaquete3D(edificio: EdificioMaquete, espacos: readonly EspacoMaquete[]) {
  const [vista, setVista] = useState<{ tipo: Vista; n: number }>({ tipo: "geral", n: 0 });
  const [hora, setHora] = useState(() => horaAgora());
  const [corte, setCorte] = useState<number | null>(null);
  const [explodir, setExplodir] = useState(false);
  const [raioX, setRaioX] = useState(false);

  const d = useMemo(() => dimensoes(edificio), [edificio]);
  const ancs = useMemo(() => ancoras(d, espacos), [d, espacos]);
  const lat = Number.isFinite(edificio.lat ?? NaN) ? (edificio.lat as number) : LISBOA.lat;
  const lng = Number.isFinite(edificio.lng ?? NaN) ? (edificio.lng as number) : LISBOA.lng;
  const luz = useMemo(() => luzDoDia(hora, lat, lng), [hora, lat, lng]);

  return {
    d, ancoras: ancs, luz,
    vista, verVista: (tipo: Vista) => setVista((v) => ({ tipo, n: v.n + 1 })),
    hora, setHora, agora: () => setHora(horaAgora()),
    corte, setCorte,
    explodir, setExplodir: (v: boolean) => { setExplodir(v); if (v) setVista((x) => ({ tipo: "geral", n: x.n + 1 })); },
    raioX, setRaioX,
  };
}
