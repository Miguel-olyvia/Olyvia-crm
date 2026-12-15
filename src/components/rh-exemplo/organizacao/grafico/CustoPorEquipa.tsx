/**
 * «Custo por equipa» no organograma: o botão de alternar, o motor (só montado quando se liga) e a nota do mês.
 *
 * O botão só aparece a quem tem `hr.pessoas.retribuicao.view` (decide quem o desenha). Só com o botão ligado se monta o
 * motor dos Custos (`useCustoDaOrganizacao`) e a recolha de assiduidade, exatamente como o ecrã «Custos» (num mês aberto);
 * desligado, nada se lê. O mês é o do store dos Custos. O custo aparece só nos CENTROS (o mesmo número dos Custos com o
 * filtro desse local) e o total da organização por cima; sem valor nunca se mostra zero.
 */
import { useEffect, useMemo } from "react";
import { Coins, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { euros, nomeDoMes } from "@/components/rh-exemplo/custo/formato";
import { useCustoDaOrganizacao } from "@/components/rh-exemplo/custo/useCustoDaPessoa";
import { custosDoOrganograma, type CustosDoOrganograma } from "@/components/rh-exemplo/organizacao/grafico/custosDoOrganograma";
import { RecolhaDeAssiduidade } from "@/components/rh-exemplo/processamento/useCalculoReal";
import { BOTAO_CONTORNO } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

export type EstadoCustoOrganograma =
  | { tipo: "aCalcular" }
  /** Sem permissão na base, sem linhas ou ninguém com valor: não se mostra nada (nunca 0 €). */
  | { tipo: "nada"; semValoresGravados: boolean }
  | { tipo: "erro" }
  | { tipo: "pronto"; custos: CustosDoOrganograma; pendentes: number; semValoresGravados: boolean };

export function BotaoCustoPorEquipa({ ligado, aoAlternar }: { ligado: boolean; aoAlternar: () => void }) {
  const { t } = useTranslation();
  return (
    <Button
      type="button" variant="outline" aria-pressed={ligado} onClick={aoAlternar}
      className={cn("min-h-11 gap-1.5", BOTAO_CONTORNO, ligado && "border-primary/50 bg-primary/[0.07] text-violet-700 dark:bg-primary/20 dark:text-violet-200")}
    >
      <Coins className="h-4 w-4" aria-hidden="true" />{t("rhOrg.custo.botao")}
    </Button>
  );
}

interface MotorProps {
  mes: string;
  centroIds: readonly string[];
  aoMudar: (estado: EstadoCustoOrganograma) => void;
}

/** O motor dos Custos, montado só com o botão ligado: lê, calcula e devolve o estado por `aoMudar`. Não desenha nada visível. */
export function MotorCustoOrganograma({ mes, centroIds, aoMudar }: MotorProps) {
  const org = useCustoDaOrganizacao(mes);
  const { linhas, calculo, ano, mesNum, fechado, semPermissaoCusto, baseACarregar, baseTemDados, erroBase, gravadosACarregar, semValoresGravados } = org;
  const chaveCentros = centroIds.join("|");
  const estado = useMemo<EstadoCustoOrganograma>(() => {
    if (semPermissaoCusto) return { tipo: "nada", semValoresGravados: false };
    if ((erroBase !== null && !baseTemDados) || calculo.pessoasErro) return { tipo: "erro" };
    if (baseACarregar || gravadosACarregar || calculo.pessoasACarregar || calculo.aCarregar) return { tipo: "aCalcular" };
    const custos = custosDoOrganograma(linhas, chaveCentros === "" ? [] : chaveCentros.split("|"));
    if (custos.total === null) return { tipo: "nada", semValoresGravados };
    return { tipo: "pronto", custos, pendentes: fechado ? 0 : calculo.pendentes, semValoresGravados };
  }, [semPermissaoCusto, erroBase, baseTemDados, calculo.pessoasErro, baseACarregar, gravadosACarregar, calculo.pessoasACarregar, calculo.aCarregar, linhas, chaveCentros, fechado, calculo.pendentes, semValoresGravados]);
  useEffect(() => aoMudar(estado), [estado, aoMudar]);
  // Como nos Custos: num mês fechado leem-se os valores gravados e a recolha viva nem se monta.
  return !fechado && !semPermissaoCusto ? <RecolhaDeAssiduidade calculo={calculo} ano={ano} mes={mesNum} /> : null;
}

/** A nota por cima do organograma: o mês, o total da organização e os avisos (a calcular, mês fechado sem valores, erro). */
export function NotaCustoPorEquipa({ estado, mes }: { estado: EstadoCustoOrganograma; mes: string }) {
  const { t, language } = useTranslation();
  const nomeMes = nomeDoMes(mes, language);
  const semGravados = (estado.tipo === "nada" || estado.tipo === "pronto") && estado.semValoresGravados;
  return (
    <div role="status" aria-live="polite" className="space-y-1 text-sm" data-testid="rhorg-custo-nota">
      {estado.tipo === "aCalcular" && (
        <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />{t("rhOrg.custo.aCalcular", { mes: nomeMes })}</p>
      )}
      {estado.tipo === "erro" && (
        <p className="flex items-start gap-2 text-destructive"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{t("rhOrg.custo.erro")}</p>
      )}
      {estado.tipo === "pronto" && estado.custos.total !== null && (
        <p className="font-semibold text-violet-700 dark:text-violet-300">
          {t("rhOrg.custo.total", { mes: nomeMes, valor: euros(estado.custos.total, "—") })}
          <span className="ml-2 font-normal text-muted-foreground">{t("rhOrg.custo.nota")}</span>
        </p>
      )}
      {estado.tipo === "pronto" && estado.pendentes > 0 && (
        <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />{t("rhOrg.custo.pendentes", { n: estado.pendentes })}</p>
      )}
      {semGravados && <p className="text-amber-800 dark:text-amber-300">{t("rhOrg.custo.semValoresGravados", { mes: nomeMes })}</p>}
    </div>
  );
}
