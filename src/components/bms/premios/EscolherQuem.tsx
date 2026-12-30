// «Quem trouxe»: procura-se o colega pelo nome. É opcional e nunca impede de gravar a lead.
import { useId, useState } from "react";
import { Gift, Search, X, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Campo, TOM } from "../pecas";
import { procurarColegas, type Colega } from "./regrasTrouxe";

export function EscolherQuem({ rotulo, ajuda, pessoas, valor, nomeGravado, aoMudar, preso, procurar = "Nome do colega", nada = "Nenhum colega com esse nome.", Icone = Gift, obrigatorio }: {
  procurar?: string; nada?: string; Icone?: LucideIcon; obrigatorio?: boolean; rotulo: string; ajuda?: string; pessoas: readonly Colega[]; valor: string | null; /** De quem já saiu da lista ainda se sabe o nome. */ nomeGravado?: string; aoMudar: (id: string | null) => void; /** Já não se muda aqui, e porquê. */ preso?: string | null;
}) {
  const id = useId(), [texto, setTexto] = useState(""), escolhido = valor ? pessoas.find((p) => p.id === valor) : undefined, achados = procurarColegas(pessoas, texto);
  if (valor) return (
    <div className="space-y-1.5">
      <p className="pl-1 text-sm font-semibold">{rotulo}</p>
      <div className={cn("bms-entra flex min-h-14 items-center gap-3 rounded-3xl py-2 pl-4 pr-2", TOM.menta)}>
        <Icone className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1"><span className="block break-words font-bold leading-snug">{escolhido?.nome ?? nomeGravado ?? "Colega"}</span>{escolhido ? <span className="block text-sm">{escolhido.empresa}</span> : null}</span>
        {preso ? null : <button type="button" onClick={() => { aoMudar(null); setTexto(""); }} aria-label={`Tirar ${escolhido?.nome ?? nomeGravado ?? "o colega"}`} className="bms-mola grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-card"><X className="h-5 w-5" aria-hidden="true" /></button>}
      </div>
      {preso ?? ajuda ? <p className="pl-1 text-xs text-muted-foreground">{preso ?? ajuda}</p> : null}
    </div>
  );
  return (
    <div className="space-y-2">
      <Campo id={id} rotulo={obrigatorio ? rotulo : `${rotulo} (opcional)`} ajuda={texto ? undefined : ajuda}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          {/* Enter escolhe o primeiro em vez de gravar a janela a meio */}
          <Input id={id} type="search" autoComplete="off" value={texto} placeholder={procurar} className="h-11 pl-10" onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && texto.trim()) { e.preventDefault(); if (achados[0]) aoMudar(achados[0].id); } }} />
        </div>
      </Campo>
      {texto.trim() ? achados.length ? (
        <ul aria-label="Encontrados" className="bms-entra space-y-1 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-2">{achados.map((p) => (
          <li key={p.id}><button type="button" onClick={() => aoMudar(p.id)} className="bms-mola flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 rounded-2xl px-3 py-2 text-left hover:bg-card"><span className="min-w-0 break-words font-semibold">{p.nome}</span><span className="text-sm text-muted-foreground">{p.empresa}</span></button></li>
        ))}</ul>
      ) : <p role="status" className="pl-1 text-sm text-muted-foreground">{nada}</p> : null}
    </div>
  );
}
