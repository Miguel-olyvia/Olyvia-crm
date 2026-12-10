// A faixa «Só o responsável do canal vê esta página» e os quatro totais do topo da gestão.
import { Lock } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import type { TotaisGestao } from "../lib/filtros";

export function FaixaResponsavel() {
  const { t } = useTranslation();
  return (
    <p role="note" className="flex items-center gap-2.5 rounded-2xl border border-primary/15 bg-primary/[0.04] px-4 py-3 text-sm text-foreground/85 dark:border-primary/25 dark:bg-primary/10">
      <Lock className="h-4 w-4 shrink-0 text-violet-700 dark:text-violet-300" aria-hidden="true" />
      {t("cd.gestao.faixa")}
    </p>
  );
}

export function TotaisCabecalho({ totais }: { totais: TotaisGestao }) {
  const { t } = useTranslation();
  const itens: [string, number][] = [
    [t("cd.totais.novas"), totais.novas],
    [t("cd.totais.emAnalise"), totais.emAnalise],
    [t("cd.totais.aVencer"), totais.aVencer],
    [t("cd.totais.concluidas"), totais.concluidas],
  ];
  return (
    // Em vidro, por cima do gradiente do herói da gestão (é o único sítio onde se usa): número grande e rótulo em branco.
    <dl aria-label={t("cd.totais.titulo")} className="relative z-[1] grid grid-cols-2 gap-3 sm:grid-cols-4">
      {itens.map(([rotulo, valor]) => (
        <div key={rotulo} className="flex flex-col-reverse justify-end gap-2 rounded-[18px] border border-white/25 bg-[rgba(31,11,65,0.3)] p-4 backdrop-blur-md sm:p-[18px]">
          <dd className="text-3xl font-extrabold leading-none tracking-[-0.03em] tabular-nums text-white sm:text-[44px]">{valor}</dd>
          <dt className="text-sm font-bold leading-tight text-white">{rotulo}</dt>
        </div>
      ))}
    </dl>
  );
}
