// As peças do orçamento: números que se escrevem no sítio, a rotina, a margem e a linha de cada área, equipamento ou posto.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Clock, Minus, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { numeroOuNulo } from "@/lib/bms/tipos";
import { DIAS_SEMANA, type Frequencia } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { descreverDuracao, usaDiasDaSemana } from "../../contratos/regrasContratos";
import { BotaoLigeiro, MaisDetalhes, TOM, Tique } from "../../pecas";
import { metros } from "../regrasLevantamento";
import { dinheiro, milhares } from "../regrasPercurso";
import { ACRESCIMO_FERIADO, MARGEM_MAX, comFrequencia, custoDe, feriadosDoPosto, horasPorMes, margemDe, minutosDaLinha, minutosDePausa, mudarItem, mudarMargem, pesaNoPreco, podeParar, precoDe, rotinaPublica, textoRotina, type ItemOrc, type Orcamento, type RotinaItem } from "./contas";
import { useVeCustos } from "./veCustos";

export type Mexer = (f: (o: Orcamento) => Orcamento) => void;

const escrito = (n: number | null, casas: number) => (n == null ? "" : n.toLocaleString("pt-PT", { minimumFractionDigits: casas && !Number.isInteger(n) ? casas : 0, maximumFractionDigits: casas, useGrouping: false }));
/** Um número que se escreve no sítio. Enquanto se escreve, o texto é da pessoa; ao sair, fica arrumado. `null` = vazio. */
export function Numero({ valor, aoMudar, rotulo, sufixo, casas = 2, min = 0, max = 1_000_000, fixo, id, className, vazio }: {
  valor: number | null; aoMudar: (n: number | null) => void; rotulo: string; sufixo?: string; casas?: number; min?: number; max?: number; /** Foi escrito à mão (e não calculado). */ fixo?: boolean; id?: string; className?: string; vazio?: string;
}) {
  const [texto, setTexto] = useState<string | null>(null), mau = useRef(false);
  const lido = texto == null ? null : numeroOuNulo(milhares(texto));
  mau.current = texto != null && texto.trim() !== "" && (lido == null || lido < min || lido > max);
  return (
    <span className={cn("relative inline-block w-28", className)}>
      <Input
        id={id} aria-label={id ? undefined : rotulo} aria-invalid={mau.current || undefined} inputMode="decimal" placeholder={vazio ?? "0"} value={texto ?? escrito(valor, casas)}
        onFocus={(e) => { setTexto(escrito(valor, casas)); const a = e.currentTarget; window.setTimeout(() => a.select()); }}
        onChange={(e) => {
          const t = e.target.value; setTexto(t);
          const n = numeroOuNulo(milhares(t));
          if (t.trim() === "") aoMudar(null); else if (n != null && n >= min && n <= max) aoMudar(casas ? Math.round(n * 10 ** casas) / 10 ** casas : Math.round(n));
        }}
        onBlur={() => setTexto(null)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
        className={cn("h-11 text-right font-bold tabular-nums", sufixo ? (sufixo.length > 2 ? "pr-14" : "pr-8") : "pr-3", "pl-2", fixo && "text-primary", mau.current && "ring-2 ring-destructive")}
      />
      {sufixo ? <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted-foreground">{sufixo}</span> : null}
    </span>
  );
}

const CURTAS: readonly { id: Frequencia; nome: string }[] = [
  { id: "diaria", nome: "Todos os dias" }, { id: "semanal", nome: "Por semana" }, { id: "quinzenal", nome: "15 em 15 dias" }, { id: "mensal", nome: "Por mês" }, { id: "trimestral", nome: "3 em 3 meses" }, { id: "semestral", nome: "6 em 6 meses" }, { id: "anual", nome: "Por ano" },
];
/** De quanto em quanto tempo, em que dias e a que horas. Tocar no que está escolhido não muda nada. */
export function EditorRotina({ valor, aoMudar, rotulo, semHora, titulo = "De quanto em quanto tempo" }: { titulo?: string; valor: RotinaItem | null; aoMudar: (r: RotinaItem | null) => void; rotulo: string; semHora?: boolean }) {
  const id = useId();
  return (
    <div role="group" aria-label={rotulo} className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-4">
        <label className="min-w-0 flex-1 basis-48 space-y-2"><span className="block text-sm font-semibold">{titulo}</span>
          <NativeSelect value={valor?.freq ?? "nenhuma"} onValueChange={(v) => aoMudar(v === "nenhuma" ? null : comFrequencia(valor, v as Frequencia))} options={[...CURTAS.map((f) => ({ value: f.id, label: f.nome })), { value: "nenhuma", label: "Sem rotina" }]} className="h-12 rounded-2xl border-0 bg-[hsl(var(--cartao-dentro))] px-4 text-[15px] font-bold" />
        </label>
        {valor && !semHora ? <label htmlFor={id} className="space-y-2"><span className="block text-sm font-semibold">A que horas</span><Input id={id} type="time" value={valor.hora} onChange={(e) => e.target.value && aoMudar({ ...valor, hora: e.target.value })} className="h-12 w-32 rounded-2xl font-bold" /></label> : null}
      </div>
      {valor && usaDiasDaSemana(valor.freq) ? (
            <div role="group" aria-label="Em que dias" className="bms-entra grid max-w-sm grid-cols-7 gap-1.5">
              {DIAS_SEMANA.map((d) => {
                const sim = valor.dias.includes(d.id);
                return <button key={d.id} type="button" aria-label={d.nome} aria-pressed={sim} onClick={() => aoMudar({ ...valor, dias: sim ? valor.dias.filter((x) => x !== d.id) : [...valor.dias, d.id].sort((a, b) => a - b) })} className={cn("bms-mola grid h-11 place-items-center rounded-full text-sm font-bold", sim ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--botao-suave))] text-muted-foreground")}>{d.curto.slice(0, 1)}</button>;
              })}
            </div>
      ) : null}
      {valor && usaDiasDaSemana(valor.freq) && !valor.dias.length ? <p role="alert" className="text-sm font-semibold text-destructive">Escolhe pelo menos um dia.</p> : null}
    </div>
  );
}

const corMargem = (m: number | null, minima = 15) => (m == null ? TOM.neutro : m < 0 ? TOM.alerta : m < minima ? TOM.aviso : TOM.ok);
export function ChipMargem({ custo, preco, className }: { custo: number | null; preco: number | null; className?: string }) {
  const m = margemDe(custo, preco);
  if (!useVeCustos()) return null;
  return <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-bold tabular-nums leading-none", corMargem(m), className)}>{m == null ? "falta um custo" : <><span className="sr-only">Margem </span>{Math.round(m)}%</>}</span>;
}

/** A margem de várias linhas ao mesmo tempo, a arrastar. */
export function BarraMargem({ valor, aoMudar, rotulo = "Margem", disabled, minima, maxima = 70 }: { /** Abaixo disto, avisa. */ minima?: number; maxima?: number; valor: number | null; aoMudar: (m: number) => void; rotulo?: string; disabled?: boolean }) {
  const id = useId(), v = Math.max(0, Math.min(MARGEM_MAX, Math.round(valor ?? 0)));
  if (!useVeCustos()) return null;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <label htmlFor={id} className="shrink-0 text-sm font-semibold">{rotulo}</label>
      <input id={id} type="range" min={0} max={maxima} step={1} disabled={disabled} value={Math.min(maxima, v)} aria-valuetext={valor == null ? "por calcular" : `${v}%`} onChange={(e) => aoMudar(Number(e.target.value))} className="h-11 min-w-0 flex-1 cursor-pointer accent-[#c2410c] disabled:opacity-40" />
      <span className={cn("min-w-14 rounded-full px-2.5 py-1.5 text-center text-sm font-bold tabular-nums", corMargem(valor, minima))}>{valor == null ? "—" : `${Math.round(valor)}%`}</span>
    </div>
  );
}

export function Passador({ valor, aoMudar, rotulo, min = 1, max = 99 }: { valor: number; aoMudar: (n: number) => void; rotulo: string; min?: number; max?: number }) {
  const b = "bms-mola grid h-11 w-11 place-items-center rounded-full bg-[hsl(var(--botao-suave))] disabled:opacity-40";
  return (
    <span role="group" aria-label={rotulo} className="inline-flex items-center gap-1">
      <button type="button" aria-label="Menos um" disabled={valor <= min} onClick={() => aoMudar(valor - 1)} className={b}><Minus className="h-4 w-4" aria-hidden="true" /></button>
      <span aria-live="polite" className="min-w-9 text-center text-lg font-bold tabular-nums">{valor}</span>
      <button type="button" aria-label="Mais um" disabled={valor >= max} onClick={() => aoMudar(valor + 1)} className={b}><Plus className="h-4 w-4" aria-hidden="true" /></button>
    </span>
  );
}

const Par = ({ rotulo, children, ajuda }: { rotulo: string; children: ReactNode; ajuda?: string }) => (
  <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1"><span className="min-w-0 text-sm font-semibold">{rotulo}{ajuda ? <span className="block text-xs font-medium text-muted-foreground">{ajuda}</span> : null}</span>{children}</div>
);

/** A medida da linha, em poucas palavras. */
function medida(i: ItemOrc): string {
  return i.tipo === "area" ? (i.m2 ? metros(i.m2) : "sem m²") : i.tipo === "ativo" ? (i.qtd > 1 ? `${i.qtd} equipamentos` : "1 equipamento") : i.tipo === "posto" ? (i.qtd > 1 ? `${i.qtd} pessoas` : "1 pessoa") : "";
}

/** O porteiro à hora de almoço e nos feriados, com o que cada escolha pesa no preço. */
function PresencaDoPosto({ o, i, mudar }: { o: Orcamento; i: ItemOrc; mudar: (d: Partial<ItemOrc>) => void }) {
  const n = feriadosDoPosto(o, i), mais = o.acrescimoFeriado ?? ACRESCIMO_FERIADO, almoco = i.almoco !== false, quantos = `${n} ${n === 1 ? "feriado" : "feriados"} por ano`;
  const peso = (que: "almoco" | "feriados", sim: boolean) => { const v = pesaNoPreco(o, i, que); return v ? <>{sim ? "+" : "−"}{dinheiro(v)}<span className="block text-xs font-medium">por mês</span></> : null; };
  if (!podeParar(i) && !n) return null;
  return (
    <div role="group" aria-label={`Almoço e feriados: ${i.nome}`} className="space-y-2">
      {podeParar(i) ? <Tique titulo="Trabalha à hora de almoço" ligado={almoco} aoMudar={(v) => mudar({ almoco: v })} peso={peso("almoco", almoco)} ajuda={almoco ? "Há sempre alguém no posto." : "Pára 1 hora. Essa hora não se paga."} /> : null}
      {n ? <Tique titulo="Trabalha nos feriados" ligado={!!i.feriados} aoMudar={(v) => mudar({ feriados: v })} peso={i.feriados === undefined ? null : peso("feriados", i.feriados)} ajuda={i.feriados ? `${quantos}, com a hora ${mais}% mais cara.` : i.feriados === false ? `${quantos} sem ninguém. Não se pagam.` : `${quantos}. Ainda contam como dias normais: escolhe.`} /> : null}
      {i.preco != null ? <p className="px-1 text-sm text-muted-foreground">O preço está escrito à mão: isto não o muda.</p> : null}
    </div>
  );
}

/**
 * Uma linha do serviço: tocar no visto põe-na ou tira-a, tocar na linha abre o que se pode acertar. `comum`: a rotina da maioria, que
 * não se repete em cada linha.
 */
export function LinhaServico({ o, i, mexer, aberta, abrir, comum, tirar, marcada }: {
  o: Orcamento; i: ItemOrc; mexer: Mexer; aberta: boolean; abrir: (v: boolean) => void; comum?: RotinaItem | null; tirar?: () => void; /** O que falta está nesta linha. */ marcada?: boolean;
}) {
  const id = useId(), caixa = useRef<HTMLDivElement>(null), ve = useVeCustos();
  const custo = custoDe(o, i), preco = precoDe(o, i), m = margemDe(custo, preco), mudar = (d: Partial<ItemOrc>) => mexer((x) => mudarItem(x, i.id, d));
  const rotina = i.rotina ? textoRotina(rotinaPublica(o, i), i.tipo === "posto") : "Sem rotina", igual = comum !== undefined && comum != null && i.rotina != null && textoRotina(rotinaPublica(o, i)) === textoRotina({ ...comum, min: null });
  const minutos = minutosDaLinha(o, i), horas = horasPorMes(o, i), [mais, setMais] = useState(false), [propria, setPropria] = useState(false);
  // o que falta escrever fica logo à vista, e não foge a meio de se escrever; o resto está em «Mais acertos»
  const [comNome, setComNome] = useState(!i.nome.trim()), [aMao, setAMao] = useState(i.custo != null || custo == null);
  if (!comNome && marcada && !i.nome.trim()) setComNome(true);
  const custoAMao = !ve ? false : aMao || i.tipo === "livre" || custo == null;
  const nome = <label className="block space-y-2"><span className="block text-sm font-semibold">Nome</span><Input aria-label="Nome da linha" value={i.nome} maxLength={200} onChange={(e) => mudar({ nome: e.target.value })} placeholder={i.tipo === "livre" ? "Ex.: produtos e consumíveis" : "Nome"} className="h-12 font-bold" /></label>;
  const linhaCusto = <Par rotulo="Custo por mês" ajuda={i.custo == null && horas ? `${descreverDuracao(horas * 60)} por mês` : i.custo != null ? "escrito à mão" : undefined}><Numero rotulo="Custo por mês" sufixo="€" fixo={i.custo != null} valor={custo} aoMudar={(n) => mudar({ custo: n })} className="w-32" /></Par>;
  useEffect(() => { if (marcada) caixa.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [marcada]);
  return (
    <div ref={caixa} className={cn("rounded-3xl bg-card shadow-cartao transition-opacity", !i.incluido && "opacity-60", marcada && "ring-[3px] ring-primary")}>
      <div className="flex items-center gap-1.5 p-3 pr-4">
        <button type="button" role="checkbox" aria-checked={i.incluido} aria-label={`Incluir ${i.nome || "esta linha"}`} onClick={() => mudar({ incluido: !i.incluido })} className="bms-mola grid h-11 w-11 shrink-0 place-items-center rounded-full">
          <span className={cn("grid h-7 w-7 place-items-center rounded-full", i.incluido ? "bg-primary text-primary-foreground" : "bg-muted")}>{i.incluido ? <Check className="h-4 w-4" aria-hidden="true" /> : null}</span>
        </button>
        <button type="button" aria-expanded={aberta} aria-controls={id} onClick={() => abrir(!aberta)} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl px-1 text-left">
          <span className="min-w-0 flex-1">
            <span className="block break-words text-[15px] font-bold leading-snug">{i.nome || "Linha nova"}</span>
            <span className="block text-sm leading-snug text-muted-foreground">{[medida(i), ve && i.incluido && custo != null ? `custa ${dinheiro(custo)}` : "", igual ? "" : i.tipo === "livre" && !i.rotina ? "" : rotina, minutosDePausa(i) ? "pára ao almoço" : "", i.tipo !== "posto" || !i.rotina || i.feriados === undefined ? "" : i.feriados ? "com feriados" : "sem feriados"].filter(Boolean).join(" · ")}</span>
          </span>
          {i.incluido ? <span className="flex shrink-0 flex-col items-end gap-1"><span className="text-[15px] font-bold tabular-nums">{preco == null ? "—" : dinheiro(preco)}</span><ChipMargem custo={custo} preco={preco} /></span> : null}
          <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-300", aberta && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      {aberta ? (
        <div id={id} className="bms-entra space-y-6 px-5 pb-6 pt-2 sm:px-6">
          {comNome ? nome : null}
          {i.tipo === "ativo" && i.refs.length > 1 ? (
            <div role="group" aria-label={`Quais: ${i.nome}`} className="flex flex-wrap gap-1.5">
              {i.refs.map((r) => (
                <button key={r.id} type="button" aria-pressed={!r.fora} onClick={() => mexer((x) => mudarItem(x, i.id, ((refs) => ({ refs, qtd: Math.max(1, refs.filter((y) => !y.fora).length), incluido: refs.some((y) => !y.fora) }))(i.refs.map((y) => (y.id === r.id ? { ...y, fora: !y.fora } : y)))))}
                  className={cn("bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold", r.fora ? "bg-muted text-muted-foreground line-through" : TOM.pessego)}>{r.fora ? null : <Check className="h-3.5 w-3.5" aria-hidden="true" />}{r.nome}</button>
              ))}
            </div>
          ) : null}
          {igual && !propria ? (
            <div className="flex items-center justify-between gap-3"><p className="min-w-0 text-[15px]"><span className="font-bold">{rotina}</span> <span className="text-muted-foreground">como nas outras</span></p><BotaoLigeiro type="button" onClick={() => setPropria(true)} className="shrink-0 text-primary">Mudar só nesta</BotaoLigeiro></div>
          ) : <EditorRotina rotulo={`Rotina: ${i.nome}`} valor={i.rotina} aoMudar={(r) => { setPropria(true); mudar({ rotina: r }); }} />}
          <div className="grid gap-x-10 gap-y-4 empty:hidden sm:grid-cols-2">
            {i.tipo === "area" ? <Par rotulo="Área"><Numero rotulo="Metros quadrados" sufixo="m²" casas={1} max={100_000} valor={i.m2} aoMudar={(n) => mudar({ m2: n })} /></Par> : null}
            {i.tipo === "ativo" && i.refs.length <= 1 ? <Par rotulo="Quantos"><Passador rotulo="Quantos" valor={i.qtd} max={500} aoMudar={(n) => mudar({ qtd: n })} /></Par> : null}
            {i.tipo === "posto" ? <Par rotulo="Pessoas ao mesmo tempo"><Passador rotulo="Pessoas ao mesmo tempo" valor={i.qtd} aoMudar={(n) => mudar({ qtd: n })} /></Par> : null}
            {i.rotina ? (
              i.tipo === "posto" ? <Par rotulo="Horas por dia"><Numero rotulo="Horas por dia" sufixo="h" casas={2} min={0.25} max={24} valor={i.min == null ? null : i.min / 60} aoMudar={(n) => mudar({ min: n == null ? null : Math.round(n * 60) })} /></Par>
                : <Par rotulo={i.tipo === "ativo" && i.qtd > 1 ? "Minutos por equipamento" : "Minutos de cada vez"} ajuda={i.tipo === "area" && i.min == null && minutos ? `contados pelos ${medida(i)}` : undefined}><Numero rotulo="Minutos de cada vez" sufixo="min" casas={0} min={1} max={1440} fixo={i.tipo === "area" && i.min != null} valor={i.tipo === "area" ? minutos : i.min} aoMudar={(n) => mudar({ min: n })} /></Par>
            ) : null}
          </div>
          {i.tipo === "posto" ? <PresencaDoPosto o={o} i={i} mudar={mudar} /> : null}
          <div className="space-y-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4 sm:p-5">
            {custoAMao ? linhaCusto : null}
            <Par rotulo="Preço por mês" ajuda={i.preco != null ? "escrito à mão" : !ve && preco == null ? "escreve quanto se pede" : undefined}><Numero rotulo="Preço por mês" sufixo="€" fixo={i.preco != null} valor={preco} aoMudar={(n) => mudar({ preco: n })} className="w-32 [&_input]:text-lg" /></Par>
            <BarraMargem valor={m} disabled={custo == null} aoMudar={(v) => mexer((x) => mudarMargem(x, new Set([i.id]), v))} />
            {ve && !custoAMao && custo != null ? <p className="text-sm text-muted-foreground">Custa {dinheiro(custo)}{horas ? `, por ${descreverDuracao(horas * 60)} de trabalho por mês` : ""}.</p> : null}
          </div>
          <MaisDetalhes rotulo="Mais acertos" aberto={mais} aoMudar={setMais}>
            {comNome ? null : nome}
            <label className="block space-y-2"><span className="block text-sm font-semibold">O que inclui, para o cliente ler</span><Input aria-label={`O que inclui: ${i.nome}`} value={i.detalhe} maxLength={500} onChange={(e) => mudar({ detalhe: e.target.value })} placeholder="Opcional" className="h-12" /></label>
            {custoAMao || !ve ? null : linhaCusto}
            {tirar || i.custo != null || i.preco != null ? (
              <div className="flex flex-wrap gap-2">
                {(i.custo != null || i.preco != null) && horas ? <BotaoLigeiro type="button" onClick={() => { setAMao(false); mudar({ custo: null, preco: null }); }}><Clock className="h-4 w-4" aria-hidden="true" />Voltar a calcular</BotaoLigeiro> : null}
                {tirar ? <BotaoLigeiro type="button" onClick={tirar}><Trash2 className="h-4 w-4" aria-hidden="true" />Tirar esta linha</BotaoLigeiro> : null}
              </div>
            ) : null}
          </MaisDetalhes>
        </div>
      ) : null}
    </div>
  );
}
