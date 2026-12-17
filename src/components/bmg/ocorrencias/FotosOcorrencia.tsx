// BMG-Services (20270166300000): as fotografias da ocorrência, no formulário (secção 4) e na ficha. Bucket privado bmg-fotos:
// as guardadas mostram-se com URL assinado; as escolhidas ficam numa fila (pré-visualização local, legenda opcional ≤ 300) e:
//  - ao criar: carregam depois de a ocorrência ser registada (o formulário chama carregarFotos com o id devolvido);
//  - com a ocorrência já registada: carregam já, no botão «Carregar» (não esperam pelo «Guardar» do formulário).
// Carregar = executar ou editar na empresa executora (pode_executar); apagar = pode_apagar de cada fotografia (editar, ou executar
// e foi o próprio a carregar). Máximo de 30 por ocorrência (guardadas + na fila). JPEG, PNG ou WebP até 25 MB (validarFicheiroFoto).
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, Trash2, Upload, X } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useUrlsAssinados, validarFicheiroFoto } from "@/hooks/bmg/useFotos";
import {
  MAX_FOTOS_OCORRENCIA, MAX_LEGENDA_FOTO, useApagarFotoOcorrencia, useCarregarFotosOcorrencia,
} from "@/hooks/bmg/useOcorrencias";
import type { FotoOcorrencia } from "@/hooks/bmg/tipos";
import { fDataHora } from "../pecas";

const ACEITES = "image/jpeg,image/png,image/webp";

export interface FotoEmFila {
  id: string;
  ficheiro: File;
  legenda: string;
  /** URL local da pré-visualização ("" quando o navegador não a dá). */
  url: string;
}

let seq = 0;
const urlLocal = (f: File): string => (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : "");
const libertar = (u: string) => { if (u && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(u); };

export const novaFotoEmFila = (f: File): FotoEmFila => ({ id: `fila-${++seq}`, ficheiro: f, legenda: "", url: urlLocal(f) });
/** Liberta as pré-visualizações locais. */
export const libertarFila = (fila: readonly FotoEmFila[]) => fila.forEach((x) => libertar(x.url));

/** A legenda de cada fotografia da fila é válida? (CHECK legenda ≤ 300). */
export const filaValida = (fila: readonly FotoEmFila[]): boolean => fila.every((x) => x.legenda.length <= MAX_LEGENDA_FOTO);

interface Props {
  /** As já guardadas (bmg_ler_ocorrencia.fotos); vazio ao criar. */
  fotos: readonly FotoOcorrencia[];
  fila: FotoEmFila[];
  aoMudarFila: (fila: FotoEmFila[]) => void;
  /** Pode acrescentar fotografias (executar ou editar na executora). */
  podeCarregar: boolean;
  /** Porque não pode carregar (mostrado quando podeCarregar = false). */
  porqueNao?: string;
  /** A ocorrência já registada: a fila carrega já (botão «Carregar»). Sem ela, a fila espera pelo registo. */
  ocorrenciaId?: string | null;
  prefixo?: string;
  desativado?: boolean;
}

export function FotosOcorrencia({ fotos, fila, aoMudarFila, podeCarregar, porqueNao, ocorrenciaId, prefixo, desativado }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const urls = useUrlsAssinados(fotos.map((f) => f.caminho));
  const carregar = useCarregarFotosOcorrencia();
  const apagar = useApagarFotoOcorrencia();
  const [aVer, setAVer] = useState<number | null>(null);
  const [aApagar, setAApagar] = useState<FotoOcorrencia | null>(null);

  // as pré-visualizações locais saem da memória quando o componente sai
  const filaRef = useRef(fila);
  filaRef.current = fila;
  useEffect(() => () => libertarFila(filaRef.current), []);

  const livres = Math.max(0, MAX_FOTOS_OCORRENCIA - fotos.length - fila.length);
  const ocupado = carregar.isPending || !!desativado;

  const escolher = (e: ChangeEvent<HTMLInputElement>) => {
    const escolhidos = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!escolhidos.length) return;
    const recusados: string[] = [];
    const aceites: File[] = [];
    for (const f of escolhidos) {
      const erro = validarFicheiroFoto(f);
      if (erro) recusados.push(`${f.name}: ${erro}`);
      else aceites.push(f);
    }
    const entram = aceites.slice(0, livres);
    if (aceites.length > entram.length) recusados.push(`No máximo ${MAX_FOTOS_OCORRENCIA} fotografias por ocorrência: ${aceites.length - entram.length} ficaram de fora.`);
    if (recusados.length) toast({ title: "Algumas fotografias não entraram", description: recusados.join(" "), variant: "destructive" });
    if (entram.length) aoMudarFila([...fila, ...entram.map(novaFotoEmFila)]);
  };

  const tirar = (id: string) => {
    const x = fila.find((y) => y.id === id);
    if (x) libertar(x.url);
    aoMudarFila(fila.filter((y) => y.id !== id));
  };
  const legendar = (id: string, legenda: string) => aoMudarFila(fila.map((y) => (y.id === id ? { ...y, legenda } : y)));

  const carregarJa = async () => {
    if (!ocorrenciaId || !fila.length || !filaValida(fila)) return;
    try {
      const r = await carregar.mutateAsync({ ocorrencia: ocorrenciaId, prefixo, fotos: fila.map((x) => ({ ficheiro: x.ficheiro, legenda: x.legenda })) });
      const ficam = fila.filter((_x, i) => r.falhadas.includes(i));
      libertarFila(fila.filter((_x, i) => !r.falhadas.includes(i)));
      aoMudarFila(ficam);
    } catch { /* o toast já disse porquê; a fila fica para tentar de novo */ }
  };

  const vista = aVer !== null ? fotos[aVer] : undefined;
  const total = fotos.length + fila.length;

  return (
    <div className="space-y-4" data-testid="oc-fotos">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground">
          <span className="font-semibold tabular-nums text-foreground">{total}/{MAX_FOTOS_OCORRENCIA}</span> fotografias
          {fila.length ? <> · {fila.length === 1 ? "1 por carregar" : `${fila.length} por carregar`}</> : null}
        </p>
        {podeCarregar ? (
          <>
            <input ref={inputRef} type="file" accept={ACEITES} multiple className="sr-only" tabIndex={-1} aria-hidden="true"
              data-testid="oc-fotos-input" onChange={escolher} />
            <Button type="button" size="sm" variant="outline" className="gap-1.5 rounded-xl" disabled={ocupado || livres === 0}
              onClick={() => inputRef.current?.click()}>
              <ImagePlus className="h-4 w-4" aria-hidden="true" />Escolher fotografias
            </Button>
          </>
        ) : null}
      </div>
      {!podeCarregar && porqueNao ? <p className="text-xs text-muted-foreground">{porqueNao}</p> : null}

      {fotos.length ? (
        <ul aria-label="Fotografias guardadas" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {fotos.map((f, i) => (
            <li key={f.id} className="group relative overflow-hidden rounded-xl border bg-muted/30">
              <button type="button" onClick={() => setAVer(i)} aria-label={`Ver em grande: ${f.legenda || `fotografia ${i + 1}`}`}
                className="block w-full outline-none focus-visible:ring-2 focus-visible:ring-[#4462ff] focus-visible:ring-offset-2">
                {urls[f.caminho] ? (
                  <img src={urls[f.caminho]} alt={f.legenda || `Fotografia ${i + 1} da ocorrência`} width={320} height={240} loading="lazy"
                    className="aspect-[4/3] h-auto w-full object-cover" />
                ) : <span className="grid aspect-[4/3] w-full place-items-center text-xs text-muted-foreground">A carregar…</span>}
              </button>
              {f.legenda ? <p className="truncate px-2 py-1.5 text-xs">{f.legenda}</p> : null}
              {f.pode_apagar ? (
                <Button type="button" size="icon" variant="secondary" aria-label={`Remover a fotografia ${f.legenda || i + 1}`}
                  className="absolute right-1.5 top-1.5 h-8 w-8 rounded-full shadow" disabled={apagar.isPending} onClick={() => setAApagar(f)}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : !fila.length ? (
        <p className="rounded-xl border border-dashed px-3.5 py-3 text-sm text-muted-foreground">Sem fotografias.</p>
      ) : null}

      {fila.length ? (
        <div className="space-y-2">
          <ul aria-label="Fotografias por carregar" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {fila.map((x, i) => {
              const longa = x.legenda.length > MAX_LEGENDA_FOTO;
              return (
                <li key={x.id} className="relative overflow-hidden rounded-xl border border-dashed border-[#4462ff]/50 bg-[#4462ff]/[0.04]">
                  {x.url ? (
                    <img src={x.url} alt={`Pré-visualização de ${x.ficheiro.name}`} width={320} height={240} className="aspect-[4/3] h-auto w-full object-cover" />
                  ) : <span className="grid aspect-[4/3] w-full place-items-center px-2 text-center text-xs text-muted-foreground">{x.ficheiro.name}</span>}
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-semibold">Por carregar</span>
                  <Button type="button" size="icon" variant="secondary" aria-label={`Tirar ${x.ficheiro.name} da lista`} disabled={ocupado}
                    className="absolute right-1.5 top-1.5 h-8 w-8 rounded-full shadow" onClick={() => tirar(x.id)}>
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <div className="p-2">
                    <Input value={x.legenda} maxLength={MAX_LEGENDA_FOTO} disabled={ocupado} placeholder="Legenda (opcional)"
                      aria-label={`Legenda da fotografia ${i + 1} por carregar`} aria-invalid={longa || undefined}
                      onChange={(e) => legendar(x.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                      className={cn("h-9 rounded-lg text-xs", longa && "border-destructive")} />
                    {longa ? <p role="alert" className="mt-1 text-[11.5px] font-medium text-destructive">No máximo {MAX_LEGENDA_FOTO} caracteres.</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {ocorrenciaId ? (
            <Button type="button" size="sm" className="gap-1.5 rounded-xl" disabled={ocupado || !filaValida(fila)} onClick={carregarJa}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              {carregar.isPending ? "A carregar…" : fila.length === 1 ? "Carregar 1 fotografia" : `Carregar ${fila.length} fotografias`}
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">Carregam depois de a ocorrência ser registada.</p>
          )}
        </div>
      ) : null}

      {/* ver em grande */}
      <Dialog open={!!vista} onOpenChange={(a) => { if (!a) setAVer(null); }}>
        <DialogContent className="max-w-4xl" closeLabel="Fechar a fotografia">
          {vista ? (
            <>
              <DialogHeader>
                <DialogTitle>{vista.legenda || `Fotografia ${aVer! + 1} de ${fotos.length}`}</DialogTitle>
                <DialogDescription>
                  {fDataHora(vista.criada_em)}{vista.criada_por_nome ? ` · ${vista.criada_por_nome}` : ""}
                </DialogDescription>
              </DialogHeader>
              {urls[vista.caminho] ? (
                <img src={urls[vista.caminho]} alt={vista.legenda || `Fotografia ${aVer! + 1} da ocorrência`} width={1600} height={1200}
                  className="h-auto max-h-[70vh] w-full rounded-xl object-contain" />
              ) : <p className="text-sm text-muted-foreground">A carregar…</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" className="gap-1" disabled={aVer === 0} onClick={() => setAVer((n) => (n ?? 0) - 1)}>
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />Anterior
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="gap-1" disabled={aVer === fotos.length - 1} onClick={() => setAVer((n) => (n ?? 0) + 1)}>
                    Seguinte<ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
                {vista.pode_apagar ? (
                  <Button type="button" size="sm" variant="destructive" className="gap-1.5" disabled={apagar.isPending} onClick={() => setAApagar(vista)}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />Remover
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* confirmar a remoção */}
      <AlertDialog open={!!aApagar} onOpenChange={(a) => { if (!a) setAApagar(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover a fotografia?</AlertDialogTitle>
            <AlertDialogDescription>
              {aApagar?.legenda ? `«${aApagar.legenda}» sai da ocorrência. ` : "A fotografia sai da ocorrência. "}Fica registado na linha do tempo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                const f = aApagar;
                if (!f) return;
                apagar.mutate(f.id, { onSuccess: () => setAVer(null) });
              }}>
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
