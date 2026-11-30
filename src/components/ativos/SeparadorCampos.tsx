/**
 * O separador «Campos», ao lado de Serviço, Estrutura, Pessoas, Saídas e Licenças. Não é um grupo de ativos (não tem ativos nem totais), por isso não entra em `GRUPOS_ATIVO`.
 * Só aparece a quem tem `ativos.campos.config` (o cliente esconde; a base recusa com 42501 a quem não a tem).
 */
import { SlidersHorizontal } from "lucide-react";
import { toneBadge } from "@/components/inventory/ui/tones";
import { TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

export const VALOR_SEPARADOR_CAMPOS = "campos";
export const PERMISSAO_CONFIGURAR_CAMPOS = "ativos.campos.config";

export function SeparadorCampos() {
  const { t } = useTranslation();
  return (
    <TabsTrigger
      value={VALOR_SEPARADOR_CAMPOS}
      className={cn(
        "group min-h-11 min-w-0 justify-start gap-3 whitespace-normal rounded-xl px-2.5 py-2.5 text-left text-muted-foreground sm:px-3.5 sm:py-3",
        "transition-[background-color,box-shadow,color] duration-150 hover:text-foreground motion-reduce:transition-none",
        "data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-md data-[state=active]:ring-1 data-[state=active]:ring-border",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      )}
    >
      <span aria-hidden="true" className={cn("hidden h-10 w-10 shrink-0 place-items-center rounded-xl sm:grid", toneBadge.info)}>
        <SlidersHorizontal className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold sm:text-[15px]">{t("ativos.campos.sep")}</span>
        <span className="mt-0.5 hidden truncate text-xs font-normal text-muted-foreground md:block">{t("ativos.campos.sep.curto")}</span>
      </span>
    </TabsTrigger>
  );
}
