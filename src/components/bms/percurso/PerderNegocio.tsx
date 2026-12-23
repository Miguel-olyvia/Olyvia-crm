// Quando se perde um negócio: porquê, e se vale a pena voltar a falar. Serve à ficha do negócio e à chamada.
import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { hoje } from "../contratos/regrasContratos";
import { Etiqueta, Pastilhas } from "../pecas";
import { MOTIVOS, validarPerdido, voltas, type MotivoPerdido } from "./regrasHistorico";

export function CamposPerdido({ motivo, volta, mudarMotivo, mudarVolta }: { motivo: MotivoPerdido | null; volta: string; mudarMotivo: (m: MotivoPerdido) => void; mudarVolta: (d: string) => void }) {
  const dia = hoje();
  // quem disse «mais tarde» quer que se volte: já vem com três meses
  const escolher = (m: MotivoPerdido) => { mudarMotivo(m); if (m === "mais_tarde" && !volta) mudarVolta(voltas(dia)[1]!.id); };
  return (
    <div className="bms-entra space-y-5">
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Porquê?</Etiqueta>
        <div role="group" aria-label="Porquê?" className="flex flex-wrap gap-2">
          {MOTIVOS.map((m) => <button key={m.id} type="button" aria-pressed={motivo === m.id} onClick={() => escolher(m.id)} className={cn("bms-mola min-h-11 rounded-full px-4 text-sm font-bold", motivo === m.id ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] text-muted-foreground hover:text-foreground")}>{m.nome}</button>)}
        </div>
      </div>
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Voltar a falar</Etiqueta>
        <Pastilhas rotulo="Voltar a falar" valor={volta} opcoes={voltas(dia)} aoMudar={mudarVolta} className="w-full" />
        <Input type="date" aria-label="Outro dia para voltar a falar" value={volta} min={dia} onChange={(e) => mudarVolta(e.target.value)} className="h-11" />
        <p className="px-1 text-sm text-muted-foreground">{volta ? "Nesse dia volta a aparecer no «Hoje»." : "Fica nos perdidos, sem lembrete."}</p>
      </div>
    </div>
  );
}

export function JanelaPerdido({ negocio, aGravar, fechar, voltar, perder }: { negocio: Negocio; aGravar: boolean; fechar: () => void; voltar: () => void; perder: (motivo: MotivoPerdido, volta: string | null) => void }) {
  const [motivo, setMotivo] = useState<MotivoPerdido | null>(null), [volta, setVolta] = useState(""), [erro, setErro] = useState<string | null>(null);
  function submeter() {
    const p = validarPerdido(motivo, volta, hoje());
    setErro(p);
    if (!p) perder(motivo!, volta || null);
  }
  return (
    <JanelaForm titulo="Ficou pelo caminho" etiqueta={negocio.titulo} figura={<Predio semente={negocio.id} humor="assim" className="h-14" />} erro={erro} aGravar={aGravar} fechar={fechar} voltar={voltar} aoSubmeter={submeter} gravarRotulo="Marcar como perdido">
      <CamposPerdido motivo={motivo} volta={volta} mudarMotivo={(m) => { setMotivo(m); setErro(null); }} mudarVolta={setVolta} />
    </JanelaForm>
  );
}
