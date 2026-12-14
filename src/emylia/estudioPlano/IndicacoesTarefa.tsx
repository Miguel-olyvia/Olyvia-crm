// 4/12/2026 (Rúben, depois de ir à obra: «na tarefa de retificação de medidas, o supervisor (ou gestor de obra) podia ir na tarefa e fazer
// upload de fotografias das áreas onde são precisas retificações, para o técnico saber exatamente onde é, e ter uma área para notas»).
// As indicações para a equipa numa tarefa: a nota (antes duas linhas no fim do painel) e as fotografias tiradas no local. Cada fotografia
// guarda-se logo na base (useFotosAJuntar: fica a referência «obrafoto:») e junta-se à tarefa (A.indicacoesTarefa); o técnico vê tudo no
// Hoje e é avisado. Quem planeia a obra e o supervisor dela escrevem; os outros só leem.
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, MessageSquareText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Ctx } from "../pecas";
import { MAX_FOTOS_NOTA, type Negocio } from "../motor";
import { EstadoFotos, FotoObra, useFotosAJuntar } from "../fotosDaObra";
import { Miniaturas } from "../AcompanhamentoObra";
import { useDentroDeSecao } from "./SecaoTarefa";

export function IndicacoesTarefa({ ctx, d, ti, mexe }: { ctx: Ctx; d: Negocio; ti: number; mexe: boolean }) {
  const { A, run } = ctx;
  // 14/12: dentro da secção do painel (SecaoTarefa), sem a caixa nem o título, que a secção já tem
  const dentro = useDentroDeSecao();
  const t = d.obra.plano?.tasks[ti];
  const fotos = t?.fotosNota ?? [];
  const [nota, setNota] = useState(t?.nota ?? "");
  // a nota que veio de fora (outro ecrã, o servidor) entra quando não se está a escrever
  const aEscrever = useRef(false);
  useEffect(() => { if (!aEscrever.current) setNota(t?.nota ?? ""); }, [t?.nota]);
  const F = useFotosAJuntar(d.id, Math.max(0, MAX_FOTOS_NOTA - fotos.length));
  const camara = useRef<HTMLInputElement>(null), galeria = useRef<HTMLInputElement>(null);
  // cada fotografia guardada junta-se logo à tarefa (o técnico vê-a sem mais um passo)
  useEffect(() => {
    if (!F.fotos.length) return;
    const novas = F.fotos;
    F.limpar();
    run(() => { A.indicacoesTarefa(d.id, ti, { fotos: [...(d.obra.plano?.tasks[ti]?.fotosNota ?? []), ...novas] }); });
  }, [F.fotos]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!t) return null;
  const mudou = nota.trim() !== (t.nota ?? "");
  const gravarNota = () => { aEscrever.current = false; if (mudou) run(() => { A.indicacoesTarefa(d.id, ti, { nota }); }); };
  const tirarFoto = (k: number) => run(() => { A.indicacoesTarefa(d.id, ti, { fotos: fotos.filter((_, i) => i !== k) }); });
  const escolher = (L: FileList | null) => { void F.juntar(Array.from(L ?? [])); };
  const cheio = fotos.length + F.aGuardar >= MAX_FOTOS_NOTA;

  if (!mexe && !t.nota && !fotos.length) return null;
  return (
    <section aria-labelledby={`indicacoes-${ti}`} className={cn("space-y-2", !dentro && "rounded-2xl border border-border bg-muted/30 p-3")}>
      <h3 id={`indicacoes-${ti}`} className={cn("flex items-center gap-1.5 text-sm font-medium", dentro && "sr-only")}><MessageSquareText className="h-4 w-4 text-primary" aria-hidden="true" />Indicações para a equipa</h3>
      {mexe ? (
        <>
          <textarea value={nota} rows={4} maxLength={2000} aria-label="Nota para a equipa"
            onFocus={() => { aEscrever.current = true; }} onChange={(e) => setNota(e.target.value)} onBlur={gravarNota}
            placeholder="Ex.: retificar a parede do lado da janela; a cliente está em casa de manhã"
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-[15px] leading-relaxed" />
          {mudou && <div className="flex justify-end"><Button type="button" className="min-h-10" onMouseDown={(e) => e.preventDefault()} onClick={gravarNota}>Guardar a nota</Button></div>}
        </>
      ) : t.nota && <p className="whitespace-pre-line text-[15px] leading-relaxed">{t.nota}</p>}

      {fotos.length > 0 && (mexe ? (
        <ul className="grid grid-cols-3 gap-2" aria-label="Fotografias para a equipa">
          {fotos.map((f, k) => (
            <li key={f + k} className="relative">
              <FotoObra src={f} alt={`Fotografia ${k + 1} das indicações`} className="aspect-[4/3] w-full rounded-lg border border-border object-cover" />
              <button type="button" aria-label={`Tirar a fotografia ${k + 1}`} onClick={() => tirarFoto(k)}
                className="absolute -right-1.5 -top-1.5 grid h-8 w-8 place-items-center rounded-full border border-border bg-card shadow"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      ) : <Miniaturas fotos={fotos} tam="h-20 w-28" />)}

      {mexe && (
        <>
          <input ref={camara} type="file" accept="image/*" capture="environment" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { escolher(e.target.files); e.target.value = ""; }} />
          <input ref={galeria} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { escolher(e.target.files); e.target.value = ""; }} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={cheio} onClick={() => camara.current?.click()}><Camera className="mr-1.5 h-4 w-4" aria-hidden="true" />Tirar fotografia</Button>
            <button type="button" disabled={cheio} onClick={() => galeria.current?.click()}
              className={cn("inline-flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50")}><ImagePlus className="h-4 w-4" aria-hidden="true" />Escolher da galeria</button>
          </div>
          <EstadoFotos aGuardar={F.aGuardar} erro={F.erro} />
          <p className="text-xs text-muted-foreground">{cheio && !F.aGuardar ? `Já tem ${MAX_FOTOS_NOTA} fotografias: tire uma para juntar outra. ` : ""}O técnico vê a nota e as fotografias no Hoje dele e recebe um aviso.</p>
        </>
      )}
    </section>
  );
}
