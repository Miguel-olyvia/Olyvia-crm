// O cabeçalho do painel "Nova pessoa": migalhas "Recursos Humanos › Nova pessoa", título, selo "Novo · por gravar" e Fechar.
// Novo aspeto (lote 1): faixa com o gradiente da marca e a grelha ténue, título grande e selo em vidro branco.
import { ChevronRight, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SheetClose, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

/** A grelha ténue por cima do gradiente (decorativa). */
const GRELHA = {
  backgroundImage:
    "linear-gradient(rgba(255,255,255,.09) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.09) 1px, transparent 1px)",
  backgroundSize: "28px 28px",
  WebkitMaskImage: "linear-gradient(90deg, transparent 20%, #000)",
  maskImage: "linear-gradient(90deg, transparent 20%, #000)",
} as const;

export function CabecalhoNova() {
  const { t } = useTranslation();
  return (
    <SheetHeader className="relative shrink-0 space-y-2 overflow-hidden bg-[image:var(--gradient-primary)] px-7 py-6 text-left text-white">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0" style={GRELHA} />
      <div className="relative z-[1] flex items-start justify-between gap-3">
        <nav aria-label={t("rhForm.nova.crumbs")}>
          <ol className="flex items-center gap-1.5 text-sm text-white/85">
            <li>{t("rhForm.nova.area")}</li>
            <li aria-hidden="true"><ChevronRight className="h-3.5 w-3.5" /></li>
            <li aria-current="page" className="font-medium text-white">{t("rhForm.nova.title")}</li>
          </ol>
        </nav>
        <SheetClose asChild>
          <Button
            type="button" variant="ghost" size="icon" aria-label={t("rhForm.nova.close")}
            className={cn("-mr-2 -mt-2 h-11 w-11 rounded-xl text-white hover:bg-white/20 hover:text-white focus-visible:ring-white focus-visible:ring-offset-primary", FOCO)}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </SheetClose>
      </div>
      <div className="relative z-[1] flex flex-wrap items-center gap-x-3 gap-y-1">
        <SheetTitle className="text-[32px] font-extrabold leading-tight tracking-[-0.03em] text-white">{t("rhForm.nova.title")}</SheetTitle>
        <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-sm">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          {t("rhForm.nova.badge")}
        </span>
      </div>
      <SheetDescription className="relative z-[1] text-white/90">{t("rhNova.description")}</SheetDescription>
    </SheetHeader>
  );
}
