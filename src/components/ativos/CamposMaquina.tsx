/**
 * Os campos dos diálogos das máquinas (requisitar e registar regresso): um envólucro com etiqueta visível, ajuda e erro ligados ao controlo
 * por `aria-describedby`, e um grupo de opções (rádios nativos) para escolhas curtas («Obra» ou «Outro destino»; «Ok», «Com danos» ou
 * «Avariada»). O asterisco de «obrigatório» fica fora da etiqueta (decorativo) e o controlo leva `aria-required`.
 */
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** O que o envólucro passa ao controlo, para ele ficar ligado à etiqueta, à ajuda e ao erro. */
export interface LigacoesDoCampo {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "aria-required"?: true;
}

interface CampoProps {
  id: string;
  label: string;
  obrigatorio?: boolean;
  ajuda?: string;
  erro?: string | null;
  /** O id do texto do erro (por omissão `<id>-erro`): dois campos podem partilhar o mesmo erro (a saída e o regresso previsto). */
  erroId?: string;
  /** Ids de texto de fora do campo que o descrevem (por exemplo o erro partilhado de outro campo). */
  descritoPor?: string | null;
  /** O campo está em erro por um erro que mora noutro campo (partilhado). */
  invalido?: boolean;
  children: (ligacoes: LigacoesDoCampo) => ReactNode;
  className?: string;
}

export function CampoMaquina({ id, label, obrigatorio, ajuda, erro, erroId, descritoPor, invalido, children, className }: CampoProps) {
  const idErro = erroId ?? `${id}-erro`;
  const descrito = [ajuda ? `${id}-ajuda` : null, erro ? idErro : null, descritoPor ?? null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline gap-1">
        <Label htmlFor={id}>{label}</Label>
        {obrigatorio && <span aria-hidden="true" className="text-destructive">*</span>}
      </div>
      {children({ id, "aria-describedby": descrito, "aria-invalid": erro || invalido ? true : undefined, "aria-required": obrigatorio ? true : undefined })}
      {ajuda && <p id={`${id}-ajuda`} className="text-xs text-muted-foreground">{ajuda}</p>}
      {erro && <p id={idErro} className="text-xs text-destructive">{erro}</p>}
    </div>
  );
}

interface OpcoesProps {
  /** O id do texto que dá o nome ao grupo (o rótulo visível). */
  rotuloId: string;
  /** Único por grupo: junta os rádios. */
  nome: string;
  valor: string;
  opcoes: readonly { value: string; label: string }[];
  onChange: (valor: string) => void;
}

const OPCAO = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-4 text-sm font-semibold transition-colors motion-reduce:transition-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2";

/** Duas ou três opções lado a lado (rádios nativos: o teclado e o leitor de ecrã funcionam sem mais). */
export function OpcoesRadio({ rotuloId, nome, valor, opcoes, onChange }: OpcoesProps) {
  return (
    <div role="radiogroup" aria-labelledby={rotuloId} className="flex flex-wrap gap-2">
      {opcoes.map((o) => (
        <label key={o.value} className={cn(OPCAO, valor === o.value ? "border-primary bg-primary/10 text-primary dark:text-violet-300" : "text-muted-foreground hover:bg-muted")}>
          <input type="radio" name={nome} value={o.value} checked={valor === o.value} onChange={() => onChange(o.value)} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  );
}
