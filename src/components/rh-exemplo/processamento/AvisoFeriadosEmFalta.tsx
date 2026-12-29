/**
 * Avisa, antes do fecho, que faltam feriados nacionais no calendario da empresa: a folha esta a conta-los como faltas.
 * Se os feriados nao se leram, nao avisa aqui: o proprio calculo fica incompleto e di-lo.
 */
import { TriangleAlert } from "lucide-react";
import { useFeriadosDaOrganizacao } from "@/components/rh-exemplo/hooks/useFeriadosDaOrganizacao";
import { NOTA_AVISO } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { feriadosEmFalta } from "./feriadosEmFalta";

export function AvisoFeriadosEmFalta({ de, ate }: { de: string; ate: string }) {
  const { t } = useTranslation();
  const { feriados, loading, erro, recusado } = useFeriadosDaOrganizacao();
  if (loading || erro || recusado) return null;
  const falta = feriadosEmFalta(de, ate, feriados);
  if (falta.length === 0) return null;
  const dias = falta.map((f) => `${f.dia.slice(8, 10)}/${f.dia.slice(5, 7)} (${t(`rhCal.feriado.${f.codigo}`)})`).join(", ");
  return (
    <p role="alert" className={cn("flex items-start gap-2", NOTA_AVISO)} data-testid="aviso-feriados-em-falta">
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{t("rhProcReal.aviso.feriadosEmFalta", { dias })}</span>
    </p>
  );
}
