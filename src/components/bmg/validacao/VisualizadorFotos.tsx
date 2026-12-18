// BMG-Services (18/12): as fotografias de um registo feito (bucket privado bmg-fotos, URL assinado como na ocorrência): miniaturas
// e o visualizador em grande (lightbox) com anterior/seguinte, as setas do teclado e «n de N». As miniaturas a mais ficam num «+k».
import { useState, type KeyboardEvent } from "react";
import { Camera, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useUrlsAssinados } from "@/hooks/bmg/useFotos";

export function VisualizadorFotos({ caminhos, titulo, descricao, maximo = 4, tamanho = 72, className }: {
  caminhos: readonly string[] | null | undefined;
  /** O que se vê (ex.: «Limpeza do hall · República 50»). */
  titulo: string;
  descricao?: string;
  /** Quantas miniaturas antes do «+k». */
  maximo?: number;
  tamanho?: number;
  className?: string;
}) {
  const lista = (caminhos ?? []).filter(Boolean);
  const urls = useUrlsAssinados(lista);
  const [aVer, setAVer] = useState<number | null>(null);
  if (!lista.length) return null;
  const visiveis = lista.slice(0, maximo);
  const resto = lista.length - visiveis.length;
  const atual = aVer !== null ? lista[aVer] : undefined;
  const ir = (d: number) => setAVer((n) => (n === null ? 0 : Math.min(lista.length - 1, Math.max(0, n + d))));
  const teclas = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); ir(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); ir(-1); }
  };
  return (
    <>
      <ul className={cn("flex flex-wrap gap-2", className)} aria-label={`Fotografias (${lista.length})`}>
        {visiveis.map((c, i) => {
          const ultimo = i === visiveis.length - 1 && resto > 0;
          return (
            <li key={c}>
              <button type="button" onClick={() => setAVer(i)} data-foto=""
                aria-label={ultimo ? `Ver as ${lista.length} fotografias` : `Ver a fotografia ${i + 1} de ${lista.length} em grande`}
                className="group relative block overflow-hidden rounded-xl border bg-muted/40 outline-none transition-transform hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-[#4462ff] focus-visible:ring-offset-2"
                style={{ width: tamanho, height: tamanho, borderColor: "var(--bmg-line2, hsl(var(--border)))" }}>
                {urls[c] ? (
                  <img src={urls[c]} alt="" width={tamanho} height={tamanho} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                ) : <span className="grid h-full w-full place-items-center text-muted-foreground"><Camera className="h-4 w-4" aria-hidden="true" /></span>}
                {ultimo ? <span className="absolute inset-0 grid place-items-center bg-black/55 text-sm font-semibold text-white">+{resto}</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <Dialog open={atual !== undefined} onOpenChange={(a) => { if (!a) setAVer(null); }}>
        <DialogContent className="max-w-4xl" closeLabel="Fechar a fotografia" onKeyDown={teclas}>
          {atual !== undefined ? (
            <>
              <DialogHeader>
                <DialogTitle>{titulo}</DialogTitle>
                <DialogDescription>{`Fotografia ${aVer! + 1} de ${lista.length}`}{descricao ? ` · ${descricao}` : ""}</DialogDescription>
              </DialogHeader>
              <div className="relative overflow-hidden rounded-2xl bg-neutral-950">
                {urls[atual] ? (
                  <img src={urls[atual]} alt={`${titulo}: fotografia ${aVer! + 1}`} width={1600} height={1200}
                    className="mx-auto h-auto max-h-[70vh] w-full object-contain" data-testid="foto-em-grande" />
                ) : <p className="grid h-64 place-items-center text-sm text-white/70">A carregar…</p>}
              </div>
              {lista.length > 1 ? (
                <div className="flex items-center justify-between gap-2">
                  <Button type="button" size="sm" variant="outline" className="gap-1" disabled={aVer === 0} onClick={() => ir(-1)}>
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />Anterior
                  </Button>
                  <span className="text-sm tabular-nums text-muted-foreground" aria-hidden="true">{aVer! + 1} / {lista.length}</span>
                  <Button type="button" size="sm" variant="outline" className="gap-1" disabled={aVer === lista.length - 1} onClick={() => ir(1)}>
                    Seguinte<ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
