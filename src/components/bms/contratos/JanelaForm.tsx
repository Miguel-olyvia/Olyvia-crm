// A janela dos formulários da BMG. No telemóvel é uma folha que sobe de baixo: o corpo rola e os botões ficam sempre à vista.
import type { FormEvent, ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, BotaoPrincipal } from "../pecas";

/** A forma da janela: folha em baixo no telemóvel, cartão ao centro nos outros. Serve também às janelas que não são formulários. */
// eslint-disable-next-line react-refresh/only-export-components
export const JANELA = "bms-janela bottom-0 top-auto max-h-[94dvh] w-full max-w-full translate-y-0 rounded-b-none rounded-t-[2rem] border-0 bg-background shadow-lg sm:bottom-auto sm:top-[50%] sm:max-h-[92dvh] sm:translate-y-[-50%] sm:rounded-[2rem] [&>button]:right-3 [&>button]:top-3 [&>button]:h-11 [&>button]:w-11 [&>button]:rounded-full";

export function JanelaForm({
  etiqueta, titulo, descricao, erro, aGravar, aoSubmeter, fechar, extra, children, gravarRotulo = "Gravar", soLeitura, acaoExtra, larga, figura,
}: {
  etiqueta?: string;
  titulo: string;
  descricao?: string;
  erro: string | null;
  aGravar: boolean;
  aoSubmeter: () => void | Promise<void>;
  fechar: () => void;
  extra?: ReactNode;
  children: ReactNode;
  gravarRotulo?: string;
  soLeitura?: boolean;
  /** Uma ação rara (retirar, marcar como perdido), à esquerda dos botões. */
  acaoExtra?: ReactNode;
  larga?: boolean;
  figura?: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent closeLabel="Fechar" className={cn("flex flex-col gap-0 overflow-hidden p-0", JANELA, larga ? "sm:max-w-2xl" : "sm:max-w-lg")}>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void aoSubmeter();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader className="flex-row items-center gap-3 space-y-0 p-5 pb-3 pr-16 text-left sm:p-6 sm:pb-3 sm:pr-16">
            {figura}
            <div className="min-w-0">
              {etiqueta ? <p className="text-[13px] font-semibold text-muted-foreground">{etiqueta}</p> : null}
              <DialogTitle className="break-words text-2xl leading-tight">{titulo}</DialogTitle>
              <DialogDescription className={cn("mt-1 text-sm", !descricao && "sr-only")}>{descricao ?? titulo}</DialogDescription>
            </div>
          </DialogHeader>
          <fieldset disabled={aGravar || soLeitura} className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 pt-2 sm:px-6">
            {children}
          </fieldset>
          <div className="space-y-2 bg-card px-5 py-4 shadow-[0_-12px_28px_-18px_rgba(34,38,90,0.25)] sm:px-6">
            {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{erro}</p> : null}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {acaoExtra ? <div className="mr-auto">{acaoExtra}</div> : null}
              <BotaoLigeiro type="button" onClick={fechar}>{soLeitura ? "Fechar" : "Cancelar"}</BotaoLigeiro>
              {soLeitura ? null : <BotaoPrincipal type="submit" disabled={aGravar} className="max-sm:flex-1">{aGravar ? "A gravar…" : gravarRotulo}</BotaoPrincipal>}
            </div>
          </div>
        </form>
        {extra}
      </DialogContent>
    </Dialog>
  );
}
