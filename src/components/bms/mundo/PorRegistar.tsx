// BMG Services: os aparelhos que o scan viu e que ainda só são desenho (monitores, portáteis, impressoras…). Um aviso por baixo do 3D,
// e uma janela para os passar todos a ativos de uma vez.
import { useState } from "react";
import { MonitorCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { ObjetoPorRegistar } from "@/hooks/bms/useLevantamentoBms";
import { cn } from "@/lib/utils";
import { JANELA } from "../contratos/JanelaForm";
import type { AparelhoNoDesenho } from "../gerar/regrasGerado";
import { BotaoPrincipal, BotaoSecundario } from "../pecas";
import { nomeLivre } from "../tresd/modeloDoAtivo";

export function PorRegistar({ aparelhos, ativos, aTratar, aoRegistar }: { aparelhos: readonly AparelhoNoDesenho[]; ativos: readonly { nome: string }[]; aTratar: boolean; aoRegistar: (o: ObjetoPorRegistar[]) => Promise<boolean> }) {
  const [aberta, setAberta] = useState(false), [fora, setFora] = useState<ReadonlySet<string>>(new Set());
  const n = aparelhos.length, vao = aparelhos.filter((a) => !fora.has(a.id));
  if (!n) return null;
  const trocar = (id: string) => setFora((f) => { const k = new Set(f); if (!k.delete(id)) k.add(id); return k; });
  async function registar() {
    const usados = ativos.map((a) => a.nome), l = vao.map((a) => { const nome = nomeLivre(a.nome, usados); usados.push(nome); return { id: a.id, modelo: a.modelo, nome }; });
    if (await aoRegistar(l)) setAberta(false);
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-[1.75rem] bg-card p-4 shadow-cartao">
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[hsl(var(--bms-lilas))] text-[hsl(var(--bms-lilas-t))]"><MonitorCheck className="h-5 w-5" /></span>
        <p className="min-w-0 flex-1 basis-48 text-sm"><span className="font-semibold">{n === 1 ? "Há 1 aparelho no 3D que ainda não é um ativo." : `Há ${n} aparelhos no 3D que ainda não são ativos.`}</span><span className="block text-muted-foreground">Para outra coisa qualquer, toca nela no 3D.</span></p>
        <BotaoSecundario type="button" onClick={() => { setFora(new Set()); setAberta(true); }} className="max-sm:w-full">{n === 1 ? "Ver qual é" : "Ver quais são"}</BotaoSecundario>
      </div>
      <Dialog open={aberta} onOpenChange={(o) => { if (!aTratar) setAberta(o); }}>
        <DialogContent closeLabel="Fechar" className={cn("flex flex-col gap-0 overflow-hidden p-0", JANELA, "sm:max-w-lg")}>
          <div className="p-5 pb-3 pr-16 sm:p-6 sm:pb-3 sm:pr-16">
            <DialogTitle className="text-2xl leading-tight">Aparelhos que se viram</DialogTitle>
            <DialogDescription className="mt-1 text-sm">Os escolhidos passam a ativos e entram no orçamento deste edifício, no Pipeline.</DialogDescription>
          </div>
          <fieldset disabled={aTratar} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 sm:px-4"><legend className="sr-only">Quais registar</legend>
            <ul className="grid gap-1">{aparelhos.map((a) => <li key={a.id}><label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-2 py-1.5 hover:bg-foreground/[0.04]">
              <input type="checkbox" checked={!fora.has(a.id)} onChange={() => trocar(a.id)} className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
              <span className="min-w-0 break-words text-sm"><span className="font-semibold">{a.nome}</span><span className="block text-muted-foreground">{[a.sala, a.categoria].filter(Boolean).join(", ")}</span></span></label></li>)}</ul>
          </fieldset>
          <div className="p-4 sm:px-6 sm:pb-6"><BotaoPrincipal type="button" disabled={aTratar || !vao.length} onClick={() => void registar()} className="w-full">{aTratar ? "A registar…" : vao.length === 1 ? "Registar 1 ativo" : `Registar ${vao.length} ativos`}</BotaoPrincipal></div>
        </DialogContent>
      </Dialog>
    </>
  );
}
