// Passar de página numa lista comprida: «51 a 100 de 1160».
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const numero = new Intl.NumberFormat("pt-PT");
export function Paginas({ total, pagina, porPagina, aoMudar, className }: { total: number; /** A partir de 0. */ pagina: number; porPagina: number; aoMudar: (p: number) => void; className?: string }) {
  const ultima = Math.max(0, Math.ceil(total / porPagina) - 1);
  if (!ultima) return null;
  const botao = "bms-mola grid h-11 w-11 place-items-center rounded-full bg-card shadow-cartao disabled:opacity-40";
  return (
    <nav aria-label="Páginas" className={cn("flex items-center justify-center gap-3", className)}>
      <button type="button" aria-label="Página anterior" disabled={pagina <= 0} onClick={() => aoMudar(pagina - 1)} className={botao}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
      <span aria-live="polite" className="min-w-36 text-center text-sm font-semibold tabular-nums text-muted-foreground">{numero.format(pagina * porPagina + 1)} a {numero.format(Math.min(total, (pagina + 1) * porPagina))} de {numero.format(total)}</span>
      <button type="button" aria-label="Página seguinte" disabled={pagina >= ultima} onClick={() => aoMudar(pagina + 1)} className={botao}><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
    </nav>
  );
}
