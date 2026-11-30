/**
 * O horímetro manual de uma máquina de serviço (P3): as horas e a data da leitura. É a leitura da ficha, escrita à mão: a das requisições (saída e
 * regresso) é outra e não se altera, e mostra-se por baixo (só leitura) quando a máquina já existe. A data da leitura não está no futuro; sem ela, a
 * base põe a de hoje, e com horas já escritas não se pode apagar só a data.
 */
import { CampoTexto } from "@/components/rh-exemplo/form/Campos";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useRequisicoesMaquina } from "@/hooks/ativos/useRequisicoesMaquina";
import { useTranslation } from "@/hooks/useTranslation";
import { hojeLocal } from "@/lib/hr/custoBase";
import { CampoNumero } from "./CampoNumero";
import { ultimaLeituraDasRequisicoes, type DetalhesFicha } from "./lib/detalhesAtivo";
import { horimetroTexto } from "./lib/requisicao";

interface Props {
  detalhes: DetalhesFicha;
  mudar: (parcial: Partial<DetalhesFicha>) => void;
  erro: (campo: "horimetro" | "horimetroEm") => string | null;
  /** A máquina que se edita (vazio num registo novo: ainda não tem requisições). */
  ativoId?: string | null;
}

const ID_REQUISICOES = "ativo-horimetro-requisicoes";

/** A última leitura das requisições da máquina, só para ler: as horas e o dia, ou porque não há. */
function LeituraDasRequisicoes({ ativoId }: { ativoId: string }) {
  const { t } = useTranslation();
  const { requisicoes, aCarregar, indisponivel } = useRequisicoesMaquina(ativoId, true);
  const leitura = ultimaLeituraDasRequisicoes(requisicoes);
  const texto = aCarregar
    ? t("ativos.ficha.horimetroRequisicoesACarregar")
    : indisponivel
      ? t("ativos.ficha.horimetroRequisicoesErro")
      : leitura
        ? t("ativos.ficha.horimetroRequisicoes", { horas: horimetroTexto(leitura.horas), data: dataPt(leitura.em) })
        : t("ativos.ficha.horimetroRequisicoesNenhuma");
  return (
    <p id={ID_REQUISICOES} data-testid="horimetro-requisicoes" role={aCarregar ? "status" : undefined} className="text-xs text-muted-foreground">
      {texto}
    </p>
  );
}

export function CamposHorimetro({ detalhes, mudar, erro, ativoId = null }: Props) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <CampoNumero
          id="ativo-horimetro" label={t("ativos.ficha.horimetro")} valor={detalhes.horimetroHoras}
          onChange={(v) => mudar({ horimetroHoras: v })} ajuda={t("ativos.ficha.horimetroAjuda")} erro={erro("horimetro")}
          descritoPor={ativoId ? ID_REQUISICOES : undefined}
        />
        {ativoId && <LeituraDasRequisicoes ativoId={ativoId} />}
      </div>
      <CampoTexto
        id="ativo-horimetro-em" label={t("ativos.ficha.horimetroEm")} tipo="date" valor={detalhes.horimetroEm} max={hojeLocal()}
        onChange={(v) => mudar({ horimetroEm: v })} erro={erro("horimetroEm")}
      />
    </div>
  );
}
