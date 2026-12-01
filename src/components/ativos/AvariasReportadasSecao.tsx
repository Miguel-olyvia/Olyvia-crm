/**
 * «Avarias reportadas» no detalhe de um ativo: o que os colaboradores avisaram (a área «Eu») sobre o equipamento que têm consigo, a mais recente primeiro, com o dia e a
 * descrição. Só para quem gere os ativos (a base só dá a descrição a quem tem `ativos.edit`). Nunca diz quem reportou: o evento grava o autor a nulo de propósito, e o
 * ecrã também não o procura.
 */
import { useTranslation } from "@/hooks/useTranslation";
import { TITULO_SECCAO } from "./DetalheBlocos";
import { avariaDia, type AvariaReportada } from "./lib/avarias";

interface Props {
  /** As avarias da leitura completa, da mais recente para a mais antiga; vazia = ninguém reportou. */
  avarias: readonly AvariaReportada[];
}

const TITULO_ID = "detalhe-avarias-titulo";

export function AvariasReportadasSecao({ avarias }: Props) {
  const { t } = useTranslation();
  return (
    <section data-testid="detalhe-avarias" aria-labelledby={TITULO_ID} className="rounded-2xl border bg-card p-4 sm:p-5">
      <h3 id={TITULO_ID} className={TITULO_SECCAO}>{t("ativos.detalhe.avarias.titulo")}</h3>
      <p className="mt-1 text-xs text-muted-foreground">{t("ativos.detalhe.avarias.ajuda")}</p>
      {avarias.length === 0 ? (
        <p data-testid="detalhe-avarias-vazio" className="mt-3 text-sm text-muted-foreground">{t("ativos.detalhe.avarias.vazio")}</p>
      ) : (
        <ul aria-label={t("ativos.detalhe.avarias.lista")} className="mt-3 divide-y">
          {avarias.map((a, i) => (
            // Os eventos não trazem identificador: a lista só se redesenha inteira (nunca se reordena no sítio), por isso o índice serve de chave.
            <li key={`${a.em}-${i}`} className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:gap-4">
              <time dateTime={a.em} className="shrink-0 text-sm font-semibold tabular-nums sm:w-24">{avariaDia(a.em)}</time>
              <p className="min-w-0 whitespace-pre-line break-words text-sm">{a.descricao}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
