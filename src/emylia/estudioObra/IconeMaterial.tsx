// 14/12 (Rúben: «faltam ícones nos materiais»): a caixinha de fundo suave de cada material ou equipamento, como a das tarefas da
// Execução. Com fotografia no Catálogo, a miniatura; sem ela (ou se a imagem não abrir), o ícone do tipo.
import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function IconeMaterial({ Icone, cor, foto, className }: { Icone: LucideIcon; cor?: string; foto?: string | null; className?: string }) {
  const [falhou, setFalhou] = useState<string | null>(null);
  const caixa = cn("grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg", className);
  if (foto && falhou !== foto) {
    return (
      <span aria-hidden="true" className={cn(caixa, "bg-muted")}>
        <img src={foto} alt="" loading="lazy" decoding="async" onError={() => setFalhou(foto)} className="h-full w-full object-cover" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={cn(caixa, !cor && "bg-muted text-muted-foreground")}
      style={cor ? { background: `color-mix(in srgb, ${cor} 12%, transparent)`, color: cor } : undefined}>
      <Icone className="h-[18px] w-[18px]" />
    </span>
  );
}
