// As ferramentas do Controlo de Gestão (24/12/2026): simular outros preços e custos (nada se grava), perguntar e apresentar em ecrã inteiro.
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, RotateCcw, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, TOM, ordem } from "../pecas";
import { procurar } from "../vercomo/regrasVerComo";
import { custoTexto, margemPorSaber, margemTexto, type Conta } from "./contasGestao";
import { Contar, inteiro, pct } from "./pecasGestao";
import { SEM_SIMULAR, aSimular, type Pergunta, type Separador, type Simulacao } from "./pulsoGestao";

const MANDOS: readonly { id: keyof Simulacao; nome: string; explica: string; de: number; ate: number }[] = [
  { id: "preco", nome: "Preço das avenças", explica: "Subir ou descer o que os clientes pagam", de: -20, ate: 30 },
  { id: "custo", nome: "Custo por hora", explica: "Um aumento de ordenados, por exemplo", de: -20, ate: 30 },
  { id: "tempo", nome: "Tempo de cada serviço", explica: "Fazer o mesmo em mais ou menos tempo", de: -30, ate: 30 },
];
const sinal = (n: number): string => (n > 0 ? `+${n} %` : n < 0 ? `−${-n} %` : "Igual");

export function Simulador({ s, mudar, antes, depois, fechar, nota }: { /** De onde vêm estas contas, quando não são as do mês. */ nota?: string; s: Simulacao; mudar: (s: Simulacao) => void; antes: Conta; depois: Conta; fechar: () => void }) {
  const sabe = !margemPorSaber(antes) && !margemPorSaber(depois), dif = depois.margem - antes.margem;
  return (
    <section aria-label="Simular" className={cn(CARTAO, "bms-entra p-5 sm:p-6")}>
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-xl font-semibold">E se…</h2><p className="text-sm text-muted-foreground">Mexe nos comandos e todo o painel muda contigo. Nada fica gravado.</p></div>
        <button type="button" aria-label="Fechar o simulador" onClick={fechar} className="bms-mola grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-muted"><X className="h-5 w-5" aria-hidden="true" /></button>
      </div>
      <div className="mt-4 grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          {MANDOS.map((c) => (
            <label key={c.id} className="block">
              <span className="flex items-baseline justify-between gap-3"><span className="font-bold">{c.nome}</span><span className={cn("rounded-full px-3 py-1 text-sm font-bold tabular-nums", s[c.id] ? "bg-primary text-primary-foreground" : "bg-muted")}>{sinal(s[c.id])}</span></span>
              <span className="block text-sm text-muted-foreground">{c.explica}</span>
              <input type="range" min={c.de} max={c.ate} step={1} value={s[c.id]} aria-label={c.nome} aria-valuetext={sinal(s[c.id])} onChange={(e) => mudar({ ...s, [c.id]: Number(e.target.value) })} className="h-11 w-full cursor-pointer accent-[#4462FF]" />
            </label>
          ))}
        </div>
        <div className={cn("flex flex-col justify-center gap-3 rounded-3xl p-5", !sabe || !aSimular(s) ? "bg-[hsl(var(--cartao-dentro))]" : dif >= 0 ? TOM.ok : TOM.alerta)}>
          {([["Receita", inteiro(antes.receita), inteiro(depois.receita)], ["Custo", custoTexto(antes, inteiro), custoTexto(depois, inteiro)], ["Margem", margemTexto(antes, inteiro), margemTexto(depois, inteiro)]] as const).map(([n, a, b]) => <p key={n} className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-semibold">{n}</span><span className="tabular-nums"><span className="text-sm opacity-80">{a}</span> <ArrowRight className="inline h-3.5 w-3.5" aria-label="passa a" /> <b className="text-lg">{b}</b></span></p>)}
          {nota ? <p className="text-sm">{nota}</p> : null}
          <p className="text-lg font-bold" aria-live="polite">{!sabe ? antes.semTrabalho ? "Ainda não há serviços registados neste mês: a margem está por saber." : "Falta o custo de algum serviço para se saber a margem." : !aSimular(s) ? "Ainda não mexeste em nada." : <>{dif >= 0 ? "Sobram mais " : "Sobram menos "}<Contar valor={Math.abs(dif)} escreve={inteiro} /> por mês{depois.percentagem === null ? "" : ` (${pct(depois.percentagem)})`}</>}</p>
          <BotaoSecundario type="button" disabled={!aSimular(s)} onClick={() => mudar(SEM_SIMULAR)} className="self-start bg-card"><RotateCcw className="h-4 w-4" aria-hidden="true" />Repor</BotaoSecundario>
        </div>
      </div>
    </section>
  );
}

/** Diz que os números são de uma experiência: só com o simulador mexido. */
const Aviso = ({ className }: { className?: string }) => <span className={cn("inline-flex rounded-full px-3 py-1 text-sm font-bold", TOM.lilas, className)}>Simulação</span>;

export function Perguntar({ perguntas, clientes, ir, fechar, simulado }: { simulado?: boolean; perguntas: readonly Pergunta[]; clientes: readonly { id: string; nome: string }[]; ir: (s: Separador) => void; fechar: () => void }) {
  const [texto, setTexto] = useState(""), [aberta, setAberta] = useState<string | null>(null);
  const l = procurar(perguntas, texto, (p) => [p.pergunta, p.resposta]), nomes = texto.trim().length > 1 ? procurar(clientes, texto, (c) => [c.nome]).slice(0, 6) : [];
  return (
    <JanelaForm titulo="Perguntar" descricao="Escolhe uma pergunta, ou escreve o nome de um cliente." erro={null} aGravar={false} aoSubmeter={() => { if (l[0]) setAberta(l[0].id); }} fechar={fechar} semGravar larga>
      <div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input autoFocus value={texto} onChange={(e) => { setTexto(e.target.value); setAberta(null); }} aria-label="Procurar uma pergunta ou um cliente" placeholder="Quem dá prejuízo?" className="h-12 rounded-full pl-11 text-base" /></div>
      {simulado ? <p className="flex flex-wrap items-center gap-2 text-[15px] text-muted-foreground"><Aviso />As respostas usam os valores que estás a experimentar.</p> : null}
      <ul className="space-y-2">
        {l.map((p, i) => {
          const sim = aberta === p.id || (l.length === 1 && !!texto);
          return (
            <li key={p.id} className={cn(CARTAO, "bms-entra overflow-hidden")} style={ordem(i)}>
              <button type="button" aria-expanded={sim} onClick={() => setAberta(sim ? null : p.id)} className="flex min-h-12 w-full items-center justify-between gap-3 px-5 py-2.5 text-left font-bold">{p.pergunta}<ArrowRight className={cn("h-4 w-4 shrink-0 text-primary transition-transform", sim && "rotate-90")} aria-hidden="true" /></button>
              {sim ? <div className="bms-entra space-y-2 px-5 pb-4"><p className="text-lg leading-snug">{p.resposta}</p><button type="button" onClick={() => { ir(p.ir); fechar(); }} className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary">Ver onde<ArrowRight className="h-4 w-4" aria-hidden="true" /></button></div> : null}
            </li>
          );
        })}
        {nomes.map((c) => <li key={c.id}><Link to={`/bmg/clientes/${c.id}`} className={cn(CARTAO, "flex min-h-12 items-center justify-between gap-3 px-5 py-2.5 font-bold")}><span className="min-w-0 break-words">{c.nome}</span><span className="shrink-0 text-sm font-semibold text-primary">Abrir a ficha</span></Link></li>)}
      </ul>
      {!l.length && !nomes.length ? <p className="text-[15px] text-muted-foreground">Não encontrei nada com essas palavras.</p> : null}
    </JanelaForm>
  );
}

export interface Folha { id: string; titulo: string; corpo: ReactNode }
/** O modo reunião: uma coisa por ecrã, em grande. As setas do teclado andam; Esc sai. */
export function Reuniao({ folhas, fechar, simulado }: { simulado?: boolean; folhas: readonly Folha[]; fechar: () => void }) {
  const [i, setI] = useState(0), f = folhas[i]!, andar = (n: number) => setI((x) => Math.max(0, Math.min(folhas.length - 1, x + n)));
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { const n = e.key === "ArrowRight" || e.key === "PageDown" ? 1 : e.key === "ArrowLeft" || e.key === "PageUp" ? -1 : 0; if (n) { e.preventDefault(); setI((x) => Math.max(0, Math.min(folhas.length - 1, x + n))); } };
    window.addEventListener("keydown", tecla); return () => window.removeEventListener("keydown", tecla);
  }, [folhas.length]);
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent closeLabel="Sair do modo reunião" className="bms-pagina left-0 top-0 flex h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-background p-0 sm:rounded-none [&>button]:right-3 [&>button]:top-4 [&>button]:grid [&>button]:h-11 [&>button]:w-11 [&>button]:place-items-center [&>button]:rounded-full [&>button]:bg-card [&>button]:shadow-cartao">
        <div aria-hidden="true" className="h-1.5 shrink-0 bg-muted"><div className="h-full rounded-r-full bg-primary transition-[width] duration-500" style={{ width: `${((i + 1) / folhas.length) * 100}%` }} /></div>
        <div className="shrink-0 px-5 pb-2 pr-16 pt-5 sm:px-10"><DialogDescription className="text-sm font-semibold">{i + 1} de {folhas.length}{simulado ? <Aviso className="ml-3" /> : null}</DialogDescription><DialogTitle className="text-2xl font-semibold sm:text-4xl">{f.titulo}</DialogTitle></div>
        <div key={f.id} className="bms-entra min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-10"><div className="mx-auto flex min-h-full max-w-6xl flex-col justify-center">{f.corpo}</div></div>
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 py-4 sm:px-10">
          <BotaoLigeiro type="button" disabled={i === 0} onClick={() => andar(-1)}><ArrowLeft className="h-4 w-4" aria-hidden="true" />Anterior</BotaoLigeiro>
          {i === folhas.length - 1 ? <BotaoPrincipal type="button" onClick={fechar}>Terminar</BotaoPrincipal> : <BotaoPrincipal type="button" onClick={() => andar(1)}>Seguinte<ArrowRight className="h-4 w-4" aria-hidden="true" /></BotaoPrincipal>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
