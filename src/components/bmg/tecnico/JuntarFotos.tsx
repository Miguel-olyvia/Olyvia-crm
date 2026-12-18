// BMG-Services (18/12): as fotografias de um registo da área do técnico (opcionais). A câmara é a da app (emylia/Camara, a mesma do
// Hoje do técnico de obra); sem câmara ao vivo, o seletor de ficheiros abre a câmara do telemóvel. As escolhidas ficam numa fila local
// (pré-visualização) e só carregam ao gravar (useAreaTecnico). JPEG, PNG ou WebP até 25 MB (validarFicheiroFoto).
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Camara, temCamara } from "@/emylia/Camara";
import { validarFicheiroFoto } from "@/hooks/bmg/useFotos";
import { ficheiroDeDataUrl } from "@/hooks/bmg/useAreaTecnico";

/** Máximo de fotografias por registo. */
export const MAX_FOTOS_REGISTO = 10;

interface Foto { id: number; f: File; url: string }
let seq = 0;
const urlLocal = (f: File) => (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : "");
const libertar = (u: string) => { if (u && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(u); };

export function JuntarFotos({ titulo, ficheiros, aoMudar, desativado }: { titulo: string; ficheiros: File[]; aoMudar: (f: File[]) => void; desativado?: boolean }) {
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [erro, setErro] = useState("");
  const [camara, setCamara] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const atuais = useRef<Foto[]>([]);
  atuais.current = fotos;
  // os ficheiros vêm de fora (limpos ao gravar): a fila segue-os
  useEffect(() => {
    if (!ficheiros.length && fotos.length) { fotos.forEach((x) => libertar(x.url)); setFotos([]); }
  }, [ficheiros.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => atuais.current.forEach((x) => libertar(x.url)), []);

  const juntar = (novos: File[]) => {
    const recusas: string[] = [];
    const aceites: Foto[] = [];
    for (const f of novos) {
      if (atuais.current.length + aceites.length >= MAX_FOTOS_REGISTO) { recusas.push(`No máximo ${MAX_FOTOS_REGISTO} fotografias por registo.`); break; }
      const e = validarFicheiroFoto(f);
      if (e) recusas.push(e); else aceites.push({ id: ++seq, f, url: urlLocal(f) });
    }
    setErro(recusas[0] ?? "");
    if (!aceites.length) return;
    const lista = [...atuais.current, ...aceites];
    atuais.current = lista;
    setFotos(lista);
    aoMudar(lista.map((x) => x.f));
  };
  const tirar = (id: number) => {
    const fora = fotos.find((x) => x.id === id);
    if (fora) libertar(fora.url);
    const lista = fotos.filter((x) => x.id !== id);
    setFotos(lista);
    aoMudar(lista.map((x) => x.f));
  };
  const cheio = fotos.length >= MAX_FOTOS_REGISTO;

  return (
    <div>
      <p className="text-sm font-medium text-muted-foreground">Fotografias <span className="font-normal">(opcional, até {MAX_FOTOS_REGISTO})</span></p>
      {camara && (
        <Camara titulo={titulo} fechar={() => setCamara(false)} tirar={(u) => juntar([ficheiroDeDataUrl(u)])}
          semCamara={() => { setCamara(false); input.current?.click(); }} />
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {fotos.map((x, k) => (
          <span key={x.id} className="relative motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
            {x.url
              ? <img src={x.url} alt={`Fotografia ${k + 1}`} width={112} height={80} className="h-20 w-28 rounded-lg border border-border object-cover" />
              : <span className="grid h-20 w-28 place-items-center rounded-lg border border-border bg-muted text-xs text-muted-foreground">{x.f.name}</span>}
            <button type="button" aria-label={`Tirar a fotografia ${k + 1}`} disabled={desativado} onClick={() => tirar(x.id)}
              className="absolute -right-4 -top-4 grid h-11 w-11 place-items-center">
              <span className="grid h-7 w-7 place-items-center rounded-full border border-border bg-card shadow"><X className="h-3.5 w-3.5" aria-hidden="true" /></span>
            </button>
          </span>
        ))}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple className="sr-only" aria-label="Escolher fotografias"
          onChange={(e) => { juntar(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        <Button type="button" variant="outline" className="min-h-12" disabled={cheio || desativado} onClick={() => (temCamara() ? setCamara(true) : input.current?.click())}>
          <Camera className="mr-1.5 h-4 w-4" aria-hidden="true" />Tirar fotografia
        </Button>
        {temCamara() && (
          <button type="button" disabled={cheio || desativado} onClick={() => input.current?.click()}
            className="inline-flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50">
            <ImagePlus className="h-4 w-4" aria-hidden="true" />Escolher da galeria
          </button>
        )}
      </div>
      {erro ? <p role="alert" className="mt-1.5 text-sm text-destructive">{erro}</p> : null}
    </div>
  );
}
