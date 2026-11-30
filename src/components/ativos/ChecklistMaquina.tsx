/**
 * A checklist fixa de uma máquina (limpa, funciona, sem danos visíveis, acessórios completos, mangueiras e cabos): cada item OK ou NC,
 * igual na saída e no regresso. Um fieldset com legenda; cada item é um grupo de duas opções (rádios nativos, por isso o teclado e o leitor
 * de ecrã funcionam sem mais) com nome próprio. Sem resposta por omissão (obriga a olhar) e um botão «Marcar todos como OK». O erro liga-se
 * ao conjunto por `aria-describedby`. O valor é controlado por quem usa.
 */
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { ITENS_CHECKLIST, type ChecklistValor, type ItemChecklist, type RespostasChecklist } from "./lib/requisicao";

interface Props {
  /** Identifica o fieldset e prefixa os nomes das opções (único por diálogo). */
  id: string;
  legenda: string;
  valor: RespostasChecklist;
  onChange: (valor: RespostasChecklist) => void;
  erro?: string | null;
}

const OPCAO = "inline-flex min-h-11 min-w-14 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-semibold transition-colors motion-reduce:transition-none";

export function ChecklistMaquina({ id, legenda, valor, onChange, erro }: Props) {
  const { t } = useTranslation();
  const escolher = (item: ItemChecklist, v: ChecklistValor) => onChange({ ...valor, [item]: v });
  const marcarTodos = () => onChange(Object.fromEntries(ITENS_CHECKLIST.map((i) => [i, "ok" as const])) as RespostasChecklist);

  return (
    <fieldset
      id={id} tabIndex={-1} aria-describedby={erro ? `${id}-erro` : undefined} aria-invalid={erro ? true : undefined}
      className={cn("space-y-3 rounded-xl border p-3 sm:p-4", FOCO, erro && "border-destructive")}
    >
      <legend className="px-1 text-sm font-semibold">{legenda}</legend>
      <Button type="button" variant="outline" size="sm" onClick={marcarTodos} className={cn("min-h-11 rounded-lg", FOCO)}>
        {t("ativos.checklist.marcarTodos")}
      </Button>
      <ul className="space-y-2">
        {ITENS_CHECKLIST.map((item) => {
          const rotuloId = `${id}-${item}-rotulo`;
          return (
            <li key={item} className="flex flex-wrap items-center justify-between gap-2">
              <span id={rotuloId} className="min-w-0 text-sm">{t(`ativos.checklist.${item}`)}</span>
              <div role="radiogroup" aria-labelledby={rotuloId} className="flex gap-2">
                {(["ok", "nc"] as const).map((v) => (
                  <label
                    key={v}
                    className={cn(
                      OPCAO,
                      valor[item] === v
                        ? v === "ok" ? "border-emerald-600 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300" : "border-destructive bg-destructive/10 text-red-700 dark:text-red-400"
                        : "text-muted-foreground hover:bg-muted",
                      "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2",
                    )}
                  >
                    <input
                      type="radio" name={`${id}-${item}`} value={v} checked={valor[item] === v} onChange={() => escolher(item, v)}
                      className="sr-only"
                    />
                    {t(`ativos.checklist.${v}`)}
                  </label>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {erro && <p id={`${id}-erro`} className="text-xs text-destructive">{erro}</p>}
    </fieldset>
  );
}
