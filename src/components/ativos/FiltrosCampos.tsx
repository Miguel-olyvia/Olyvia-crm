/**
 * Os filtros por característica da lista (P3b): no separador aberto, um seletor por cada definição ATIVA de tipo lista ou sim/não dos tipos presentes, com o nome do tipo
 * quando há mais de um. Filtra-se tudo no ecrã (a lista vem inteira, até 2000). Escondidos por baixo de «Características» para não encher a barra de ferramentas.
 */
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { rotuloDaOpcao, rotuloDoCampo, type DefCampo, type Lingua } from "./lib/camposTipo";
import { contarFiltrosCampos, type FiltroCampos } from "./lib/filtrarAtivos";
import type { Ativo } from "./lib/tipos";

interface Props {
  /** As definições ativas de lista ou sim/não dos tipos presentes no separador. */
  defs: readonly DefCampo[];
  valor: FiltroCampos;
  aoMudar: (id: string, pedido: string) => void;
  aoLimpar: () => void;
}

/** As definições que se podem filtrar (ativas, de lista ou sim/não) dos tipos que a lista tem. */
export function defsFiltraveis(todas: readonly DefCampo[], ativos: readonly Ativo[]): DefCampo[] {
  const presentes = new Set(ativos.map((a) => `${a.grupo}/${a.tipo ?? "-"}`));
  return todas
    .filter((d) => d.ativo && (d.tipoDado === "lista" || d.tipoDado === "sim_nao") && presentes.has(`${d.grupo}/${d.tipo ?? "-"}`))
    .sort((a, b) => `${a.grupo}/${a.tipo}`.localeCompare(`${b.grupo}/${b.tipo}`) || a.ordem - b.ordem || a.chave.localeCompare(b.chave));
}

export function FiltrosCampos({ defs, valor, aoMudar, aoLimpar }: Props) {
  const { t, language } = useTranslation();
  const lingua: Lingua = language === "en" ? "en" : "pt";
  if (defs.length === 0) return null;
  const ativos = contarFiltrosCampos(valor);
  const varios = new Set(defs.map((d) => `${d.grupo}/${d.tipo ?? "-"}`)).size > 1;
  return (
    <Collapsible className="w-full" defaultOpen={ativos > 0}>
      <CollapsibleTrigger className={cn("flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground", FOCO)}>
        {t("ativos.campos.filtro.titulo")}{ativos > 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-primary">{ativos}</span>}
        <ChevronDown aria-hidden="true" className="h-4 w-4" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 flex flex-wrap items-center gap-3">
        {defs.map((d) => {
          const id = `ativos-campo-filtro-${d.id}`;
          const rotulo = rotuloDoCampo(d, lingua);
          const nomeTipo = varios && d.tipo ? `${t(`ativos.tipo.${d.grupo}.${d.tipo}`)}: ` : "";
          const opcoes = d.tipoDado === "sim_nao"
            ? [{ value: "sim", label: t("ativos.campos.sim") }, { value: "nao", label: t("ativos.campos.nao") }]
            : (d.opcoes ?? []).filter((o) => o.ativa).map((o) => ({ value: o.chave, label: rotuloDaOpcao(o, lingua) }));
          return (
            <div key={d.id} className="flex w-full items-center gap-2 sm:w-auto">
              <Label htmlFor={id} className="shrink-0 text-sm font-normal text-muted-foreground">{nomeTipo}{rotulo}</Label>
              <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
                <NativeSelect id={id} className={cn("h-11 rounded-xl", FOCO)} value={valor[d.id] ?? ""} onValueChange={(v) => aoMudar(d.id, v)} options={[{ value: "", label: t("ativos.campos.filtro.todos") }, ...opcoes]} />
              </div>
            </div>
          );
        })}
        {ativos > 0 && (
          <button type="button" onClick={aoLimpar} className={cn("min-h-11 rounded-xl px-3 text-sm font-medium text-primary hover:bg-primary/10", FOCO)}>{t("ativos.campos.filtro.limpar")}</button>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
