// BMLar Beta: os estilos partilhados do ecrã do modo «Construir» (tema BMG: cantos retos, linhas finas; desde 21/12 os botões
// em letra normal, só os rótulos pequenos em maiúsculas, para haver menos ruído; alvos de 44 px) e a regra de quando o catálogo cabe ao lado. Leve: não importa three.
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export const botaoIcone = "h-11 w-11 shrink-0 rounded-none p-0";
/** Uma fila que rola de lado com o dedo, sem a barra de rolar à vista. */
export const filaQueRola = "overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
export const foco = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const rotulo = "text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground";
export const chip = (ativo: boolean) => cn(
  "min-h-11 min-w-11 shrink-0 border px-3 text-sm font-medium disabled:opacity-40", foco,
  ativo ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground hover:border-foreground",
);
/** Um botão de ação das barras de baixo: grande, com ícone e nome. */
export const botaoAcao = (tom: "normal" | "forte" | "perigo" = "normal") => cn(
  "inline-flex min-h-12 shrink-0 items-center justify-center gap-2 border px-3 text-sm font-semibold transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 disabled:opacity-40",
  foco,
  tom === "forte" ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
    : tom === "perigo" ? "border-border bg-background text-destructive hover:border-destructive"
      : "border-border bg-background text-foreground hover:border-foreground",
);

/** Se o ecrã dá para o catálogo ao lado (computador e tablet deitado) em vez de em gaveta (telemóvel e tablet ao alto). */
export function useLadoALado(): boolean {
  const consulta = "(min-width: 900px) and (orientation: landscape)";
  const [sim, setSim] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia?.(consulta);
    if (!m) return;
    const mudar = () => setSim(m.matches);
    mudar();
    m.addEventListener("change", mudar);
    return () => m.removeEventListener("change", mudar);
  }, []);
  return sim;
}
