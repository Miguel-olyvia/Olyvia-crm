/**
 * Uma pessoa com pendencias na fila de trabalho: avatar, nome, contadores por tipo (cor, icone E texto), total, o item mais
 * antigo e o selo «Fecha em N dias». A linha toda e UM botao que abre o painel da pessoa; o nome acessivel diz tudo
 * («Ana Silva, 4 pendencias: 2 horas extra e 2 alertas, mais antigo ha 24 dias, abrir»).
 */
import { ChevronRight, Clock } from "lucide-react";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { dataCurta } from "@/components/rh-exemplo/fluxosC/formatosC";
import { TIPOS_FILA, type PessoaNaFila } from "@/components/rh-exemplo/hooks/useFilaDeTrabalho";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import { AvatarRh } from "@/components/rh-exemplo/visual/AvatarRh";
import { EtiquetaDoTipo, textoDaContagem, textoDasPendencias, type Traduzir } from "./aspectoTipoFila";
import { textoDeQuando } from "./datasDaFila";

interface LinhaFilaPessoaProps {
  pessoa: PessoaNaFila;
  hoje: string;
  aoAbrir: (pessoa: PessoaNaFila) => void;
}

/** «2 horas extra, 1 justificação»: so os tipos com pendencias. */
export function resumoDasContagens(t: Traduzir, pessoa: PessoaNaFila): string {
  return TIPOS_FILA.filter((tipo) => pessoa.contagem[tipo] > 0)
    .map((tipo) => textoDaContagem(t, tipo, pessoa.contagem[tipo]))
    .join(", ");
}

export function LinhaFilaPessoa({ pessoa, hoje, aoAbrir }: LinhaFilaPessoaProps) {
  const { t } = useTranslation();
  // Um pedido de ausencia pode ser para daqui a semanas: ai diz-se quando comeca, e nao «mais antigo, hoje».
  const futuro = pessoa.maisAntigo > hoje;
  const quando = textoDeQuando(t, pessoa.maisAntigo, hoje);
  const antigo = t(futuro ? "rhFila.maisProximo" : "rhFila.maisAntigo", { data: dataCurta(pessoa.maisAntigo), quando });
  const fecha =
    pessoa.fechaEmDias === null
      ? null
      : pessoa.fechaEmDias === 0
        ? t("rhFila.fecha.hoje")
        : t(pessoa.fechaEmDias === 1 ? "rhFila.fecha.um" : "rhFila.fecha.varios", { n: String(pessoa.fechaEmDias) });

  return (
    <li>
      <button
        type="button"
        data-fila-pessoa={pessoa.pessoaId}
        aria-haspopup="dialog"
        aria-label={t("rhFila.linha.aria", {
          nome: pessoa.nome,
          resumo: `${textoDasPendencias(t, pessoa.total)}: ${resumoDasContagens(t, pessoa)}`,
          antigo,
          // A informacao mais urgente tambem entra no nome acessivel (que substitui o conteudo visivel).
          fecha: fecha ? `, ${fecha}` : "",
        })}
        onClick={() => aoAbrir(pessoa)}
        className={cn(
          "group flex min-h-11 w-full items-center gap-3.5 rounded-3xl bg-card px-4 py-3.5 text-left text-sm shadow-[0_2px_14px_hsl(var(--primary)/0.09)]",
          "transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_hsl(var(--primary)/0.18)] active:scale-[0.99] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100",
          FOCO,
        )}
      >
        <AvatarRh id={pessoa.pessoaId} iniciais={iniciaisDoNome(pessoa.nome)} className="size-11 rounded-full text-sm" />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
          <span className="min-w-0 sm:flex-1">
            <span className="block break-words text-[15px] font-bold leading-snug">{pessoa.nome}</span>
            <span className="block text-xs text-muted-foreground">
              {textoDasPendencias(t, pessoa.total)} · {t(futuro ? "rhFila.item.comeca" : "rhFila.maisAntigoCurto", { quando })}
            </span>
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            {TIPOS_FILA.filter((tipo) => pessoa.contagem[tipo] > 0).map((tipo) => (
              <EtiquetaDoTipo key={tipo} tipo={tipo} texto={textoDaContagem(t, tipo, pessoa.contagem[tipo])} />
            ))}
            {fecha && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-300">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {fecha}
              </span>
            )}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
      </button>
    </li>
  );
}
