/** Os totais da organização no mês escolhido: custo total, retribuição, encargos, avulsos, equipamentos e número de pessoas. */
import { CARTAO, ENTRADA, GRADIENTE } from "@/components/rh-exemplo/visual/estilos";
import { cn } from "@/lib/utils";
import type { TotaisCusto } from "@/components/rh-exemplo/lib/custoOrganizacao";
import { useTranslation } from "@/hooks/useTranslation";
import { euros } from "@/components/rh-exemplo/custo/formato";

/** A bolinha de cada cartão: as mesmas cores da barra da composição (decorativa; o rótulo diz o que é). */
const PONTO: Record<string, string> = {
  retribuicao: "bg-primary",
  encargos: "bg-sky-600 dark:bg-sky-400",
  avulsos: "bg-amber-500 dark:bg-amber-400",
  comissao: "bg-violet-500 dark:bg-violet-300",
  provisao: "bg-teal-600 dark:bg-teal-400",
  equipamentos: "bg-rose-600 dark:bg-rose-400",
  pessoas: "bg-violet-400 dark:bg-violet-300",
};

interface Cartao {
  chave: string;
  valor: string;
  notas?: string[];
  forte?: boolean;
}

export function CabecalhoTotais({ totais }: { totais: TotaisCusto }) {
  const { t } = useTranslation();
  const eur = (v: number) => euros(v, "—");
  const incluiEstimados = totais.estimados > 0 ? [t("rhCustoEstimativa.inclui", { n: totais.estimados })] : [];
  const cartoes: Cartao[] = [
    {
      chave: "total", valor: eur(totais.total), forte: true,
      notas: [
        ...(totais.estimados > 0 ? [t("rhCustoEstimativa.totais", { n: totais.estimados })] : []),
        ...(totais.semValor > 0 ? [t("rhCustos.totais.semValor", { n: totais.semValor })] : []),
      ],
    },
    { chave: "retribuicao", valor: eur(totais.retribuicao), notas: incluiEstimados },
    { chave: "encargos", valor: eur(totais.encargos + totais.seguro), notas: incluiEstimados },
    { chave: "avulsos", valor: eur(totais.avulsos) },
    ...(totais.comissao !== 0 ? [{ chave: "comissao", valor: eur(totais.comissao) }] : []),
    { chave: "provisao", valor: eur(totais.provisao), notas: incluiEstimados },
    { chave: "equipamentos", valor: eur(totais.equipamentos), notas: [t("rhCustos.totais.equipamentosN", { n: totais.nEquipamentos })] },
    { chave: "pessoas", valor: String(totais.pessoas) },
  ];
  return (
    <section aria-label={t("rhCustos.totais")} className={ENTRADA}>
      <dl className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-5">
        {cartoes.map((c) =>
          c.forte ? (
            // O custo total: o cartão em gradiente do protótipo, com a mesma grelha ténue do herói.
            <div
              key={c.chave}
              className={cn(
                "relative col-span-2 overflow-hidden rounded-[20px] p-5 text-white shadow-[0_18px_40px_hsl(var(--primary)/0.28)] sm:p-6",
                GRADIENTE,
              )}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full border border-white/25"
              />
              <div className="relative space-y-1.5">
                <dt className="text-sm font-semibold text-white/90">{t(`rhCustos.totais.${c.chave}`)}</dt>
                <dd className="text-4xl font-extrabold leading-none tracking-[-0.03em] tabular-nums sm:text-5xl" data-testid={`rhcustos-total-${c.chave}`}>{c.valor}</dd>
                {c.notas?.map((nota) => <dd key={nota} className="text-xs text-white/85">{nota}</dd>)}
              </div>
            </div>
          ) : (
            <div key={c.chave} className={cn(CARTAO, "space-y-1.5 p-5")}>
              <dt className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
                <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", PONTO[c.chave])} />
                {t(`rhCustos.totais.${c.chave}`)}
              </dt>
              <dd className="text-2xl font-extrabold tracking-[-0.02em] tabular-nums" data-testid={`rhcustos-total-${c.chave}`}>{c.valor}</dd>
              {c.notas?.map((nota) => <dd key={nota} className="text-xs text-muted-foreground">{nota}</dd>)}
            </div>
          ),
        )}
      </dl>
    </section>
  );
}
