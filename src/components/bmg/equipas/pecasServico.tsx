// BMG-Services (18/12): as peças da distribuição de serviços (Equipas): ícone e cor por tipo, a mini-agenda da semana da pessoa,
// o cartão compacto de um serviço e a grelha de pré-visualização do assistente «Atribuir serviço».
import type { CSSProperties, ReactNode } from "react";
import { CalendarClock, ClipboardCheck, DoorOpen, FileText, Info, ListTodo, Siren, Sparkles, Wrench, type LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TipoBlocoAgenda } from "@/hooks/bmg/tiposF4";
import { ROTULO_TIPO_SERVICO, type ServicoEquipa, type TipoServico } from "@/hooks/bmg/tiposServicos";
import { cn } from "@/lib/utils";
import { cabecalhoDia } from "../agenda/regrasAgenda";
import { ROTULO_TIPO_BLOCO } from "./regrasEquipas";
import { prazoRelativo, separarEtiquetas, textoQuando, type BlocoPrevisao, type DiaMiniSemana, type ValidacoesPessoa } from "./regrasDistribuicao";
import { IconeValidacao } from "../validacao/SeloValidacao";

export const ICONE_TIPO: Record<TipoBlocoAgenda, LucideIcon> = {
  turno: DoorOpen, limpeza: Sparkles, revisao: Wrench, inspecao: ClipboardCheck, ocorrencia: Siren, backlog: ListTodo, prazo_fm: CalendarClock, contrato: FileText,
};

/** A cor de cada tipo (a mesma família dos chips das empresas que os fazem). */
export const COR_TIPO: Record<TipoBlocoAgenda, string> = {
  turno: "#5b6cf0", limpeza: "var(--bmg-ok)", revisao: "#4462ff", inspecao: "#2f4be0", backlog: "hsl(var(--muted-foreground))",
  ocorrencia: "var(--bmg-bad)", prazo_fm: "hsl(280 45% 52%)", contrato: "hsl(var(--foreground))",
};
export const COR_ATRASO = "hsl(38 95% 50%)";

const LETRAS = ["S", "T", "Q", "Q", "S", "S", "D"];

/** A mini-agenda da semana da pessoa: 7 colunas, um ponto por tipo de bloco e uma barra com o peso do dia. */
export function MiniSemana({ resumo, hoje, compacta = false, className }: { resumo: readonly DiaMiniSemana[]; hoje: string; compacta?: boolean; className?: string }) {
  const max = Math.max(1, ...resumo.map((d) => d.n));
  const total = resumo.reduce((a, d) => a + d.n, 0);
  return (
    <ol className={cn("grid grid-cols-7 gap-1", className)} aria-label={`Semana na agenda: ${total} ${total === 1 ? "bloco" : "blocos"}`} data-testid="bmg-mini-semana">
      {resumo.map((d, i) => {
        const eHoje = d.dia === hoje;
        return (
          <li key={d.dia} className={cn("flex flex-col items-center gap-1 rounded-lg px-0.5 py-1", eHoje && "bg-[color:var(--bmg-linha-hover)] ring-1 ring-[color:var(--bmg-a)]")}
            title={`${cabecalhoDia(d.dia)}: ${d.n} ${d.n === 1 ? "bloco" : "blocos"}${d.tipos.length ? ` (${d.tipos.map((t) => ROTULO_TIPO_BLOCO[t]).join(", ")})` : ""}${d.atraso ? " · em atraso" : ""}`}>
            <span className={cn("text-[10px] font-semibold leading-none", eHoje ? "text-[color:var(--bmg-a-t)]" : "text-muted-foreground")} aria-hidden="true">{LETRAS[i]}</span>
            <span className={cn("relative flex w-full items-end justify-center overflow-hidden rounded-md bg-muted/70", compacta ? "h-5" : "h-8")} aria-hidden="true">
              <span className="block w-full rounded-md transition-[height] duration-500"
                style={{ height: `${d.n ? Math.max(18, (d.n / max) * 100) : 0}%`, background: d.atraso ? COR_ATRASO : "color-mix(in srgb, var(--bmg-a) 55%, transparent)" }} />
            </span>
            <span className="flex h-1.5 items-center gap-[2px]" aria-hidden="true">
              {d.tipos.slice(0, 4).map((t) => <i key={t} className="block h-1.5 w-1.5 rounded-full" style={{ background: COR_TIPO[t] }} />)}
            </span>
            <span className="sr-only">{`${cabecalhoDia(d.dia)}: ${d.n} ${d.n === 1 ? "bloco" : "blocos"}${d.atraso ? ", em atraso" : ""}`}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** 18/12: os blocos feitos da semana por estado de validação (✓ validadas, ⏳ por validar, ↺ a corrigir). Sem nenhum, nada. */
export function ResumoValidacao({ v, className }: { v: ValidacoesPessoa; className?: string }) {
  const partes = ([["validada", v.validada], ["por_validar", v.por_validar], ["correcao", v.correcao]] as const).filter(([, n]) => n > 0);
  if (!partes.length) return null;
  const texto = partes.map(([e, n]) => `${n} ${e === "validada" ? (n === 1 ? "validada" : "validadas") : e === "por_validar" ? "por validar" : "a corrigir"}`).join(", ");
  return (
    <p className={cn("flex flex-wrap items-center gap-2 text-[11.5px] font-semibold tabular-nums", className)} aria-label={`Tarefas feitas esta semana: ${texto}`} data-testid="bmg-resumo-validacao">
      {partes.map(([e, n]) => (
        <span key={e} className="inline-flex items-center gap-1" aria-hidden="true"><IconeValidacao v={e} tamanho={14} />{n}</span>
      ))}
    </p>
  );
}

/** O ícone do tipo num quadrado de cor (decorativo). */
export function IconeTipo({ tipo, tamanho = 26, className }: { tipo: TipoServico | TipoBlocoAgenda; tamanho?: number; className?: string }) {
  const I = ICONE_TIPO[tipo];
  const cor = COR_TIPO[tipo];
  return (
    <span className={cn("grid flex-none place-items-center rounded-lg", className)} aria-hidden="true"
      style={{ width: tamanho, height: tamanho, color: cor, background: `color-mix(in srgb, ${cor} 13%, transparent)` }}>
      <I style={{ width: tamanho * 0.56, height: tamanho * 0.56 }} />
    </span>
  );
}

/** O texto completo de um serviço (leitores de ecrã e title). Com `hoje`, também o prazo relativo («em 3 dias», «há 2 dias»). */
export function descreverServico(s: ServicoEquipa, comEdificio = true, hoje?: string): string {
  const prazo = hoje ? prazoRelativo(s, hoje) : null;
  return [
    ROTULO_TIPO_SERVICO[s.tipo], s.titulo, s.detalhe, textoQuando(s) || null, prazo ? prazo.texto : null, comEdificio ? s.edificio_nome : null, s.empresa_nome,
    s.pessoa_id ? `atribuído a ${s.pessoa_nome ?? "uma pessoa"}` : s.tipo === "turno" ? "vago" : "por atribuir",
    s.atraso ? "em atraso" : null, s.pode_atribuir ? null : "sem permissão para mudar",
  ].filter(Boolean).join(" · ");
}

/** O conteúdo visual do cartão de um serviço (sem comportamento: o arrastar e os botões são de quem o usa). */
export function CorpoServico({ s, comEdificio = false, flutuante, pendente, direita, hoje }: {
  s: ServicoEquipa; comEdificio?: boolean; flutuante?: boolean; pendente?: boolean; direita?: ReactNode;
  /** 22/12: o dia de hoje (Lisboa); com ele, o prazo relativo ao lado da data. */
  hoje?: string;
}) {
  const cor = COR_TIPO[s.tipo];
  const quando = textoQuando(s);
  const prazo = hoje ? prazoRelativo(s, hoje) : null;
  const vago = s.tipo === "turno" && !s.pessoa_id;
  return (
    <span
      className={cn(
        "relative flex w-full items-start gap-2 overflow-hidden rounded-[12px] border bg-card py-1.5 pl-3 pr-2 text-left",
        "shadow-[0_1px_0_rgba(0,0,0,0.02)] transition-[box-shadow,transform] duration-150",
        flutuante && "w-[260px] rotate-[-1.5deg] scale-[1.03] shadow-[var(--bmg-sh-3)] ring-2 ring-[color:var(--bmg-a)]",
        pendente && "animate-pulse",
        vago && "border-dashed",
      )}
      style={{ borderColor: vago ? COR_ATRASO : "var(--bmg-line2)", background: `color-mix(in srgb, ${cor} 6%, hsl(var(--card)))` } as CSSProperties}
    >
      <i className="absolute inset-y-0 left-0 w-[3px]" style={{ background: s.atraso ? COR_ATRASO : cor }} aria-hidden="true" />
      <IconeTipo tipo={s.tipo} tamanho={24} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <b className="line-clamp-2 text-[12.5px] font-semibold leading-tight">{s.titulo}</b>
        <span className="block truncate text-[11px] text-muted-foreground">
          {prazo ? (
            <>
              {[comEdificio ? s.edificio_nome : null, quando || null].filter(Boolean).map((t) => `${t} · `).join("")}
              <span className={cn("tabular-nums", prazo.atrasado && "font-semibold text-[color:var(--bmg-bad)]")} data-testid="bmg-prazo-relativo">{prazo.texto}</span>
              {s.detalhe ? ` · ${s.detalhe}` : null}
            </>
          ) : [comEdificio ? s.edificio_nome : null, quando || null, s.detalhe].filter(Boolean).join(" · ") || ROTULO_TIPO_SERVICO[s.tipo]}
        </span>
      </span>
      {s.atraso ? <span className="mt-0.5 flex-none rounded-full px-1.5 py-px text-[10px] font-bold" style={{ background: "var(--bmg-quente-f)", color: "var(--bmg-warn)" }}>atraso</span> : null}
      {direita}
    </span>
  );
}

/** A grelha da semana do assistente: os blocos que a pessoa já tem (esbatidos) e os novos (destacados, a tracejado). */
export function GrelhaPrevisao({ dias, hoje, existentes, novos, folga }: {
  dias: readonly string[]; hoje: string; existentes: readonly { tipo: TipoBlocoAgenda; titulo: string }[][]; novos: readonly BlocoPrevisao[][];
  /** Dias (índice 0–6) de folga no horário do RH. */
  folga?: ReadonlySet<number>;
}) {
  return (
    <div className="grid grid-cols-7 gap-1.5" role="table" aria-label="Pré-visualização da semana na agenda" data-testid="bmg-previsao-semana">
      {dias.map((d, i) => {
        const ex = existentes[i] ?? [], nv = novos[i] ?? [];
        const eHoje = d === hoje;
        return (
          <div key={d} role="cell" aria-label={`${cabecalhoDia(d)}: ${nv.length ? `${nv.length} novo${nv.length === 1 ? "" : "s"}, ` : ""}${ex.length} já na agenda${folga?.has(i) ? ", folga no RH" : ""}`}
            className={cn("flex min-h-[118px] flex-col gap-1 rounded-xl border p-1.5", eHoje && "ring-1 ring-[color:var(--bmg-a)]", folga?.has(i) && "bg-muted/50")}
            style={{ borderColor: "var(--bmg-line)" }}>
            <span className={cn("text-center text-[10.5px] font-semibold capitalize", eHoje ? "text-[color:var(--bmg-a-t)]" : "text-muted-foreground")}>
              {cabecalhoDia(d).split(" ")[0]}<span className="block text-[13px] font-bold text-foreground">{d.slice(8, 10)}</span>
            </span>
            {folga?.has(i) ? <span className="text-center text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">folga</span> : null}
            {nv.map((b, k) => (
              <span key={`n${k}`} className="bmg-cascata rounded-md border-2 border-dashed px-1 py-0.5 text-[10px] font-bold leading-tight"
                style={{ borderColor: "var(--bmg-a)", color: "var(--bmg-a-t)", background: "color-mix(in srgb, var(--bmg-a) 9%, hsl(var(--card)))", ["--i" as string]: i } as CSSProperties}>
                {b.hora_inicio && b.hora_fim ? <span className="block tabular-nums">{b.hora_inicio.slice(0, 5)}–{b.hora_fim.slice(0, 5)}</span> : null}
                <span className="line-clamp-2">{b.titulo}</span>
              </span>
            ))}
            {ex.slice(0, 3).map((b, k) => (
              <span key={`e${k}`} className="truncate rounded-md px-1 py-0.5 text-[9.5px] leading-tight text-muted-foreground" title={b.titulo}
                style={{ background: `color-mix(in srgb, ${COR_TIPO[b.tipo]} 10%, transparent)` }}>{b.titulo}</span>
            ))}
            {ex.length > 3 ? <span className="text-center text-[9.5px] text-muted-foreground">+{ex.length - 3}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

/** 22/12: o nome da pessoa sem o texto entre [ ] e, por cada etiqueta (ex.: «DEMO»), um selo pequeno cinzento ao lado. */
export function NomePessoa({ nome, className }: { nome: string | null | undefined; className?: string }) {
  const { nome: limpo, etiquetas } = separarEtiquetas(nome);
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", className)}>
      <span className="min-w-0 truncate">{limpo}</span>
      {etiquetas.map((t) => (
        <span key={t} className="flex-none rounded px-1 py-px text-[9.5px] font-bold uppercase tracking-wide text-muted-foreground"
          style={{ background: "hsl(var(--muted))" }} title={`Etiqueta: ${t}`} data-testid="bmg-etiqueta-pessoa">
          <span className="sr-only">(</span>{t}<span className="sr-only">)</span>
        </span>
      ))}
    </span>
  );
}

/** 22/12: um botão pequeno e focável que abre uma explicação (popover) — em vez de um title que só se vê com o rato. */
export function BotaoExplicacao({ rotulo, children, icone: I = Info, className, style, tamanho = 24 }: {
  rotulo: string; children: ReactNode; icone?: LucideIcon; className?: string; style?: CSSProperties; tamanho?: number;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={rotulo}
          className={cn("grid flex-none place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)]", className)}
          style={{ width: tamanho, height: tamanho, ...style }}>
          <I className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3 text-xs leading-relaxed" side="bottom" align="end">{children}</PopoverContent>
    </Popover>
  );
}
