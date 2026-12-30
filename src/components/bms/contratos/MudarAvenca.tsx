// A avença de um contrato a decorrer sobe (ou desce) a partir de um dia, sem contrato novo. Se subiu, pode dizer-se quem conseguiu.
import { useState } from "react";
import { ArrowRight, ListChecks, TrendingUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRenovarContrato } from "@/hooks/bms/useHistoricoBms";
import { useDesmarcarAvenca, useMudarAvenca, useTrouxe } from "@/hooks/bms/useTrouxeBms";
import { euros } from "@/lib/bms/tipos";
import type { Contrato } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, BotaoSecundario, Campo, TOM } from "../pecas";
import { eUnica } from "../percurso/regrasPercurso";
import { EscolherQuem } from "../premios/EscolherQuem";
import { comPercentagem, contaDaAvenca, faltaNaAvenca, proximoMes, type FormAvenca } from "../premios/regrasTrouxe";
import { diaPorExtenso } from "../tarefas/regrasTarefas";
import { JanelaForm } from "./JanelaForm";
import { hoje } from "./regrasContratos";

const dia = (d: string) => `${diaPorExtenso(d)} de ${d.slice(0, 4)}`;

/** No cartão do contrato: a mudança que está marcada, ou o botão para marcar uma. */
export function AvencaDoContrato({ contrato: c, varios, abrir }: { contrato: Contrato; /** O contrato serve vários edifícios: o orçamento é de um só, por isso aqui muda-se só o valor. */ varios?: boolean; /** Abre o orçamento, aqui mesmo. */ abrir?: (negocioId: string) => void }) {
  const trouxe = useTrouxe(), tirar = useDesmarcarAvenca(), [aberta, setAberta] = useState(false), valor = Number(c.valor_avenca);
  if (!trouxe.data || !c.tem_avenca || !(valor > 0) || eUnica(c.periodicidade_pagamento) || (c.estado !== "ativo" && c.estado !== "suspenso")) return null;
  const minhas = trouxe.data.aumentos.filter((a) => a.contrato_id === c.id), marcada = minhas.find((a) => !a.aplicado), ultima = minhas.find((a) => a.aplicado);
  const quem = (id: string) => trouxe.data!.escritas.find((e) => e.aumento_id === id)?.quem;
  return (
    <>
      {marcada ? (
        <div className={cn("bms-entra flex flex-wrap items-center gap-x-3 rounded-3xl py-2 pl-4 pr-2 text-sm", TOM.menta)}>
          <p className="min-w-0 flex-1 basis-52 py-1"><b>Passa a {euros(Number(marcada.depois))}</b> a {dia(marcada.desde)}{quem(marcada.id) ? `. Conseguiu: ${quem(marcada.id)}` : ""}</p>
          <BotaoLigeiro type="button" disabled={tirar.isPending} onClick={() => tirar.mutate(marcada)}>Tirar</BotaoLigeiro>
        </div>
      ) : (
        <>
          {ultima ? <p className="text-sm text-muted-foreground">Era {euros(Number(ultima.antes))} até {dia(ultima.desde)}{quem(ultima.id) ? `. Conseguiu: ${quem(ultima.id)}` : ""}</p> : null}
          <BotaoSecundario type="button" onClick={() => setAberta(true)}><TrendingUp className="h-4 w-4" aria-hidden="true" />Mudar a avença</BotaoSecundario>
        </>
      )}
      {aberta ? <JanelaAvenca contrato={c} fechar={() => setAberta(false)} varios={varios} abrir={abrir} /> : null}
    </>
  );
}

export function JanelaAvenca({ contrato: c, fechar, varios, abrir }: { contrato: Contrato; fechar: () => void; varios?: boolean; abrir?: (negocioId: string) => void }) {
  const rever = useRenovarContrato();
  const trouxe = useTrouxe(), mudar = useMudarAvenca(), antes = Number(c.valor_avenca), [tentou, setTentou] = useState(false);
  const [f, setF] = useState<FormAvenca>(() => ({ valor: "", desde: [proximoMes(hoje()), c.data_inicio].sort()[1]!, nota: "", quem: null })), conta = contaDaAvenca(antes, f.valor), falta = faltaNaAvenca(f, antes, c.data_inicio, c.data_fim);
  const muda = (x: Partial<FormAvenca>) => setF((a) => ({ ...a, ...x })), sobe = !conta || conta.diferenca > 0;
  return (
    <JanelaForm
      etiqueta={c.titulo} titulo="Mudar a avença" descricao={`Hoje são ${euros(antes)}${c.periodicidade_pagamento ? `, pagamento ${c.periodicidade_pagamento.toLowerCase()}` : ""}.`} fechar={fechar} aGravar={mudar.isPending} erro={tentou ? falta : null} gravarRotulo="Marcar"
      figura={<span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM.menta)}><TrendingUp className="h-7 w-7" aria-hidden="true" /></span>}
      aoSubmeter={() => { setTentou(true); if (!falta && conta) return mudar.mutateAsync({ contrato: c.id, valor: conta.valor, desde: f.desde, nota: f.nota, quem: sobe ? f.quem : null }).then(fechar, () => undefined); }}
    >
      {abrir ? varios ? <p className="rounded-3xl bg-[hsl(var(--cartao-dentro))] px-5 py-4 text-sm">Este contrato serve vários edifícios: aqui muda-se só o valor. Para um serviço a mais, usa «Juntar serviço».</p> : (
        <button type="button" disabled={rever.isPending} onClick={() => void rever.mutateAsync(c.id).then((id) => { fechar(); abrir(id); }, () => undefined)} className={cn("bms-mola flex w-full items-center gap-4 rounded-3xl px-5 py-4 text-left", TOM.azul)}>
          <ListChecks className="h-6 w-6 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1"><span className="block font-bold">{rever.isPending ? "A preparar…" : "Mudar também os serviços"}</span><span className="block text-sm">Abre o orçamento com o que o cliente já tem.</span></span><ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
        </button>
      ) : null}
      <div className="space-y-2">
        <Campo id="av-valor" rotulo="Valor novo, sem IVA (€)"><Input id="av-valor" inputMode="decimal" autoComplete="off" value={f.valor} onChange={(e) => muda({ valor: e.target.value })} className="h-12 text-lg font-bold" /></Campo>
        <div role="group" aria-label="Aumentos habituais" className="flex flex-wrap gap-2">{[2, 3, 5, 10].map((p) => { const v = comPercentagem(antes, p); return <button key={p} type="button" aria-pressed={f.valor === v} onClick={() => muda({ valor: v })} className={cn("bms-mola min-h-11 rounded-full px-5 text-sm font-bold", f.valor === v ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] hover:bg-muted")}>+{p} %</button>; })}</div>
      </div>
      {conta && conta.diferenca !== 0 ? <p role="status" className={cn("bms-entra flex flex-wrap items-center gap-x-3 gap-y-1 rounded-3xl px-5 py-4 text-lg font-bold tabular-nums", sobe ? TOM.menta : TOM.aviso)}>{euros(antes)}<ArrowRight className="h-5 w-5" aria-hidden="true" /><span className="sr-only">passa a</span>{euros(conta.valor)}<span className="text-sm font-semibold">{sobe ? "Mais" : "Menos"} {euros(Math.abs(conta.diferenca))} ({String(Math.abs(conta.pct)).replace(".", ",")} %)</span></p> : null}
      <Campo id="av-desde" rotulo="A partir de" ajuda="O valor novo entra na primeira cobrança que começar nesse dia ou depois."><Input id="av-desde" type="date" value={f.desde} min={c.data_inicio} max={c.data_fim ?? undefined} onChange={(e) => muda({ desde: e.target.value })} className="h-12" /></Campo>
      {sobe && trouxe.data ? <EscolherQuem rotulo="Quem conseguiu o aumento" ajuda="Conta para os prémios, só pelo que se paga a mais." pessoas={trouxe.data.pessoas} valor={f.quem} aoMudar={(quem) => muda({ quem })} /> : null}
      <Campo id="av-nota" rotulo="Porquê (opcional)"><Textarea id="av-nota" rows={2} maxLength={1000} value={f.nota} onChange={(e) => muda({ nota: e.target.value })} /></Campo>
    </JanelaForm>
  );
}
