// BMG-Services (18/12): «Pedir correção» de um registo feito: o motivo é obrigatório (o técnico vê-o no cartão da tarefa, a vermelho,
// e volta a poder marcá-la feita). Sugestões rápidas acrescentam texto ao motivo. bmg_pedir_correcao (otimista: sai já da lista).
import { useId, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { usePedirCorrecao } from "@/hooks/bmg/useValidacao";
import type { TipoValidavel } from "@/hooks/bmg/tiposValidacao";

export const SUGESTOES_CORRECAO = [
  "Falta fotografia do trabalho feito",
  "A fotografia não mostra o resultado",
  "Trabalho incompleto",
  "Falta a nota do que foi feito",
] as const;

export const MAX_MOTIVO = 1000;

export interface AlvoCorrecao {
  tipo: TipoValidavel;
  id: string;
  chaves: readonly string[];
  titulo: string;
  pessoa?: string | null;
  edificio?: string | null;
}

export function DialogoCorrecao({ alvo, aoFechar, aoFeito }: { alvo: AlvoCorrecao; aoFechar: () => void; aoFeito?: () => void }) {
  const pedir = usePedirCorrecao();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const id = useId();
  const juntar = (s: string) => setMotivo((m) => (m.trim() ? `${m.trim().replace(/[.;]$/, "")}; ${s.toLowerCase()}` : s));
  const submeter = async () => {
    const t = motivo.trim();
    if (!t) { setErro("Diga ao técnico o que tem de corrigir."); return; }
    setErro(null);
    try {
      await pedir.mutateAsync({ tipo: alvo.tipo, id: alvo.id, motivo: t, chaves: alvo.chaves, titulo: alvo.titulo, pessoa: alvo.pessoa });
      aoFeito?.();
      aoFechar();
    } catch { /* o toast já disse porquê; fica aberto */ }
  };
  const primeiro = alvo.pessoa?.split(" ")[0];
  return (
    <Dialog open onOpenChange={(a) => { if (!a && !pedir.isPending) aoFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={(e) => { e.preventDefault(); void submeter(); }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#c4224a]/10 text-[#c4224a]"><RotateCcw className="h-4 w-4" aria-hidden="true" /></span>
              Pedir correção
            </DialogTitle>
            <DialogDescription>
              {alvo.titulo}{alvo.edificio ? ` · ${alvo.edificio}` : ""}. {primeiro ? `${primeiro} vê` : "O técnico vê"} o motivo na área do técnico e volta a marcar a tarefa feita.
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sugestões">
              {SUGESTOES_CORRECAO.map((s) => (
                <button key={s} type="button" onClick={() => juntar(s)}
                  className="min-h-8 rounded-full border px-3 text-[12.5px] font-medium text-muted-foreground transition-colors hover:border-[#4462ff]/50 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4462ff]">
                  {s}
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              <label htmlFor={id} className="text-sm font-medium">O que tem de ser corrigido <span className="text-destructive" aria-hidden="true">*</span></label>
              <Textarea id={id} rows={3} maxLength={MAX_MOTIVO} autoFocus value={motivo} required aria-required="true"
                aria-invalid={erro ? true : undefined} aria-describedby={erro ? `${id}-erro` : undefined}
                onChange={(e) => { setMotivo(e.target.value); if (erro) setErro(null); }}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submeter(); } }}
                placeholder="Ex.: falta a fotografia do contentor depois de lavado." />
              {erro ? <p id={`${id}-erro`} role="alert" className="text-sm font-medium text-destructive">{erro}</p> : null}
              <p className="text-xs text-muted-foreground">Ctrl+Enter para enviar.</p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar} disabled={pedir.isPending}>Cancelar</Button>
            <Button type="submit" variant="destructive" className="gap-1.5" disabled={pedir.isPending}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />{pedir.isPending ? "A enviar…" : "Pedir correção"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
