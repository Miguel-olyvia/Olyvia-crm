// A proposta como o cliente a vai ver, mas editável no sítio: escreve-se por cima dos textos e dos valores e arrastam-se as partes e as linhas.
// Os custos e as margens são uma camada só da equipa, que se liga e desliga; nunca seguem com a proposta.
import { useId, useState } from "react";
import { ChevronDown, Pencil, Plus, Trash2, TrendingUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, BotaoSecundario, CARTAO, Pastilhas } from "../../pecas";
import { BlocoValor, CabecaServico, Capa, LinhaDoDocumento, type ValorDaProposta } from "../DocumentoProposta";
import { dinheiro, type BlocoDocumento } from "../regrasPercurso";
import { Ordenavel, Peca, PegaArrastar } from "./Arrastar";
import { custoDe, descricaoAutomatica, incluidos, itemPublico, mudarItem, novoId, ordenarItens, precoDe, repartir, resumir, textoRotina, type Orcamento } from "./contas";
import { ChipMargem, Numero, type Mexer } from "./pecasOrcamento";
import { descricaoDoTrabalho, linhasDoTrabalho, mudarUnico, tituloDoTrabalho, unicoAtivo } from "./unico";
import { mudarPortaria } from "./portaria";
import { useVeCustos } from "./veCustos";

const MUITAS = 8;
const NO_SITIO = "rounded-xl border-0 bg-transparent px-2 shadow-none hover:bg-muted focus-visible:bg-muted";
const IDEIAS = ["Quem somos", "A nossa equipa", "Como trabalhamos", "Porquê connosco"] as const;
const PRECOS = [{ id: "itens", nome: "Valor de cada linha" }, { id: "servicos", nome: "Só o de cada serviço" }] as const;
const GENTE = [{ id: "sim", nome: "Mostrar técnicos e horas" }, { id: "nao", nome: "Só o preço" }] as const;

export interface FolhaDaProposta { semente: string; cliente: string; edificio: string | null; hoje: string; valor: ValorDaProposta }

export function PassoDocumento({ o, mexer, folha, resposta, irPara, item }: { o: Orcamento; mexer: Mexer; folha: FolhaDaProposta; /** Responde-se a um pedido do cliente. */ resposta: boolean; irPara: (p: Servico | "linhas" | "equipa" | "material", item?: string) => void; item?: string | null }) {
  const id = useId(), ve = useVeCustos(), [custos, setCustos] = useState(false), [novo, setNovo] = useState<string | null>(null);
  const u = unicoAtivo(o) ? o.unico : null, linhas = unicoAtivo(o) ? linhasDoTrabalho(o) : [];
  const blocos = o.documento.blocos, porBloco = (b: BlocoDocumento) => (b.tipo === "servico" ? SERVICOS.find((s) => s.id === b.servico)!.nome : b.tipo === "texto" ? b.titulo || "Texto" : b.tipo === "valor" ? "O valor" : "As condições");
  const mudarBlocos = (f: (l: BlocoDocumento[]) => BlocoDocumento[]) => mexer((x) => ({ ...x, documento: { ...x.documento, blocos: f(x.documento.blocos) } }));
  function juntarTexto(titulo: string) {
    const b: BlocoDocumento = { id: novoId("t"), tipo: "texto", titulo, texto: "" };
    // antes do valor: primeiro diz-se quem somos e o que se faz, depois quanto custa
    mudarBlocos((l) => { const k = l.findIndex((x) => x.tipo === "valor"); return [...l.slice(0, k), b, ...l.slice(k)]; });
    setNovo(b.id);
  }
  const cabeca = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0 flex-1 basis-64"><h3 className="text-2xl font-bold leading-tight">A proposta</h3><p className="text-sm text-muted-foreground">Escreve por cima do que quiseres mudar e arrasta para trocar a ordem.</p></div>
      <div className={cn("flex flex-wrap gap-2", (u || !ve || (o.conta && o.servicos.length === 1)) && "hidden")}>
        <BotaoSecundario type="button" aria-pressed={custos} onClick={() => setCustos((v) => !v)}><TrendingUp className="h-4 w-4" aria-hidden="true" />{custos ? "Esconder margens" : "Ver margens"}</BotaoSecundario>
      </div>
    </div>
  );
  return (
    <div className="space-y-4">
      {cabeca}
      {u ? <Pastilhas rotulo="O que vê o cliente" valor={u.mostrarGente ? "sim" : "nao"} opcoes={GENTE} aoMudar={(v: "sim" | "nao") => mexer((x) => mudarUnico(x, (y) => ({ ...y, mostrarGente: v === "sim" })))} className="w-full" /> : <Pastilhas rotulo="Que valores vê o cliente" valor={o.documento.precos} opcoes={PRECOS} aoMudar={(v: "itens" | "servicos") => mexer((x) => ({ ...x, documento: { ...x.documento, precos: v } }))} className="w-full" />}
      <Capa
        semente={folha.semente} cima={<>BMG Services para {folha.cliente}</>} baixo={<>{folha.edificio && folha.edificio !== o.titulo ? `${folha.edificio}` : "Hoje"}</>}
        titulo={<Input aria-label="Título da proposta" value={u ? tituloDoTrabalho(u) : o.titulo} maxLength={200} onChange={(e) => mexer((x) => (u ? mudarUnico(x, (y) => ({ ...y, titulo: e.target.value })) : { ...x, titulo: e.target.value }))} className="-ml-3 h-auto min-h-12 rounded-2xl border-0 !bg-white/15 px-3 py-1.5 text-2xl font-bold text-primary-foreground shadow-none sm:text-3xl md:text-3xl" />}
      />
      <section className={cn(CARTAO, "p-4 sm:p-5")}>
        <label htmlFor={`${id}m`} className="text-[15px] font-bold">{resposta ? "O que respondes ao cliente?" : "Mensagem para o cliente"}</label>
        <Textarea id={`${id}m`} rows={2} maxLength={2000} value={o.mensagem} onChange={(e) => mexer((x) => ({ ...x, mensagem: e.target.value }))} placeholder={resposta ? u ? "Ex.: mudámos para o dia que pediu." : "Ex.: baixámos para duas limpezas por semana, como pediu." : "Aqui está a nossa proposta. Veja com calma e aceite quando quiser."} className="mt-1.5" />
      </section>
      <Ordenavel ids={blocos.map((b) => b.id)} nomes={(x) => { const b = blocos.find((y) => y.id === x); return b ? porBloco(b) : "parte"; }} aoOrdenar={(ids) => mudarBlocos((l) => ids.map((x) => l.find((b) => b.id === x)!).filter(Boolean))}>
        <ul className="space-y-3">
          {blocos.map((b) => (
            <Peca key={b.id} id={b.id}>
              <div className={cn("flex items-start gap-0.5 rounded-[1.75rem]", b.tipo !== "valor" && cn(CARTAO, "py-3 pl-1 pr-3 sm:py-5 sm:pl-2 sm:pr-5"))}>
                <PegaArrastar nome={porBloco(b)} className={b.tipo === "valor" ? "mt-3" : "mt-0.5"} />
                <div className="min-w-0 flex-1">
                  {b.tipo === "servico" && u ? (() => { const l = linhas.find((x) => x.servico === b.servico); return l ? (
                    <div className="space-y-2">
                      <CabecaServico cada={null} servico={b.servico} valor={dinheiro(l.valor)} texto={<Input aria-label={`O que inclui: ${porBloco(b)}`} value={u.descricoes[b.servico] ?? descricaoDoTrabalho(u, b.servico)} maxLength={500} onChange={(e) => mexer((x) => mudarUnico(x, (y) => ({ ...y, descricoes: { ...y.descricoes, [b.servico]: e.target.value } })))} className={cn(NO_SITIO, "-ml-2 h-11 text-sm text-muted-foreground")} />} />
                      <ul className="divide-y divide-border/60">{(l.itens ?? []).map((i, k) => <li key={k} className="flex items-center gap-2"><div className="min-w-0 flex-1"><LinhaDoDocumento servico={b.servico} i={i} /></div><BotaoLigeiro type="button" aria-label={`Mudar: ${i.nome}`} onClick={() => irPara(i.ativos.length || /^(Produtos|Equipamento)/.test(i.nome) ? "material" : "equipa")} className="w-11 shrink-0 px-0"><Pencil className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro></li>)}</ul>
                    </div>
                  ) : null; })()
                    : b.tipo === "servico" ? <Servico_ s={b.servico} o={o} mexer={mexer} custos={custos && ve && !(b.servico === "concierge" && o.conta)} irPara={irPara} item={item} />
                    : b.tipo === "valor" ? <div className="relative"><BlocoValor v={folha.valor} /><BotaoLigeiro type="button" onClick={() => irPara("linhas")} aria-label="Mudar o valor, a cobrança e as datas" className="absolute right-3 top-3 bg-card"><Pencil className="h-4 w-4" aria-hidden="true" />Mudar</BotaoLigeiro></div>
                    : b.tipo === "condicoes" ? (
                      <div><label htmlFor={`${id}c`} className="block px-2 pt-2 text-lg font-bold">Condições</label><p className="px-2 pb-2 text-sm text-muted-foreground">Passam para o contrato tal como estão.</p><Textarea id={`${id}c`} rows={8} maxLength={20000} value={u ? u.condicoes : o.condicoes} onChange={(e) => mexer((x) => (u ? mudarUnico(x, (y) => ({ ...y, condicoes: e.target.value })) : { ...x, condicoes: e.target.value }))} /></div>
                    ) : (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1">
                          <Input aria-label="Título do texto" autoFocus={novo === b.id && !b.titulo} value={b.titulo} maxLength={200} placeholder="Título" onChange={(e) => mudarBlocos((l) => l.map((y) => (y.id === b.id ? { ...b, titulo: e.target.value } : y)))} className={cn(NO_SITIO, "h-11 text-lg font-bold md:text-lg")} />
                          <BotaoLigeiro type="button" aria-label={`Tirar: ${porBloco(b)}`} onClick={() => mudarBlocos((l) => l.filter((y) => y.id !== b.id))} className="w-11 px-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro>
                        </div>
                        <Textarea aria-label={`Texto: ${porBloco(b)}`} autoFocus={novo === b.id && !!b.titulo} rows={3} maxLength={5000} value={b.texto} placeholder="Escreve aqui. Se ficar vazio, não aparece ao cliente." onChange={(e) => mudarBlocos((l) => l.map((y) => (y.id === b.id ? { ...b, texto: e.target.value } : y)))} />
                      </div>
                    )}
                </div>
              </div>
            </Peca>
          ))}
        </ul>
      </Ordenavel>
      {blocos.length < 20 ? (
        <div role="group" aria-label="Juntar um texto" className="flex flex-wrap gap-2">
          <BotaoSecundario type="button" onClick={() => juntarTexto("")}><Plus className="h-4 w-4" aria-hidden="true" />Texto</BotaoSecundario>
          {IDEIAS.filter((t) => !blocos.some((b) => b.tipo === "texto" && b.titulo === t)).map((t) => <BotaoLigeiro key={t} type="button" onClick={() => juntarTexto(t)}><Plus className="h-4 w-4" aria-hidden="true" />{t}</BotaoLigeiro>)}
        </div>
      ) : null}
    </div>
  );
}

function Servico_({ s, o, mexer, custos, irPara, item }: { s: Servico; o: Orcamento; mexer: Mexer; custos: boolean; irPara: (p: Servico, item?: string) => void; item?: string | null }) {
  const l = incluidos(o, s), r = resumir(o, l), nome = SERVICOS.find((x) => x.id === s)!.nome, casa = s === "concierge" && !!o.conta;
  // com muitas linhas o serviço fecha-se, para se poder arrastar inteiro
  const [aberto, setAberto] = useState(l.length <= MUITAS || l.some((i) => i.id === item));
  return (
    <div className="space-y-2">
      <CabecaServico
        servico={s} valor={<Numero rotulo={`Total por mês: ${nome}`} sufixo="€" valor={r.semPreco === r.n ? null : r.preco} aoMudar={(n) => { if (n) mexer((x) => (casa ? mudarPortaria(x, { proposto: n }) : repartir(x, incluidos(x, s), n))); }} className="w-28 sm:w-32 [&_input]:text-lg" />}
        texto={<Input aria-label={`O que inclui: ${nome}`} value={o.descricoes[s] ?? descricaoAutomatica(o, s)} maxLength={500} onChange={(e) => mexer((x) => ({ ...x, descricoes: { ...x.descricoes, [s]: e.target.value } }))} onBlur={(e) => { if (!e.target.value.trim()) mexer((x) => { const { [s]: _, ...d } = x.descricoes; return { ...x, descricoes: d }; }); }} className={cn(NO_SITIO, "-ml-2 h-11 text-sm text-muted-foreground")} />}
      />
      {custos ? <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><ChipMargem custo={r.semCusto ? null : r.custo} preco={r.preco} />Custa {dinheiro(r.custo)} e ficam {dinheiro(r.preco - r.custo)}</p> : null}
      {l.length > MUITAS ? <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)} className="bms-mola flex min-h-11 w-full items-center justify-between rounded-full bg-[hsl(var(--botao-suave))] px-4 text-sm font-bold"><span>{l.length} linhas</span><span className="inline-flex items-center gap-1 text-primary">{aberto ? "Fechar" : "Ver e mudar"}<ChevronDown className={cn("h-4 w-4 transition-transform", aberto && "rotate-180")} aria-hidden="true" /></span></button> : null}
      {aberto ? <Ordenavel ids={l.map((i) => i.id)} nomes={(x) => l.find((i) => i.id === x)?.nome ?? "linha"} aoOrdenar={(ids) => mexer((x) => ordenarItens(x, ids))}>
        <ul className="divide-y divide-border/60">
          {l.map((i) => {
            const c = custoDe(o, i), p = precoDe(o, i), pub = itemPublico(o, i, "itens"), rotina = [pub.detalhe, textoRotina(pub, i.tipo === "posto")].filter(Boolean).join(" · ");
            return (
              <Peca key={i.id} id={i.id}>
                <div className={cn("flex flex-wrap items-center gap-x-1 rounded-2xl bg-card py-1.5", item === i.id && "ring-[3px] ring-primary")}>
                  <PegaArrastar nome={i.nome} className="-ml-2" />
                  <div className="min-w-0 flex-1 basis-32">
                    <Input aria-label="Nome da linha" value={i.nome} maxLength={200} onChange={(e) => mexer((x) => mudarItem(x, i.id, { nome: e.target.value }))} className={cn(NO_SITIO, "h-11 text-[15px] font-bold")} />
                    <button type="button" onClick={() => irPara(s, i.id)} className="block min-h-9 w-full rounded-xl px-2 text-left text-sm leading-snug text-muted-foreground hover:text-foreground">{rotina || "Sem rotina"}<Pencil className="ml-1.5 inline h-3 w-3" aria-hidden="true" /><span className="sr-only">Mudar a rotina de {i.nome}</span></button>
                  </div>
                  {custos ? <span className="flex shrink-0 flex-col items-end gap-1 px-1"><ChipMargem custo={c} preco={p} /><span className="text-xs tabular-nums text-muted-foreground">{c == null ? "" : `custa ${dinheiro(c)}`}</span></span> : null}
                  {casa ? <span className="shrink-0 px-3 font-bold tabular-nums">{p == null ? "—" : dinheiro(p)}</span> : <Numero rotulo={`Preço de ${i.nome}`} sufixo="€" fixo={i.preco != null} valor={p} aoMudar={(n) => mexer((x) => mudarItem(x, i.id, { preco: n }))} className="w-28 shrink-0" />}
                  <BotaoLigeiro type="button" aria-label={`Tirar ${i.nome} da proposta`} onClick={() => mexer((x) => mudarItem(x, i.id, { incluido: false }))} className="w-11 shrink-0 px-0 max-sm:hidden"><Trash2 className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro>
                </div>
              </Peca>
            );
          })}
        </ul>
      </Ordenavel> : null}
    </div>
  );
}
