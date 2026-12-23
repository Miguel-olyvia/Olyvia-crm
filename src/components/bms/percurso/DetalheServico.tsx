// Tocar num serviço da proposta abre tudo o que ele inclui: os números, os dias e cada área, equipamento ou posto.
import { useState } from "react";
import { ChevronDown, ChevronRight, Repeat } from "lucide-react";
import { DIAS_SEMANA } from "@/lib/bms/tiposOperacao";
import { SERVICOS } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { ASPETO_SERVICO, CARTAO, TOM } from "../pecas";
import { CabecaServico, LinhaDoDocumento } from "./DocumentoProposta";
import { detalheDoServico } from "./regrasDetalhe";
import { dinheiro, type LinhaProposta } from "./regrasPercurso";

const MUITAS = 12;

export function CartaoServico({ l }: { l: LinhaProposta }) {
  const [aberto, setAberto] = useState(false), nome = SERVICOS.find((s) => s.id === l.servico)!.nome;
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setAberto(true)} className={cn(CARTAO, "bms-levanta block w-full space-y-3 p-5 text-left sm:p-6")}>
        <CabecaServico como="span" servico={l.servico} valor={dinheiro(Number(l.valor))} texto={l.descricao ? <span className="block break-words text-sm text-muted-foreground">{l.descricao}</span> : null} />
        <span className="flex min-h-6 items-center gap-1 text-sm font-bold text-primary sm:pl-[3.75rem]">Ver tudo o que inclui<ChevronRight className="h-4 w-4" aria-hidden="true" /></span>
      </button>
      {aberto ? <JanelaDetalhe l={l} nome={nome} fechar={() => setAberto(false)} /> : null}
    </>
  );
}

function JanelaDetalhe({ l, nome, fechar }: { l: LinhaProposta; nome: string; fechar: () => void }) {
  const d = detalheDoServico(l), { Icone, tom } = ASPETO_SERVICO[l.servico], total = l.itens?.length ?? 0;
  return (
    <JanelaForm
      semGravar larga titulo={nome} descricao={l.descricao || undefined} erro={null} aGravar={false} aoSubmeter={() => undefined} fechar={fechar} voltar={fechar}
      figura={<span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-7 w-7" aria-hidden="true" /></span>}
    >
      <dl className="flex flex-wrap gap-3">
        {[...d.factos, { rotulo: "por mês, sem IVA", valor: dinheiro(Number(l.valor)) }].map((f) => (
          <div key={f.rotulo} className="flex min-w-0 flex-1 basis-28 flex-col-reverse rounded-3xl bg-card px-4 py-3.5 shadow-cartao"><dt className="text-sm text-muted-foreground">{f.rotulo}</dt><dd className="break-words text-2xl font-bold leading-tight tabular-nums">{f.valor}</dd></div>
        ))}
      </dl>
      {d.dias || d.comum ? (
        <section aria-label="Quando" className={cn(CARTAO, "space-y-3 p-5")}>
          {d.comum ? <p className="flex items-center gap-2 font-bold"><Repeat className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />{d.comum}</p> : <p className="font-bold">Os dias de serviço</p>}
          {d.dias ? <ul aria-label="Dias da semana" className="grid max-w-sm grid-cols-7 gap-1.5">{DIAS_SEMANA.map((x) => { const sim = d.dias!.includes(x.id); return <li key={x.id} className={cn("grid h-10 place-items-center rounded-full text-sm font-bold", sim ? TOM[tom] : "bg-muted text-muted-foreground")}><span aria-hidden="true">{x.nome.charAt(0)}</span><span className="sr-only">{x.nome}: {sim ? "sim" : "não"}</span></li>; })}</ul> : null}
        </section>
      ) : null}
      {d.grupos.map((g, k) => {
        const lista = <ul className="divide-y divide-border/60">{g.itens.map((i, n) => <li key={n}><LinhaDoDocumento servico={l.servico} i={g.nome && i.detalhe === g.nome ? { ...i, detalhe: "" } : i} comum={d.comum ?? (g.nome || undefined)} /></li>)}</ul>;
        const titulo = <span className="min-w-0 break-words text-base font-bold">{g.nome}{g.medida ? <span className="font-medium text-muted-foreground"> · {g.medida}</span> : null}</span>;
        return total > MUITAS && g.nome ? (
          <details key={g.nome} open={k === 0} className={cn(CARTAO, "group")}>
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-[1.75rem] px-5 [&::-webkit-details-marker]:hidden">{titulo}<span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">{g.itens.length}<ChevronDown className="h-5 w-5 transition-transform group-open:rotate-180" aria-hidden="true" /></span></summary>
            <div className="px-4 pb-4">{lista}</div>
          </details>
        ) : <section key={g.nome || "tudo"} aria-label={g.nome || `Tudo em ${nome}`} className={cn(CARTAO, "p-4 sm:p-5")}>{g.nome ? <h3 className="px-1 pb-1">{titulo}</h3> : null}{lista}</section>;
      })}
    </JanelaForm>
  );
}
