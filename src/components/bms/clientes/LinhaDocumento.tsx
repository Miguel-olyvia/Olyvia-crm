// Um documento do arquivo: o que é, de quando, quanto, e a ligação que o abre na Dropbox.
import { Link } from "react-router-dom";
import { ArrowUpRight, ClipboardList, FileCheck2, FileText, Image, type LucideIcon } from "lucide-react";
import { NOME_SERVICO_DOCUMENTO, NOME_TIPO_DOCUMENTO, doGrupo, enderecoDropbox, type Documento } from "@/lib/bms/arquivo";
import { cn } from "@/lib/utils";
import { diaMes } from "../cobrancas/regrasCobrancas";
import { Chip, TOM, type Tom } from "../pecas";

const euros = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const POR = { mes: "por mês", ano: "por ano", vez: "" } as const;
const dia = (d: string) => `${diaMes(d)} ${d.slice(0, 4)}`;
const aspeto = (d: Documento): { Icone: LucideIcon; tom: Tom } => (doGrupo(d.tipo, "contratos") ? { Icone: FileCheck2, tom: "menta" } : doGrupo(d.tipo, "propostas") ? { Icone: FileText, tom: "azul" } : doGrupo(d.tipo, "imagens") ? { Icone: Image, tom: "lilas" } : { Icone: ClipboardList, tom: "pessego" });
const SITUACAO: Partial<Record<NonNullable<Documento["situacao"]>, { nome: string; tom: Tom }>> = { assinado: { nome: "Assinado", tom: "ok" }, adjudicada: { nome: "Adjudicada", tom: "ok" }, minuta: { nome: "Minuta", tom: "neutro" } };

export function LinhaDocumento({ d, cliente }: { d: Documento; /** No arquivo geral, de quem é. */ cliente?: { id: string; nome: string } }) {
  const { Icone, tom } = aspeto(d), endereco = enderecoDropbox(d), s = d.situacao ? SITUACAO[d.situacao] : undefined, fotos = doGrupo(d.tipo, "imagens");
  const detalhe = [d.data ? dia(d.data) : "Sem data", d.numero ? `n.º ${d.numero}` : null, d.servicos.map((x) => NOME_SERVICO_DOCUMENTO[x]).join(", ") || null, d.quantidade > 1 ? `${d.quantidade} ${fotos ? "imagens" : "versões"}` : null].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-2xl px-3 py-3 transition-colors hover:bg-muted/60 sm:flex-nowrap">
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-[18px] w-[18px]" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1 basis-[12rem]">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-semibold text-muted-foreground">{NOME_TIPO_DOCUMENTO[d.tipo]}</span>{s ? <Chip tom={s.tom}>{s.nome}</Chip> : null}</p>
        <p className="break-words font-bold leading-snug [overflow-wrap:anywhere]">{d.titulo}</p>
        {cliente ? <Link to={`/bmg/clientes/${cliente.id}?sep=historico`} className="-my-1.5 flex min-h-11 w-fit items-center break-words text-sm font-semibold text-primary hover:underline">{cliente.nome}</Link> : null}
        <p className="text-sm text-muted-foreground">{detalhe}</p>
        {d.inicio || d.fim ? <p className="text-sm text-muted-foreground">{[d.inicio ? `Começou a ${dia(d.inicio)}` : null, d.fim ? `até ${dia(d.fim)}` : null].filter(Boolean).join(", ")}</p> : null}
        {d.descricao ? <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground" title={d.descricao}>{d.descricao}</p> : null}
      </div>
      <div className="flex w-full items-center justify-between gap-3 pl-14 sm:w-auto sm:flex-col sm:items-end sm:pl-0">
        {d.valor != null ? <p className="font-bold tabular-nums">{euros.format(d.valor)}{d.valor_por && POR[d.valor_por] ? <span className="font-normal text-muted-foreground"> {POR[d.valor_por]}</span> : null}</p> : <span />}
        {endereco ? <a href={endereco} target="_blank" rel="noreferrer" aria-label={`Abrir ${d.titulo} na Dropbox`} className="bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full bg-muted px-4 text-sm font-bold text-primary hover:bg-secondary">Abrir<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></a> : null}
      </div>
    </li>
  );
}
