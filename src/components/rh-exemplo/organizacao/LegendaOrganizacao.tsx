/** A legenda das cores e dos ícones da página «Organização»: os tipos de nó que a árvore tem, «Chefia», o aviso de outro centro e os contadores. */
import { Users } from "lucide-react";
import { ChipChefia, ChipNoutroCentro, ChipTipo } from "@/components/rh-exemplo/organizacao/Chips";
import type { TipoNo } from "@/components/rh-exemplo/organizacao/tipos";
import { CARTAO } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

const TIPOS: TipoNo[] = ["grupo", "empresa", "filial", "centro"];

export function LegendaOrganizacao({ tipos }: { tipos: ReadonlySet<TipoNo> }) {
  const { t } = useTranslation();
  return (
    <section aria-label={t("rhOrg.legenda")} className={cn(CARTAO, "flex flex-col gap-3 p-4 text-xs text-muted-foreground lg:sticky lg:top-4")}>
      <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">{t("rhOrg.legenda")}</span>
      <ul className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-start">
        {TIPOS.filter((tipo) => tipos.has(tipo)).map((tipo) => (
          <li key={tipo}><ChipTipo tipo={tipo} /></li>
        ))}
        <li className="flex items-center gap-1.5"><ChipChefia /> {t("rhOrg.legendaChefia")}</li>
        <li className="flex items-center gap-1.5"><ChipNoutroCentro /> {t("rhOrg.legendaNoutro")}</li>
      </ul>
      <span className="inline-flex items-start gap-1.5 border-t border-border/70 pt-3 leading-relaxed">
        <Users className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {t("rhOrg.legendaLegais")}; {t("rhOrg.legendaLocais")}
      </span>
    </section>
  );
}
