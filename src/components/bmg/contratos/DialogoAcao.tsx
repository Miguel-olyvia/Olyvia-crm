// BMG-Services (fase 3): o diálogo das ações de contratos e faturação que pedem dados ou confirmação (denunciar, terminar,
// atualizar, anular fatura/cobrança, registar pagamento…). O botão de confirmar fica ocupado enquanto a RPC corre; se o servidor
// recusar, o toast mostra a mensagem dele e o diálogo fica aberto para corrigir. Ações irreversíveis: botão destrutivo.
import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function DialogoAcao({ titulo, descricao, acao, aOcupado, destrutiva, ocupado, aoFechar, aoConfirmar, children, largo }: {
  titulo: string;
  descricao?: ReactNode;
  /** O texto do botão de confirmar. */
  acao: string;
  aOcupado?: string;
  destrutiva?: boolean;
  ocupado?: boolean;
  aoFechar: () => void;
  /** Devolve uma promessa: fecha quando resolve; fica aberto se rejeitar (o toast do erro já foi mostrado). */
  aoConfirmar: () => Promise<unknown> | void;
  children?: ReactNode;
  largo?: boolean;
}) {
  const submeter = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await aoConfirmar();
      aoFechar();
    } catch { /* toast do servidor; fica aberto */ }
  };
  return (
    <Dialog open onOpenChange={(a) => { if (!a && !ocupado) aoFechar(); }}>
      <DialogContent className={largo ? "max-h-[90vh] overflow-y-auto sm:max-w-2xl" : "max-h-[90vh] overflow-y-auto sm:max-w-lg"}>
        <form onSubmit={submeter} noValidate>
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            {descricao ? <DialogDescription asChild><div className="space-y-1.5">{descricao}</div></DialogDescription> : null}
          </DialogHeader>
          {children ? <div className="my-4 grid gap-4 sm:grid-cols-2">{children}</div> : <div className="h-4" />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar} disabled={ocupado}>Cancelar</Button>
            <Button type="submit" variant={destrutiva ? "destructive" : "default"} disabled={ocupado}>{ocupado ? aOcupado ?? "A gravar…" : acao}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Classe dos campos de texto nativos dos diálogos (datas, números). */
export const CAMPO_NATIVO = "flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60";
