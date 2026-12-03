// 3/12 (Rúben: «permitir drag and drop imagens»): uma zona onde se largam fotografias arrastadas do computador (ou se colam com Ctrl+V),
// além do botão «Juntar». Só passam imagens; o resto ignora-se. Enquanto se arrasta por cima, a zona acende e diz o que fazer.
import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { ImagePlus } from "lucide-react";
import { cn } from "@/lib/utils";

const imagens = (L: FileList | File[] | null | undefined): File[] => Array.from(L ?? []).filter((f) => f.type.startsWith("image/"));
const temFicheiros = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

export function ZonaLargarFotos({ juntar, children, desligada, className, texto = "Largue as fotografias aqui" }: {
  juntar: (fotos: File[]) => void; children: ReactNode; desligada?: boolean; className?: string; texto?: string;
}) {
  const [por, setPor] = useState(false);
  const fundo = useRef(0); // dragenter/dragleave chegam também dos filhos: conta-se
  const entrar = (e: DragEvent) => { if (desligada || !temFicheiros(e)) return; e.preventDefault(); fundo.current++; setPor(true); };
  const sair = (e: DragEvent) => { if (desligada || !temFicheiros(e)) return; fundo.current = Math.max(0, fundo.current - 1); if (!fundo.current) setPor(false); };
  const largar = (e: DragEvent) => {
    if (desligada || !temFicheiros(e)) return;
    e.preventDefault(); fundo.current = 0; setPor(false);
    const L = imagens(e.dataTransfer.files);
    if (L.length) juntar(L);
  };
  const colar = (e: ClipboardEvent) => {
    if (desligada) return;
    const L = imagens(Array.from(e.clipboardData?.items ?? []).map((i) => i.getAsFile()).filter((f): f is File => !!f));
    if (L.length) { e.preventDefault(); juntar(L); }
  };
  return (
    <div data-zona-fotos="" onDragEnter={entrar} onDragOver={(e) => { if (!desligada && temFicheiros(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
      onDragLeave={sair} onDrop={largar} onPaste={colar}
      className={cn("relative rounded-xl border-2 border-dashed p-2 transition-colors", por ? "border-primary bg-primary/[0.06]" : "border-border/70", className)}>
      {children}
      {!desligada && <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground"><ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />Ou arraste as fotografias para aqui</p>}
      {por && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center rounded-xl bg-primary/[0.08] text-sm font-semibold text-primary">
          <span className="flex items-center gap-2 rounded-full bg-card px-3 py-1.5 shadow-sm"><ImagePlus className="h-4 w-4" />{texto}</span>
        </div>
      )}
    </div>
  );
}
