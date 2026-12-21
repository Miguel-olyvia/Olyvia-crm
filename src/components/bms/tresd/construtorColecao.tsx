// BMLar Beta (21/12/2026, fase D do plano 2.0): o modo foto e a coleção do modo «Construir». Leve: não importa three.
// O modo foto esconde os botões, deixa rodar a câmara e tira uma imagem do edifício com uma faixa da BMG por baixo (o nome, as
// estrelas da saúde e o dia). A coleção mostra os enfeites que se ganham com o edifício bem tratado (regrasColecao).
import { useEffect, useRef, useState } from "react";
import { Camera, Check, Download, Lock, Moon, PersonStanding, Share2, Sparkles, Sun, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { botaoAcao, chip, foco, rotulo } from "./construtorEstilos";
import type { IdMoldura, PecaColecao } from "./regrasColecao";
import { AMARELO, AZUL, OURO, TINTA, comporFoto, nomeDoFicheiro } from "./fotoDoEdificio";

/* ============================================================================================================ o modo foto */

const NOME_MOLDURA: Record<IdMoldura, string> = { bmg: "BMG", estrelas: "Estrelas", dourada: "Dourada" };

/**
 * As barras do modo foto, por cima da cena (que fica com o ecrã todo e se roda com o dedo ou o rato). Em cima: sair e as
 * opções (dia ou noite, pessoas, moldura). Em baixo: o botão de tirar a foto. Depois de a tirar: a imagem, «Guardar» e «Partilhar».
 */
export function ModoFoto({ nome, estrelas, dia, hoje, molduras, noite, aoNoite, pessoas, aoPessoas, capturar, aoSair, aoFoto }: {
  nome: string; estrelas: number; dia: string; hoje: string;
  /** As molduras e se estão ganhas (as fechadas mostram o cadeado e como se ganham). */
  molduras: readonly PecaColecao[];
  noite: boolean; aoNoite: () => void;
  pessoas: boolean; aoPessoas: () => void;
  /** Tira a imagem da cena agora (PNG em data URL) ou null. */
  capturar: () => string | null;
  aoSair: () => void;
  /** Uma foto tirada (para o som e a festa de quem chama). */
  aoFoto?: () => void;
}) {
  const [moldura, setMoldura] = useState<IdMoldura>("bmg");
  const [foto, setFoto] = useState<{ url: string; blob: Blob } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aTirar, setATirar] = useState(false);
  const [flash, setFlash] = useState(0);
  const sair = useRef<HTMLButtonElement>(null);
  useEffect(() => { sair.current?.focus(); }, []);
  useEffect(() => () => { if (foto) URL.revokeObjectURL(foto.url); }, [foto]);
  const ficheiro = nomeDoFicheiro(nome, hoje);
  const podePartilhar = (() => {
    if (!foto || typeof navigator === "undefined" || !navigator.canShare) return false;
    try { return navigator.canShare({ files: [new File([foto.blob], ficheiro, { type: "image/png" })] }); } catch { return false; }
  })();

  const tirar = async () => {
    if (aTirar) return;
    setATirar(true);
    setErro(null);
    const png = capturar();
    const blob = png ? await comporFoto(png, { nome, estrelas, dia, moldura }) : null;
    setATirar(false);
    if (!blob) { setErro("Não deu para tirar a foto neste aparelho. Tente outra vez."); return; }
    setFlash((n) => n + 1);
    setFoto({ url: URL.createObjectURL(blob), blob });
    aoFoto?.();
  };
  const guardar = () => {
    if (!foto) return;
    const a = document.createElement("a");
    a.href = foto.url;
    a.download = ficheiro;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const partilhar = async () => {
    if (!foto) return;
    try { await navigator.share({ files: [new File([foto.blob], ficheiro, { type: "image/png" })], title: nome }); }
    catch (e) { if ((e as { name?: string })?.name !== "AbortError") setErro("Não deu para partilhar. Use «Guardar»."); }
  };

  return (
    <>
      {flash ? <div key={flash} className="construtor-flash pointer-events-none absolute inset-0 z-40 bg-white" aria-hidden="true" /> : null}
      <style>{`.construtor-flash{animation:construtor-flash .45s ease-out forwards}@keyframes construtor-flash{from{opacity:.85}to{opacity:0}}@media (prefers-reduced-motion:reduce){.construtor-flash{display:none}}`}</style>
      {/* em cima: sair e as opções */}
      <div className="absolute inset-x-0 top-0 z-40 flex flex-wrap items-center gap-1.5 border-b border-border bg-background/95 p-2" role="toolbar" aria-label="Modo foto">
        <button ref={sair} type="button" className={cn("grid h-11 w-11 place-items-center border border-border bg-background", foco)} aria-label="Sair do modo foto" title="Sair (Esc)" onClick={aoSair}>
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        <span className="mr-1 flex items-center gap-1.5 text-sm font-semibold"><Camera className="h-4 w-4" aria-hidden="true" />Modo foto</span>
        <button type="button" aria-pressed={noite} className={cn(chip(noite), "inline-flex items-center gap-1.5 px-2.5")} onClick={aoNoite}>
          {noite ? <Moon className="h-4 w-4" aria-hidden="true" /> : <Sun className="h-4 w-4" aria-hidden="true" />}{noite ? "Noite" : "Dia"}
        </button>
        <button type="button" aria-pressed={pessoas} className={cn(chip(pessoas), "inline-flex items-center gap-1.5 px-2.5")} onClick={aoPessoas}>
          <PersonStanding className="h-4 w-4" aria-hidden="true" />Pessoas
        </button>
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Moldura">
          {molduras.map((p) => {
            const id = p.id as IdMoldura, escolhida = moldura === id;
            return (
              <button
                key={p.chave} type="button" role="radio" aria-checked={escolhida} aria-disabled={!p.ganha || undefined}
                title={p.ganha ? p.nome : `${p.nome}: ${p.comoGanhar}`}
                aria-label={p.ganha ? `Moldura ${NOME_MOLDURA[id]}` : `Moldura ${NOME_MOLDURA[id]}, fechada. ${p.comoGanhar}`}
                className={cn(chip(escolhida), "inline-flex items-center gap-1.5 px-2.5", !p.ganha && "opacity-60")}
                onClick={() => { if (p.ganha) setMoldura(id); }}
              >
                {p.ganha ? <span className="h-3 w-3 border border-foreground/30" style={{ background: p.cor }} aria-hidden="true" /> : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
                {NOME_MOLDURA[id]}
              </button>
            );
          })}
        </div>
      </div>

      {/* em baixo: tirar a foto */}
      {!foto ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex flex-col items-center gap-2 p-4">
          {erro ? <p role="alert" className="pointer-events-auto border-2 border-destructive bg-background px-3 py-1.5 text-sm font-semibold">{erro}</p> : null}
          <p className="bg-background/90 px-2 py-0.5 text-xs text-muted-foreground">Rode e aproxime com o dedo ou o rato. Depois, tire a foto.</p>
          <button
            type="button" aria-label="Tirar a foto" title="Tirar a foto" disabled={aTirar}
            className={cn("pointer-events-auto grid h-16 w-16 place-items-center rounded-full border-4 border-background bg-foreground text-background shadow-lg transition-transform active:scale-90 motion-reduce:transition-none", foco)}
            onClick={() => void tirar()}
          >
            <Camera className="h-7 w-7" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div role="dialog" aria-modal="true" aria-label="A foto do edifício" data-prende-foco="" className="absolute inset-0 z-50 flex items-center justify-center bg-foreground/60 p-3 sm:p-6">
          <div className="flex max-h-full w-full max-w-3xl flex-col border border-border bg-background">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
              <p className="flex-1 text-sm font-semibold">A foto está pronta</p>
              <button type="button" className={cn("grid h-11 w-11 place-items-center", foco)} aria-label="Fechar a foto e tirar outra" onClick={() => setFoto(null)}><X className="h-5 w-5" aria-hidden="true" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-muted p-2">
              <img src={foto.url} alt={`Foto do edifício ${nome}, com a moldura ${NOME_MOLDURA[moldura]}`} className="mx-auto block max-h-[60vh] w-auto max-w-full" />
            </div>
            {erro ? <p role="alert" className="border-t border-border px-3 py-1.5 text-sm font-semibold text-destructive">{erro}</p> : null}
            <div className="flex flex-wrap gap-2 border-t border-border p-3">
              <button type="button" className={cn(botaoAcao("forte"), "flex-1")} onClick={guardar}><Download className="h-4 w-4" aria-hidden="true" />Guardar</button>
              {podePartilhar ? <button type="button" className={cn(botaoAcao(), "flex-1")} onClick={() => void partilhar()}><Share2 className="h-4 w-4" aria-hidden="true" />Partilhar</button> : null}
              <button type="button" className={cn(botaoAcao(), "flex-1")} onClick={() => setFoto(null)}><Camera className="h-4 w-4" aria-hidden="true" />Tirar outra</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ============================================================================================================ a coleção */

const TITULO_TIPO: Record<PecaColecao["tipo"], string> = { padrao: "Fachadas", telha: "Telhados", tema: "Temas da época", moldura: "Molduras das fotos" };

/** A amostra de cada peça (a mesma ideia das amostras da Pintar). */
const FUNDO: Record<string, string> = {
  azulejo_pt: "radial-gradient(circle, #2F5DA8 0 20%, transparent 22%) 0 0 / 12px 12px, radial-gradient(circle, #2F5DA8 0 14%, transparent 16%) 6px 6px / 12px 12px, #F7F9FC",
  marmore: "linear-gradient(135deg, transparent 44%, #A9A49C 46%, transparent 49%), linear-gradient(62deg, transparent 58%, #BDB8B0 60%, transparent 62%), #ECE9E3",
  cobre: "repeating-linear-gradient(0deg, #A0602F 0 2px, #D9894A 2px 9px)",
  natal: "radial-gradient(circle, #FF4D4D 0 18%, transparent 20%) 0 0 / 10px 10px, radial-gradient(circle, #FFD447 0 18%, transparent 20%) 5px 5px / 10px 10px, #1F5C3A",
  bmg: `linear-gradient(0deg, ${TINTA} 0 35%, ${AZUL} 35% 42%, #DDE3EA 42%)`,
  estrelas: `radial-gradient(circle, ${AMARELO} 0 22%, transparent 24%) 0 0 / 9px 9px, ${TINTA}`,
  dourada: `linear-gradient(135deg, #8C6A12, #E8C95A 35%, ${OURO} 60%, #F3DC8A)`,
};

/** O botão da coleção (equipa e cliente): «Coleção 3 de 7». */
export function BotaoColecao({ ganhas, total, novas, aberto, aoAbrir, className }: { ganhas: number; total: number; novas: number; aberto: boolean; aoAbrir: () => void; className?: string }) {
  return (
    <button
      type="button" aria-expanded={aberto} aria-label={`Coleção: ${ganhas} de ${total} ganhas${novas ? `, ${novas} nova${novas > 1 ? "s" : ""}` : ""}`}
      className={cn("relative inline-flex min-h-11 items-center gap-1.5 border border-border bg-background/95 px-2.5 text-xs font-semibold hover:border-foreground", aberto && "border-foreground bg-foreground text-background", foco, className)}
      onClick={aoAbrir}
    >
      <Sparkles className="h-4 w-4" aria-hidden="true" />
      <span className="tabular-nums">{ganhas}/{total}</span>
      {novas ? <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground" aria-hidden="true">{novas}</span> : null}
    </button>
  );
}

/**
 * O painel da coleção: as peças por tipo, ganhas ou fechadas (com o cadeado, quanto falta e como se ganham). A equipa usa-as
 * logo (a fachada toda, o telhado, o tema); o cliente vê o que o edifício já ganhou e o que falta.
 */
export function PainelColecao({ pecas, ganhas, total, papel, temaLigado, fachada, telha, aoUsar, aoFoto, aoFechar }: {
  pecas: readonly PecaColecao[]; ganhas: number; total: number; papel: "equipa" | "cliente";
  temaLigado: string | null; fachada: string | null; telha: string | null;
  aoUsar: (p: PecaColecao) => void;
  aoFoto: () => void;
  aoFechar: () => void;
}) {
  const tipos = (["padrao", "telha", "tema", "moldura"] as const).filter((t) => pecas.some((p) => p.tipo === t));
  const emUso = (p: PecaColecao) => (p.tipo === "padrao" ? fachada === p.id : p.tipo === "telha" ? telha === p.id : p.tipo === "tema" ? temaLigado === p.id : false);
  return (
    <div role="dialog" aria-label="Coleção" data-construtor-painel="" className="absolute inset-x-0 bottom-0 z-40 max-h-[70%] overflow-y-auto overscroll-contain border-t border-border bg-card sm:inset-x-auto sm:bottom-auto sm:left-2 sm:top-2 sm:max-h-[calc(100%-1rem)] sm:w-96 sm:border">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-card px-3 py-2">
        <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Coleção</p>
          <p className="text-xs text-muted-foreground">{ganhas} de {total} ganhas. Ganham-se com o edifício bem tratado.</p>
        </div>
        <button type="button" className={cn("grid h-11 w-11 place-items-center", foco)} aria-label="Fechar a coleção" onClick={aoFechar}><X className="h-5 w-5" aria-hidden="true" /></button>
      </div>
      <div className="space-y-3 p-3">
        {tipos.map((t) => (
          <section key={t} aria-label={TITULO_TIPO[t]}>
            <p className={rotulo}>{TITULO_TIPO[t]}</p>
            <ul className="mt-1 divide-y divide-border border-y border-border">
              {pecas.filter((p) => p.tipo === t).map((p) => {
                const uso = emUso(p);
                const acao = !p.ganha || p.tipo === "moldura" || papel !== "equipa" ? null
                  : p.foraDeEpoca ? null
                  : p.tipo === "tema" ? (uso ? "Desligar" : "Ligar")
                  : uso ? null : p.tipo === "padrao" ? "Pôr na fachada" : "Pôr no telhado";
                return (
                  <li key={p.chave} className="flex items-center gap-3 py-2">
                    <span className={cn("relative grid h-11 w-11 shrink-0 place-items-center border border-foreground/25", !p.ganha && "grayscale")} style={{ background: FUNDO[p.id] ?? p.cor }} aria-hidden="true">
                      {!p.ganha ? <span className="grid h-6 w-6 place-items-center rounded-full bg-background/90"><Lock className="h-3.5 w-3.5" /></span> : null}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{p.nome}{uso ? <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs font-normal text-primary"><Check className="h-3 w-3" aria-hidden="true" />em uso</span> : null}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.ganha ? (p.foraDeEpoca ? "Ganha. Volta na época dela." : p.regra ? "Ganha" : "Livre") : p.comoGanhar}
                      </p>
                      {!p.ganha ? (
                        <div className="mt-1 h-1.5 w-full bg-muted" role="progressbar" aria-label={`Falta para ${p.nome}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.progresso * 100)}>
                          <div className="h-full bg-primary" style={{ width: `${Math.round(p.progresso * 100)}%` }} />
                        </div>
                      ) : null}
                    </div>
                    {acao ? <button type="button" className={cn(botaoAcao(), "shrink-0 px-2.5 text-xs")} onClick={() => aoUsar(p)}>{acao}</button> : null}
                    {p.tipo === "moldura" && p.ganha ? <button type="button" className={cn(botaoAcao(), "shrink-0 px-2.5 text-xs")} onClick={aoFoto}><Camera className="h-4 w-4" aria-hidden="true" />Foto</button> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <p className="text-xs text-muted-foreground">São prémios só de ver: não mudam o contrato nem o preço.</p>
      </div>
    </div>
  );
}
