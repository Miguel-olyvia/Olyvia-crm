/**
 * Passo 7 do «Fecho do mês guiado»: o total bruto de cada pessoa ao lado do mês IMEDIATAMENTE anterior, só se esse período estiver
 * FECHADO (os valores gravados ao fechar). Sem leituras novas: o período anterior lê-se com `useProcessamentoPeriodo` e os seus
 * resultados com `useProcessamentoResultados` (que exige ver períodos E retribuições: sem elas a secção não mostra valores, nunca
 * zeros). O mês dos subsídios vem da configuração existente (`useSubsidiosAssinatura` com período, `useSubsidiosConfig` sem ele).
 * O limiar (5–30 %, 10 % por omissão) e a escolha dos subsídios ficam só no ecrã: não se gravam. Só realce, nunca bloqueia.
 *
 * Só se monta quando se abre o passo, por isso as leituras do mês anterior só correm quando alguém quer comparar.
 */
import { useId, useMemo, useState } from "react";
import { Lock } from "lucide-react";
import {
  resultadoDeLinhaGravada,
  useProcessamentoResultados,
} from "@/components/rh-exemplo/hooks/useProcessamentoResultados";
import { useProcessamentoPeriodo } from "@/components/rh-exemplo/hooks/useProcessamentoPeriodo";
import { useSubsidiosAssinatura } from "@/components/rh-exemplo/hooks/useSubsidiosAssinatura";
import { useSubsidiosConfig } from "@/components/rh-exemplo/hooks/useSubsidiosConfig";
import type { ResultadoProcessamentoPessoa } from "@/components/rh-exemplo/lib/processamentoTotais";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { CARTAO, NOTA_RH, TABELA_RH } from "@/components/rh-exemplo/visual/estilos";
import { Button } from "@/components/ui/button";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { euros, nomeDoMes } from "../formatosC";
import {
  LIMIAR_MAXIMO,
  LIMIAR_MINIMO,
  LIMIAR_OMISSAO,
  abreSemSubsidios,
  compararMeses,
  estadoDaComparacao,
  limiarValido,
  mesAnterior,
  mesPagaSubsidios,
  ordenarComparacao,
  totalComparavel,
  type ColunaComparada,
} from "./comparacao";

/** As mesmas chaves das colunas da tabela do mês. */
const CHAVE_DA_COLUNA: Record<ColunaComparada, string> = {
  base: "rhFluxosC.proc.coluna.base",
  codigos: "rhProcReal.coluna.codigos",
  faltas: "rhProcReal.coluna.faltas",
  subsidios: "rhFluxosC.proc.coluna.subsidios",
  regras: "rhFluxosC.proc.coluna.regras",
  pontuais: "rhFluxosC.proc.coluna.pontuais",
};

export interface ComparacaoMesAnteriorProps {
  /** O mês do FECHO (1-12) e o seu ano. */
  ano: number;
  mes: number;
  /** O período deste mês (`null` = por abrir): decide o mês dos subsídios pela base ou pela configuração. */
  periodoId: string | null;
  /** O que a tabela mostra agora: o cálculo de agora (aberto) ou o gravado (fechado). */
  atual: ReadonlyMap<string, { resultado: ResultadoProcessamentoPessoa }>;
  /** Sem permissão para ver as retribuições ou os resultados: não se mostram valores (nunca zeros). */
  atualRecusado: boolean;
  /** Fechado sem valores gravados (ou ainda por ler): não há o que comparar. */
  atualSemValores: boolean;
  /** Pessoas ainda a calcular neste mês. */
  aCalcular: number;
  /** Quem ainda está a calcular (mês aberto): sem valor de agora, mostra-se «a calcular» e não «só no mês anterior». */
  aCalcularIds: ReadonlySet<string>;
  nomeDe: (pessoaId: string) => string;
}

export function ComparacaoMesAnterior(props: ComparacaoMesAnteriorProps) {
  const { t } = useTranslation();
  const anterior = mesAnterior(props.ano, props.mes);
  const chaveAnterior = `${anterior.ano}-${String(anterior.mes).padStart(2, "0")}`;
  const periodoAnterior = useProcessamentoPeriodo(anterior.ano, anterior.mes);
  const fechadoAnterior = periodoAnterior.periodo?.estado === "fechado";
  const leituraAnterior = useProcessamentoResultados(periodoAnterior.periodo?.id, fechadoAnterior);

  const estado = estadoDaComparacao({
    atualRecusado: props.atualRecusado,
    atualSemValores: props.atualSemValores,
    periodoAnterior,
    leituraAnterior,
  });
  if (estado === "recusado") return <p className={NOTA_RH}>{t("rhProcReal.fecho.semPermissaoGravado")}</p>;
  if (estado === "a_carregar") return <div className="flex justify-center py-8"><OlyviaLoader size={24} /></div>;
  if (estado === "sem_anterior") {
    return <p className={NOTA_RH}>{t("rhProcReal.guiado.comp.semAnterior", { mes: nomeDoMes(chaveAnterior) })}</p>;
  }
  if (estado === "erro") {
    return (
      <div className={cn(NOTA_RH, "flex flex-wrap items-center gap-3")}>
        <span className="flex-1">{t("rhProcReal.fecho.erroLerGravado")}</span>
        <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={leituraAnterior.recarregar}>
          {t("rhProcReal.fecho.tentarDeNovo")}
        </Button>
      </div>
    );
  }
  if (estado === "antes_do_registo") return <p className={NOTA_RH}>{t("rhProcReal.fecho.antesDoRegisto")}</p>;
  if (estado === "sem_valores") return <p className={NOTA_RH}>{t("rhProcReal.guiado.comp.semValoresAtuais")}</p>;

  return <TabelaComparacao {...props} chaveAnterior={chaveAnterior} linhasAnteriores={leituraAnterior.porPessoa} />;
}

interface TabelaProps extends ComparacaoMesAnteriorProps {
  chaveAnterior: string;
  linhasAnteriores: ReturnType<typeof useProcessamentoResultados>["porPessoa"];
}

function TabelaComparacao({ ano, mes, periodoId, atual, aCalcular, aCalcularIds, nomeDe, chaveAnterior, linhasAnteriores }: TabelaProps) {
  const { t, language } = useTranslation();
  // A língua da app, como os outros ecrãs do RH (`Intl.*Format(language, …)`).
  const percentagem = useMemo(
    () => new Intl.NumberFormat(language, { maximumFractionDigits: 1, minimumFractionDigits: 1, signDisplay: "exceptZero" }),
    [language],
  );
  const idLimiar = useId();
  const idSubsidios = useId();
  const [limiar, setLimiar] = useState(LIMIAR_OMISSAO);
  // `null` = ainda a escolha por omissão (que depende de leituras): a pessoa só a muda com o interruptor. Não se grava.
  const [escolhaSubsidios, setEscolhaSubsidios] = useState<boolean | null>(null);
  const assinatura = useSubsidiosAssinatura(periodoId);
  const config = useSubsidiosConfig(!periodoId);

  const anteriores = useMemo(() => {
    const mapa = new Map<string, ResultadoProcessamentoPessoa>();
    for (const [id, linha] of linhasAnteriores) mapa.set(id, resultadoDeLinhaGravada(linha));
    return mapa;
  }, [linhasAnteriores]);
  const atuais = useMemo(() => {
    const mapa = new Map<string, ResultadoProcessamentoPessoa>();
    for (const [id, linha] of atual) mapa.set(id, linha.resultado);
    return mapa;
  }, [atual]);

  const pagaAgora = mesPagaSubsidios(mes, assinatura.leitura, config.config);
  const ignorar = escolhaSubsidios ?? abreSemSubsidios(pagaAgora, anteriores.values());
  const linhas = useMemo(
    () => ordenarComparacao(compararMeses({ anterior: anteriores, atual: atuais, ignorarSubsidios: ignorar, limiar }), nomeDe),
    [anteriores, atuais, ignorar, limiar, nomeDe],
  );
  const foraDoNormal = linhas.filter((l) => l.destaque).length;
  const mesAtualNome = nomeDoMes(`${ano}-${String(mes).padStart(2, "0")}`);
  const mesAnteriorNome = nomeDoMes(chaveAnterior);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-3">
          <label htmlFor={idLimiar} className="text-sm font-semibold">{t("rhProcReal.guiado.comp.limiar")}</label>
          <input
            id={idLimiar}
            type="range"
            min={LIMIAR_MINIMO}
            max={LIMIAR_MAXIMO}
            step={1}
            value={limiar}
            onChange={(e) => setLimiar(limiarValido(Number(e.target.value)))}
            aria-valuetext={`${limiar} %`}
            className="h-11 w-40 cursor-pointer accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          />
          <output htmlFor={idLimiar} className="min-w-[3.5rem] text-sm font-bold tabular-nums">{limiar} %</output>
        </div>
        <label htmlFor={idSubsidios} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm sm:ml-auto">
          <Switch id={idSubsidios} checked={ignorar} onCheckedChange={(v) => setEscolhaSubsidios(v === true)} />
          {t("rhProcReal.guiado.comp.ignorarSubsidios")}
        </label>
      </div>

      <p className={NOTA_RH}>{t("rhProcReal.guiado.comp.nota", { mes: mesAnteriorNome })}</p>
      {aCalcular > 0 && <p role="status" className="text-sm text-muted-foreground">{t("rhProcReal.aCalcular", { n: aCalcular })}</p>}

      <div className="flex flex-wrap gap-2">
        <PilulaRh tom={foraDoNormal > 0 ? "aviso" : "neutro"}>{t("rhProcReal.guiado.comp.foraDoNormal", { n: foraDoNormal })}</PilulaRh>
        <PilulaRh tom="neutro" className="tabular-nums">
          {t("rhProcReal.guiado.comp.total", {
            antes: euros(totalComparavel(anteriores.values(), ignorar)),
            depois: euros(totalComparavel(atuais.values(), ignorar)),
          })}
        </PilulaRh>
      </div>

      <div className={cn(CARTAO, TABELA_RH, "overflow-hidden shadow-none")}>
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("rhProcReal.guiado.comp.tabela")}</caption>
            <thead className="sticky top-0 z-[1] border-b bg-muted text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2">{t("rhFluxosC.proc.coluna.pessoa")}</th>
                <th scope="col" className="px-4 py-2 text-right">
                  <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" aria-hidden="true" />{t("rhProcReal.guiado.comp.colunaAnterior", { mes: mesAnteriorNome })}</span>
                </th>
                <th scope="col" className="px-4 py-2 text-right">{mesAtualNome}</th>
                <th scope="col" className="px-4 py-2 text-right">{t("rhProcReal.guiado.comp.colunaDiferenca")}</th>
                <th scope="col" className="hidden px-4 py-2 sm:table-cell">{t("rhProcReal.guiado.comp.colunaOndeMudou")}</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr
                  key={l.pessoaId}
                  className={cn(
                    "border-b last:border-b-0",
                    l.destaque && "bg-amber-50 shadow-[inset_3px_0_0_#f59e0b] dark:bg-amber-500/10",
                  )}
                >
                  <th scope="row" className="px-4 py-2.5 text-left font-medium">
                    {nomeDe(l.pessoaId)}
                    {l.destaque && <span className="sr-only"> ({t("rhProcReal.guiado.comp.foraDoNormalSr")})</span>}
                  </th>
                  <td className="px-4 py-2.5 text-right tabular-nums">{l.anterior === null ? "—" : euros(l.anterior)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{l.atual === null ? "—" : euros(l.atual)}</td>
                  <td className="px-4 py-2.5 text-right">
                    {l.presenca === "so_anterior" && aCalcularIds.has(l.pessoaId) ? (
                      <PilulaRh tom="neutro">{t("rhProcReal.guiado.comp.aCalcular")}</PilulaRh>
                    ) : l.presenca !== "ambos" ? (
                      <PilulaRh tom="info">{t(l.presenca === "so_atual" ? "rhProcReal.guiado.comp.soAtual" : "rhProcReal.guiado.comp.soAnterior")}</PilulaRh>
                    ) : l.variacaoPct === null || l.diferenca === null ? (
                      "—"
                    ) : (
                      <span className="inline-flex flex-col items-end gap-0.5">
                        <PilulaRh tom={l.destaque ? "aviso" : "neutro"} className="tabular-nums">
                          <span aria-hidden="true">{l.diferenca >= 0 ? "▲" : "▼"}&nbsp;</span>
                          {percentagem.format(l.variacaoPct)} %
                        </PilulaRh>
                        <span className="text-xs tabular-nums text-muted-foreground">{l.diferenca > 0 ? "+" : ""}{euros(l.diferenca)}</span>
                      </span>
                    )}
                  </td>
                  <td className="hidden px-4 py-2.5 text-[13px] text-muted-foreground sm:table-cell">
                    {l.ondeMudou ? t(CHAVE_DA_COLUNA[l.ondeMudou]) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("rhProcReal.guiado.comp.rodape", { limiar })}</p>
    </div>
  );
}
