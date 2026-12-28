// As janelas do mapa de orçamento (28/12/2026): a conta de um cliente, linha a linha e com a origem de cada valor, e o formulário de um custo.
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Building2, Car, Handshake, Package, Pencil, Plus, Shapes, Target, UsersRound, Wrench, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useFornecedores } from "@/hooks/bms/useFornecedoresBms";
import { useApagarCusto, useGravarCusto } from "@/hooks/bms/useMapaOrcamento";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { trabalhaConnosco } from "../fornecedores/areasFornecedor";
import { useGravarJanela } from "../fornecedores/pecasFornecedor";
import { BotaoLigeiro, BotaoSecundario, Campo, Chip, EscolhaCartoes, MaisDetalhes, Pastilhas, TOM, type Tom } from "../pecas";
import { CADA, NOME_ORIGEM, TIPOS_CUSTO, corDoCliente, erroCusto, formCusto, formDaLinha, lerValor, nomeDoTipo, paraOObjetivo, porMes, type Cada, type ClienteMapa, type LinhaMapa, type TipoCusto } from "./mapaOrcamento";
import { Par, inteiro, margemEscrita, pct } from "./pecasGestao";
import { dinheiro } from "../percurso/regrasPercurso";

export type PassoCusto = { que: "novo" } | { que: "linha"; linha: LinhaMapa };
const ICONE: Record<TipoCusto, LucideIcon> = { pessoas: UsersRound, fora: Handshake, consumiveis: Package, equipamento: Wrench, deslocacoes: Car, outro: Shapes };
const TOM_TIPO: Record<TipoCusto, Tom> = { pessoas: "pessego", fora: "lilas", consumiveis: "menta", equipamento: "aviso", deslocacoes: "alerta", outro: "neutro" };
const CARTOES = TIPOS_CUSTO.map((t) => ({ id: t.id as TipoCusto, nome: t.id === "fora" ? "De fora" : t.nome, Icone: ICONE[t.id], tom: TOM_TIPO[t.id] }));

/** Os custos, um por linha. Tocar numa conta automática abre o formulário para escrever o valor certo. */
export function Linhas({ l, tocar, vezes = 1, soMao }: { l: readonly LinhaMapa[]; tocar: ((x: LinhaMapa) => void) | null; vezes?: number; /** Só as escritas à mão se abrem. */ soMao?: boolean }) {
  return (
    <ul className="space-y-1">
      {l.map((x) => {
        const I = ICONE[x.tipo], abre = tocar && (x.custo || !soMao), dentro = (
          <>
            <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[TOM_TIPO[x.tipo]])}><I className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1"><span className="block break-words font-bold leading-snug">{x.nome}</span><span className="block text-sm text-muted-foreground">{nomeDoTipo(x.tipo)}. {NOME_ORIGEM[x.origem]}.</span>{x.nota ? <span className="block break-words text-sm text-muted-foreground">{x.nota}</span> : null}</span>
            <span className="shrink-0 text-right font-bold tabular-nums">{inteiro(x.valor * vezes)}</span>
            {abre ? <Pencil className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
          </>
        );
        return <li key={x.chave}>{abre ? <button type="button" aria-label={`${x.nome}, ${inteiro(x.valor * vezes)}. ${x.custo ? "Mudar" : "Escrever o valor certo"}`} onClick={() => tocar(x)} className="-mx-2 flex min-h-14 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl p-2 text-left hover:bg-muted/60">{dentro}</button> : <div className="flex min-h-14 items-center gap-3 py-2">{dentro}</div>}</li>;
      })}
    </ul>
  );
}

export function JanelaCliente({ c, nome, alvo, hoje, podeEscrever, fechar }: { c: ClienteMapa; nome: string; alvo: number | null; hoje: string; podeEscrever: boolean; fechar: () => void }) {
  const [passo, setPasso] = useState<PassoCusto | null>(null), sabe = c.certeza !== "porsaber", o = paraOObjetivo(c, alvo), base = Math.max(c.avenca, c.custo) || 1;
  if (passo) return <JanelaCusto passo={passo} cliente={{ id: c.id, nome }} hoje={hoje} fechar={fechar} voltar={() => setPasso(null)} />;
  return (
    <JanelaForm etiqueta="Orçamento por mês, sem IVA" titulo={nome} larga semGravar erro={null} aGravar={false} aoSubmeter={fechar} fechar={fechar}
      acaoExtra={<Link to={`/bmg/clientes/${c.id}?sep=contratos`} className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary">Abrir o cliente<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Par n="Avença" v={<span className="text-xl">{inteiro(c.avenca)}</span>} /><Par n={sabe ? "Custo" : "Custo sabido"} v={<span className="text-xl">{inteiro(c.custo)}</span>} /><Par n="Margem" v={<span className="text-xl">{sabe ? inteiro(c.margem) : "Por saber"}</span>} />
        <span className="self-center"><Chip tom={corDoCliente(c, alvo)}>{margemEscrita(c)}</Chip></span>
      </div>
      {c.linhas.length ? <div aria-hidden="true" className="bms-cresce flex h-4 gap-0.5 overflow-hidden rounded-full bg-muted">{c.linhas.map((l) => <span key={l.chave} className="min-w-0.5" style={{ width: `${(l.valor / base) * 100}%`, background: TIPOS_CUSTO.find((t) => t.id === l.tipo)!.cor }} />)}{sabe && c.margem > 0 ? <span className="flex-1 bg-[#4462FF]" /> : null}</div> : null}
      {c.falta.length ? <div className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.aviso)}><p className="font-bold">Para saber a margem falta</p><ul className="mt-1 list-disc pl-5">{[...new Set(c.falta)].map((f) => <li key={f}>{f}</li>)}</ul></div> : null}
      {o ? <div className={cn("flex items-start gap-3 rounded-3xl px-5 py-4 text-[15px]", TOM.azul)}><Target className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><p>Para deixar {pct(alvo!)} de margem, a avença teria de ser <b className="tabular-nums">{dinheiro(o.preco)}</b>, mais {dinheiro(o.subir)}. Ou custar menos {dinheiro(o.cortar)} por mês.</p></div> : null}
      <section aria-label="O que custa" className="space-y-2">
        <h3 className="text-lg font-semibold">O que custa</h3>
        {c.linhas.length ? <Linhas l={c.linhas} tocar={podeEscrever ? (linha) => setPasso({ que: "linha", linha }) : null} /> : <p className="text-[15px] text-muted-foreground">Ainda não há nada escrito.</p>}
        {podeEscrever && c.linhas.some((l) => !l.custo) ? <p className="text-sm text-muted-foreground">As contas automáticas mudam sozinhas. Toca numa para escrever o valor certo no lugar dela.</p> : null}
      </section>
      {podeEscrever ? <BotaoSecundario type="button" className="w-full" onClick={() => setPasso({ que: "novo" })}><Plus className="h-4 w-4" aria-hidden="true" />Juntar um custo</BotaoSecundario> : null}
    </JanelaForm>
  );
}

type Para = Servico | "todos";
export function JanelaCusto({ passo, cliente, hoje, fechar, voltar }: { passo: PassoCusto; /** Sem cliente é da estrutura da casa. */ cliente: { id: string; nome: string } | null; hoje: string; fechar: () => void; voltar?: () => void }) {
  const linha = passo.que === "linha" ? passo.linha : null, custo = linha?.custo ?? null, sair = voltar ?? fechar;
  const [f, setF] = useState(() => (linha ? formDaLinha(linha, hoje) : formCusto(null, hoje, cliente ? "fora" : "pessoas"))), muda = (x: Partial<typeof f>) => setF((a) => ({ ...a, ...x }));
  const gravarC = useGravarCusto(), apagar = useApagarCusto(), { erro, aGravar, gravar } = useGravarJanela(sair), [certo, setCerto] = useState(false), [mais, setMais] = useState(!!f.ate || !!f.notas);
  const fora = useFornecedores({ ativo: f.tipo === "fora" }), empresas = fora.data?.fornecedores ?? [], v = lerValor(f.valor), tipo = TIPOS_CUSTO.find((t) => t.id === f.tipo)!;
  return (
    <JanelaForm etiqueta={cliente?.nome ?? "Estrutura da casa"} titulo={custo ? "Mudar o custo" : linha ? "Escrever o valor certo" : "Juntar um custo"} descricao={linha && !custo ? "Passa a valer no lugar da conta automática." : undefined} erro={erro} aGravar={aGravar} fechar={fechar} voltar={voltar}
      aoSubmeter={() => gravar(erroCusto(f), () => gravarC.mutateAsync({ id: custo?.id ?? null, cliente: cliente?.id ?? null, form: f }))}
      acaoExtra={custo ? certo ? <BotaoLigeiro type="button" className="text-destructive" disabled={apagar.isPending} onClick={() => void apagar.mutateAsync(custo.id).then(sair, () => setCerto(false))}>Apagar mesmo</BotaoLigeiro> : <BotaoLigeiro type="button" onClick={() => setCerto(true)}>Apagar</BotaoLigeiro> : undefined}>
      <div className="space-y-2"><EscolhaCartoes rotulo="Tipo de custo" opcoes={CARTOES} escolhido={(id) => f.tipo === id} aoTocar={(id) => muda({ tipo: id as TipoCusto })} /><p className="pl-1 text-sm text-muted-foreground">{tipo.ajuda}.</p></div>
      {f.tipo === "fora" && empresas.length ? (
        <Campo id="c-fornecedor" rotulo="Fornecedor"><select id="c-fornecedor" value={f.fornecedor_id ?? ""} onChange={(e) => { const x = empresas.find((y) => y.id === e.target.value); muda({ fornecedor_id: x?.id ?? null, ...(x && !f.nome.trim() ? { nome: x.nome } : {}) }); }} className="h-11 w-full cursor-pointer rounded-xl border border-input bg-background px-3 text-base">
          <option value="">Sem fornecedor</option>
          {([["Trabalham connosco", true], ["Na lista", false]] as const).map(([g, sim]) => { const l = empresas.filter((x) => trabalhaConnosco(x) === sim); return l.length ? <optgroup key={g} label={g}>{l.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</optgroup> : null; })}</select></Campo>
      ) : null}
      {fora.error && f.tipo === "fora" ? <p role="alert" className="text-sm text-destructive">Não foi possível ler os fornecedores. O custo grava-se na mesma, sem escolher nenhum.</p> : null}
      <Campo id="c-nome" rotulo="O que é"><Input id="c-nome" value={f.nome} maxLength={200} placeholder={tipo.exemplo} onChange={(e) => muda({ nome: e.target.value })} className="h-11" /></Campo>
      <div className="space-y-3">
        <Campo id="c-valor" rotulo="Quanto custa, sem IVA (€)" ajuda={v && f.cada !== "mes" ? `São ${dinheiro(porMes({ valor: v, cada: f.cada }))} por mês.` : undefined}><Input id="c-valor" inputMode="decimal" value={f.valor} maxLength={14} placeholder="0,00" onChange={(e) => muda({ valor: e.target.value })} className="h-11" /></Campo>
        <Pastilhas rotulo="De quanto em quanto tempo" valor={f.cada} opcoes={CADA.map((x) => ({ id: x.id as Cada, nome: x.nome.replace("Por ", "").replace(/^./, (l) => l.toUpperCase()) }))} aoMudar={(cada) => muda({ cada })} />
      </div>
      {cliente ? <div className="space-y-2"><p className="pl-1 text-sm font-semibold">De que serviço</p><Pastilhas rotulo="De que serviço" valor={(f.servico ?? "todos") as Para} opcoes={[{ id: "todos" as Para, nome: "Todos" }, ...SERVICOS.map((s) => ({ id: s.id as Para, nome: s.nome }))]} aoMudar={(s) => muda({ servico: s === "todos" ? null : s })} />
        {f.tipo === "fora" ? <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3"><input type="checkbox" checked={f.faz_tudo} onChange={(e) => muda({ faz_tudo: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" /><span className="text-[15px]"><b className="block">Faz {f.servico ? "este serviço" : "o serviço"} todo</b><span className="text-sm text-muted-foreground">As horas das rotinas deixam de contar. Se for só um extra, como os elevadores, deixa por marcar.</span></span></label> : null}
        {f.tipo === "pessoas" && !custo ? <p className="pl-1 text-sm text-muted-foreground">As pessoas que escreveres aqui substituem a conta automática {f.servico ? "deste serviço" : "de todos os serviços deste cliente"}.</p> : null}</div>
        : <p className="flex items-center gap-2 pl-1 text-sm text-muted-foreground"><Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />{f.tipo === "pessoas" && !custo ? "Substitui a soma dos salários da BMG Services." : "Não é de um cliente só: sai da margem de todos."}</p>}
      <MaisDetalhes aberto={mais} aoMudar={setMais}>
        <div className="grid gap-4 sm:grid-cols-2"><Campo id="c-desde" rotulo="Desde"><Input id="c-desde" type="date" value={f.desde} onChange={(e) => muda({ desde: e.target.value })} className="h-11" /></Campo><Campo id="c-ate" rotulo="Até" ajuda="Vazio se não acaba."><Input id="c-ate" type="date" value={f.ate} min={f.desde || undefined} onChange={(e) => muda({ ate: e.target.value })} className="h-11" /></Campo></div>
        <Campo id="c-notas" rotulo="Notas"><Textarea id="c-notas" value={f.notas} maxLength={1000} rows={2} onChange={(e) => muda({ notas: e.target.value })} /></Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}
