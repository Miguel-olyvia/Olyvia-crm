// BMLar Beta: a janela dos formulários de contratos e rotinas. No telemóvel ocupa o ecrã inteiro: o corpo rola e os botões ficam sempre à vista.
import type { FormEvent, ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BotaoPrincipal, BotaoSecundario, Etiqueta } from "../pecas";

export function JanelaForm({
  etiqueta, titulo, descricao, erro, aGravar, aoSubmeter, fechar, extra, children,
}: {
  etiqueta: string;
  titulo: string;
  descricao: string;
  erro: string | null;
  aGravar: boolean;
  aoSubmeter: () => void | Promise<void>;
  fechar: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-full max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-auto sm:max-h-[92dvh] sm:max-w-xl sm:rounded-none [&>button]:h-11 [&>button]:w-11">
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            aoSubmeter();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader className="space-y-1 border-b border-border p-5 pr-14 text-left">
            <Etiqueta>{etiqueta}</Etiqueta>
            <DialogTitle className="text-2xl">{titulo}</DialogTitle>
            <DialogDescription>{descricao}</DialogDescription>
          </DialogHeader>
          <fieldset disabled={aGravar} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            {children}
          </fieldset>
          <div className="space-y-2 border-t border-border bg-background p-4">
            {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <BotaoSecundario type="button" onClick={fechar}>Cancelar</BotaoSecundario>
              <BotaoPrincipal type="submit" disabled={aGravar}>{aGravar ? "A gravar…" : "Gravar"}</BotaoPrincipal>
            </div>
          </div>
        </form>
        {extra}
      </DialogContent>
    </Dialog>
  );
}
