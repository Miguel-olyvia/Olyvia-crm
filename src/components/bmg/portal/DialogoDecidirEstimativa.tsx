// BMG-Services (fase 5): o cliente aprova ou recusa uma estimativa de corretiva no portal. Como a assinatura do portal da Mudelar,
// a decisão é provada por código SMS: 1) «Enviar código» (Edge Function bmg-portal, enviar_codigo, para o telemóvel do próprio acesso);
// 2) o cliente escreve o código → verificar_codigo → bmg_portal_decidir_estimativa (consome o código; válido 10 minutos depois de
// verificado). Recusar é irreversível e pede confirmação explícita. Os erros (servidor ou função) aparecem em toast.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDecidirEstimativaPortal, useEnviarCodigoEstimativa, useVerificarCodigoEstimativa } from "@/hooks/bmg/usePortalCliente";
import type { EstimativaPortal } from "@/hooks/bmg/tiposF5";
import { fEur } from "../pecas";

export function DialogoDecidirEstimativa({ x, aprovar, titulo, aoFechar }: { x: EstimativaPortal; aprovar: boolean; titulo: string; aoFechar: () => void }) {
  const enviar = useEnviarCodigoEstimativa();
  const verificar = useVerificarCodigoEstimativa();
  const decidir = useDecidirEstimativaPortal();
  const [passo, setPasso] = useState<"pedir" | "codigo">("pedir");
  const [nota, setNota] = useState("");
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const ocupado = enviar.isPending || verificar.isPending || decidir.isPending;

  const pedirCodigo = async () => {
    try { await enviar.mutateAsync(x.id); setPasso("codigo"); } catch { /* toast */ }
  };
  const confirmar = async () => {
    if (!/^\d{6}$/.test(codigo.trim())) { setErro("O código tem 6 algarismos."); return; }
    setErro(null);
    try {
      await verificar.mutateAsync({ estimativa: x.id, codigo: codigo.trim() });
      await decidir.mutateAsync({ estimativa: x.id, aprovada: aprovar, nota: nota.trim() || null });
      aoFechar();
    } catch { /* toast; fica aberto */ }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a && !ocupado) aoFechar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{aprovar ? "Aprovar a estimativa" : "Recusar a estimativa"}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-1">
              <p><b>{titulo}</b> · {fEur(x.valor)}{x.versao > 1 ? ` (versão ${x.versao})` : ""}</p>
              <p>{aprovar ? "Ao aprovar, a equipa avança com a intervenção." : "Ao recusar, a intervenção não avança com esta estimativa. Não se desfaz."} Para confirmar, enviamos um código por SMS para o seu telemóvel.</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className="grid gap-1 text-sm" htmlFor="est-nota">
            <span className="font-medium">Nota (opcional)</span>
            <Textarea id="est-nota" rows={2} maxLength={2000} value={nota} disabled={ocupado} onChange={(e) => setNota(e.target.value)} />
          </label>
          {passo === "codigo" ? (
            <label className="grid gap-1 text-sm" htmlFor="est-codigo">
              <span className="font-medium">Código recebido por SMS</span>
              <Input id="est-codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} disabled={ocupado}
                aria-invalid={!!erro} aria-describedby={erro ? "est-codigo-erro" : undefined} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} />
              {erro ? <span id="est-codigo-erro" role="alert" className="text-destructive">{erro}</span> : null}
              <button type="button" className="justify-self-start text-sm underline underline-offset-2" disabled={ocupado} onClick={pedirCodigo}>Enviar outro código</button>
            </label>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={ocupado} onClick={aoFechar}>Cancelar</Button>
          {passo === "pedir" ? (
            <Button type="button" disabled={ocupado} onClick={pedirCodigo}>{enviar.isPending ? "A enviar…" : "Enviar código por SMS"}</Button>
          ) : (
            <Button type="button" variant={aprovar ? "default" : "destructive"} disabled={ocupado} onClick={confirmar}>
              {ocupado ? "A confirmar…" : aprovar ? "Confirmar aprovação" : "Confirmar recusa"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
