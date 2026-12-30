// A proposta como um documento: a capa, cada serviço com as suas linhas e rotinas, o valor, os textos que a equipa juntou e as condições, pela ordem
// em que a BMG Services as pôs. É a mesma folha que o cliente vê e que a equipa edita no orçamento (`orcamento/PassoDocumento`).
import type { ReactNode } from "react";
import { CalendarDays, FileText, Repeat, Sparkles } from "lucide-react";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { ASPETO_SERVICO, CARTAO, TOM } from "../pecas";
import { CartaoServico } from "./DetalheServico";
import { textoRotina } from "./orcamento/contas";
import { metros } from "./regrasLevantamento";
import { cadaQuanto, comIva, dinheiro, eUnica, type BlocoDocumento, type DocumentoProposta as Documento, type ItemProposta, type LinhaProposta, type Periodicidade } from "./regrasPercurso";

const NOME_SERVICO = new Map(SERVICOS.map((s) => [s.id, s.nome]));
/** As propostas de antes do documento: os serviços, o valor e as condições. */
// eslint-disable-next-line react-refresh/only-export-components
export function blocosDoDocumento(d: Documento | null | undefined, linhas: readonly LinhaProposta[]): BlocoDocumento[] {
  const servicos = linhas.map((l, i): BlocoDocumento => ({ id: `s${i}`, tipo: "servico", servico: l.servico }));
  if (!d?.blocos?.length) return [...servicos, { id: "valor", tipo: "valor" }, { id: "cond", tipo: "condicoes" }];
  const tem = (t: BlocoDocumento["tipo"]) => d.blocos.some((b) => b.tipo === t);
  // o que o cliente tem de ver para decidir aparece sempre, mesmo que o documento venha incompleto
  return [...d.blocos, ...servicos.filter((s) => s.tipo === "servico" && !d.blocos.some((b) => b.tipo === "servico" && b.servico === s.servico)), ...(tem("valor") ? [] : [{ id: "valor", tipo: "valor" as const }]), ...(tem("condicoes") ? [] : [{ id: "cond", tipo: "condicoes" as const }])];
}
// eslint-disable-next-line react-refresh/only-export-components
export const mesesPorExtenso = (n: number) => (n === 1 ? "1 mês" : n % 12 === 0 ? (n === 12 ? "1 ano" : `${n / 12} anos`) : `${n} meses`);

/** A capa: para quem é, o que é e de quando. */
export function Capa({ semente, cima, titulo, baixo, children }: { semente: string; cima: ReactNode; titulo: ReactNode; baixo: ReactNode; children?: ReactNode }) {
  return (
    <header className="relative overflow-hidden rounded-[1.75rem] bg-primary px-5 py-6 text-primary-foreground sm:px-8 sm:py-8">
      <span aria-hidden="true" className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/10" /><span aria-hidden="true" className="absolute -bottom-24 right-24 h-48 w-48 rounded-full bg-white/10" />
      <div className="relative flex items-end justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-bold opacity-90">{cima}</p>
          {titulo}
          <p className="text-sm font-semibold opacity-90">{baixo}</p>
        </div>
        <Predio semente={semente} humor="feliz" className="h-20 sm:h-28" />
      </div>
      {children}
    </header>
  );
}

export function CabecaServico({ servico, texto, valor, como = "div", cada = "por mês" }: { /** De quanto em quanto tempo; `null` num trabalho de uma só vez. */ cada?: string | null; servico: Servico; texto: ReactNode; valor: ReactNode; /** Dentro de um botão não cabem títulos nem blocos. */ como?: "div" | "span" }) {
  const { Icone, tom } = ASPETO_SERVICO[servico], Caixa = como, Titulo = como === "span" ? "span" : "h3", Valor = como === "span" ? "span" : "p";
  return (
    <Caixa className="flex items-center gap-3">
      <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-6 w-6" aria-hidden="true" /></span>
      <Caixa className="min-w-0 flex-1"><Titulo className="block text-xl font-bold leading-tight">{NOME_SERVICO.get(servico)}</Titulo>{texto}</Caixa>
      <Valor className="shrink-0 text-right text-lg font-bold tabular-nums">{valor}{cada ? <span className="block text-xs font-medium text-muted-foreground">{cada}</span> : null}</Valor>
    </Caixa>
  );
}

const quanto = (s: Servico, i: ItemProposta) => (i.m2 ? metros(i.m2) : i.qtd > 1 ? `${i.qtd} ${s === "concierge" ? "pessoas" : "unidades"}` : "");
/** Uma linha de um serviço, em leitura. */
export function LinhaDoDocumento({ servico, i, comum }: { servico: Servico; i: ItemProposta; /** A rotina já dita em cima, igual em todas. */ comum?: string }) {
  const rotina = textoRotina(i, servico === "concierge"), q = quanto(servico, i);
  return (
    <div className="flex items-start gap-3 px-1 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="break-words text-[15px] font-bold leading-snug">{i.nome}{q ? <span className="font-medium text-muted-foreground"> · {q}</span> : null}</p>
        {i.detalhe ? <p className="break-words text-sm text-muted-foreground">{i.detalhe}</p> : null}
        {rotina && rotina !== comum ? <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Repeat className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{rotina}</p> : null}
      </div>
      {i.valor != null ? <p className="shrink-0 text-[15px] font-semibold tabular-nums">{i.valor > 0 ? dinheiro(i.valor) : "Incluído"}</p> : null}
    </div>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function rotinaDeTodas(servico: Servico, itens: readonly ItemProposta[]): string | undefined {
  const l = itens.map((i) => textoRotina(i, servico === "concierge"));
  return l.length > 1 && l[0] && l.every((x) => x === l[0]) ? l[0] : undefined;
}

export function BlocoServico({ l, dentro, unica }: { l: LinhaProposta; unica?: boolean; /** Já está dentro de um cartão. */ dentro?: boolean }) {
  const itens = l.itens ?? [], comum = rotinaDeTodas(l.servico, itens);
  return (
    <section aria-label={NOME_SERVICO.get(l.servico)} className={cn("space-y-2 p-4", dentro ? "rounded-3xl bg-[hsl(var(--cartao-dentro))] sm:p-5" : cn(CARTAO, "sm:p-6"))}>
      <CabecaServico cada={unica ? null : undefined} servico={l.servico} valor={dinheiro(Number(l.valor))} texto={l.descricao ? <p className="break-words text-sm text-muted-foreground">{l.descricao}</p> : null} />
      {comum && !(l.descricao ?? "").includes(comum) ? <p className={cn("inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-bold", TOM[ASPETO_SERVICO[l.servico].tom])}><Repeat className="h-4 w-4" aria-hidden="true" />{comum}</p> : null}
      {itens.length > 8 ? (
        <details className="group">
          <summary className="bms-mola flex min-h-11 cursor-pointer list-none items-center justify-between rounded-full bg-[hsl(var(--botao-suave))] px-4 text-sm font-bold [&::-webkit-details-marker]:hidden">{itens.length} linhas<span className="text-primary group-open:hidden">Ver todas</span><span className="hidden text-primary group-open:inline">Fechar</span></summary>
          <ul className="divide-y divide-border/60 pt-1">{itens.map((i, k) => <li key={k}><LinhaDoDocumento servico={l.servico} i={i} comum={comum} /></li>)}</ul>
        </details>
      ) : itens.length ? <ul className="divide-y divide-border/60">{itens.map((i, k) => <li key={k}><LinhaDoDocumento servico={l.servico} i={i} comum={comum} /></li>)}</ul> : null}
    </section>
  );
}

export function BlocoTexto({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <section className={cn(CARTAO, "space-y-1.5 p-4 sm:p-6")}>
      {titulo ? <h3 className="flex items-center gap-2 break-words text-lg font-bold"><Sparkles className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />{titulo}</h3> : null}
      {texto ? <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">{texto}</p> : null}
    </section>
  );
}

export interface ValorDaProposta { valor_mes: number; meses: number; iva_taxa: number; periodicidade: Periodicidade; data_inicio: string; duracao_meses: number; validade: string; /** O último dia de um trabalho de uma só vez. */ data_fim?: string | null }
export function BlocoValor({ v }: { v: ValorDaProposta }) {
  const periodo = v.valor_mes * v.meses, uma = eUnica(v.periodicidade), dias = uma && v.data_fim && v.data_fim !== v.data_inicio;
  const factos: [string, string][] = [...(uma ? dias ? [["De", dataPorExtenso(v.data_inicio)], ["Até", dataPorExtenso(v.data_fim!)]] as [string, string][] : [["Dia do trabalho", dataPorExtenso(v.data_inicio)]] as [string, string][] : [["Começa a", dataPorExtenso(v.data_inicio)], ["Duração", mesesPorExtenso(v.duracao_meses)]] as [string, string][]), ["Responder até", dataPorExtenso(v.validade)]];
  return (
    <section aria-label="O valor" className="space-y-4 rounded-[1.75rem] bg-secondary p-5 text-secondary-foreground sm:p-6">
      <div>
        <p className="text-sm font-semibold">Paga {cadaQuanto(v.periodicidade)}</p>
        <p className="text-4xl font-bold tabular-nums sm:text-5xl">{dinheiro(comIva(periodo, v.iva_taxa))}</p>
        <p className="mt-0.5 text-sm">{v.iva_taxa > 0 ? `${dinheiro(periodo)} mais IVA a ${v.iva_taxa}%` : "Sem IVA"}{v.meses > 1 ? `, ${dinheiro(v.valor_mes)} por mês` : ""}</p>
      </div>
      <dl className="flex flex-wrap gap-2">
        {factos.map(([r, t]) => (
          <div key={r} className="flex min-w-0 flex-1 basis-36 items-center gap-2 rounded-2xl bg-card px-3.5 py-2.5 text-card-foreground"><CalendarDays className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><div className="min-w-0"><dt className="text-xs text-muted-foreground">{r}</dt><dd className="break-words text-sm font-bold">{t}</dd></div></div>
        ))}
      </dl>
    </section>
  );
}

export function BlocoCondicoes({ texto, aberto = false }: { texto: string; aberto?: boolean }) {
  return (
    <details open={aberto} className={cn(CARTAO, "group")}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-[1.75rem] px-4 text-[15px] font-bold sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2"><FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Condições</span>
        <span className="text-sm font-semibold text-primary group-open:hidden">Ler</span><span className="hidden text-sm font-semibold text-primary group-open:inline">Fechar</span>
      </summary>
      <p className="whitespace-pre-line break-words px-4 pb-5 text-[15px] leading-relaxed sm:px-6">{texto}</p>
    </details>
  );
}

/** O documento inteiro, em leitura. */
export function DocumentoProposta({ semente, empresa, cliente, edificio, titulo, enviada, linhas, documento, valor, condicoes, referencia }: { /** «BMG 2027/001» */ referencia?: string | null;
  semente: string; empresa: string; cliente: string; edificio: string | null; titulo: string; enviada: string; linhas: readonly LinhaProposta[]; documento: Documento | null | undefined; valor: ValorDaProposta; condicoes: string;
}) {
  return (
    <article aria-label="A proposta" className="space-y-3">
      <Capa semente={semente} cima={<>{empresa} para {cliente}</>} titulo={<h2 className="break-words text-2xl font-bold leading-tight sm:text-3xl">{titulo}</h2>} baixo={<>{edificio && edificio !== titulo ? `${edificio}, ` : ""}{dataPorExtenso(enviada)}{referencia ? `, ref. ${referencia}` : ""}</>} />
      {blocosDoDocumento(documento, linhas).map((b) => {
        switch (b.tipo) {
          case "servico": { const l = linhas.find((x) => x.servico === b.servico); return l ? l.itens?.length && !eUnica(valor.periodicidade) ? <CartaoServico key={b.id} l={l} /> : <BlocoServico key={b.id} l={l} unica={eUnica(valor.periodicidade)} /> : null; }
          case "texto": return b.titulo || b.texto ? <BlocoTexto key={b.id} titulo={b.titulo} texto={b.texto} /> : null;
          case "valor": return <BlocoValor key={b.id} v={valor} />;
          case "condicoes": return <BlocoCondicoes key={b.id} texto={condicoes} />;
        }
      })}
    </article>
  );
}
