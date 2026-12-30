// A portaria e concierge pelo modelo da casa: os turnos, os extras, e o preço. As contas chegam da base; quem orçamenta vê o preço e o estado, e
// só a gerência vê o custo, o preço mínimo e a margem.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Moon, Plus, SlidersHorizontal, Sun, Trash2, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useContaPortaria, useDecidirAprovacao, usePedirAprovacao } from "@/hooks/bms/usePortariaBms";
import { cn } from "@/lib/utils";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Campo, Chip, MaisDetalhes, Pastilhas, TOM, Tique, ordem } from "../../pecas";
import { comIva, dinheiro } from "../regrasPercurso";
import { doServico, linhaLivre, minutosDePausa, mudarItem, podeParar, postoNovo, somaHora, textoRotina, type ContaPortaria, type ItemOrc, type Orcamento } from "./contas";
import { BarraMargem, EditorRotina, Numero, Passador, type Mexer } from "./pecasOrcamento";
import { estadoDe, margensDaPortaria, mudarPortaria, pelaMargem, problemaDaPortaria } from "./portaria";

const horas = (h: number) => `${h.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} h`, pc = (f: number) => `${(f * 100).toLocaleString("pt-PT", { maximumFractionDigits: 1 })}%`;
const UTEIS = [1, 2, 3, 4, 5], TODOS = [1, 2, 3, 4, 5, 6, 7];
const TURNOS: readonly { nome: string; hora: string; min: number; dias: number[] }[] = [
  { nome: "Dias úteis, 8h às 20h", hora: "08:00", min: 720, dias: UTEIS }, { nome: "Noites, 20h às 8h", hora: "20:00", min: 720, dias: TODOS }, { nome: "Fim de semana, 8h às 20h", hora: "08:00", min: 720, dias: [6, 7] }, { nome: "24 horas, todos os dias", hora: "00:00", min: 1440, dias: TODOS },
];
const PAUSAS = [30, 45, 60, 90, 120].map((m) => ({ id: String(m), nome: m < 60 ? `${m} min` : m === 90 ? "1h30" : `${m / 60} h` }));
const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

export function PassoPortaria({ negocioId, o, aCalcular, erro, mexer, item, valores }: {
  negocioId: string; /** Já com as contas da base. */ o: Orcamento & { conta: ContaPortaria }; aCalcular: boolean; erro: unknown; mexer: Mexer; item?: string | null; /** Abre os valores da casa; só a gerência. */ valores?: () => void;
}) {
  const [aberta, setAberta] = useState<string | null>(item ?? null), [visto, setVisto] = useState(item);
  if (visto !== item) { setVisto(item); if (item) setAberta(item); }
  const c = o.conta, todas = doServico(o, "concierge"), postos = todas.filter((i) => i.tipo === "posto"), extras = todas.filter((i) => i.tipo !== "posto"), { Icone, tom } = ASPETO_SERVICO.concierge;
  // um turno novo começa como os que já lá estão
  const algum = postos.some((i) => i.feriados === true), m = margensDaPortaria(c, o.portaria?.proposto ?? null);
  const juntar = (i: ItemOrc) => { mexer((x) => ({ ...x, itens: [...x.itens, i] })); setAberta(i.id); };
  const turno = (t: (typeof TURNOS)[number]) => juntar({ ...postoNovo(0, "Portaria"), rotina: { freq: "diaria", dias: t.dias, hora: t.hora }, min: t.min, feriados: algum });
  const tirar = (id: string) => mexer((x) => ({ ...x, itens: x.itens.filter((i) => i.id !== id) }));
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-6 w-6" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1"><h3 className="text-2xl font-bold leading-tight">Que turnos são?</h3><p className="text-sm text-muted-foreground">Diz os dias e as horas. O preço faz-se sozinho.</p></div>
        {valores ? <BotaoLigeiro type="button" onClick={valores} aria-label="Valores da casa" className="shrink-0 max-sm:w-11 max-sm:px-0"><SlidersHorizontal className="h-4 w-4" aria-hidden="true" /><span className="max-sm:hidden">Valores da casa</span></BotaoLigeiro> : null}
      </div>
      {m ? <section aria-label="A margem" className={cn(CARTAO, "space-y-1 px-5 py-4")}>
        <BarraMargem valor={m.agora} minima={m.minima - 0.05} maxima={m.maxima} aoMudar={(x) => mexer((y) => pelaMargem(y, c, x))} />
        <p className="text-[15px] font-semibold tabular-nums"><span className={cn("mr-1.5 inline-block rounded-full px-2.5 py-0.5", TOM.lilas)}>{Math.round(m.antes)}%</span>antes de tirar a estrutura</p>
        <p className="text-sm text-muted-foreground">Arrasta e o preço acerta-se. A margem da barra já é depois da estrutura. Abaixo de {Math.ceil(m.minima - 0.05)}% precisa de aprovação. Só a gerência vê isto.</p>
      </section> : null}
      {postos.length ? <ul className="space-y-3">{postos.map((i) => <li key={i.id}><LinhaTurno negocioId={negocioId} o={o} i={i} mexer={mexer} aberta={aberta === i.id} abrir={(v) => setAberta(v ? i.id : null)} marcada={item === i.id} tirar={i.refs.length ? undefined : () => tirar(i.id)} /></li>)}</ul> : null}
      <div role="group" aria-label="Juntar um turno" className="space-y-2">
        <p className="px-1 text-sm font-semibold">{postos.length ? "Juntar um turno" : "Começa por escolher um turno. Depois acertas as horas."}</p>
        <div className="flex flex-wrap gap-2">{TURNOS.map((t) => <BotaoSecundario key={t.nome} type="button" onClick={() => turno(t)}><Plus className="h-4 w-4 shrink-0" aria-hidden="true" />{t.nome}</BotaoSecundario>)}<BotaoLigeiro type="button" onClick={() => juntar({ ...postoNovo(0, "Portaria"), feriados: algum })}><Plus className="h-4 w-4" aria-hidden="true" />Outro horário</BotaoLigeiro></div>
      </div>
      <section aria-label="Extras" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1"><div className="min-w-0"><h4 className="text-lg font-bold">Extras</h4><p className="text-sm text-muted-foreground">Equipamento, telemóvel, software… Escreve o que custa por mês.</p></div><BotaoSecundario type="button" onClick={() => juntar({ ...linhaLivre("concierge", 0), nome: "" })}><Plus className="h-4 w-4" aria-hidden="true" />Extra</BotaoSecundario></div>
        {extras.length ? <ul className="space-y-3">{extras.map((i) => <li key={i.id}><LinhaExtra i={i} mexer={mexer} marcada={item === i.id} tirar={() => tirar(i.id)} /></li>)}</ul> : null}
      </section>
      <Preco negocioId={negocioId} o={o} mexer={mexer} aCalcular={aCalcular} erro={erro} />
      {c.gerencia && c.custos ? <SoGerencia c={c} /> : null}
    </div>
  );
}

function LinhaTurno({ negocioId, o, i, mexer, aberta, abrir, marcada, tirar }: { negocioId: string; o: Orcamento & { conta: ContaPortaria }; i: ItemOrc; mexer: Mexer; aberta: boolean; abrir: (v: boolean) => void; marcada: boolean; tirar?: () => void }) {
  const id = useId(), caixa = useRef<HTMLDivElement>(null), l = o.conta.linhas.find((x) => x.id === i.id), mudar = (d: Partial<ItemOrc>) => mexer((x) => mudarItem(x, i.id, d)), para = minutosDePausa(i), fim = i.rotina && i.min ? somaHora(i.rotina.hora, i.min) : "";
  // só para o turno aberto: a mesma conta com a outra escolha, para dizer o que a hora de almoço pesa
  const outra = useMemo((): Orcamento | null => (aberta && i.incluido && podeParar(i) ? { ...o, portaria: undefined, itens: [{ ...i, almoco: i.almoco === false }] } : null), [aberta, i, o]);
  const comOutra = useContaPortaria(negocioId, outra), peso = l && comOutra.conta && !comOutra.aCalcular ? Math.round(Math.abs(comOutra.conta.tabela - l.tabela) * 100) / 100 : 0, emFeriados = l?.feriado;
  useEffect(() => { if (marcada) caixa.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [marcada]);
  return (
    <div ref={caixa} className={cn("rounded-3xl bg-card shadow-cartao transition-opacity", !i.incluido && "opacity-60", marcada && "ring-[3px] ring-primary")}>
      <div className="flex items-center gap-1.5 p-3 pr-4">
        <button type="button" role="checkbox" aria-checked={i.incluido} aria-label={`Incluir ${i.nome || "este turno"}`} onClick={() => mudar({ incluido: !i.incluido })} className="bms-mola grid h-11 w-11 shrink-0 place-items-center rounded-full">
          <span className={cn("grid h-7 w-7 place-items-center rounded-full", i.incluido ? "bg-primary text-primary-foreground" : "bg-muted")}>{i.incluido ? <Check className="h-4 w-4" aria-hidden="true" /> : null}</span>
        </button>
        <button type="button" aria-expanded={aberta} aria-controls={id} onClick={() => abrir(!aberta)} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl px-1 text-left">
          <span className="min-w-0 flex-1">
            <span className="block break-words text-[15px] font-bold leading-snug">{i.nome || "Turno sem nome"}{i.qtd > 1 ? `, ${i.qtd} pessoas` : ""}</span>
            <span className="block text-sm leading-snug text-muted-foreground">{i.rotina && i.min ? textoRotina({ ...i.rotina, min: i.min }, true) : "Falta o horário"}{para ? ". Pára ao almoço" : ""}{i.feriados ? ". Com feriados" : ""}</span>
          </span>
          {i.incluido ? <span className="shrink-0 text-[15px] font-bold tabular-nums">{l ? dinheiro(l.tabela) : "—"}</span> : null}
          <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-300", aberta && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      {aberta ? (
        <div id={id} className="bms-entra space-y-6 px-5 pb-6 pt-2 sm:px-6">
          <EditorRotina semHora rotulo={`Dias: ${i.nome}`} valor={i.rotina} aoMudar={(r) => mudar({ rotina: r })} />
          <div className="flex flex-wrap items-end gap-x-4 gap-y-4">
            <label className="space-y-2"><span className="block text-sm font-semibold">Entra às</span><Input type="time" value={i.rotina?.hora ?? ""} disabled={!i.rotina} onChange={(e) => { const h = e.target.value; if (!h || !i.rotina) return; mudar({ rotina: { ...i.rotina, hora: h }, min: i.min === 1440 || !fim ? i.min : (minutos(fim) - minutos(h) + 1440) % 1440 || 1440 }); }} className="h-12 w-32 rounded-2xl font-bold" /></label>
            <label className="space-y-2"><span className="block text-sm font-semibold">Sai às</span><Input type="time" value={fim} disabled={!i.rotina} onChange={(e) => { if (e.target.value && i.rotina) mudar({ min: (minutos(e.target.value) - minutos(i.rotina.hora) + 1440) % 1440 || 1440 }); }} className="h-12 w-32 rounded-2xl font-bold" /></label>
            <div className="space-y-2"><span className="block text-sm font-semibold">Pessoas ao mesmo tempo</span><Passador rotulo="Pessoas ao mesmo tempo" valor={i.qtd} aoMudar={(n) => mudar({ qtd: n })} /></div>
          </div>
          <div className="space-y-2">
            {podeParar(i) ? <Tique titulo="Trabalha à hora de almoço" ligado={i.almoco !== false} aoMudar={(v) => mudar({ almoco: v })} ajuda={i.almoco !== false ? "Há sempre alguém no posto." : "Pára para almoçar. Esse tempo não se paga."} peso={peso ? <>{i.almoco !== false ? "+" : "−"}{dinheiro(peso)}<span className="block text-xs font-medium">por mês</span></> : null} /> : null}
            {podeParar(i) && i.almoco === false ? <Pastilhas rotulo="Quanto tempo pára" valor={String(para)} opcoes={PAUSAS} aoMudar={(v) => mudar({ pausa: Number(v) })} className="w-full bg-[hsl(var(--cartao-dentro))] shadow-none" /> : null}
            <Tique titulo="Trabalha nos feriados" ligado={i.feriados === true} aoMudar={(v) => mudar({ feriados: v })} ajuda={i.feriados ? emFeriados === undefined ? "Falta correr o SQL «BMG 67» para o preço contar com isto." : emFeriados ? `${l?.dias_feriado ? `São ${l.dias_feriado.toLocaleString("pt-PT")} feriados: ` : "São "}${dinheiro(emFeriados * 12)} por ano, a dividir por 12 meses.` : "Quem trabalha recebe mais, e o preço sobe para o pagar." : "Nos feriados não vai ninguém."} peso={emFeriados ? <>+{dinheiro(emFeriados)}<span className="block text-xs font-medium">por mês</span></> : null} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id={`${id}n`} rotulo="Nome"><Input id={`${id}n`} value={i.nome} maxLength={200} placeholder="Ex.: Portaria principal" onChange={(e) => mudar({ nome: e.target.value })} className="h-12 font-bold" /></Campo>
            <Campo id={`${id}d`} rotulo="O que inclui, para o cliente ler"><Input id={`${id}d`} value={i.detalhe} maxLength={400} placeholder="Opcional" onChange={(e) => mudar({ detalhe: e.target.value })} className="h-12" /></Campo>
          </div>
          {tirar ? <BotaoLigeiro type="button" onClick={tirar} className="-ml-2"><Trash2 className="h-4 w-4" aria-hidden="true" />Tirar este turno</BotaoLigeiro> : null}
        </div>
      ) : null}
    </div>
  );
}

function LinhaExtra({ i, mexer, marcada, tirar }: { i: ItemOrc; mexer: Mexer; marcada: boolean; tirar: () => void }) {
  const mudar = (d: Partial<ItemOrc>) => mexer((x) => mudarItem(x, i.id, d));
  return (
    <div className={cn("flex flex-wrap items-center gap-2 rounded-3xl bg-card p-3 shadow-cartao", marcada && "ring-[3px] ring-primary")}>
      <Input aria-label="Nome do extra" autoFocus={!i.nome} value={i.nome} maxLength={200} placeholder="Ex.: telemóvel de serviço" onChange={(e) => mudar({ nome: e.target.value })} className="h-11 min-w-0 flex-1 basis-44 font-bold" />
      <span className="flex items-center gap-1 max-sm:w-full max-sm:justify-between"><Numero rotulo={`Custo por mês: ${i.nome || "extra"}`} sufixo="€" valor={i.custo} aoMudar={(n) => mudar({ custo: n })} className="w-32" /><BotaoLigeiro type="button" aria-label={`Tirar ${i.nome || "o extra"}`} onClick={tirar} className="w-11 shrink-0 px-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro></span>
    </div>
  );
}

const Hora = ({ Icone, nome, h }: { Icone: LucideIcon; nome: string; h: number }) => <div className="flex min-w-0 items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] px-4 py-3"><Icone className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0"><span className="block text-lg font-bold leading-tight tabular-nums">{horas(h)}</span><span className="block text-xs text-muted-foreground">{nome}, por mês</span></span></div>;

function Preco({ negocioId, o, mexer, aCalcular, erro }: { negocioId: string; o: Orcamento & { conta: ContaPortaria }; mexer: Mexer; aCalcular: boolean; erro: unknown }) {
  const id = useId(), c = o.conta, p = o.portaria, e = estadoDe(c), proposto = p?.proposto ?? null, diferenca = Math.round((c.tabela - c.final) * 100) / 100;
  return (
    <section aria-label="O preço" aria-busy={aCalcular} className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-lg font-bold">O preço</h4><span role="status">{aCalcular ? <Chip>A fazer as contas…</Chip> : <Chip tom={e.tom}>{e.texto}</Chip>}</span></div>
      {erro ? <p role="alert" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.alerta)}>Não foi possível fazer as contas. {mensagemErro(erro)}</p> : null}
      <div className="grid grid-cols-2 gap-2"><Hora Icone={Sun} nome="De dia" h={c.horas_dia} /><Hora Icone={Moon} nome="De noite" h={c.horas_noite} /></div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><span className="text-[15px] font-semibold">Preço de tabela</span><span className="text-2xl font-bold tabular-nums">{dinheiro(c.tabela)}</span></div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3"><label htmlFor={`${id}p`} className="min-w-0 flex-1 basis-40 text-[15px] font-semibold">Preço que propomos<span className="block text-sm font-medium text-muted-foreground">{proposto == null ? "O de tabela. Escreve por cima para mudar." : diferenca > 0 ? `${dinheiro(diferenca)} abaixo da tabela` : diferenca < 0 ? `${dinheiro(-diferenca)} acima da tabela` : "Igual ao de tabela"}</span></label><Numero id={`${id}p`} rotulo="Preço que propomos" sufixo="€" fixo={proposto != null} vazio={String(c.tabela).replace(".", ",")} valor={proposto} aoMudar={(n) => mexer((x) => mudarPortaria(x, { proposto: n || null }))} className="w-40 [&_input]:h-14 [&_input]:text-xl md:[&_input]:text-xl" /></div>
        {proposto != null ? <BotaoLigeiro type="button" onClick={() => mexer((x) => mudarPortaria(x, { proposto: null }))} className="-ml-2">Usar o preço de tabela</BotaoLigeiro> : null}
      </div>
      {c.desconto ? <Campo id={`${id}m`} rotulo="Motivo do desconto"><Textarea id={`${id}m`} rows={2} maxLength={1000} value={p?.motivo ?? ""} placeholder="Ex.: contrato de dois anos" onChange={(x) => mexer((y) => mudarPortaria(y, { motivo: x.target.value }))} /></Campo> : null}
      <Aprovar negocioId={negocioId} o={o} aCalcular={aCalcular || !!erro} />
      <div className="overflow-hidden rounded-3xl bg-secondary text-secondary-foreground">
        <table className="w-full text-right text-sm tabular-nums"><thead><tr><td className="px-4 pt-4" /><th scope="col" className="px-2 pt-4 font-semibold">Por mês</th><th scope="col" className="px-4 pt-4 font-semibold">Por ano</th></tr></thead>
          <tbody><tr><th scope="row" className="px-4 py-2 text-left font-semibold">Sem IVA</th><td className="px-2 text-base font-bold">{dinheiro(c.final)}</td><td className="px-4 text-base font-bold">{dinheiro(c.final * 12)}</td></tr><tr><th scope="row" className="px-4 pb-4 text-left font-semibold">{o.iva_taxa ? `Com IVA a ${o.iva_taxa}%` : "Isento de IVA"}</th><td className="px-2 pb-4">{dinheiro(comIva(c.final, o.iva_taxa))}</td><td className="px-4 pb-4">{dinheiro(comIva(c.final * 12, o.iva_taxa))}</td></tr></tbody></table>
      </div>
    </section>
  );
}

function Aprovar({ negocioId, o, aCalcular }: { negocioId: string; o: Orcamento & { conta: ContaPortaria }; aCalcular: boolean }) {
  const c = o.conta, pedir = usePedirAprovacao(), decidir = useDecidirAprovacao(), [nota, setNota] = useState(""), a = c.pedido, ocupado = aCalcular || pedir.isPending || decidir.isPending, falta = (o.portaria?.motivo.trim().length ?? 0) < 3 || !!problemaDaPortaria({ ...o, conta: { ...c, estado: "pode", desconto: false } });
  if (c.estado === "bloqueado") return <p role="alert" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.alerta)}>Este preço está abaixo do que nos custa. Não pode ser enviado nem aprovado.</p>;
  if (c.estado !== "aprovacao") return null;
  if (a?.aprovado) return <p className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.ok)}>{a.decidido_nome ?? "A gerência"} aprovou este preço{a.nota ? `: ${a.nota}` : "."}</p>;
  const erro = pedir.error ?? decidir.error;
  return (
    <div className={cn("bms-entra space-y-3 rounded-3xl px-5 py-4", a?.aprovado === false ? TOM.alerta : TOM.aviso)}>
      <p className="text-sm font-semibold">{a?.aprovado === false ? `${a.decidido_nome ?? "A gerência"} não aprovou${a.nota ? `: ${a.nota}` : " este preço."} Muda o preço ou os turnos.` : a ? c.gerencia ? `${a.pedido_nome ?? "Alguém da equipa"} pede para vender a este preço: ${a.motivo}` : "O pedido já seguiu. Assim que a gerência decidir, aparece aqui." : c.gerencia ? "Está abaixo do preço mínimo. Podes aprová-lo." : "Este preço precisa do sim da gerência antes de seguir para o cliente."}</p>
      {a && a.aprovado === null && c.gerencia ? <>
        <Input aria-label="Nota para quem pediu" value={nota} maxLength={1000} placeholder="Nota para quem pediu (opcional)" onChange={(e) => setNota(e.target.value)} className="h-11" />
        <div className="flex flex-wrap gap-2"><BotaoPrincipal seta={false} type="button" disabled={ocupado} onClick={() => decidir.mutate({ id: a.id, sim: true, nota })}>Aprovar</BotaoPrincipal><BotaoSecundario type="button" disabled={ocupado} onClick={() => decidir.mutate({ id: a.id, sim: false, nota })}>Não aprovar</BotaoSecundario></div>
      </> : !a || (a.aprovado === false && !c.gerencia) ? a ? null : <><BotaoPrincipal seta={false} type="button" disabled={ocupado || falta} onClick={() => pedir.mutate({ negocioId, o })}>{c.gerencia ? "Aprovar este preço" : "Pedir aprovação"}</BotaoPrincipal>{falta ? <p className="text-sm">Primeiro escreve o motivo do desconto e completa os turnos.</p> : null}</> : null}
      {erro ? <p role="alert" className="text-sm font-semibold">{mensagemErro(erro)}</p> : null}
    </div>
  );
}

/** O que só a gerência vê. Nunca segue para o cliente. */
function SoGerencia({ c }: { c: ContaPortaria }) {
  const k = c.custos!, [mais, setMais] = useState(false);
  const cartoes = [{ nome: "Custo direto", v: dinheiro(k.custo), tom: "neutro" }, { nome: "Estrutura", v: dinheiro(k.estrutura), tom: "lilas" }, { nome: "Margem", v: dinheiro(k.margem), nota: `${pc(k.margem_pct)} do preço`, mais: `${pc((k.margem + k.estrutura) / c.final)} antes da estrutura`, tom: k.margem < 0 ? "alerta" : c.estado === "aprovacao" ? "aviso" : "ok" }, { nome: "Preço mínimo", v: dinheiro(k.minimo), tom: "azul" }] as const;
  return (
    <section aria-label="Só para a gerência" className={cn(CARTAO, "space-y-4 p-5 sm:p-6")}>
      <div><h4 className="text-lg font-bold">Só para a gerência</h4><p className="text-sm text-muted-foreground">Quem orçamenta não vê isto, e o cliente também não.</p></div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">{cartoes.map((x, i) => <div key={x.nome} style={ordem(i)} className={cn("bms-entra min-w-0 rounded-3xl px-4 py-3", TOM[x.tom])}><dt className="text-sm font-semibold">{x.nome}</dt><dd className="text-lg font-bold leading-tight tabular-nums">{x.v}</dd>{"nota" in x ? <dd className="text-sm font-semibold">{x.nota}</dd> : null}{"mais" in x ? <dd className="text-sm">{x.mais}</dd> : null}</div>)}</dl>
      <MaisDetalhes rotulo="De onde vem o custo" aberto={mais} aoMudar={setMais}><ul className="divide-y divide-border/60 text-[15px]">{([["Horas de trabalho", k.horas], ["Acréscimo da noite", k.noite], ["Feriados trabalhados", k.feriados], ["Extras", k.extras]] as const).map(([n, v]) => <li key={n} className="flex items-baseline justify-between gap-3 py-2.5"><span>{n}</span><span className="font-bold tabular-nums">{dinheiro(v)}</span></li>)}</ul></MaisDetalhes>
    </section>
  );
}
