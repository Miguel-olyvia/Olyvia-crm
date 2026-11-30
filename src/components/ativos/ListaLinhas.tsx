/**
 * A lista de linhas de comunicações, com o resumo por cima: as linhas em uso (ativas e suspensas), as sem utilizador e, SÓ com `ativos.custos.view`, o custo mensal POR MOEDA
 * (EUR e USD somam-se à parte, nunca se convertem). Cada linha é um botão que abre o detalhe: o número, o tipo, o plano, o operador, quem a usa, o aparelho, a fidelização e
 * a mensalidade. Só apresenta: sem custos a base não manda a mensalidade (a lista já a traz nula) e aqui não se mostra nada com «€» nem a palavra «custo»; sem os nomes
 * diz-se «Atribuída» em vez de quem a usa. Uma linha cujo utilizador não é quem tem o aparelho leva um aviso, aqui na lista (as linhas não têm alerta por email nem no
 * sino). As canceladas dizem-se canceladas e não entram nos totais.
 */
import { Smartphone, UserRound } from "lucide-react";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { toneBadge } from "@/components/inventory/ui/tones";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { dinheiro } from "./lib/licencas";
import { emFidelizacao, formatarNumero, totaisMensais, type LinhaLista } from "./lib/linhas";

interface Props {
  linhas: readonly LinhaLista[];
  /** A base só manda a mensalidade a quem a pode ver; mesmo que mandasse, sem isto o ecrã não a mostra. */
  podeVerCustos: boolean;
  /** Hoje (AAAA-MM-DD), para a fidelização. */
  hoje: string;
  aoAbrir: (linha: LinhaLista, elemento: HTMLElement) => void;
  /** As linhas de que o resumo se calcula: todas as lidas, mesmo que a pesquisa mostre só algumas (por omissão, as da lista). */
  linhasDoResumo?: readonly LinhaLista[];
}

function Etiqueta({ classes, children }: { classes: string; children: string }) {
  return <span className={cn("inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold", classes)}>{children}</span>;
}

function Resumo({ linhas, podeVerCustos }: { linhas: readonly LinhaLista[]; podeVerCustos: boolean }) {
  const { t } = useTranslation();
  const emUso = linhas.filter((l) => l.estado !== "cancelada");
  const semUtilizador = emUso.filter((l) => !l.atribuida).length;
  const moedas = podeVerCustos ? totaisMensais(linhas) : [];
  const caixa = "min-w-0 space-y-1 rounded-xl bg-muted/40 px-3.5 py-3";
  return (
    <section aria-label={t("ativos.lin.resumo.titulo")} className="grid gap-3 border-b p-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
      <dl className={caixa}>
        <dt className="text-xs font-medium text-muted-foreground">{t("ativos.lin.resumo.emUso")}</dt>
        <dd className="text-xl font-bold tabular-nums">{emUso.length}</dd>
      </dl>
      <dl className={caixa}>
        <dt className="text-xs font-medium text-muted-foreground">{t("ativos.lin.resumo.semUtilizador")}</dt>
        <dd className="text-xl font-bold tabular-nums">{semUtilizador}</dd>
      </dl>
      {moedas.length > 0 && (
        <div className={caixa}>
          <p className="text-xs font-medium text-muted-foreground">{t("ativos.lin.resumo.custoMensal")}</p>
          <ul className="text-sm font-semibold tabular-nums">
            {moedas.map((m) => <li key={m.moeda}>{dinheiro(m.mensal, m.moeda)}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}

function Linha({ linha: l, podeVerCustos, hoje, aoAbrir }: { linha: LinhaLista; podeVerCustos: boolean; hoje: string; aoAbrir: Props["aoAbrir"] }) {
  const { t } = useTranslation();
  const cancelada = l.estado === "cancelada";
  const aparelho = [l.aparelhoCodigo, l.aparelhoNome].filter(Boolean).join(" · ");
  const utilizador = l.atribuida ? (l.pessoaNome ?? t("ativos.lin.atribuidaSemNome")) : t("ativos.lin.semUtilizador");
  return (
    <li>
      <button
        type="button" onClick={(e) => aoAbrir(l, e.currentTarget)}
        className={cn("flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3.5 text-left transition-colors hover:bg-muted/50 motion-reduce:transition-none sm:px-5", FOCO, cancelada && "opacity-70")}
      >
        <span className="min-w-0 flex-[2_1_13rem] space-y-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="break-words text-sm font-semibold tabular-nums">{formatarNumero(l.numero)}</span>
            {cancelada && <Etiqueta classes={toneBadge.neutral}>{t("ativos.lin.estado.cancelada")}</Etiqueta>}
            {l.estado === "suspensa" && <Etiqueta classes={toneBadge.warn}>{t("ativos.lin.estado.suspensa")}</Etiqueta>}
          </span>
          <span className="block text-xs text-muted-foreground">
            {[t(`ativos.lin.tipo.${l.tipo}`), l.operadorNome, l.plano].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className="min-w-0 flex-[1_1_10rem] space-y-0.5 text-sm">
          <span className={cn("flex items-center gap-1.5", !l.atribuida && "text-muted-foreground")}>
            <UserRound aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span className="break-words">{utilizador}</span>
          </span>
          {l.temAparelho && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Smartphone aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="break-words">{aparelho !== "" ? aparelho : t("ativos.lin.comAparelho")}</span>
            </span>
          )}
          {l.utilizadorDiferente === true && (
            <Etiqueta classes={toneBadge.warn}>{t("ativos.lin.avisoUtilizadorDiferente")}</Etiqueta>
          )}
        </span>
        <span className="min-w-0 flex-[1_1_8rem] space-y-1 text-xs">
          {l.fidelizacaoAte && !cancelada && (
            <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
              <span>{t(emFidelizacao(l, hoje) ? "ativos.lin.fidelizadaAte" : "ativos.lin.fidelizacaoTerminou", { data: dataPt(l.fidelizacaoAte) })}</span>
            </span>
          )}
          {l.dadosIlimitados ? <span className="block text-muted-foreground">{t("ativos.lin.dadosIlimitados")}</span>
            : l.dadosGb !== null && <span className="block text-muted-foreground">{t("ativos.lin.dadosGb", { n: l.dadosGb })}</span>}
        </span>
        {podeVerCustos && !cancelada && l.mensalidade !== null && l.moeda !== null && (
          <span className="flex-[0_1_8rem] text-right text-sm tabular-nums">
            <span className="font-semibold">{dinheiro(l.mensalidade, l.moeda)}</span>
            <span className="ml-1 text-xs text-muted-foreground">{t("ativos.lin.porMes")}</span>
          </span>
        )}
      </button>
    </li>
  );
}

export function ListaLinhas({ linhas, podeVerCustos, hoje, aoAbrir, linhasDoResumo }: Props) {
  const { t } = useTranslation();
  return (
    <div>
      <Resumo linhas={linhasDoResumo ?? linhas} podeVerCustos={podeVerCustos} />
      <ul aria-label={t("ativos.lin.lista")}>
        {linhas.map((l) => <Linha key={l.id} linha={l} podeVerCustos={podeVerCustos} hoje={hoje} aoAbrir={aoAbrir} />)}
      </ul>
    </div>
  );
}
