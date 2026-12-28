// O separador «Orçamento» do Controlo de Gestão (28/12/2026): para onde vai cada euro das avenças, o mosaico dos clientes, a lista com a margem de
// cada um e a estrutura da casa. Tocar num cliente abre a conta dele, onde se escreve o que falta.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Building2, ChevronRight, Plus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { BotaoSecundario, CARTAO, Chip, Pastilhas, TOM, ordem } from "../pecas";
import { casaCom } from "../clientes/regrasClientes";
import { JanelaCliente, JanelaCusto, Linhas, type PassoCusto } from "./JanelasOrcamento";
import { TIPOS_CUSTO, VERES, ORDENS, cabeEm, corDoCliente, mosaico, nomeDoTipo, ordenar, paraExcel, type Cor, type Mapa, type Ordem, type Ver } from "./mapaOrcamento";
import { COR, Contar, FUNDO, Par, Quadro, inteiro, margemEscrita, pct } from "./pecasGestao";

const AZUL = "#4462FF", MOSTRAR = 40, FORMA = 2.3;
type Prazo = "mes" | "ano";
const TOM_COR: Record<Cor, "ok" | "aviso" | "alerta" | "neutro"> = { ok: "ok", aviso: "aviso", alerta: "alerta", neutro: "neutro" };

export function OrcamentoClientes({ mapa: m, alvo, nome, hoje, semSql, erroPessoas, escondidas, umaEmpresa }: {
  mapa: Mapa; alvo: number | null; nome: (id: string) => string; hoje: string; semSql: boolean; erroPessoas: string | null; /** Pessoas cujo custo quem está a ver não pode ver. */ escondidas: number; umaEmpresa: boolean;
}) {
  const [prazo, setPrazo] = useState<Prazo>("mes"), [aberto, setAberto] = useState<string | null>(null), [casa, setCasa] = useState<PassoCusto | null>(null);
  const vezes = prazo === "ano" ? 12 : 1, euros = (n: number) => inteiro(n * vezes), cada = prazo === "ano" ? "por ano" : "por mês", cliente = aberto ? m.clientes.find((c) => c.id === aberto) ?? null : null;
  const descarregar = async () => {
    try {
      const XLSX = await import("xlsx"), { colunas, linhas } = paraExcel(m, nome), wb = XLSX.utils.book_new();
      // um nome que comece por um sinal de conta não pode correr como fórmula
      const seguro = (v: string | number | null) => (typeof v === "string" && /^\s*[=+\-@]/.test(v) ? `'${v}` : v), ws = XLSX.utils.aoa_to_sheet([colunas, ...linhas.map((l) => l.map(seguro))]);
      ws["!cols"] = colunas.map((c, i) => ({ wch: i === 0 ? 44 : i === colunas.length - 1 ? 50 : Math.max(12, c.length + 2) }));
      XLSX.utils.book_append_sheet(wb, ws, "Por mês, sem IVA");
      if (m.estrutura.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Estrutura da casa", "Tipo", "Por mês"], ...m.estrutura.map((l) => [seguro(l.nome), nomeDoTipo(l.tipo), l.valor])]), "Estrutura");
      XLSX.writeFile(wb, `Mapa de orçamento ${hoje}.xlsx`);
    } catch { toast({ title: "Não foi possível fazer o Excel", description: "Verifica a ligação e tenta outra vez.", variant: "destructive" }); }
  };
  return (
    <>
      {semSql ? <p role="note" className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.aviso)}>Falta correr o «BMG 40» nesta base. Até lá, o mapa usa só as horas das rotinas e não dá para escrever custos.</p> : null}
      {erroPessoas ? <p role="alert" className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.alerta)}>Não foi possível ler quanto custam as pessoas, por isso contam só as horas das rotinas. {erroPessoas}</p> : null}
      {escondidas > 0 && !erroPessoas ? <p role="note" className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.aviso)}>{escondidas === 1 ? "Há 1 pessoa cujo custo não podes ver" : `Há ${escondidas} pessoas cujo custo não podes ver`}. Não entram nestas contas.</p> : null}
      <Resumo m={m} alvo={alvo} euros={euros} cada={cada} prazo={prazo} mudar={setPrazo} />
      <Mosaico m={m} alvo={alvo} nome={nome} euros={euros} cada={cada} abrir={setAberto} />
      <Lista m={m} alvo={alvo} nome={nome} euros={euros} cada={cada} abrir={setAberto} descarregar={() => void descarregar()} />
      {umaEmpresa ? null : <Estrutura m={m} euros={euros} vezes={vezes} abrir={semSql ? null : setCasa} />}
      {cliente ? <JanelaCliente c={cliente} nome={nome(cliente.id)} alvo={alvo} hoje={hoje} podeEscrever={!semSql} fechar={() => setAberto(null)} /> : null}
      {casa ? <JanelaCusto passo={casa} cliente={null} hoje={hoje} fechar={() => setCasa(null)} /> : null}
    </>
  );
}

/** Para onde vai o dinheiro das avenças cuja conta já se sabe. */
function Resumo({ m, alvo, euros, cada, prazo, mudar }: { m: Mapa; alvo: number | null; euros: (n: number) => string; cada: string; prazo: Prazo; mudar: (p: Prazo) => void }) {
  const s = m.sabidos, base = Math.max(s.avenca, s.custo), partes = [...m.porTipo.map((x) => ({ id: x.tipo as string, nome: nomeDoTipo(x.tipo), valor: x.valor, cor: TIPOS_CUSTO.find((t) => t.id === x.tipo)!.cor as string })), ...(s.margem > 0 ? [{ id: "margem", nome: "Margem", valor: s.margem, cor: AZUL }] : [])];
  return (
    <Quadro titulo="Margem prevista" nota="O que os contratos em vigor devem deixar, sem IVA." acao={<Pastilhas rotulo="Contas por" valor={prazo} opcoes={[{ id: "mes", nome: "Mês" }, { id: "ano", nome: "Ano" }]} aoMudar={mudar} />}>
      {s.pct === null ? <p className="text-[15px] text-muted-foreground">Ainda não se sabe a margem de nenhum cliente. Abre um na lista e escreve o que custa.</p> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
            <div><Contar valor={s.pct} escreve={pct} className="block text-6xl font-bold leading-none" /><span className="mt-1.5 block text-sm text-muted-foreground">{alvo === null ? "de margem" : `de margem, para um objetivo de ${pct(alvo)}`}</span></div>
            <Par n={`Avenças ${cada}`} v={<span className="text-xl">{euros(s.avenca)}</span>} /><Par n="Custo" v={<span className="text-xl">{euros(s.custo)}</span>} /><Par n={s.margem < 0 ? "Falta" : "Sobra"} v={<span className="text-xl">{euros(Math.abs(s.margem))}</span>} />
          </div>
          <div role="img" aria-label={`De cada 100 €: ${partes.map((p) => `${p.nome} ${Math.round((p.valor / base) * 100)} €`).join(", ")}`} className="bms-cresce flex h-8 gap-0.5 overflow-hidden rounded-full">{partes.map((p) => <span key={p.id} title={`${p.nome}: ${euros(p.valor)}`} className="min-w-1 transition-[width] duration-700" style={{ width: `${(p.valor / base) * 100}%`, background: p.cor }} />)}</div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">{partes.map((p) => <li key={p.id} className="flex items-start gap-2.5 text-sm"><span aria-hidden="true" className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: p.cor }} /><span className="min-w-0"><span className="block text-muted-foreground">{p.nome}</span><span className="block font-bold tabular-nums">{euros(p.valor)}</span><span className="block text-xs text-muted-foreground">{p.valor / base < 0.01 ? "menos de 1 %" : pct((p.valor / base) * 100)}</span></span></li>)}</ul>
        </div>
      )}
      <p className="mt-5 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-sm">
        {s.n === 1 ? "Conta feita para 1 cliente" : `Contas feitas para ${s.n} clientes`}{s.estimados ? (s.estimados === s.n ? ", por estimativa" : `, ${s.estimados} por estimativa`) : ""}.{m.porSaber.n ? ` ${m.porSaber.n === 1 ? "Falta 1" : `Faltam ${m.porSaber.n}`}${m.porSaber.avenca > 0 ? `, que ${m.porSaber.n === 1 ? "paga" : "pagam"} ${euros(m.porSaber.avenca)} ${cada}` : ""}: não ${m.porSaber.n === 1 ? "entra" : "entram"} nesta margem.` : ""}
      </p>
    </Quadro>
  );
}

/** Quase todos começam por «Condomínio»: no azulejo só cabe o que os distingue. */
const nomeCurto = (n: string): string => n.replace(/^condom[ií]nio\s+(d[oae]s?\s+)?/i, "").replace(/^./, (l) => l.toUpperCase());

/** Cada azulejo é um cliente. Só em ecrãs largos; a lista de baixo tem o mesmo e serve o teclado e os leitores de ecrã. */
function Mosaico({ m, alvo, nome, euros, cada, abrir }: { m: Mapa; alvo: number | null; nome: (id: string) => string; euros: (n: number) => string; cada: string; abrir: (id: string) => void }) {
  const [sobre, setSobre] = useState<string | null>(null), por = useMemo(() => new Map(m.clientes.map((c) => [c.id, c])), [m.clientes]), l = useMemo(() => mosaico(m.clientes.map((c) => ({ id: c.id, valor: c.avenca })), FORMA), [m.clientes]), s = sobre ? por.get(sobre) : undefined;
  // o que cabe em cada azulejo depende do tamanho dele no ecrã, não da percentagem
  const caixa = useRef<HTMLDivElement>(null), [largura, setLargura] = useState(1000), ha = l.length > 1;
  useEffect(() => {
    const el = caixa.current; if (!ha || !el || typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(([e]) => { if (e && e.contentRect.width > 0) setLargura(Math.round(e.contentRect.width)); });
    o.observe(el); return () => o.disconnect();
  }, [ha]);
  if (!ha) return null;
  return (
    <div className="hidden md:block">
      <Quadro titulo="O mapa dos clientes" nota="Quanto maior, mais paga. A cor diz se deixa a margem que se quer. Toca num para ver a conta.">
        <div ref={caixa} aria-hidden="true" className="relative w-full" style={{ aspectRatio: FORMA }} onPointerLeave={() => setSobre(null)}>
          {l.map((a, i) => {
            const c = por.get(a.id)!, cor = corDoCliente(c, alvo), w = (a.w / 100) * largura, h = (a.h / 100) * (largura / FORMA), grande = w > 92 && h > 78, medio = w > 54 && h > 26, comNome = grande || (w > 56 && h > 46);
            return (
              <button key={a.id} type="button" tabIndex={-1} onClick={() => abrir(a.id)} onPointerEnter={() => setSobre(a.id)} className="absolute p-px" style={{ left: `${a.x}%`, top: `${a.y}%`, width: `${a.w}%`, height: `${a.h}%` }}>
                <span style={{ ...ordem(Math.min(i, 24)), background: FUNDO[cor], boxShadow: sobre === a.id ? `inset 0 0 0 3px ${COR[cor]}` : undefined }} className={cn("bms-salta flex h-full w-full flex-col justify-between overflow-hidden text-left text-foreground transition-shadow", medio ? "rounded-2xl" : "rounded-lg", grande ? "p-3" : "p-1.5")}>
                  {comNome ? <span className={cn("font-bold leading-tight", !grande ? "truncate text-[11px]" : h > 124 ? "line-clamp-3 break-words text-sm" : h > 100 ? "line-clamp-2 break-words text-sm" : "truncate text-sm")}>{nomeCurto(nome(a.id))}</span> : null}
                  {medio ? <span className={cn("mt-auto whitespace-nowrap font-bold tabular-nums", grande ? "text-lg" : "text-xs")}>{c.pct === null ? "?" : pct(c.pct)}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex min-h-6 flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          {s ? <p aria-hidden="true"><b>{nome(s.id)}</b>, paga {euros(s.avenca)} {cada}, {s.certeza === "porsaber" ? "margem por saber" : s.pct === null ? "sem avença" : `${margemEscrita(s).toLowerCase()} de margem`}</p>
            : ([["ok", "No objetivo"], ["aviso", "Abaixo do objetivo"], ["alerta", "A perder dinheiro"], ["neutro", "Por saber"]] as const).map(([c, n]) => <span key={c} className="inline-flex items-center gap-2 text-muted-foreground"><span aria-hidden="true" className="h-3.5 w-3.5 rounded-md" style={{ background: FUNDO[c], boxShadow: `inset 0 0 0 2px ${COR[c]}` }} />{n}</span>)}
        </div>
      </Quadro>
    </div>
  );
}

function Lista({ m, alvo, nome, euros, cada, abrir, descarregar }: { m: Mapa; alvo: number | null; nome: (id: string) => string; euros: (n: number) => string; cada: string; abrir: (id: string) => void; descarregar: () => void }) {
  const [ver, setVer] = useState<Ver>("todos"), [por, setPor] = useState<Ordem>("margem"), [texto, setTexto] = useState(""), [ate, setAte] = useState(MOSTRAR);
  const l = useMemo(() => ordenar(m.clientes.filter((c) => cabeEm(c, ver, alvo) && casaCom(texto, [nome(c.id)])), por, nome), [m.clientes, ver, alvo, texto, por, nome]);
  if (!m.clientes.length) return <Quadro titulo="Por cliente"><p className="text-[15px] text-muted-foreground">Ainda não há contratos em vigor com avença.</p></Quadro>;
  return (
    <Quadro titulo="Por cliente" nota={`O que paga, o que custa e o que deixa ${cada}.`} acao={<BotaoSecundario type="button" onClick={descarregar}><ArrowDownToLine className="h-4 w-4" aria-hidden="true" />Excel</BotaoSecundario>}>
      <div className="space-y-3">
        <Pastilhas rotulo="Que clientes ver" valor={ver} aoMudar={(v) => { setVer(v); setAte(MOSTRAR); }} opcoes={VERES.map((v) => ({ ...v, n: m.clientes.filter((c) => cabeEm(c, v.id, alvo)).length }))} />
        <div className="flex flex-wrap gap-3">
          <div className="relative min-w-0 flex-1 basis-56"><Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input value={texto} onChange={(e) => { setTexto(e.target.value); setAte(MOSTRAR); }} aria-label="Procurar cliente" placeholder="Procurar cliente" className="h-11 rounded-full pl-10" /></div>
          <select aria-label="Ordenar por" value={por} onChange={(e) => setPor(e.target.value as Ordem)} className="h-11 min-w-0 flex-1 basis-52 cursor-pointer rounded-full bg-[hsl(var(--cartao-dentro))] px-4 text-[15px] font-bold sm:flex-none">{ORDENS.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}</select>
        </div>
      </div>
      <ul className="-mx-3 mt-3 divide-y divide-border/50">
        {l.slice(0, ate).map((c) => {
          const sabe = c.certeza !== "porsaber";
          return (
            <li key={c.id}>
              <button type="button" onClick={() => abrir(c.id)} className="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-2xl p-3 text-left hover:bg-muted/60 md:grid-cols-[minmax(0,2.2fr)_repeat(3,minmax(0,1fr))_9.5rem_1.25rem]">
                <span className="min-w-0"><span className="block break-words font-bold leading-snug">{nome(c.id)}</span>{c.falta.length ? <span className="block text-sm text-muted-foreground">Falta saber {c.falta[0]}{c.falta.length > 1 ? ` e mais ${c.falta.length - 1}` : ""}</span> : null}</span>
                <span className="hidden text-sm md:block"><Par n="Avença" v={euros(c.avenca)} /></span><span className="hidden text-sm md:block"><Par n="Custo" v={sabe ? euros(c.custo) : c.custo > 0 ? `Já ${euros(c.custo)}` : "Por saber"} /></span><span className="hidden text-sm md:block"><Par n="Margem" v={sabe ? euros(c.margem) : "Por saber"} /></span>
                <span className="justify-self-end"><Chip tom={TOM_COR[corDoCliente(c, alvo)]}>{margemEscrita(c)}</Chip></span>
                <ChevronRight className="hidden h-5 w-5 text-muted-foreground md:block" aria-hidden="true" />
                <span className="col-span-2 text-sm text-muted-foreground md:hidden">Paga {euros(c.avenca)}{sabe ? `, custa ${euros(c.custo)}, ${c.margem < 0 ? "faltam" : "sobram"} ${euros(Math.abs(c.margem))}` : c.custo > 0 ? `, já custa ${euros(c.custo)}` : ""}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!l.length ? <p className="mt-2 text-[15px] text-muted-foreground">{texto ? "Nenhum cliente com esse nome." : "Nenhum cliente nesta situação."}</p> : null}
      {l.length > ate ? <BotaoSecundario type="button" className="mt-3" onClick={() => setAte((n) => n + MOSTRAR)}>Mostrar mais ({l.length - ate})</BotaoSecundario> : null}
    </Quadro>
  );
}

/** O que a casa gasta e não é de um cliente só: sai da margem de todos. */
function Estrutura({ m, euros, vezes, abrir }: { m: Mapa; euros: (n: number) => string; vezes: number; abrir: ((p: PassoCusto) => void) | null }) {
  const peso = m.avenca > 0 ? (m.custoEstrutura / m.avenca) * 100 : null, fim = m.sabidos.margem - m.custoEstrutura;
  return (
    <Quadro titulo="Estrutura da casa" nota="Escritório, chefias, carrinhas, seguros: o que não é de um cliente só e sai da margem de todos." acao={abrir && m.estrutura.length ? <BotaoSecundario type="button" onClick={() => abrir({ que: "novo" })}><Plus className="h-4 w-4" aria-hidden="true" />Juntar custo</BotaoSecundario> : undefined}>
      {!m.estrutura.length ? (
        <div className="flex flex-wrap items-center gap-4"><span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM.lilas)}><Building2 className="h-6 w-6" aria-hidden="true" /></span><p className="min-w-0 flex-1 basis-56 text-[15px] text-muted-foreground">Ainda não há custos da casa. Sem eles, a margem parece maior do que é.</p>{abrir ? <BotaoSecundario type="button" onClick={() => abrir({ que: "novo" })}><Plus className="h-4 w-4" aria-hidden="true" />Juntar o primeiro</BotaoSecundario> : null}</div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Linhas l={m.estrutura} vezes={vezes} tocar={abrir ? (x) => abrir({ que: "linha", linha: x }) : null} soMao />
          <div className={cn(CARTAO, "self-start bg-[hsl(var(--cartao-dentro))] p-5 shadow-none")}>
            <Par n="Estrutura" v={<span className="text-2xl">{euros(m.custoEstrutura)}</span>} />
            {peso !== null ? <p className="mt-1 text-sm text-muted-foreground">{pct(peso)} de todas as avenças</p> : null}
            <p className="mt-4 text-[15px]">{m.porSaber.n ? <>Falta saber a margem de {m.porSaber.n === 1 ? "1 cliente" : `${m.porSaber.n} clientes`} para dizer o que fica no fim.</> : fim >= 0 ? <>Depois de pagar a estrutura ficam <b className="tabular-nums">{euros(fim)}</b>.</> : <>As margens não chegam para a estrutura: faltam <b className="tabular-nums">{euros(-fim)}</b>.</>}</p>
          </div>
        </div>
      )}
    </Quadro>
  );
}
