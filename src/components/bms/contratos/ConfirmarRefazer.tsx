// BMLar Beta: pede confirmação antes de refazer ou parar uma rotina (as tarefas futuras já atribuídas voltam a «Por atribuir»).
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BotaoPrincipal, BotaoSecundario } from "../pecas";

export function ConfirmarRefazer({
  titulo, texto, aGravar, continuar, voltar,
}: { titulo: string; texto: string; aGravar?: boolean; continuar: () => void; voltar: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && !aGravar && voltar()}>
      <DialogContent className="max-w-md rounded-none sm:rounded-none">
        <DialogHeader className="text-left">
          <DialogTitle className="text-xl">{titulo}</DialogTitle>
          <DialogDescription>{texto}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          <BotaoSecundario type="button" onClick={voltar} disabled={aGravar}>Voltar</BotaoSecundario>
          <BotaoPrincipal type="button" onClick={continuar} disabled={aGravar}>{aGravar ? "A gravar…" : "Continuar"}</BotaoPrincipal>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
