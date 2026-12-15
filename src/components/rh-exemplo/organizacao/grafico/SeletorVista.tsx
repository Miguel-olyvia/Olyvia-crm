/** «Ver como: Lista | Organograma» na página «Organização». A Lista é a vista de sempre (e a alternativa acessível). */
import { LayoutList, Network } from "lucide-react";
import { LISTA_SEGMENTADA, segmentoAlternar } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { VistaOrganizacao } from "@/components/rh-exemplo/organizacao/grafico/vistaOrganizacao";

export function SeletorVista({ vista, aoMudar }: { vista: VistaOrganizacao; aoMudar: (v: VistaOrganizacao) => void }) {
  const { t } = useTranslation();
  const opcoes: { valor: VistaOrganizacao; Icone: typeof LayoutList }[] = [
    { valor: "lista", Icone: LayoutList },
    { valor: "organograma", Icone: Network },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span id="rhOrg-verComo" className="text-sm font-semibold text-muted-foreground">{t("rhOrg.verComo")}</span>
      <div role="group" aria-labelledby="rhOrg-verComo" className={LISTA_SEGMENTADA}>
        {opcoes.map(({ valor, Icone }) => (
          <button key={valor} type="button" aria-pressed={vista === valor} onClick={() => aoMudar(valor)} className={cn(segmentoAlternar(vista === valor), "gap-1.5")}>
            <Icone className="h-4 w-4" aria-hidden="true" />
            {t(`rhOrg.ver.${valor}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
