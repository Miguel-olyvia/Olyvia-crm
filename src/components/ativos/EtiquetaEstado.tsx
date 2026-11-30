/**
 * A etiqueta de estado de relance: cor E texto E ícone (nunca só cor). Com o estado de uso da base (P2: em uso, em armazém, em reparação, a
 * devolver, emprestado, perdido ou abatido) mostra esse; sem ele (a base antiga) fica a de sempre: «Em uso» em verde, «Sem equipamento
 * ligado» em âmbar, «Livre» (um equipamento de pessoas que ninguém tem) e «Desativado» em cinza, cada um com o seu ícone. «Sem equipamento
 * ligado» é um defeito dos dados e nunca se esconde atrás do estado de uso. As cores vêm dos tons do Inventário (`ativosUi.ts`), com
 * contraste suficiente em claro e escuro.
 */
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { TOM_ESTADO, TOM_USO } from "./lib/ativosUi";
import type { EstadoUso } from "./lib/estadoUso";
import type { EstadoDoAtivo } from "./lib/resumoAtivo";

/**
 * `uso` é o estado de uso da base (P2); sem ele (a base antiga) fica a etiqueta de sempre. «Sem equipamento ligado» é um defeito dos dados e não se
 * esconde atrás do estado de uso.
 */
export function EtiquetaEstado({ estado, uso = null, className }: { estado: EstadoDoAtivo; uso?: EstadoUso | null; className?: string }) {
  const { t } = useTranslation();
  const mostraUso = uso !== null && estado.chave !== "semEquipamento";
  const { classes, Icone } = mostraUso ? TOM_USO[uso] : TOM_ESTADO[estado.chave];
  return (
    <span
      data-testid="estado-etiqueta"
      className={cn("inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", classes, className)}
    >
      <Icone aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.4} />
      {t(mostraUso ? `ativos.uso.${uso}` : `ativos.estado.${estado.chave}`)}
    </span>
  );
}
