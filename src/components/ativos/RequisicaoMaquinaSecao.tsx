/**
 * A requisição de uma máquina de serviço no detalhe: se está fora, com quem, para onde, quando saiu e quando volta (e «Atrasada» com
 * ícone e texto), o aviso (sem bloquear) de que a última devolução foi registada como avariada, e o histórico das últimas requisições
 * (as 10 mais recentes, e «Ver todas»). Só lê: requisitar e registar o regresso são os botões do rodapé do detalhe. As requisições
 * lêem-se por `useRequisicoesMaquina` (tolerante: se a leitura falha diz-se, e a requisição aberta continua a ver-se pelos dados da lista).
 */
import { useState } from "react";
import { AlarmClock } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { AvisoAtivo } from "./AvisoAtivo";
import { TITULO_SECCAO } from "./DetalheBlocos";
import { ITENS_CHECKLIST, dataHoraCurta, estaAtrasada, horimetroTexto, type Requisicao } from "./lib/requisicao";
import type { Ativo } from "./lib/tipos";

const ULTIMAS = 10;

interface Props {
  ativo: Ativo;
  requisicoes: readonly Requisicao[];
  aCarregar: boolean;
  indisponivel: boolean;
  truncado: boolean;
  agoraMs: number;
}

function LinhaHistorico({ r }: { r: Requisicao }) {
  const { t } = useTranslation();
  const nc = r.checklistRegresso ? ITENS_CHECKLIST.filter((i) => r.checklistRegresso?.[i] === "nc").length : 0;
  const horimetro = r.horimetroSaida !== null && r.horimetroRegresso !== null
    ? t("ativos.requisicao.detalhe.horimetro", { saida: horimetroTexto(r.horimetroSaida), regresso: horimetroTexto(r.horimetroRegresso) })
    : r.horimetroSaida !== null ? t("ativos.requisicao.detalhe.horimetroSaida", { saida: horimetroTexto(r.horimetroSaida) }) : null;
  const estadoRotulo = r.estadoRegresso ? t(`ativos.requisicao.estado.${r.estadoRegresso}`) : t(`ativos.requisicao.estado.${r.estado}`);
  const problema = r.estadoRegresso === "com_danos" || r.estadoRegresso === "avariada";
  return (
    <li className="space-y-0.5 border-b py-2.5 text-sm last:border-b-0">
      <p className="break-words font-medium">
        {t("ativos.requisicao.detalhe.linha", {
          saida: dataHoraCurta(r.saidaEm), regresso: r.regressoEm ? dataHoraCurta(r.regressoEm) : t("ativos.requisicao.detalhe.emCurso"),
          pessoa: r.pessoaNome ?? "—", destino: r.destino || "—",
        })}
      </p>
      <p className={cn("text-xs", problema ? "font-semibold text-red-700 dark:text-red-400" : "text-muted-foreground")}>
        {[estadoRotulo, horimetro, nc > 0 ? t("ativos.requisicao.detalhe.nc", { n: nc }) : null].filter(Boolean).join(" · ")}
      </p>
      {r.danosDescricao && <p className="break-words text-xs text-muted-foreground">{r.danosDescricao}</p>}
    </li>
  );
}

export function RequisicaoMaquinaSecao({ ativo, requisicoes, aCarregar, indisponivel, truncado, agoraMs }: Props) {
  const { t } = useTranslation();
  const [todas, setTodas] = useState(false);
  const aberta = ativo.requisicaoAberta ?? null;
  const historico = requisicoes.filter((r) => r.estado === "devolvida");
  const visiveis = todas ? historico : historico.slice(0, ULTIMAS);

  return (
    <section aria-labelledby="detalhe-requisicao-titulo" className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
      <h3 id="detalhe-requisicao-titulo" className={TITULO_SECCAO}>{t("ativos.requisicao.detalhe.titulo")}</h3>
      {aberta && (
        <div data-testid="detalhe-requisicao-aberta" className="space-y-1.5 text-sm font-semibold">
          <p className="break-words">
            {t("ativos.requisicao.detalhe.aberta", {
              pessoa: aberta.pessoaNome ?? t("ativos.requisicao.lista.semPessoa"), destino: aberta.destino || "—",
              saida: dataHoraCurta(aberta.saidaEm), volta: dataHoraCurta(aberta.regressoPrevistoEm),
            })}
          </p>
          {estaAtrasada(aberta, agoraMs) && (
            <p className="flex items-center gap-1.5 text-red-700 dark:text-red-400">
              <AlarmClock aria-hidden="true" className="h-4 w-4 shrink-0" />
              {t("ativos.requisicao.detalhe.atrasada")}
            </p>
          )}
        </div>
      )}
      {!aberta && ativo.ultimoRegressoEstado === "avariada" && (
        <AvisoAtivo tom="aviso" role="note" data-testid="detalhe-aviso-avariada">{t("ativos.requisicao.aviso.avariada")}</AvisoAtivo>
      )}

      <div className="space-y-1">
        <h4 className="text-sm font-semibold">{t("ativos.requisicao.detalhe.historico")}</h4>
        {indisponivel && <p role="status" className="text-xs text-muted-foreground">{t("ativos.requisicao.detalhe.indisponivel")}</p>}
        {!indisponivel && !aCarregar && historico.length === 0 && <p className="text-xs text-muted-foreground">{t("ativos.requisicao.detalhe.semHistorico")}</p>}
        {visiveis.length > 0 && <ul>{visiveis.map((r) => <LinhaHistorico key={r.id} r={r} />)}</ul>}
        {historico.length > ULTIMAS && (
          <button
            type="button" onClick={() => setTodas((v) => !v)} aria-expanded={todas}
            className={cn("min-h-11 rounded-lg px-1 text-sm font-semibold text-primary underline-offset-2 hover:underline dark:text-violet-300", FOCO)}
          >
            {todas ? t("ativos.requisicao.detalhe.verMenos") : t("ativos.requisicao.detalhe.verTodas", { n: historico.length })}
          </button>
        )}
        {truncado && <p className="text-xs text-muted-foreground">{t("ativos.requisicao.detalhe.truncado")}</p>}
      </div>
    </section>
  );
}
