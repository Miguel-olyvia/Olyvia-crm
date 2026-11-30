/**
 * A «Linha associada» no detalhe de um telemóvel (P5): as linhas de comunicações que têm este aparelho (número, tipo, plano, operador, quem as usa, a fidelização e, a quem vê
 * custos, a mensalidade). Vem de `rpc_ativo_ler` (`patrimonio_ler_extra`): sem `ativos.linhas.view` a base não manda a chave e a secção nem aparece; a mensalidade só vem com
 * `ativos.custos.view`, o operador só a quem pode ver fornecedores e o nome de quem usa a linha só com `hr.pessoas.view` ou `ativos.linhas.edit`. Só leitura: as linhas
 * registam-se e atribuem-se no separador «Linhas», para onde a ligação leva. A linha e o aparelho mudam de pessoa em momentos diferentes (a atribuição da linha não toca
 * no equipamento da pessoa), por isso o utilizador de uma linha pode não ser quem tem este telemóvel.
 */
import { Link } from "react-router-dom";
import { toneBadge } from "@/components/inventory/ui/tones";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { TITULO_SECCAO } from "./DetalheBlocos";
import { dinheiro } from "./lib/licencas";
import { formatarNumero, type LinhaDoAparelho } from "./lib/linhas";

/** Onde se abre o separador das linhas (a ligação não leva o utilizador a um ecrã que ele não pode ver: só aparece com `podeAbrir`). */
export const ROTA_LINHAS = "/ativos?aba=linhas";

interface Props {
  /** As linhas do telemóvel, lidas; nunca `null` aqui (sem permissão a secção não se mostra). */
  linhas: readonly LinhaDoAparelho[];
  /** Tem `ativos.linhas.view`: a ligação ao separador das linhas só aparece com ele. */
  podeAbrir?: boolean;
}

export function LinhasDoAparelhoSecao({ linhas, podeAbrir = true }: Props) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="ativo-linhas-titulo" className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="ativo-linhas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="ativo-linhas-titulo" className={TITULO_SECCAO}>{t("ativos.lin.aparelhoSecao.titulo")}</h3>
        {podeAbrir && (
          <Link to={ROTA_LINHAS} className={cn("inline-flex min-h-11 items-center rounded-md px-2 text-xs font-semibold text-primary underline-offset-2 hover:underline", FOCO)}>
            {t("ativos.lin.aparelhoSecao.abrir")}
          </Link>
        )}
      </div>
      {linhas.length === 0
        ? <p className="text-sm text-muted-foreground">{t("ativos.lin.aparelhoSecao.nenhuma")}</p>
        : (
          <ul aria-label={t("ativos.lin.aparelhoSecao.lista")} className="space-y-1.5">
            {linhas.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted/40 px-3 py-2.5 text-sm">
                <span className="font-semibold tabular-nums">{formatarNumero(l.numero)}</span>
                <span className="min-w-0 flex-1 text-muted-foreground">{[t(`ativos.lin.tipo.${l.tipo}`), l.operadorNome, l.plano].filter(Boolean).join(" · ")}</span>
                {l.estado === "suspensa" && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", toneBadge.warn)}>{t("ativos.lin.estado.suspensa")}</span>}
                {l.utilizadorNome && <span className="text-xs text-muted-foreground">{t("ativos.lin.aparelhoSecao.utilizador", { nome: l.utilizadorNome })}</span>}
                {l.fidelizacaoAte && <span className="text-xs text-muted-foreground">{t("ativos.lin.fidelizadaAte", { data: dataPt(l.fidelizacaoAte) })}</span>}
                {l.mensalidade !== null && l.moeda !== null && (
                  <span className="text-xs tabular-nums text-muted-foreground">{`${dinheiro(l.mensalidade, l.moeda)} ${t("ativos.lin.porMes")}`}</span>
                )}
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
