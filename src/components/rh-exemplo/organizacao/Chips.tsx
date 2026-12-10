/** Os chips de texto da página «Organização»: o tipo do nó (com ícone), «Chefia», «Reporta a» e o aviso «Trabalha noutro centro». */
import { ArrowRightLeft, CornerDownRight, Network } from "lucide-react";
import { ICONE_TIPO } from "@/components/rh-exemplo/organizacao/iconesTipo";
import { useTranslation } from "@/hooks/useTranslation";
import type { TipoNo } from "@/components/rh-exemplo/organizacao/tipos";

/**
 * A cor nunca é o único indicador: cada tipo tem também um ícone e a palavra. Os quatro tons são os do protótipo e
 * distinguem-se entre si (grupo cheio a roxo profundo, empresa lilás, filial rosa, centro azul); a legenda usa estes chips.
 */
const COR_TIPO: Record<TipoNo, string> = {
  grupo: "border-transparent bg-violet-950 text-white dark:bg-violet-200 dark:text-violet-950",
  empresa: "border-primary/30 bg-primary/10 text-violet-700 dark:bg-primary/20 dark:text-violet-200",
  filial: "border-accent/30 bg-accent/10 text-pink-700 dark:bg-accent/20 dark:text-pink-200",
  centro: "border-sky-600/30 bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200",
};

/** «Trabalha noutro centro»: âmbar e tracejado, para não se confundir com nenhum tipo de nó. */
const COR_NOUTRO = "border-dashed border-amber-600/50 bg-amber-50 text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-200";
const BASE = "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold";

export function ChipTipo({ tipo }: { tipo: TipoNo }) {
  const { t } = useTranslation();
  const Icone = ICONE_TIPO[tipo];
  return (
    <span className={`${BASE} ${COR_TIPO[tipo]}`}>
      <Icone className="h-3 w-3" aria-hidden="true" />
      {t(`rhOrg.tipo.${tipo}`)}
    </span>
  );
}

/** Texto livre num chip do mesmo estilo, com o ícone de «noutro centro» (ex.: «Vínculo legal: Filial Lisboa»). */
export function ChipNoutroCentro({ texto }: { texto?: string }) {
  const { t } = useTranslation();
  return (
    <span className={`${BASE} ${COR_NOUTRO}`}>
      <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
      {texto ?? t("rhOrg.noutroCentro")}
    </span>
  );
}

const COR_CHEFIA = "border-transparent bg-pink-700 text-white dark:bg-pink-300 dark:text-pink-950";

/** «Chefia»: a pessoa tem equipa. Texto e ícone, nunca só cor. */
export function ChipChefia() {
  const { t } = useTranslation();
  return (
    <span className={`${BASE} ${COR_CHEFIA}`}>
      <Network className="h-3 w-3" aria-hidden="true" />
      {t("rhOrg.chefia")}
    </span>
  );
}

/** «Reporta a: Nome», num chip neutro. */
export function ChipReportaA({ nome }: { nome: string }) {
  const { t } = useTranslation();
  return (
    <span className={`${BASE} border-border bg-muted/60 text-muted-foreground`}>
      <CornerDownRight className="h-3 w-3" aria-hidden="true" />
      {t("rhOrg.reportaA", { nome })}
    </span>
  );
}
