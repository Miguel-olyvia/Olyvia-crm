/**
 * O que a lista diz de uma máquina de serviço que saiu do armazém, por baixo do que já mostra na coluna «liga»: «Requisitada: Zé até
 * 15/06 18:00» (neutra), «Atrasada desde 15/06 18:00» (destrutiva) ou, sem requisição aberta, «Avariada no último regresso» (aviso).
 * Sempre ícone E texto, nunca só cor. Não mexe no estado ativo ou desativado, que `EtiquetaEstado` continua a dizer.
 */
import { AlarmClock, ArrowUpRight, TriangleAlert } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { dataHoraCurta, estaAtrasada } from "./lib/requisicao";
import type { Ativo } from "./lib/tipos";

const BASE = "mt-1 flex min-w-0 items-start gap-1.5 text-xs font-medium";

export function EtiquetaRequisicao({ ativo, agoraMs }: { ativo: Ativo; agoraMs: number }) {
  const { t } = useTranslation();
  if (ativo.grupo !== "servico") return null;
  const aberta = ativo.requisicaoAberta ?? null;
  if (aberta) {
    const quando = dataHoraCurta(aberta.regressoPrevistoEm);
    if (estaAtrasada(aberta, agoraMs)) {
      return (
        <span data-testid="etiqueta-atrasada" className={cn(BASE, "text-red-700 dark:text-red-400")}>
          <AlarmClock aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 break-words">{t("ativos.requisicao.lista.atrasada", { quando })}</span>
        </span>
      );
    }
    return (
      <span data-testid="etiqueta-requisitada" className={cn(BASE, "text-muted-foreground")}>
        <ArrowUpRight aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 break-words">{t("ativos.requisicao.lista.requisitada", { pessoa: aberta.pessoaNome ?? t("ativos.requisicao.lista.semPessoa"), quando })}</span>
      </span>
    );
  }
  if (ativo.ultimoRegressoEstado === "avariada") {
    return (
      <span data-testid="etiqueta-avariada" className={cn(BASE, "text-amber-800 dark:text-warning")}>
        <TriangleAlert aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 break-words">{t("ativos.requisicao.lista.avariada")}</span>
      </span>
    );
  }
  return null;
}
