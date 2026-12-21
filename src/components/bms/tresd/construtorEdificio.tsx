// BMLar Beta (21/12/2026): «O seu edifício» no modo «Construir» (plano 2.0, fase B): a Saúde e o Ambiente juntos, num só botão e
// num só painel. A Saúde é o estado real (manutenção em dia, problemas, inventário: especificação 20.5) e usa as estrelas; o Ambiente
// é como as salas estão montadas e usa corações. Cada linha leva ao sítio onde se melhora. Leve: não importa three.
import { ChevronRight, HeartPulse, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnelSaude, MedalhaSaude } from "../jogo/saudePecas";
import type { SaudeEdificio, Sugestao } from "../jogo/regrasSaude";
import { botaoIcone, chip, foco, rotulo } from "./construtorEstilos";
import type { AmbienteSala, Falta } from "./regrasAmbiente";

/** Os corações do ambiente (0 a 5), com o número dito ao leitor de ecrã. */
export function Coracoes({ n, className }: { n: number; className?: string }) {
  const k = Math.round(Math.min(5, Math.max(0, n)));
  return (
    <span className={cn("whitespace-nowrap leading-none tracking-[0.05em]", className)} role="img" aria-label={`${k} de 5 corações`}>
      <span className="text-rose-500">{"♥".repeat(k)}</span><span className="text-muted-foreground/30">{"♥".repeat(5 - k)}</span>
    </span>
  );
}

/** O botão do cabeçalho: a saúde (anel com o número) e o ambiente (coração com o número). */
export function BotaoEdificio({ saude, ambiente, aberto, aoAbrir }: {
  saude: Pick<SaudeEdificio, "valor" | "estrelas"> | null; ambiente: { pontos: number; salas: number }; aberto: boolean; aoAbrir: () => void;
}) {
  const partes = [saude ? `saúde ${Math.round(saude.valor)} de 100, ${saude.estrelas} de 5 estrelas` : null, ambiente.salas ? `ambiente ${ambiente.pontos} de 100` : null].filter(Boolean);
  return (
    <button
      type="button" aria-expanded={aberto} onClick={aoAbrir}
      aria-label={`O seu edifício${partes.length ? `: ${partes.join(", ")}` : ""}`}
      className={cn(chip(aberto), "inline-flex shrink-0 items-center gap-2 px-2.5")}
    >
      {saude ? (
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          <AnelSaude valor={saude.valor} tamanho={30} espessura={3} animar={false} />
        </span>
      ) : <HeartPulse className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
      <span className="hidden font-semibold xl:inline">O seu edifício</span>
      {ambiente.salas ? (
        <span className="inline-flex items-center gap-1 tabular-nums" aria-hidden="true"><span className="text-rose-500">♥</span>{ambiente.pontos}</span>
      ) : null}
    </button>
  );
}

export interface SalaNoPainel { id: string; nome: string; a: AmbienteSala }

/** O painel «O seu edifício»: a Saúde e o Ambiente lado a lado, cada um com o que o faz subir. */
export function PainelEdificio({ saude, aLer, ambiente, salas, nomePiso, papel, acaoEquipamento, aoIrSala, aoIrAtivo, aoFechar }: {
  saude: SaudeEdificio | null;
  /** A saúde ainda se está a ler (mostra-se um aviso em vez do número). */
  aLer: boolean;
  ambiente: { pontos: number; estrelas: number; salas: number };
  /** As salas deste piso, da que mais precisa para a que menos precisa. */
  salas: readonly SalaNoPainel[];
  nomePiso: string;
  papel: "equipa" | "cliente";
  /** «Juntar» ou «Pedir» nas faltas de equipamento real (sem isto, não se resolvem daqui). */
  acaoEquipamento?: string;
  aoIrSala: (id: string, falta: Falta | null) => void;
  aoIrAtivo?: (ativoId: string) => void;
  aoFechar: () => void;
}) {
  const sugestoes = (saude?.sugestoes ?? []).slice(0, 3);
  return (
    <div
      role="dialog" aria-label="O seu edifício" data-construtor-painel=""
      className="construtor-entra absolute inset-x-0 bottom-0 z-40 max-h-[75%] overflow-y-auto overscroll-contain border-t border-border bg-card p-3 sm:inset-x-auto sm:bottom-auto sm:right-16 sm:top-2 sm:max-h-[calc(100%-1rem)] sm:w-[40rem] sm:max-w-[calc(100%-5rem)] sm:border"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className={cn(rotulo, "text-xs")}>O seu edifício</p>
          <p className="text-sm text-muted-foreground">A saúde é o estado real. O ambiente é como as salas estão montadas.</p>
        </div>
        <button type="button" className={botaoIcone} aria-label="Fechar «O seu edifício»" onClick={aoFechar}><X className="h-5 w-5" aria-hidden="true" /></button>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {/* a saúde */}
        <section aria-label="Saúde" className="border border-border p-3">
          <p className={cn(rotulo, "text-[11px]")}>Saúde</p>
          {saude ? (
            <>
              <div className="mt-2"><MedalhaSaude valor={saude.valor} estrelas={saude.estrelas} /></div>
              <p className="mt-2 text-xs text-muted-foreground">
                {saude.contagens.ativos} {saude.contagens.ativos === 1 ? "equipamento ou espaço" : "equipamentos e espaços"} · {saude.contagens.verdes} em dia
                {saude.contagens.problemasAbertos ? ` · ${saude.contagens.problemasAbertos} ${saude.contagens.problemasAbertos === 1 ? "problema aberto" : "problemas abertos"}` : ""}
              </p>
              {sugestoes.length ? (
                <>
                  <p className="mt-3 text-xs font-semibold">Para subir:</p>
                  <ul className="mt-1 space-y-1">
                    {sugestoes.map((s) => <LinhaSaude key={s.id} s={s} aoIrAtivo={aoIrAtivo} />)}
                  </ul>
                </>
              ) : <p className="mt-3 text-xs text-muted-foreground">Tudo em dia. Nada a sugerir.</p>}
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              {aLer ? "A ler a saúde do edifício…" : "A saúde aparece quando o edifício tem equipamentos com rotinas."}
            </p>
          )}
        </section>

        {/* o ambiente */}
        <section aria-label="Ambiente" className="border border-border p-3">
          <p className={cn(rotulo, "text-[11px]")}>Ambiente</p>
          {ambiente.salas ? (
            <>
              <div className="mt-2 flex items-center gap-3">
                <span className="text-2xl font-semibold tabular-nums">{ambiente.pontos}<span className="text-sm font-normal text-muted-foreground">/100</span></span>
                <Coracoes n={ambiente.estrelas} className="text-lg" />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{ambiente.salas} {ambiente.salas === 1 ? "sala" : "salas"} no edifício. Aqui, as do piso {nomePiso}:</p>
              <ul className="mt-1 space-y-1">
                {salas.slice(0, 4).map(({ id, nome, a }) => {
                  // a equipa vê o que mais falta; o cliente (que não mexe nas salas) vê primeiro o equipamento que pode pedir
                  const f = papel === "equipa" ? a.faltas[0] ?? null
                    : a.faltas.find((x) => x.forma && acaoEquipamento) ?? a.faltas.find((x) => x.funcao) ?? null;
                  return (
                    <li key={id}>
                      <button
                        type="button" onClick={() => aoIrSala(id, f)}
                        className={cn("flex min-h-11 w-full items-center gap-2 border border-border bg-background px-2 text-left text-xs hover:border-foreground", foco)}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{nome || "Sala"}</span>
                          <span className="block truncate text-muted-foreground">{f ? `${f.texto} (+${f.pontos})` : "Perfeita"}</span>
                        </span>
                        {f?.forma && acaoEquipamento ? <span className="shrink-0 border border-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary">{acaoEquipamento}</span> : null}
                        <Coracoes n={a.estrelas} className="text-[11px]" />
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!salas.length ? <p className="mt-1 text-xs text-muted-foreground">Este piso ainda não tem salas.</p> : null}
            </>
          ) : <p className="mt-2 text-sm text-muted-foreground">O ambiente aparece quando houver salas.</p>}
        </section>
      </div>
    </div>
  );
}

function LinhaSaude({ s, aoIrAtivo }: { s: Sugestao; aoIrAtivo?: (ativoId: string) => void }) {
  const tocavel = !!(s.ativoId && aoIrAtivo);
  const corpo = (
    <>
      <span className="min-w-0 flex-1 text-left">{s.texto}</span>
      {s.pontos > 0 ? <span className="shrink-0 font-semibold tabular-nums text-amber-600">+{s.pontos}</span> : null}
      {tocavel ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
    </>
  );
  return (
    <li>
      {tocavel ? (
        <button type="button" onClick={() => aoIrAtivo!(s.ativoId!)} className={cn("flex min-h-11 w-full items-center gap-2 border border-border bg-background px-2 py-1 text-xs hover:border-foreground", foco)} aria-label={`${s.texto.replace(/\.\s*$/, "")}. Ver no 3D.`}>
          {corpo}
        </button>
      ) : <div className="flex min-h-11 w-full items-center gap-2 border border-border px-2 py-1 text-xs">{corpo}</div>}
    </li>
  );
}
