/**
 * As opções de um campo de lista (P3b): acrescentar, renomear, desativar, reordenar (botões Subir e Descer, não só arrastar) e remover. Uma opção que já tem ativos não se
 * remove (a base recusa com ATV90): desativa-se. Cada opção tem o seu nome em português e, opcionalmente, em inglês.
 */
import { ArrowDown, ArrowUp, EyeOff, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { OpcaoForm } from "./lib/camposDef";

interface Props {
  opcoes: readonly OpcaoForm[];
  aoMudar: (lista: OpcaoForm[]) => void;
  /** Quantos ativos têm cada opção (a chave da opção), para não deixar remover as que estão em uso. */
  emUso?: Readonly<Record<string, number>>;
  erro?: string | null;
}

export function OpcoesListaEditor({ opcoes, aoMudar, emUso = {}, erro = null }: Props) {
  const { t } = useTranslation();
  const mudarUma = (i: number, parcial: Partial<OpcaoForm>) => aoMudar(opcoes.map((o, j) => (j === i ? { ...o, ...parcial } : o)));
  const mover = (i: number, para: number) => {
    if (para < 0 || para >= opcoes.length) return;
    const lista = [...opcoes];
    [lista[i], lista[para]] = [lista[para], lista[i]];
    aoMudar(lista);
  };
  const botao = "h-11 w-11 shrink-0 rounded-xl p-0";
  return (
    <fieldset className="space-y-2" aria-describedby={erro ? "opcoes-lista-erro" : undefined}>
      <legend className="text-sm font-medium leading-none">{t("ativos.campos.op.titulo")}</legend>
      <ul className="space-y-2">
        {opcoes.map((o, i) => {
          const n = i + 1;
          const usadas = o.chave ? emUso[o.chave] ?? 0 : 0;
          return (
            <li key={o.chave ?? `nova-${i}`} className="flex flex-wrap items-center gap-2">
              <Label htmlFor={`opcao-${i}`} className="sr-only">{t("ativos.campos.op.rotulo", { n })}</Label>
              <Input
                id={`opcao-${i}`} value={o.rotuloPt} onChange={(e) => mudarUma(i, { rotuloPt: e.target.value })} autoComplete="off" aria-invalid={erro ? true : undefined}
                className={cn("min-h-11 min-w-0 flex-1", !o.ativa && "text-muted-foreground line-through")}
              />
              {!o.ativa && <span className="text-xs text-muted-foreground">{t("ativos.campos.op.inativa")}</span>}
              <Button type="button" variant="outline" className={cn(botao, FOCO)} onClick={() => mover(i, i - 1)} disabled={i === 0} aria-label={t("ativos.campos.op.subir", { n })}>
                <ArrowUp aria-hidden="true" className="h-4 w-4" />
              </Button>
              <Button type="button" variant="outline" className={cn(botao, FOCO)} onClick={() => mover(i, i + 1)} disabled={i === opcoes.length - 1} aria-label={t("ativos.campos.op.descer", { n })}>
                <ArrowDown aria-hidden="true" className="h-4 w-4" />
              </Button>
              <Button
                type="button" variant="outline" className={cn(botao, FOCO)} onClick={() => mudarUma(i, { ativa: !o.ativa })}
                aria-label={t(o.ativa ? "ativos.campos.op.desativar" : "ativos.campos.op.reativar", { n })} aria-pressed={!o.ativa}
              >
                <EyeOff aria-hidden="true" className="h-4 w-4" />
              </Button>
              <Button
                type="button" variant="outline" className={cn(botao, FOCO)} disabled={usadas > 0} onClick={() => aoMudar(opcoes.filter((_, j) => j !== i))}
                aria-label={t("ativos.campos.op.remover", { n })} title={usadas > 0 ? t("ativos.campos.op.usada", { n: usadas }) : undefined}
              >
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              </Button>
              {usadas > 0 && <p className="w-full text-xs text-muted-foreground">{t("ativos.campos.op.usada", { n: usadas })}</p>}
            </li>
          );
        })}
      </ul>
      <Button type="button" variant="outline" className={cn("min-h-11 rounded-xl", FOCO)} onClick={() => aoMudar([...opcoes, { chave: null, rotuloPt: "", rotuloEn: "", ativa: true }])}>
        <Plus aria-hidden="true" className="mr-2 h-4 w-4" />{t("ativos.campos.op.nova")}
      </Button>
      {erro && <p id="opcoes-lista-erro" className="text-xs text-destructive">{erro}</p>}
    </fieldset>
  );
}
