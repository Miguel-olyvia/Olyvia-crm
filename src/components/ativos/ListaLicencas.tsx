/**
 * A lista de licenças e subscrições, com o resumo por cima: os lugares contratados, em uso e livres e, SÓ com `ativos.custos.view`, o custo mensal e o custo dos
 * lugares livres POR MOEDA (EUR e USD somam-se à parte, nunca se convertem). Cada licença é um botão que abre o detalhe: o produto, o fabricante, o modelo, os lugares
 * em uso e livres, a renovação (data, se é automática e o estado) e o custo mensal equivalente. Só apresenta: sem custos a base não manda valores (a lista já traz o custo
 * e a moeda nulos), e aqui não se mostra nada com «€» nem a palavra «custo». As canceladas dizem-se canceladas e não entram nos totais.
 */
import { CalendarClock, TriangleAlert, type LucideIcon } from "lucide-react";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { toneBadge } from "@/components/inventory/ui/tones";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { EstadoDoPrazo } from "./lib/prazos";
import {
  custoMensalEquivalente, dinheiro, estadoDaRenovacao, temLugares, totaisDeLugares, totaisPorMoeda, type LicencaLista,
} from "./lib/licencas";

interface Props {
  licencas: readonly LicencaLista[];
  /** A base só manda custos a quem os pode ver; mesmo que mandasse, sem isto o ecrã não os mostra. */
  podeVerCustos: boolean;
  /** Hoje (AAAA-MM-DD), para o estado da renovação. */
  hoje: string;
  aoAbrir: (licenca: LicencaLista, elemento: HTMLElement) => void;
}

const TOM_RENOVACAO: Record<Exclude<EstadoDoPrazo, "sem_data">, { classes: string; Icone: LucideIcon }> = {
  vencido: { classes: toneBadge.bad, Icone: TriangleAlert },
  a_vencer: { classes: toneBadge.warn, Icone: CalendarClock },
  em_dia: { classes: toneBadge.neutral, Icone: CalendarClock },
};

function Etiqueta({ classes, children }: { classes: string; children: string }) {
  return <span className={cn("inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold", classes)}>{children}</span>;
}

function Resumo({ licencas, podeVerCustos }: { licencas: readonly LicencaLista[]; podeVerCustos: boolean }) {
  const { t } = useTranslation();
  const lugares = totaisDeLugares(licencas);
  const moedas = podeVerCustos ? totaisPorMoeda(licencas) : [];
  const caixa = "min-w-0 space-y-1 rounded-xl bg-muted/40 px-3.5 py-3";
  return (
    <section aria-label={t("ativos.lic.resumo.titulo")} className="grid gap-3 border-b p-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
      <dl className={caixa}>
        <dt className="text-xs font-medium text-muted-foreground">{t("ativos.lic.resumo.contratados")}</dt>
        <dd className="text-xl font-bold tabular-nums">{lugares.contratados}</dd>
      </dl>
      <dl className={caixa}>
        <dt className="text-xs font-medium text-muted-foreground">{t("ativos.lic.resumo.emUso")}</dt>
        <dd className="text-xl font-bold tabular-nums">{lugares.emUso}</dd>
      </dl>
      <dl className={caixa}>
        <dt className="text-xs font-medium text-muted-foreground">{t("ativos.lic.resumo.livres")}</dt>
        <dd className="text-xl font-bold tabular-nums">{lugares.livres}</dd>
      </dl>
      {moedas.length > 0 && (
        <>
          <div className={caixa}>
            <p className="text-xs font-medium text-muted-foreground">{t("ativos.lic.resumo.custoMensal")}</p>
            <ul className="text-sm font-semibold tabular-nums">
              {moedas.map((m) => <li key={m.moeda}>{dinheiro(m.mensal, m.moeda)}</li>)}
            </ul>
          </div>
          <div className={caixa}>
            <p className="text-xs font-medium text-muted-foreground">{t("ativos.lic.resumo.custoLivres")}</p>
            <ul className="text-sm font-semibold tabular-nums">
              {moedas.map((m) => <li key={m.moeda}>{dinheiro(m.livres, m.moeda)}</li>)}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}

function Linha({ licenca: l, podeVerCustos, hoje, aoAbrir }: { licenca: LicencaLista; podeVerCustos: boolean; hoje: string; aoAbrir: Props["aoAbrir"] }) {
  const { t } = useTranslation();
  const cancelada = l.estado === "cancelada";
  const renovacao = estadoDaRenovacao(l, hoje);
  const mensal = podeVerCustos && !cancelada && l.moeda !== null ? custoMensalEquivalente(l) : null;
  return (
    <li>
      <button
        type="button" onClick={(e) => aoAbrir(l, e.currentTarget)}
        className={cn("flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3.5 text-left transition-colors hover:bg-muted/50 motion-reduce:transition-none sm:px-5", FOCO, cancelada && "opacity-70")}
      >
        <span className="min-w-0 flex-[2_1_14rem] space-y-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="break-words text-sm font-semibold">{l.produto}</span>
            {cancelada && <Etiqueta classes={toneBadge.neutral}>{t("ativos.lic.estado.cancelada")}</Etiqueta>}
          </span>
          {l.fabricante && <span className="block text-xs text-muted-foreground">{l.fabricante}</span>}
        </span>
        <span className="min-w-0 flex-[1_1_9rem] space-y-0.5 text-sm">
          <span className="block">{t(`ativos.lic.modelo.${l.modelo}`)}</span>
          {temLugares(l.modelo) && l.lugaresContratados !== null && (
            <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground tabular-nums">
              <span>{t("ativos.lic.lugares", { emUso: l.emUso, total: l.lugaresContratados })}</span>
              <span>{(l.livres ?? 0) === 1 ? t("ativos.lic.livres.um") : t("ativos.lic.livres.varios", { n: l.livres ?? 0 })}</span>
            </span>
          )}
        </span>
        <span className="min-w-0 flex-[1_1_9rem] space-y-1 text-xs">
          {!cancelada && l.proximaRenovacao && l.periodicidade !== "por_uso" && (
            <span className="block text-muted-foreground">{t("ativos.lic.renova", { data: dataPt(l.proximaRenovacao) })}</span>
          )}
          <span className="flex flex-wrap items-center gap-1.5">
            {renovacao !== "sem_data" && (() => {
              const { classes, Icone } = TOM_RENOVACAO[renovacao];
              return (
                <span className={cn("inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold", classes)}>
                  <Icone aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={2.4} />
                  {t(`ativos.lic.renovacao.${renovacao}`)}
                </span>
              );
            })()}
            {!cancelada && l.renovacaoAutomatica && <Etiqueta classes={toneBadge.info}>{t("ativos.lic.automatica")}</Etiqueta>}
          </span>
        </span>
        {mensal !== null && l.moeda !== null && (
          <span className="flex-[0_1_8rem] text-right text-sm tabular-nums">
            <span className="font-semibold">{dinheiro(mensal, l.moeda)}</span>
            <span className="ml-1 text-xs text-muted-foreground">{t("ativos.lic.porMes")}</span>
          </span>
        )}
      </button>
    </li>
  );
}

export function ListaLicencas({ licencas, podeVerCustos, hoje, aoAbrir }: Props) {
  const { t } = useTranslation();
  return (
    <div>
      <Resumo licencas={licencas} podeVerCustos={podeVerCustos} />
      <ul aria-label={t("ativos.lic.lista")}>
        {licencas.map((l) => <Linha key={l.id} licenca={l} podeVerCustos={podeVerCustos} hoje={hoje} aoAbrir={aoAbrir} />)}
      </ul>
    </div>
  );
}
