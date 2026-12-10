/** O cabeçalho da página «Custos»: título, selo de exemplo, descrição e os dois botões do topo. */
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { SeloExemplo } from "@/components/rh-exemplo/SeloExemplo";
import { BOTAO_CONTORNO, BOTAO_GRADIENTE, ENTRADA, GRADIENTE } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

interface Props {
  aoRegistarAvulso: () => void;
  aoAtribuirEquipamento: () => void;
  /** `hr.pessoas.retribuicao.edit`: sem isto o botão «Atribuir equipamento» não aparece. */
  podeAtribuir: boolean;
}

export function CabecalhoPagina({ aoRegistarAvulso, aoAtribuirEquipamento, podeAtribuir }: Props) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-4", ENTRADA)}>
      <div className="space-y-2">
        <h1 className="flex flex-wrap items-center gap-3 text-4xl font-extrabold leading-none tracking-[-0.04em] sm:text-[56px]">
          {/* O gradiente da marca no texto (só o título; o selo fica com as suas cores). */}
          <span className={cn(GRADIENTE, "bg-clip-text pb-1 text-transparent")}>{t("rhCustos.titulo")}</span> <SeloExemplo />
        </h1>
        <p className="text-[15px] text-muted-foreground">{t("rhCustos.sub")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="button" variant="outline" onClick={aoRegistarAvulso} className={cn("min-h-11 gap-2", BOTAO_CONTORNO, FOCO)}>
          <Plus className="h-4 w-4" aria-hidden="true" />{t("rhCustos.registarAvulso")}
        </Button>
        {podeAtribuir && (
          <Button type="button" onClick={aoAtribuirEquipamento} className={cn("min-h-11 gap-2 rounded-xl font-bold", BOTAO_GRADIENTE, FOCO)}>
            <Plus className="h-4 w-4" aria-hidden="true" />{t("rhCustos.atribuirEquipamento")}
          </Button>
        )}
      </div>
    </div>
  );
}
