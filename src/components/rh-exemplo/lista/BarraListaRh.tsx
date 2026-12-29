// A barra da lista de pessoas de RH: pesquisa, chips de filtro por acesso (cada um com o seu número; o ativo leva ✓ além
// da cor) e a contagem, dita em voz alta quando muda. Alvos de 44 px e anel de foco visível.
// Novo aspeto (lote 1): vive no topo do cartão branco da lista, numa só linha que quebra em ecrãs estreitos.
import { useId } from "react";
import { Check, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { chipRh, FOCO_RH, numeroDoChip } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { FILTROS, type FiltroAcesso, type FiltroContrato } from "./filtros";

interface BarraListaRhProps {
  pesquisa: string;
  aoPesquisar: (valor: string) => void;
  filtro: FiltroAcesso;
  aoFiltrar: (filtro: FiltroAcesso) => void;
  contagens: Record<FiltroAcesso, number>;
  /** O estado do contrato: só para quem pode ver contratos. */
  contrato?: { valor: FiltroContrato; opcoes: { valor: FiltroContrato; n: number }[]; aoMudar: (contrato: FiltroContrato) => void };
  /** Quantas pessoas a lista mostra agora. */
  total: number;
}

export function BarraListaRh({ pesquisa, aoPesquisar, filtro, aoFiltrar, contagens, contrato, total }: BarraListaRhProps) {
  const { t } = useTranslation();
  const idPesquisa = useId();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-4 sm:px-[18px]">
      <div className="relative min-w-0 flex-[1_1_320px]">
        <label htmlFor={idPesquisa} className="sr-only">{t("rhForm.lista.pesquisa")}</label>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          id={idPesquisa} type="search" value={pesquisa} autoComplete="off" placeholder={t("hr.pessoas.search")}
          className={cn("h-[46px] rounded-xl border-transparent bg-muted pl-10 text-sm shadow-none focus-visible:border-primary", FOCO_RH)}
          onChange={(e) => aoPesquisar(e.target.value)}
        />
      </div>
      {contrato && (
        <div className="w-full sm:w-auto">
          <NativeSelect
            aria-label={t("rhForm.lista.contrato")} value={contrato.valor} onValueChange={(v) => contrato.aoMudar(v as FiltroContrato)}
            className={cn("h-[46px] rounded-full border-transparent bg-muted pl-4 pr-9 font-semibold", FOCO_RH)}
            options={contrato.opcoes.map((o) => ({ value: o.valor, label: `${t(o.valor === "todos" ? "rhForm.lista.contrato.todos" : `hr.estadoContrato.${o.valor}`)} (${o.n})` }))}
          />
        </div>
      )}
      <div role="group" aria-label={t("rhForm.lista.filtros")} className="flex flex-wrap gap-1.5">
        {FILTROS.map((f) => (
          <button key={f} type="button" aria-pressed={filtro === f} className={chipRh(filtro === f)} onClick={() => aoFiltrar(f)}>
            {filtro === f && <Check className="h-4 w-4" aria-hidden="true" />}
            {t(`rhForm.lista.filtro.${f}`)} <span className={numeroDoChip(filtro === f)}>{contagens[f]}</span>
          </button>
        ))}
      </div>
      <p aria-live="polite" aria-atomic="true" className="font-mono text-[13px] tabular-nums text-muted-foreground">
        {t("rhForm.lista.contagem", { n: total })}
      </p>
    </div>
  );
}
