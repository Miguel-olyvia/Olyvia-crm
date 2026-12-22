// BMG Services, o Mundo: a fotografia. Enquadra-se rodando a vista, escolhe-se a moldura e guarda-se (ou partilha-se, no telemóvel).
import { useState } from "react";
import { Camera, Lock, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { diaPorExtenso } from "../../jogo/regrasSemana";
import { tocar } from "../../jogo/som";
import { comporFoto, nomeDoFicheiro } from "../../tresd/fotoDoEdificio";
import type { IdMoldura, PecaColecao } from "../../tresd/regrasColecao";
import type { Motor } from "../motor/motor";
import { Bt, FACE, FOCO } from "./base";
import { comDedo } from "./ecra";

export function Foto({ motor, nome, estrelas, hoje, pecas, aoFechar, aoDizer }: { motor: Motor; nome: string; estrelas: number; hoje: string; pecas: readonly PecaColecao[]; aoFechar: () => void; aoDizer: (t: string, mau?: boolean) => void }) {
  const [moldura, setMoldura] = useState<IdMoldura>("bmg"), [flash, setFlash] = useState(0), [aTirar, setATirar] = useState(false), molduras = pecas.filter((p) => p.tipo === "moldura");
  const tirar = async () => {
    setATirar(true);
    try {
      const b = await comporFoto(motor.foto(2).toDataURL("image/png"), { nome, estrelas, dia: diaPorExtenso(hoje), moldura }); if (!b) throw new Error("sem imagem");
      setFlash((n) => n + 1); tocar("conquista"); const f = new File([b], nomeDoFicheiro(nome, hoje), { type: "image/png" });
      if (comDedo() && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: nome }); } catch (e) { if ((e as Error).name !== "AbortError") throw e; } }
      else { const u = URL.createObjectURL(b), a = document.createElement("a"); a.href = u; a.download = f.name; a.click(); window.setTimeout(() => URL.revokeObjectURL(u), 10_000); aoDizer("A fotografia ficou nas transferências."); }
    } catch (e) { console.warn("BMG 3D: a fotografia não saiu.", e); aoDizer("A fotografia não saiu. Tente de novo.", true); } finally { setATirar(false); }
  };
  return (
    <>
      <div aria-hidden="true" className={cn("pointer-events-none absolute inset-3 z-[940] border-2 sm:inset-6", moldura === "dourada" ? "border-[#C9A227]" : moldura === "estrelas" ? "border-[#F5B301] border-dashed" : "border-[#F5F0E8]")} />
      {flash ? <div key={flash} aria-hidden="true" className="pointer-events-none absolute inset-0 z-[960] bg-white opacity-0 motion-safe:animate-out motion-safe:fade-out motion-safe:duration-500" /> : null}
      <div className="absolute inset-x-0 bottom-6 z-[950] flex justify-center px-6 sm:bottom-10">
        <div className={cn("flex max-w-full items-center", FACE)}>
          <Bt nome="Voltar" onClick={aoFechar}><X className="h-5 w-5" aria-hidden="true" /></Bt>
          <div role="group" aria-label="Moldura" className="flex min-w-0 border-x border-foreground/[0.08]">{molduras.map((m) => <button key={m.chave} type="button" aria-pressed={m.id === moldura} aria-disabled={!m.ganha} title={m.ganha ? m.nome : m.comoGanhar} aria-label={m.ganha ? m.nome : `${m.nome}: ${m.comoGanhar}`} onClick={() => { if (m.ganha) setMoldura(m.id as IdMoldura); else aoDizer(m.comoGanhar); }} className={cn("grid h-14 w-14 place-items-center", m.id === moldura && "bg-foreground/10", FOCO)}><span className="grid h-8 w-10 place-items-center border-4" style={{ borderColor: m.cor }}>{m.ganha ? null : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}</span></button>)}</div>
          <button type="button" disabled={aTirar} onClick={() => void tirar()} className={cn("flex h-14 items-center gap-2 bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60", FOCO)}><Camera className="h-5 w-5" aria-hidden="true" />{aTirar ? "A revelar…" : "Fotografar"}</button>
        </div>
      </div>
    </>
  );
}
