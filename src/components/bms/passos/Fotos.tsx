// As fotos dos passos, dos equipamentos e das plantas: miniaturas que abrem em grande e, para quem gere, juntar, trocar e tirar.
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, ChevronLeft, ChevronRight, ImageOff, Loader2, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Input } from "@/components/ui/input";
import { mensagemErro, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { carregarFotoEdificio, useFotosBms } from "@/hooks/bms/usePassosBms";
import { cn } from "@/lib/utils";
import { BotaoSecundario } from "../pecas";
import { MAX_FOTOS_PASSO, type FotoBms } from "./regrasPassos";

const REDONDO = "grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/15 text-white backdrop-blur transition-colors hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-30";

/** A foto em ecrã inteiro. Um toque aproxima; as setas passam às outras. */
export function VerFoto({ fotos, enderecos, inicio, fechar }: { fotos: readonly FotoBms[]; enderecos: Record<string, string>; inicio: number; fechar: () => void }) {
  const [i, setI] = useState(inicio), [perto, setPerto] = useState(false), f = fotos[i], caixa = useRef<HTMLDivElement>(null);
  const ir = (d: number) => { setPerto(false); setI((x) => Math.min(fotos.length - 1, Math.max(0, x + d))); };
  useEffect(() => { const c = caixa.current; if (perto && c) c.scrollTo({ left: (c.scrollWidth - c.clientWidth) / 2, top: (c.scrollHeight - c.clientHeight) / 2 }); }, [perto]);
  if (!f) return null;
  const nome = f.legenda ?? `Foto ${i + 1}`;
  return (
    <DialogPrimitive.Root open onOpenChange={(o) => !o && fechar()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[700] bg-black" />
        <DialogPrimitive.Content aria-describedby={undefined} onKeyDown={(e) => { if (e.key === "ArrowRight") ir(1); if (e.key === "ArrowLeft") ir(-1); }}
          className="fixed inset-0 z-[700] flex flex-col text-white focus:outline-none">
          <div className="flex items-center justify-between gap-3 p-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
            <button type="button" onClick={fechar} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-white/15 px-5 text-base font-semibold hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"><ArrowLeft className="h-5 w-5" aria-hidden="true" />Voltar</button>
            {fotos.length > 1 ? <span className="text-sm font-semibold tabular-nums">{i + 1} de {fotos.length}</span> : null}
            <button type="button" onClick={() => setPerto(!perto)} aria-label={perto ? "Afastar" : "Aproximar"} aria-pressed={perto} className={REDONDO}>{perto ? <ZoomOut className="h-5 w-5" aria-hidden="true" /> : <ZoomIn className="h-5 w-5" aria-hidden="true" />}</button>
          </div>
          <div ref={caixa} className={cn("min-h-0 flex-1", perto ? "overflow-auto" : "grid place-items-center overflow-hidden px-2")}>
            <img src={enderecos[f.caminho]} alt={nome} onClick={() => setPerto(!perto)} className={cn("bms-entra", perto ? "w-[240%] max-w-none cursor-zoom-out lg:w-[160%]" : "max-h-full max-w-full cursor-zoom-in rounded-2xl object-contain")} />
          </div>
          <div className="flex items-center gap-3 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            {fotos.length > 1 ? <button type="button" onClick={() => ir(-1)} disabled={i === 0} aria-label="Foto anterior" className={REDONDO}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button> : null}
            <DialogPrimitive.Title className="min-w-0 flex-1 break-words text-center text-base font-semibold">{nome}</DialogPrimitive.Title>
            {fotos.length > 1 ? <button type="button" onClick={() => ir(1)} disabled={i === fotos.length - 1} aria-label="Foto seguinte" className={REDONDO}><ChevronRight className="h-5 w-5" aria-hidden="true" /></button> : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** As miniaturas. Uma foto por carregar não aparece: quem gere vê o aviso no guia do edifício. */
export function Miniaturas({ fotos, className, grandes }: { fotos: readonly FotoBms[]; className?: string; /** Com a legenda por baixo, para as plantas. */ grandes?: boolean }) {
  const { data = {}, isLoading } = useFotosBms(fotos.map((f) => f.caminho)), [ver, setVer] = useState<number | null>(null), vistas = fotos.filter((f) => data[f.caminho]);
  if (!vistas.length) return isLoading && fotos.length ? <div className={cn("flex gap-2", className)}>{fotos.map((f) => <span key={f.caminho} className="h-20 w-20 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />)}</div> : null;
  return (
    <>
      <ul className={cn(grandes ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-3" : "flex flex-wrap gap-2", className)}>
        {vistas.map((f, i) => (
          <li key={f.caminho} className="min-w-0">
            <button type="button" onClick={() => setVer(i)} aria-label={`Abrir a foto: ${f.legenda ?? i + 1}`} className={cn("bms-mola block overflow-hidden bg-card text-left shadow-cartao focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary", grandes ? "w-full rounded-[1.75rem]" : "rounded-2xl")}>
              <img src={data[f.caminho]} alt="" loading="lazy" className={grandes ? "aspect-[4/3] w-full bg-white object-contain" : "h-20 w-20 object-cover"} />
              {grandes && f.legenda ? <span className="block break-words px-4 py-3 text-[15px] font-semibold">{f.legenda}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {ver !== null ? <VerFoto fotos={vistas} enderecos={data} inicio={ver} fechar={() => setVer(null)} /> : null}
    </>
  );
}

/** Juntar, legendar e tirar. `mudar` recebe uma função: uma foto que acaba de carregar não apaga o que se escreveu entretanto. */
export function EditarFotos({ id, fotos, edificioId, mudar, aoOcupar }: {
  id: string; fotos: readonly FotoBms[]; edificioId: string; mudar: (f: (l: FotoBms[]) => FotoBms[]) => void; /** Uma foto a caminho (1) ou já chegada (-1): a janela espera por ela antes de gravar. */ aoOcupar?: (d: 1 | -1) => void;
}) {
  const org = useOrgAtivaBms(), { data = {} } = useFotosBms(fotos.map((f) => f.caminho)), [aCarregar, setACarregar] = useState(0), [erro, setErro] = useState<string | null>(null), entrada = useRef<HTMLInputElement>(null);
  const juntar = async (l: File[]) => {
    setErro(null);
    for (const f of l.filter((x) => x.type.startsWith("image/") || !x.type).slice(0, MAX_FOTOS_PASSO - fotos.length)) {
      setACarregar((n) => n + 1); aoOcupar?.(1);
      try { const caminho = await carregarFotoEdificio(org!, edificioId, f); mudar((a) => [...a, { caminho }]); } catch (e) { setErro(`A foto não carregou: ${mensagemErro(e)}`); } finally { setACarregar((n) => n - 1); aoOcupar?.(-1); }
    }
  };
  return (
    <div className="space-y-2">
      {fotos.length ? <ul className="space-y-2">{fotos.map((f, i) => (
        <li key={f.caminho} className="flex items-center gap-2">
          {data[f.caminho] ? <img src={data[f.caminho]} alt="" className="h-14 w-14 shrink-0 rounded-2xl object-cover" /> : <span title="Por carregar" className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground"><ImageOff className="h-5 w-5" aria-hidden="true" /></span>}
          <Input aria-label={`Legenda da foto ${i + 1}`} placeholder="Legenda" value={f.legenda ?? ""} maxLength={200} onChange={(e) => { const legenda = e.target.value; mudar((a) => a.map((x) => (x.caminho === f.caminho ? { ...x, legenda } : x))); }} className="h-11 min-w-0 flex-1" />
          <button type="button" aria-label={`Tirar a foto ${i + 1}`} onClick={() => mudar((a) => a.filter((x) => x.caminho !== f.caminho))} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-destructive hover:bg-muted"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
        </li>
      ))}</ul> : null}
      <input ref={entrada} id={`${id}-fotos`} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-label="Escolher fotos" onChange={(e) => { void juntar(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <BotaoSecundario type="button" disabled={!!aCarregar || fotos.length >= MAX_FOTOS_PASSO} onClick={() => entrada.current?.click()}>
        {aCarregar ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Camera className="h-4 w-4" aria-hidden="true" />}{aCarregar ? "A carregar…" : "Juntar fotos"}
      </BotaoSecundario>
      {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{erro}</p> : null}
    </div>
  );
}
