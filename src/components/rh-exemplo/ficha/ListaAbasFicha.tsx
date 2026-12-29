// As oito abas sublinhadas da ficha de RH, fixas por baixo do cabeçalho, com contadores onde dizem alguma coisa: contratos,
// documentos e ausências por decidir (esta só quando há alguma).
//
// Quando não cabem (tablet e telemóvel) a barra rola na horizontal com encaixe (scroll-snap), a aba ativa vem
// sempre à vista, e há uma seta (botão de 44 px) de cada lado quando há abas escondidas, para que «Custo», a última,
// nunca fique cortada sem aviso. O teclado não precisa das setas: as setas do teclado já passam de aba em aba.
// Aspeto novo (lote 2): os separadores em pílula do RH (`visual/SeparadoresRh`, os mesmos de Pessoas), numa barra que fica
// colada ao topo enquanto a ficha rola.
import { useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { FUNDO_FICHA_RH } from "@/components/rh-exemplo/visual/estilos";
import { ListaSeparadoresRh, SeparadorRh } from "@/components/rh-exemplo/visual/SeparadoresRh";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { ABAS_FICHA, type AbaFicha } from "./abas";
import type { ContadoresFicha } from "./contadores";
import { useRolagemAbas } from "./useRolagemAbas";

interface SetaProps {
  lado: "anterior" | "seguinte";
  rotulo: string;
  aoClicar: () => void;
}

function Seta({ lado, rotulo, aoClicar }: SetaProps) {
  const anterior = lado === "anterior";
  const Icone = anterior ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button" aria-label={rotulo} onClick={aoClicar} tabIndex={-1} data-testid={`rh-abas-seta-${lado}`}
      className={cn(
        "absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl cartao text-foreground shadow-[0_4px_14px_hsl(var(--primary)/0.15)]",
        anterior ? "left-5 sm:left-6" : "right-5 sm:right-6", FOCO,
      )}
    >
      <Icone className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

interface Props {
  contadores: ContadoresFicha;
  /** A aba aberta, para a trazer à vista quando muda. */
  abaAtiva: AbaFicha;
}

export function ListaAbasFicha({ contadores, abaAtiva }: Props) {
  const { t } = useTranslation();
  const raiz = useRef<HTMLDivElement>(null);
  const { haAnteriores, haSeguintes, rolar } = useRolagemAbas(raiz, abaAtiva);
  const numero: Partial<Record<AbaFicha, number>> = {
    contratos: contadores.contratos,
    ...(contadores.documentos !== undefined ? { documentos: contadores.documentos } : {}),
    ...((contadores.ausenciasPorDecidir ?? 0) > 0 ? { ausencias: contadores.ausenciasPorDecidir } : {}),
  };
  return (
    <div ref={raiz} className={cn("sticky top-0 z-20 -mx-5 shrink-0 px-5 py-2 sm:-mx-6 sm:px-6", FUNDO_FICHA_RH)}>
      {haAnteriores && <Seta lado="anterior" rotulo={t("rhAbas.fichaAbas.anteriores")} aoClicar={() => rolar("anterior")} />}
      <ListaSeparadoresRh aria-label={t("rhForm.ficha.tabs.label")} className="snap-x snap-proximity scroll-px-12 [scrollbar-width:none] sm:w-full [&::-webkit-scrollbar]:hidden">
        {ABAS_FICHA.map((aba) => (
          <SeparadorRh
            key={aba} value={aba} rotulo={t(`hr.pessoa.tabs.${aba}`)} contador={numero[aba]} className="snap-start px-3.5"
            contadorLeitor={t("rhForm.ficha.tabs.contador", { n: numero[aba] ?? 0 })}
          />
        ))}
      </ListaSeparadoresRh>
      {haSeguintes && <Seta lado="seguinte" rotulo={t("rhAbas.fichaAbas.seguintes")} aoClicar={() => rolar("seguinte")} />}
    </div>
  );
}
