/**
 * O cartao de um processo no pipeline: quem e, o cargo, os DOIS selos (admissao e portal), a validade do link, quando foi
 * submetida ou devolvida, a faixa de progresso e a acao «Rever».
 *
 * So metadados, os que `rpc_hr_admissao_listar` devolve: nunca o token, o rascunho nem os dados da submissao. O e-mail de
 * destino NAO esta aqui porque a lista nao o traz (esta na ficha, no cartao do convite). Para quem nao tem
 * `hr.onboarding.restrito`, um processo cancelado ou rejeitado chega `terminado`: so se sabe que terminou, sem datas e sem
 * revisao.
 *
 * `aspeto="cartao"` (so aspeto, usado pelo quadro em colunas de /rh-exemplo): o mesmo conteudo e as mesmas acoes, num cartao
 * branco arredondado com sombra. Sem `aspeto`, fica a linha de sempre (pipeline antigo e ficha).
 */
import { ClipboardCheck, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { FaixaProgressoAdmissao } from "@/components/hr/admissao/FaixaProgressoAdmissao";
import { fraseDoPortal } from "@/components/hr/admissao/aspectoSelos";
import { SelosAdmissao } from "@/components/hr/admissao/SelosAdmissao";
import { useTranslation } from "@/hooks/useTranslation";
import type { ItemPipeline } from "@/lib/hr/admissaoPipeline";
import { formatarDataHora } from "@/lib/hr/conviteAdmissaoEcra";
import { cn } from "@/lib/utils";

interface CartaoAdmissaoProps {
  item: ItemPipeline;
  /** `hr.onboarding.approve`: so quem pode aprovar abre a revisao (a base recusaria com HRA31). */
  podeRever: boolean;
  aoRever: (item: ItemPipeline) => void;
  aoAbrirFicha: (pessoaId: string) => void;
  aspeto?: "linha" | "cartao";
  /** `false` esconde a faixa de progresso (a ficha de /rh-exemplo já mostra a sua por cima do cartão). Por omissão aparece. */
  comFaixa?: boolean;
}

export function CartaoAdmissao({ item, podeRever, aoRever, aoAbrirFicha, aspeto = "linha", comFaixa = true }: CartaoAdmissaoProps) {
  const { t } = useTranslation();
  const terminado = item.estado === "terminado";
  const frase = fraseDoPortal(t, item.estadoPortal, item.validUntil, item.estado);
  const submetidoEm = formatarDataHora(item.submetidoEm);
  const devolvidaEm = formatarDataHora(item.devolvidaEm);
  const revisavel = podeRever && !terminado && item.estado !== "desconhecido";
  const cartao = aspeto === "cartao";

  return (
    <li
      className={cn(
        "space-y-3",
        cartao
          ? "rounded-2xl border border-border/60 bg-card p-4 shadow-[0_2px_10px_hsl(var(--primary)/0.07)] transition-shadow hover:shadow-[0_6px_20px_hsl(var(--primary)/0.12)] animate-in fade-in-0 slide-in-from-bottom-2 duration-300 motion-reduce:animate-none motion-reduce:transition-none"
          : "px-4 py-3",
      )}
    >
      <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2", cartao && "gap-x-2")}>
        <div className="min-w-0 space-y-0.5">
          <button
            type="button"
            onClick={() => aoAbrirFicha(item.pessoaId)}
            aria-label={t("rhAdm.cartao.abrirFicha", { nome: item.nome })}
            className={cn(
              "relative min-h-11 min-w-0 rounded-sm text-left text-sm hover:underline",
              cartao ? "font-bold text-foreground" : "font-medium",
              FOCO,
            )}
          >
            {item.nome}
          </button>
          {!terminado && (
            <p className="text-sm text-muted-foreground">{item.cargo ?? t("rhAdm.cartao.semCargo")}</p>
          )}
        </div>
        {revisavel && (
          <Button
            type="button"
            size="sm"
            variant={item.estado === "submetida" ? "default" : "outline"}
            className={cn(
              "min-h-11 gap-2",
              cartao && "rounded-xl",
              cartao && item.estado === "submetida" && "border-transparent bg-[image:var(--gradient-primary)] text-white shadow-[0_6px_20px_hsl(var(--primary)/0.3)] hover:opacity-95",
              FOCO,
            )}
            aria-label={t("rhAdm.cartao.reverRotulo", { nome: item.nome })}
            onClick={() => aoRever(item)}
          >
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            {t("rhAdm.cartao.rever")}
          </Button>
        )}
      </div>

      <SelosAdmissao estado={item.estado} estadoPortal={item.estadoPortal} className={cartao ? "gap-x-4 gap-y-1.5" : undefined} />

      <div className="space-y-1 text-sm">
        {item.estado === "submetida" && (
          <p className={cn("flex items-center gap-1.5 font-medium", cartao && "text-xs font-semibold text-pink-700 dark:text-pink-300")}>
            <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t("rhAdm.cartao.esperaRH")}
          </p>
        )}
        {frase && <p>{frase}</p>}
        {submetidoEm && <p className="text-muted-foreground">{t("rhAdm.cartao.submetidoEm", { data: submetidoEm })}</p>}
        {devolvidaEm && <p className="text-muted-foreground">{t("rhAdm.cartao.devolvidaEm", { data: devolvidaEm })}</p>}
        {terminado && <p className="text-muted-foreground">{t("rhAdm.cartao.restrito")}</p>}
      </div>

      {comFaixa && <FaixaProgressoAdmissao estado={item.estado} />}
    </li>
  );
}
