// Os mosaicos do cabeçalho da ficha 360°, por cima do herói escuro: antiguidade, contrato em vigor (tipo e horas), saldo de
// férias e custo do mês. Só leitura e só o que já existe (ver `vault/maquetes/rh-wow/origens.md`, ponto 2):
// - antiguidade: `data_antiguidade` (ou a admissão; só a admissão sem `hr.pessoas.vinculos.view`), só formatada;
// - contrato: o vínculo em vigor, só com `hr.pessoas.vinculos.view` (quem chama já o anula sem a permissão);
// - férias: os números de `v_hr_ausencias_saldos` (os mesmos do contador da aba Ausências), com a regra do resumo de ausências;
//   uma recusa diz «sem acesso», nunca «0 dias»;
// - custo: NÃO se calcula ao abrir a ficha. Com `hr.pessoas.retribuicao.view` aparece «Ver custo»; só o clique monta o cálculo
//   da aba Custo (`useCustoDaPessoa`, no mês escolhido nos Custos). Sem a permissão o mosaico nem existe (nunca um zero).
import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { dataPt, euros, nomeDoMes } from "@/components/rh-exemplo/custo/formato";
import { useCustoDaPessoa } from "@/components/rh-exemplo/custo/useCustoDaPessoa";
import { useCusto } from "@/components/rh-exemplo/dados/lojaCusto";
import { dataDeHojeBase } from "@/components/rh-exemplo/lib/dataBase";
import { formatarDias } from "@/components/rh-exemplo/lib/ausencias";
import type { Pessoa } from "@/components/rh-exemplo/tipos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { saldoDeFerias, useAusenciasDaFicha } from "./ausenciasDaFichaContexto";
import { localeDaLingua } from "./carreira/linhaTempo";

export interface IndicadoresCabecalhoProps {
  pessoa: Pessoa;
  /** «4 a 3 m» e a data de onde conta; `null` sem data (não aparece). */
  antiguidade: { texto: string; desde: string } | null;
  /** O vínculo em vigor; `null` sem permissão de vínculos ou sem contrato em vigor (não aparece). */
  contrato: { tipo: string; desde: string; horasSemanais: number | null } | null;
  /** `ctx.podeVerAusenciasResumo`. */
  podeVerFerias: boolean;
  /** `hr.pessoas.retribuicao.view`: a mesma permissão que a aba Custo exige. */
  podeVerCusto: boolean;
}

const MOSAICO = "min-w-0 rounded-2xl border border-white/15 bg-white/[0.07] px-3.5 py-3";
const ROTULO = "text-xs font-semibold text-[#DCD0F0]";
const VALOR = "mt-0.5 text-lg font-extrabold leading-tight tracking-[-0.01em] text-white tabular-nums";
const NOTA = "mt-0.5 text-xs text-[#DCD0F0]/90";
const BOTAO = cn(
  "mt-1 inline-flex min-h-11 items-center justify-center rounded-xl border border-white/30 bg-white/10 px-3.5 text-sm font-semibold text-white",
  "transition-colors duration-150 hover:bg-white/20 motion-reduce:transition-none",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#1F0B41]",
);

function Mosaico({ rotulo, children, testId }: { rotulo: string; children: ReactNode; testId?: string }) {
  return (
    <div className={MOSAICO} data-testid={testId}>
      <dt className={ROTULO}>{rotulo}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

const horasLegiveis = (h: number, locale: string): string => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(h);

function MosaicoFerias() {
  const { t, language } = useTranslation();
  const locale = localeDaLingua(language);
  const ausencias = useAusenciasDaFicha();
  if (!ausencias) return null;
  if (ausencias.saldosRecusados) {
    return (
      <Mosaico rotulo={t("rhCarreira.cab.ferias")} testId="cab-ferias">
        <p className={cn(VALOR, "text-base")}>{t("hr.semAcesso")}</p>
      </Mosaico>
    );
  }
  if (ausencias.loading || ausencias.tiposLoading) {
    return (
      <Mosaico rotulo={t("rhCarreira.cab.ferias")} testId="cab-ferias">
        <p role="status" className={cn(NOTA, "flex items-center gap-1.5")}><Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("common.loading")}</p>
      </Mosaico>
    );
  }
  const saldo = saldoDeFerias(ausencias, dataDeHojeBase());
  if (!saldo) return null;
  return (
    <Mosaico rotulo={t("rhCarreira.cab.feriasDoPeriodo", { ano: saldo.periodo_inicio.slice(0, 4) })} testId="cab-ferias">
      <p className={VALOR}>{t("rhCarreira.cab.diasDisponiveis", { dias: formatarDias(Number(saldo.disponiveis), locale) })}</p>
      <p className={NOTA}>
        {t("rhCarreira.cab.feriasDetalhe", {
          adquiridos: formatarDias(Number(saldo.adquiridos), locale), gozados: formatarDias(Number(saldo.utilizados), locale),
          pendentes: formatarDias(Number(saldo.pendentes), locale),
        })}
      </p>
    </Mosaico>
  );
}

/** Só monta depois do clique: é aqui (e só aqui) que o cálculo da aba Custo corre. */
function CustoCalculado({ pessoa, mes }: { pessoa: Pessoa; mes: string }) {
  const { t } = useTranslation();
  const { custo, aCarregar, retribuicaoRecusada } = useCustoDaPessoa(pessoa, mes);
  let conteudo: ReactNode;
  if (retribuicaoRecusada) conteudo = <p className={cn(VALOR, "text-base")}>{t("hr.semAcesso")}</p>;
  else if (aCarregar && !custo) {
    conteudo = (
      <p className={cn(NOTA, "flex items-center gap-1.5")}>
        <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("rhProcReal.custo.fichaACalcular")}
      </p>
    );
  } else if (custo && custo.atual.total !== null) conteudo = <p className={VALOR}>{euros(custo.atual.total, "")}</p>;
  else if (custo) conteudo = <p className={cn(VALOR, "text-base")}>{t("rhA.custo.semSalario")}</p>;
  else conteudo = <p className={cn(VALOR, "text-base")}>{t("rhCarreira.cab.custoSemValor")}</p>;
  return <div role="status">{conteudo}</div>;
}

function MosaicoCusto({ pessoa }: { pessoa: Pessoa }) {
  const { t, language } = useTranslation();
  const mes = useCusto((e) => e.mes);
  const [ver, setVer] = useState(false);
  return (
    <Mosaico rotulo={t("rhCarreira.cab.custoDoMes", { mes: nomeDoMes(mes, language) })} testId="cab-custo">
      {ver ? (
        <CustoCalculado pessoa={pessoa} mes={mes} />
      ) : (
        <button type="button" className={BOTAO} onClick={() => setVer(true)}>{t("rhCarreira.cab.verCusto")}</button>
      )}
    </Mosaico>
  );
}

export function IndicadoresCabecalho({ pessoa, antiguidade, contrato, podeVerFerias, podeVerCusto }: IndicadoresCabecalhoProps) {
  const { t, language } = useTranslation();
  if (!antiguidade && !contrato && !podeVerFerias && !podeVerCusto) return null;
  return (
    <dl aria-label={t("rhCarreira.cab.resumo")} className="m-0 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {antiguidade && (
        <Mosaico rotulo={t("rhCarreira.cab.antiguidade")} testId="cab-antiguidade">
          <p className={VALOR}>{antiguidade.texto}</p>
          <p className={NOTA}>{t("rhCarreira.cab.desde", { data: dataPt(antiguidade.desde) })}</p>
        </Mosaico>
      )}
      {contrato && (
        <Mosaico rotulo={t("rhCarreira.cab.contrato")} testId="cab-contrato">
          <p className={cn(VALOR, "truncate")}>{contrato.tipo}</p>
          <p className={NOTA}>
            {contrato.horasSemanais !== null
              ? t("rhCarreira.cab.contratoDesdeHoras", { data: dataPt(contrato.desde), horas: horasLegiveis(contrato.horasSemanais, localeDaLingua(language)) })
              : t("rhCarreira.cab.desde", { data: dataPt(contrato.desde) })}
          </p>
        </Mosaico>
      )}
      {podeVerCusto && <MosaicoCusto pessoa={pessoa} />}
      {podeVerFerias && <MosaicoFerias />}
    </dl>
  );
}
