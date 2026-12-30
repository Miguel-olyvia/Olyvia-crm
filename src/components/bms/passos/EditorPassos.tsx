// Escrever os passos: o texto, a ordem e, se for preciso, o aviso, o material e as fotos. Serve à rotina e às situações do guia.
import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { BotaoSecundario, Campo, TOM, ordem } from "../pecas";
import { EditarFotos } from "./Fotos";
import { MAX_AVISO, MAX_MATERIAL, MAX_PASSOS, MAX_TEXTO, colarPassos, mudarPasso, moverPasso, novoPasso, tirarPasso, type Passo } from "./regrasPassos";

const ICONE = "grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-30";
const EXTRAS = (p: Passo) => [p.aviso?.trim() ? "aviso" : null, p.material?.trim() ? "material" : null, p.fotos?.length ? (p.fotos.length === 1 ? "1 foto" : `${p.fotos.length} fotos`) : null].filter(Boolean);

export function EditorPassos({ passos, mudar, edificioId, aoOcupar }: { passos: readonly Passo[]; mudar: (f: (l: Passo[]) => Passo[]) => void; edificioId: string; aoOcupar?: (d: 1 | -1) => void }) {
  const [aberto, setAberto] = useState<string | null>(null);
  const foco = (id: string) => window.setTimeout(() => document.getElementById(`passo-${id}`)?.focus(), 30);
  const juntar = () => { const n = novoPasso(passos); mudar((l) => [...l, n]); foco(n.id); };
  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {passos.map((p, i) => {
          const ver = aberto === p.id, extras = EXTRAS(p), k = `passo-${p.id}`;
          return (
            <li key={p.id} style={ordem(Math.min(i, 8))} className="bms-entra rounded-3xl bg-[hsl(var(--cartao-dentro))] p-3">
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className={cn("mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold", TOM.azul)}>{i + 1}</span>
                <Textarea id={k} aria-label={`Passo ${i + 1}`} rows={2} value={p.texto} maxLength={MAX_TEXTO} placeholder="O que se faz" onChange={(e) => { const texto = e.target.value; mudar((l) => mudarPasso(l, p.id, { texto })); }}
                  onPaste={(e) => { const c = e.clipboardData.getData("text"); if (colarPassos(passos, p.id, c)) { e.preventDefault(); mudar((l) => colarPassos(l, p.id, c) ?? l); } }} className="min-h-[2.75rem] flex-1 text-base" />
              </div>
              <div className="mt-1 flex items-center gap-1 pl-2 sm:pl-12">
                <button type="button" aria-expanded={ver} aria-controls={`${k}-mais`} onClick={() => setAberto(ver ? null : p.id)} className="mr-auto inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-full px-1 text-left text-[15px] font-semibold text-primary">
                  <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none", ver && "rotate-180")} aria-hidden="true" /><span className="min-w-0 truncate">{extras.length ? `Com ${extras.join(", ")}` : "Aviso e fotos"}</span>
                </button>
                <button type="button" aria-label={`Subir o passo ${i + 1}`} disabled={i === 0} onClick={() => mudar((l) => moverPasso(l, p.id, -1))} className={ICONE}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
                <button type="button" aria-label={`Descer o passo ${i + 1}`} disabled={i === passos.length - 1} onClick={() => mudar((l) => moverPasso(l, p.id, 1))} className={ICONE}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
                <button type="button" aria-label={`Tirar o passo ${i + 1}`} onClick={() => mudar((l) => tirarPasso(l, p.id))} className={cn(ICONE, "hover:text-destructive")}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
              </div>
              {ver ? (
                <div id={`${k}-mais`} className="bms-entra space-y-4 pb-1 pt-2 sm:pl-12">
                  <Campo id={`${k}-aviso`} rotulo="Aviso de segurança"><Input id={`${k}-aviso`} className="h-11" value={p.aviso ?? ""} maxLength={MAX_AVISO} onChange={(e) => { const aviso = e.target.value; mudar((l) => mudarPasso(l, p.id, { aviso })); }} placeholder="Desligar o quadro primeiro" /></Campo>
                  <Campo id={`${k}-material`} rotulo="Material"><Input id={`${k}-material`} className="h-11" value={p.material ?? ""} maxLength={MAX_MATERIAL} onChange={(e) => { const material = e.target.value; mudar((l) => mudarPasso(l, p.id, { material })); }} placeholder="Luvas e chave Allen" /></Campo>
                  <EditarFotos id={k} fotos={p.fotos ?? []} edificioId={edificioId} aoOcupar={aoOcupar} mudar={(f) => mudar((l) => l.map((x) => (x.id === p.id ? { ...x, fotos: f(x.fotos ?? []) } : x)))} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      <BotaoSecundario type="button" className="w-full" disabled={passos.length >= MAX_PASSOS} onClick={juntar}><Plus className="h-4 w-4" aria-hidden="true" />Juntar um passo</BotaoSecundario>
      <p className="pl-1 text-sm text-muted-foreground">Pode colar uma lista: cada linha vira um passo. Nunca escreva códigos nem palavras-passe.</p>
    </div>
  );
}
