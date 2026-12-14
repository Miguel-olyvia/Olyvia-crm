/**
 * A comissão comercial do mês, em detalhe: o valor que conta (confirmado no processamento ou calculado pela regra), o estado e,
 * por negócio, de onde vem o valor («Nº 1101 · margem 6 000,00 € (30 %) · escalão 5 % → 300,00 €»). Sem a permissão de ver
 * custos a RPC não traz as margens: fica só o número do negócio e o valor. Nunca soma as duas: com confirmada, a calculada
 * aparece só como informação («diferença a acertar»). Num mês fechado sem confirmada, a calculada não entra no total e o ecrã di-lo.
 * O mesmo detalhe na aba Custo da ficha (`CustoComissao`) e na linha aberta do módulo «Custos» (`DetalheComissao`).
 */
import { Badge } from "@/components/ui/badge";
import { Seccao } from "@/components/ficha-comum/Seccao";
import { useTranslation } from "@/hooks/useTranslation";
import type { ComissaoDaPessoa, EstadoComissaoCusto, LinhaComissaoRh } from "./comissaoCusto";
import { euros } from "./formato";

const PCT = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 2 });
const percentagem = (v: number): string => `${PCT.format(v)} %`;

/** O texto de uma linha de negócio; sem os campos de margem (sem permissão), só o número. */
export function textoDaLinha(l: LinhaComissaoRh, t: (chave: string, p?: Record<string, string | number>) => string): string {
  const partes = [l.numero !== null ? t("rhCustos.comissao.negocio", { numero: l.numero }) : t("rhCustos.comissao.negocioSemNumero")];
  if (l.margem_eur !== undefined && l.margem_eur !== null) {
    partes.push(
      l.margem_pct !== undefined && l.margem_pct !== null
        ? t("rhCustos.comissao.margemPct", { valor: euros(Number(l.margem_eur), ""), pct: percentagem(Number(l.margem_pct)) })
        : t("rhCustos.comissao.margem", { valor: euros(Number(l.margem_eur), "") }),
    );
  }
  if (l.escalao && l.comissao_total !== null) {
    partes.push(t("rhCustos.comissao.escalao", { taxa: percentagem(Number(l.escalao.taxa)), valor: euros(Number(l.comissao_total), "") }));
  }
  if (l.pendente) partes.push(t(`rhCustos.comissao.pendente.${l.pendente}`));
  else if (l.evento) partes.push(t(`rhCustos.comissao.evento.${l.evento}`));
  return partes.join(" · ");
}

export function MarcaEstadoComissao({ estado }: { estado: EstadoComissaoCusto | "calculada" | "confirmada" }) {
  const { t } = useTranslation();
  return (
    <Badge variant="outline" className={estado === "confirmada" ? "font-normal border-emerald-600 text-emerald-800 dark:text-emerald-300" : "font-normal border-amber-500 text-amber-800 dark:text-amber-300"}>
      {t(`rhCustos.comissao.estado.${estado}`)}
    </Badge>
  );
}

/** O detalhe (sem título de secção): o valor, o estado, os avisos e as linhas por negócio. */
export function DetalheComissao({ comissao }: { comissao: ComissaoDaPessoa }) {
  const { t } = useTranslation();
  const titulo = t("rhCustos.comissao.linhas");
  return (
    <div className="space-y-2 text-sm" data-testid="rh-custo-comissao">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{t("rhCustos.comissao.titulo")}</span>
        <MarcaEstadoComissao estado={comissao.estado} />
        <span className="ml-auto font-bold tabular-nums">{euros(comissao.valor, "—")}</span>
      </p>
      {comissao.estado === "naoConfirmadaNoFecho" && (
        <p role="status" className="text-xs text-amber-800 dark:text-amber-300">{t("rhCustos.comissao.foraDoTotal")}</p>
      )}
      {comissao.estado === "calculada" && <p className="text-xs text-muted-foreground">{t("rhCustos.comissao.porConfirmar")}</p>}
      {comissao.diferenca !== null && (
        <p role="status" className="text-xs text-amber-800 dark:text-amber-300">
          {t("rhCustos.comissao.diferenca", { calculada: euros(comissao.calculada, ""), diferenca: euros(comissao.diferenca, "") })}
        </p>
      )}
      {comissao.linhas.length > 0 && (
        <ul aria-label={titulo} className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
          {comissao.linhas.map((l, i) => (
            <li key={`${l.negocio_id}-${l.evento ?? l.pendente ?? ""}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2">
              <span className="min-w-0">{textoDaLinha(l, t)}</span>
              <span className="tabular-nums">{euros(l.valor, "—")}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Na aba Custo da ficha: a secção «Comissão». */
export function CustoComissao({ comissao }: { comissao: ComissaoDaPessoa }) {
  const { t } = useTranslation();
  return (
    <Seccao titulo={t("rhCustos.comissao.titulo")}>
      <DetalheComissao comissao={comissao} />
    </Seccao>
  );
}
