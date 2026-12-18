// BMG-Services (18/12): o último registo feito de um equipamento (revisão), inspeção ou tarefa de limpeza, na ficha do edifício:
//  - a linha «✓ Feita 18/12 por Ana · Por validar» (UltimoRegistoBotao) que abre o painel;
//  - o painel lateral (PainelRegisto): o registo mais recente (fotografias, nota, resultado, estado da validação) e o histórico
//    (bmg_ler_historico_registos), com Validar / Pedir correção para quem tem bmg.tarefas.validar.
// O painel só lê quando abre (o separador não paga o histórico de cada linha).
import { useState } from "react";
import { Check, CheckCheck, History, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useHistoricoRegistos, useValidarTarefa } from "@/hooks/bmg/useValidacao";
import {
  normalizarValidacao, type EstadoValidacao, type RegistoHistorico, type TipoHistorico, type TipoValidavel, type UltimoRegisto,
} from "@/hooks/bmg/tiposValidacao";
import { Avatar, Carregando, EmPreparacao, ErroLeitura, PERM_BMG, fData, fDataHora, useTemBmg } from "../pecas";
import { DialogoCorrecao, type AlvoCorrecao } from "./DialogoCorrecao";
import { SeloValidacao } from "./SeloValidacao";
import { VisualizadorFotos } from "./VisualizadorFotos";

/** O tipo da validação de cada tipo do histórico. */
export const TIPO_VALIDAR_DE: Record<TipoHistorico, TipoValidavel> = { equipamento: "revisao", inspecao: "inspecao", limpeza: "limpeza" };

/** «Feita 18/12 por Ana Sá». */
export function textoUltimoRegisto(u: Pick<UltimoRegisto, "feita_em" | "pessoa_nome">): string {
  const d = u.feita_em ? new Date(u.feita_em) : null;
  const quando = d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" }) : null;
  return ["Feita", quando, u.pessoa_nome ? `por ${u.pessoa_nome}` : null].filter(Boolean).join(" ");
}

/** A linha do último registo (botão que abre o painel). Sem registo, nada. */
export function UltimoRegistoBotao({ u, aoAbrir, className }: { u: UltimoRegisto | null | undefined; aoAbrir: () => void; className?: string }) {
  if (!u) return null;
  const v = normalizarValidacao(u.validacao);
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); aoAbrir(); }} data-testid="bmg-ultimo-registo"
      className={cn("group mt-1 inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg px-1 py-0.5 text-left text-xs",
        "text-muted-foreground transition-colors hover:bg-[color:var(--bmg-linha-hover)] hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4462ff]", className)}
      aria-label={`${textoUltimoRegisto(u)}${v ? ` · ${v === "por_validar" ? "por validar" : v === "validada" ? "validada" : "a corrigir"}` : ""}. Ver o registo e o histórico`}>
      <Check className="h-3.5 w-3.5 text-[hsl(152_60%_36%)]" aria-hidden="true" />
      <span className="underline-offset-2 group-hover:underline">{textoUltimoRegisto(u)}</span>
      {u.fotos_n ? <span className="tabular-nums">· {u.fotos_n} {u.fotos_n === 1 ? "foto" : "fotos"}</span> : null}
      {v ? <SeloValidacao v={v} className="px-2 py-0 text-[11px]" /> : null}
    </button>
  );
}

export interface AlvoPainelRegisto {
  tipo: TipoHistorico;
  ref: string;
  titulo: string;
  /** Edifício / espaço. */
  subtitulo?: string | null;
  ultimo?: UltimoRegisto | null;
}

export function PainelRegisto({ alvo, aoFechar }: { alvo: AlvoPainelRegisto; aoFechar: () => void }) {
  return (
    <Sheet open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <ConteudoPainel alvo={alvo} />
      </SheetContent>
    </Sheet>
  );
}

function ConteudoPainel({ alvo }: { alvo: AlvoPainelRegisto }) {
  const tem = useTemBmg();
  const podeValidar = tem(PERM_BMG.tarefasValidar);
  const { registos, carregando, emPreparacao, erro, recarregar } = useHistoricoRegistos(alvo.tipo, alvo.ref);
  const validar = useValidarTarefa();
  const [local, setLocal] = useState<Record<string, EstadoValidacao>>({});
  const [correcao, setCorrecao] = useState<AlvoCorrecao | null>(null);
  const tipoV = TIPO_VALIDAR_DE[alvo.tipo];
  const estadoDe = (r: RegistoHistorico): EstadoValidacao | null => local[r.registo_id] ?? normalizarValidacao(r.validacao);
  const [ultimo, ...anteriores] = registos;

  const validarReg = (r: RegistoHistorico) => {
    setLocal((m) => ({ ...m, [r.registo_id]: "validada" }));
    validar.mutate({ tipo: tipoV, id: r.registo_id, chaves: [`${tipoV}:${r.registo_id}`], titulo: alvo.titulo }, {
      onError: () => setLocal((m) => { const n = { ...m }; delete n[r.registo_id]; return n; }),
    });
  };

  return (
    <div className="space-y-6">
      <SheetHeader className="space-y-1.5 text-left">
        <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <History className="h-4 w-4" aria-hidden="true" />{alvo.tipo === "equipamento" ? "Revisões" : alvo.tipo === "inspecao" ? "Inspeções" : "Limpezas"} feitas
        </span>
        <SheetTitle className="text-xl leading-snug">{alvo.titulo}</SheetTitle>
        <SheetDescription>{alvo.subtitulo || "O último registo e o histórico, com as fotografias e as notas de quem fez."}</SheetDescription>
      </SheetHeader>

      {emPreparacao ? <EmPreparacao texto="O histórico dos registos ainda não está ligado à base de dados desta empresa." />
        : erro ? <ErroLeitura erro={erro} aoTentar={() => void recarregar()} />
        : carregando ? <Carregando texto="A carregar o histórico…" />
        : !ultimo ? <p className="rounded-xl border border-dashed px-3.5 py-3 text-sm text-muted-foreground">Ainda não há registos feitos.</p> : (
          <>
            <section aria-label="Último registo" className="space-y-3 rounded-[var(--bmg-r-card,18px)] border bg-card p-4 shadow-sm" style={{ borderColor: "var(--bmg-line2, hsl(var(--border)))" }}>
              <div className="flex items-center gap-3">
                <Avatar nome={ultimo.pessoa_nome} tamanho={40} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{ultimo.pessoa_nome ?? "—"}</p>
                  <p className="text-sm text-muted-foreground">Feita {fDataHora(ultimo.feita_em ?? ultimo.dia)}</p>
                </div>
                <SeloValidacao v={estadoDe(ultimo)} />
              </div>
              {ultimo.resultado === "anomalia" ? (
                <p className="flex items-center gap-2 rounded-xl border border-[#c4224a]/30 bg-[#c4224a]/[0.07] px-3 py-2 text-sm font-semibold text-[#a51c3e] dark:text-[hsl(346_78%_72%)]">
                  <TriangleAlert className="h-4 w-4" aria-hidden="true" />Anomalia registada
                </p>
              ) : ultimo.resultado === "ok" ? <p className="text-sm text-[hsl(152_60%_30%)] dark:text-[hsl(150_55%_62%)]">Sem anomalias.</p> : null}
              {ultimo.nota ? <blockquote className="whitespace-pre-line rounded-xl bg-muted/50 px-3 py-2 text-sm">{ultimo.nota}</blockquote> : null}
              {ultimo.fotos?.length ? <VisualizadorFotos caminhos={ultimo.fotos} titulo={alvo.titulo} descricao={ultimo.pessoa_nome ?? undefined} maximo={6} tamanho={76} />
                : <p className="text-xs text-muted-foreground">Sem fotografias.</p>}
              <Estado r={ultimo} e={estadoDe(ultimo)} />
              {podeValidar && (estadoDe(ultimo) === "por_validar" || estadoDe(ultimo) === "correcao") ? (
                <div className="flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: "var(--bmg-line)" }}>
                  <Button type="button" size="sm" className="gap-1.5 rounded-xl" onClick={() => validarReg(ultimo)}>
                    <Check className="h-4 w-4" aria-hidden="true" />{estadoDe(ultimo) === "correcao" ? "Validar assim mesmo" : "Validar"}
                  </Button>
                  {estadoDe(ultimo) === "por_validar" ? (
                    <Button type="button" size="sm" variant="outline" className="gap-1.5 rounded-xl"
                      onClick={() => setCorrecao({ tipo: tipoV, id: ultimo.registo_id, chaves: [`${tipoV}:${ultimo.registo_id}`], titulo: alvo.titulo, pessoa: ultimo.pessoa_nome, edificio: alvo.subtitulo })}>
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />Pedir correção
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </section>

            {anteriores.length ? (
              <section aria-labelledby="pr-hist" className="space-y-2">
                <h3 id="pr-hist" className="text-sm font-semibold">Histórico</h3>
                <ol className="relative space-y-2.5 pl-5 before:absolute before:bottom-2 before:left-[6px] before:top-2 before:w-0.5 before:rounded before:bg-border">
                  {anteriores.map((r) => (
                    <li key={r.registo_id} className="relative text-sm">
                      <span aria-hidden="true" className="absolute -left-5 top-3 h-3 w-3 rounded-full border-2 border-card bg-[hsl(152_60%_36%)] ring-2 ring-border" />
                      <div className="space-y-1.5 rounded-xl border bg-card px-3 py-2" style={{ borderColor: "var(--bmg-line)" }}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{fData(r.feita_em ?? r.dia)}</span>
                          <span className="text-muted-foreground">{r.pessoa_nome ?? "—"}</span>
                          {r.resultado === "anomalia" ? <span className="bmg-chip sla-mau">Anomalia</span> : null}
                          <SeloValidacao v={estadoDe(r)} className="ml-auto" />
                        </div>
                        {r.nota ? <p className="whitespace-pre-line text-muted-foreground">{r.nota}</p> : null}
                        {r.fotos?.length ? <VisualizadorFotos caminhos={r.fotos} titulo={`${alvo.titulo} · ${fData(r.feita_em ?? r.dia)}`} maximo={4} tamanho={48} /> : null}
                        {estadoDe(r) === "correcao" && r.motivo_correcao ? <p className="text-xs text-amber-800 dark:text-amber-300">A corrigir: {r.motivo_correcao}</p> : null}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}
          </>
        )}
      {correcao ? <DialogoCorrecao alvo={correcao} aoFechar={() => setCorrecao(null)}
        aoFeito={() => setLocal((m) => ({ ...m, [correcao.id]: "correcao" }))} /> : null}
    </div>
  );
}

function Estado({ r, e }: { r: RegistoHistorico; e: EstadoValidacao | null }) {
  if (e === "validada") {
    return (
      <p className="flex items-center gap-2 text-sm text-[hsl(152_60%_30%)] dark:text-[hsl(150_55%_62%)]">
        <CheckCheck className="h-4 w-4" aria-hidden="true" />Validada{r.validado_por_nome ? ` por ${r.validado_por_nome}` : ""}{r.validado_em ? ` · ${fDataHora(r.validado_em)}` : ""}
      </p>
    );
  }
  if (e === "correcao") {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/70 px-3 py-2 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
        <RotateCcw className="mt-0.5 h-4 w-4 flex-none text-amber-700 dark:text-amber-300" aria-hidden="true" />
        <span><b className="font-semibold">Devolvida para correção</b>{r.motivo_correcao ? `: ${r.motivo_correcao}` : ""}{r.validado_por_nome ? <span className="block text-xs text-muted-foreground">Pedido por {r.validado_por_nome}{r.validado_em ? ` · ${fDataHora(r.validado_em)}` : ""}</span> : null}</span>
      </p>
    );
  }
  return null;
}
