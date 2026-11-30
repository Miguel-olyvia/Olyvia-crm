/**
 * A faixa «N máquinas atrasadas» no topo dos Ativos (ao lado de `FaixaPorDevolver`): máquinas de serviço ativas cuja requisição aberta já
 * devia ter voltado. Sai dos dados que o ecrã já leu (sem chamada extra) e só aparece com N > 0. Cada máquina é um botão que abre o
 * detalhe. Um aviso, nunca um erro: ícone e texto, não só cor.
 */
import { AlarmClock } from "lucide-react";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { dataHoraCurta, estaAtrasada } from "./lib/requisicao";
import type { Ativo } from "./lib/tipos";

interface Props {
  /** As máquinas de serviço lidas. */
  maquinas: readonly Ativo[];
  agoraMs: number;
  aoAbrir: (a: Ativo, origem: HTMLElement) => void;
  className?: string;
}

export function FaixaMaquinasAtrasadas({ maquinas, agoraMs, aoAbrir, className }: Props) {
  const { t } = useTranslation();
  const atrasadas = maquinas.filter((a) => a.estado === "ativo" && a.requisicaoAberta && estaAtrasada(a.requisicaoAberta, agoraMs));
  if (atrasadas.length === 0) return null;
  return (
    <div
      role="status" aria-label={t("ativos.faixaMaquinas.nome")} data-testid="faixa-maquinas-atrasadas"
      className={cn("space-y-2 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-red-700 dark:text-red-400", className)}
    >
      <p className="flex items-center gap-3 font-semibold">
        <AlarmClock aria-hidden="true" className="h-5 w-5 shrink-0" />
        {atrasadas.length === 1 ? t("ativos.faixaMaquinas.um") : t("ativos.faixaMaquinas.varias", { n: atrasadas.length })}
      </p>
      <ul className="flex flex-wrap gap-2">
        {atrasadas.map((a) => (
          <li key={a.id}>
            <button
              type="button" onClick={(e) => aoAbrir(a, e.currentTarget)}
              className={cn("min-h-11 rounded-xl border border-destructive/40 bg-background px-3 text-left font-medium underline-offset-2 hover:underline", FOCO)}
            >
              {t("ativos.faixaMaquinas.item", { nome: a.nome, pessoa: a.requisicaoAberta?.pessoaNome ?? "—", previsto: dataHoraCurta(a.requisicaoAberta?.regressoPrevistoEm ?? "") })}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
