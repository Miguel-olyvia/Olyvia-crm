// Anterior, "n de N", seguinte e Fechar (44 px), à direita do cabeçalho da ficha. Os botões respondem também a [ e ].
// Aspeto novo: botões de vidro por cima do herói escuro.
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SheetClose } from "@/components/ui/sheet";
import { BOTAO_VIDRO_ICONE } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import type { TeclaNavegacao, Vizinhas } from "./navegacao";

interface BotoesNavegacaoProps {
  vizinhas: Vizinhas;
  /** Passa à pessoa `id`; `qual` diz que botão (ou tecla) foi usado, para o foco voltar a ele. */
  aoIr: (id: string, qual: TeclaNavegacao) => void;
}

const BOTAO = BOTAO_VIDRO_ICONE;

export function BotoesNavegacao({ vizinhas: v, aoIr }: BotoesNavegacaoProps) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t("rhForm.nav.label")} className="ml-auto flex shrink-0 items-center gap-1">
      <Button
        type="button" variant="ghost" data-seta="anterior" disabled={v.anterior === null} className={BOTAO}
        aria-label={t("rhForm.nav.prev")} aria-keyshortcuts="[" title={t("rhForm.nav.hint")}
        onClick={() => v.anterior && aoIr(v.anterior, "anterior")}
      >
        <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      </Button>
      <span className="min-w-14 shrink-0 whitespace-nowrap px-1 text-center font-mono text-[13px] tabular-nums text-white/85">
        {v.posicao > 0
          ? t("rhForm.nav.position", { n: v.posicao, total: v.total })
          : <span className="sr-only">{t("rhForm.nav.positionNone")}</span>}
      </span>
      <Button
        type="button" variant="ghost" data-seta="seguinte" disabled={v.seguinte === null} className={BOTAO}
        aria-label={t("rhForm.nav.next")} aria-keyshortcuts="]" title={t("rhForm.nav.hint")}
        onClick={() => v.seguinte && aoIr(v.seguinte, "seguinte")}
      >
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </Button>
      <SheetClose asChild>
        <Button type="button" variant="ghost" className={BOTAO} aria-label={t("rhForm.nav.close")}>
          <X className="h-5 w-5" aria-hidden="true" />
        </Button>
      </SheetClose>
    </div>
  );
}
