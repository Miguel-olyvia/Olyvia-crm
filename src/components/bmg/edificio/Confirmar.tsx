// BMG-Services (fase 1): o pedido de confirmação antes de apagar/desligar (AlertDialog, como o da Frota).
import { useState, type ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";

export interface PedidoConfirmar { titulo: string; texto: ReactNode; acao: string; aoConfirmar: () => void }

export function useConfirmar() {
  const [pedido, setPedido] = useState<PedidoConfirmar | null>(null);
  const dialogo = (
    <AlertDialog open={!!pedido} onOpenChange={(a) => { if (!a) setPedido(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pedido?.titulo}</AlertDialogTitle>
          <AlertDialogDescription>{pedido?.texto}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={() => { const p = pedido; setPedido(null); p?.aoConfirmar(); }}>
            {pedido?.acao}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { confirmar: setPedido, dialogo };
}
