// As janelas do inventário: juntar ou mudar um produto, registar uma entrada, uma saída ou uma contagem, a ficha com o histórico, e contar tudo de
// seguida, um produto de cada vez (é o que se usa no armazém, com o telemóvel na mão).
import { useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Check, ClipboardCheck, Minus, Pencil, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useClientes } from "@/hooks/bms/useBms";
import { useFornecedores } from "@/hooks/bms/useFornecedoresBms";
import { useApagarProduto, useGravarProduto, useMovimento, useMovimentosDoProduto } from "@/hooks/bms/useProdutosBms";
import { euros } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { useGravarJanela } from "../fornecedores/pecasFornecedor";
import { lerPreco } from "../fornecedores/regrasFornecedores";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Campo, Carregando, Chip, ErroLeitura, MaisDetalhes, TOM } from "../pecas";
import { diaLisboa, diaPorExtenso, horaLisboa, normalizar } from "../tarefas/regrasTarefas";
import { CampoEuros, EscolherCategoria, EscolherUnidade, FiguraCategoria } from "./pecasProdutos";
import { ASPETO_SITUACAO, adivinharCategoria, categoria, erroMovimento, erroNosso, formNosso, numero, quantos, situacao, type FormNosso, type Movimento, type Produto, type ProdutoFornecedor, type TipoMovimento } from "./regrasProdutos";

const SELECT = "h-11 w-full rounded-2xl border border-input bg-background px-3.5 text-base";

/** Junta ou muda. `de`: o produto de um fornecedor que se quer passar a ter em casa, já preenchido. */
export function JanelaNosso({ produto: p, de, fechar, voltar }: { produto: Produto | null; de?: ProdutoFornecedor | null; fechar: () => void; voltar?: () => void }) {
  // se a contagem falhar, o produto já lá está: tentar outra vez não o repete
  const [ha, setHa] = useState(""), feito = useRef<string | null>(null), contar = useMovimento(true);
  const [f, setF] = useState<FormNosso>(() => formNosso(p ?? (de ? { nome: de.nome, categoria: de.categoria, unidade: de.unidade, custo: de.preco === null ? null : Number(de.preco), fornecedor_id: de.fornecedor_id ?? null } : null)));
  const [inicial] = useState(f), [escolheu, setEscolheu] = useState(!!p || !!de), [mais, setMais] = useState(!!p && !!(p.codigo || p.onde || p.notas)), [certo, setCerto] = useState(false), sair = voltar ?? fechar;
  const forn = useFornecedores(), gravarP = useGravarProduto(), apagar = useApagarProduto(), { erro, aGravar, gravar } = useGravarJanela(sair), muda = (x: Partial<FormNosso>) => setF((a) => ({ ...a, ...x }));
  const empresas = (forn.data?.fornecedores ?? []).filter((x) => x.vende_produtos || x.id === f.fornecedor_id);
  // ao trocar de fornecedor, o produto dele a que estava ligado deixa de fazer sentido
  const doFornecedor = de ? (f.fornecedor_id === de.fornecedor_id ? de.id : null) : p && f.fornecedor_id !== (p.fornecedor_id ?? "") ? null : undefined;
  return (
    <JanelaForm titulo={p ? "Mudar o produto" : "Novo produto"} descricao={de ? "Fica ligado ao produto deste fornecedor." : undefined} erro={erro} aGravar={aGravar} fechar={fechar} voltar={voltar}
      aoSubmeter={() => gravar(erroNosso(f) ?? (ha.trim() ? erroMovimento("contagem", ha, { quantidade: null, unidade: f.unidade }) : null), async () => {
        const id = await gravarP.mutateAsync({ id: p?.id ?? feito.current, form: f, mudouCusto: !p || f.custo !== inicial.custo, doFornecedor });
        if (!p) { feito.current = id; if (ha.trim()) await contar.mutateAsync({ produto: id, tipo: "contagem", quantidade: lerPreco(ha)! }); }
      })}
      acaoExtra={p ? certo ? <BotaoLigeiro type="button" className="text-destructive" disabled={apagar.isPending} onClick={() => void apagar.mutateAsync(p.id).then(fechar, () => setCerto(false))}>Retirar mesmo</BotaoLigeiro> : <BotaoLigeiro type="button" onClick={() => setCerto(true)}>Retirar</BotaoLigeiro> : undefined}>
      <Campo id="pn-nome" rotulo="Produto"><Input id="pn-nome" value={f.nome} maxLength={200} onChange={(e) => muda({ nome: e.target.value, ...(escolheu || e.target.value.trim().length < 4 ? {} : { categoria: adivinharCategoria(e.target.value) }) })} placeholder="Por exemplo: detergente para o chão, 5 litros" className="h-11" /></Campo>
      <div className="grid gap-5 sm:grid-cols-2">
        <EscolherUnidade id="pn-un" rotulo="Conta-se à" valor={f.unidade} aoMudar={(unidade) => muda({ unidade })} />
        {p ? null : <Campo id="pn-ha" rotulo="Quantos há agora" ajuda="Se não sabes, deixa vazio e conta depois."><Input id="pn-ha" inputMode="decimal" value={ha} maxLength={10} onChange={(e) => setHa(e.target.value)} className="h-11" /></Campo>}
        <Campo id="pn-min" rotulo="Avisar quando houver só" ajuda="Vazio não avisa."><Input id="pn-min" inputMode="decimal" value={f.minimo} maxLength={10} onChange={(e) => muda({ minimo: e.target.value })} placeholder="5" className="h-11" /></Campo>
        <CampoEuros id="pn-custo" rotulo="Custo sem IVA, cada" ajuda={p ? "Muda sozinho com as entradas." : undefined} valor={f.custo} aoMudar={(custo) => muda({ custo })} />
        <EscolherCategoria id="pn-cat" valor={f.categoria} aoMudar={(c) => { setEscolheu(true); muda({ categoria: c }); }} />
      </div>
      <Campo id="pn-forn" rotulo="A quem se compra"><select id="pn-forn" value={f.fornecedor_id} onChange={(e) => muda({ fornecedor_id: e.target.value })} className={SELECT}><option value="">Ainda não sei</option>{empresas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></Campo>
      {forn.error ? <p role="alert" className="text-sm text-destructive">Não foi possível ler os fornecedores. O resto grava-se na mesma.</p> : null}
      <MaisDetalhes aberto={mais} aoMudar={setMais}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Campo id="pn-cod" rotulo="Código da casa"><Input id="pn-cod" value={f.codigo} maxLength={60} autoComplete="off" onChange={(e) => muda({ codigo: e.target.value })} placeholder="LP019" className="h-11" /></Campo>
          <Campo id="pn-onde" rotulo="Onde está guardado"><Input id="pn-onde" value={f.onde} maxLength={200} onChange={(e) => muda({ onde: e.target.value })} placeholder="Armazém, prateleira 2" className="h-11" /></Campo>
        </div>
        <Campo id="pn-notas" rotulo="Notas"><Textarea id="pn-notas" value={f.notas} maxLength={1000} rows={2} onChange={(e) => muda({ notas: e.target.value })} /></Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}

/** Quantos: escreve-se ou toca-se no menos e no mais. */
export function Quantos({ id, valor, aoMudar, rotulo, unidade }: { id: string; valor: string; aoMudar: (v: string) => void; rotulo: string; unidade: string }) {
  const n = lerPreco(valor) ?? 0, passo = (d: number) => aoMudar(String(Math.max(0, Math.round((n + d) * 100) / 100)).replace(".", ","));
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block pl-1 text-sm font-semibold">{rotulo}</label>
      <div className="flex items-center gap-3">
        <button type="button" aria-label="Menos um" disabled={n <= 0} onClick={() => passo(-1)} className="bms-mola grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[hsl(var(--cartao-dentro))] disabled:opacity-50"><Minus className="h-6 w-6" aria-hidden="true" /></button>
        <Input id={id} inputMode="decimal" autoComplete="off" value={valor} maxLength={10} onChange={(e) => aoMudar(e.target.value)} onFocus={(e) => e.target.select()} placeholder="0" className="h-16 min-w-0 flex-1 rounded-3xl text-center text-3xl font-bold tabular-nums md:text-3xl" />
        <button type="button" aria-label="Mais um" onClick={() => passo(1)} className={cn("bms-mola grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM.azul)}><Plus className="h-6 w-6" aria-hidden="true" /></button>
      </div>
      <p className="text-center text-sm text-muted-foreground">{unidade}</p>
    </div>
  );
}

/** Para que cliente foi. Escreve-se o nome: são mais de mil. */
function EscolherCliente({ valor, aoMudar }: { valor: string | null; aoMudar: (id: string | null) => void }) {
  const q = useClientes(), [procura, setProcura] = useState(""), lista = q.data ?? [], escolhido = lista.find((c) => c.id === valor) ?? null;
  const achados = useMemo(() => { const t = normalizar(procura); return t.length < 2 ? [] : (q.data ?? []).filter((c) => normalizar(c.nome).includes(t)).slice(0, 6); }, [procura, q.data]);
  if (escolhido) return <div className="space-y-1.5"><p className="pl-1 text-sm font-semibold">Para que cliente</p><div className="flex items-center gap-2 rounded-3xl bg-secondary py-1.5 pl-4 pr-1.5 text-secondary-foreground"><span className="min-w-0 flex-1 break-words font-bold">{escolhido.nome}</span><BotaoLigeiro type="button" onClick={() => { aoMudar(null); setProcura(""); }}>Trocar</BotaoLigeiro></div></div>;
  return (
    <div className="space-y-2">
      <Campo id="mv-cliente" rotulo="Para que cliente (opcional)" ajuda={q.error ? "Não foi possível ler os clientes. A saída grava-se na mesma." : "Assim sabe-se quanto se gasta em cada um."}><Input id="mv-cliente" type="search" autoComplete="off" value={procura} onChange={(e) => setProcura(e.target.value)} placeholder="Escreve o nome" className="h-11" /></Campo>
      {achados.length ? <ul aria-label="Clientes" className="divide-y divide-border/50 overflow-hidden rounded-3xl bg-[hsl(var(--cartao-dentro))]">{achados.map((c) => <li key={c.id}><button type="button" onClick={() => aoMudar(c.id)} className="min-h-11 w-full break-words px-4 py-2.5 text-left font-semibold">{c.nome}</button></li>)}</ul>
        : normalizar(procura).length >= 2 && !q.isLoading ? <p role="status" className="pl-1 text-sm text-muted-foreground">Nenhum cliente com esse nome.</p> : null}
    </div>
  );
}

const DIZ: Record<TipoMovimento, { titulo: string; rotulo: string; botao: string }> = {
  entrada: { titulo: "Chegou material", rotulo: "Quantos chegaram", botao: "Gravar a entrada" }, saida: { titulo: "Tirar do armazém", rotulo: "Quantos saem", botao: "Gravar a saída" }, contagem: { titulo: "Contar", rotulo: "Quantos há mesmo", botao: "Gravar a contagem" },
};
export function JanelaMovimento({ produto: p, tipo, fechar, voltar }: { produto: Produto; tipo: TipoMovimento; fechar: () => void; voltar?: () => void }) {
  const [n, setN] = useState(tipo === "contagem" ? "" : "1"), [custo, setCusto] = useState(""), [cliente, setCliente] = useState<string | null>(null), [notas, setNotas] = useState("");
  const mover = useMovimento(), { erro, aGravar, gravar } = useGravarJanela(voltar ?? fechar), d = DIZ[tipo], q = lerPreco(n), fica = q == null ? null : tipo === "entrada" ? (p.quantidade ?? 0) + q : tipo === "saida" ? (p.quantidade ?? 0) - q : null;
  const falta = erroMovimento(tipo, n, p) ?? (tipo === "entrada" && lerPreco(custo) === undefined ? "O preço não está bem escrito. Por exemplo: 4,70." : null);
  return (
    <JanelaForm titulo={d.titulo} etiqueta={p.nome} descricao={p.quantidade === null ? "Ainda ninguém contou este produto." : `Agora há ${quantos(p.quantidade, p.unidade)}.`} figura={<FiguraCategoria id={p.categoria} className="h-14 w-14" />} erro={erro} aGravar={aGravar} gravarRotulo={d.botao} fechar={fechar} voltar={voltar}
      aoSubmeter={() => gravar(falta, () => mover.mutateAsync({ produto: p.id, tipo, quantidade: q!, custo: tipo === "entrada" ? lerPreco(custo) ?? null : null, cliente: tipo === "saida" ? cliente : null, notas }))}>
      <Quantos id="mv-n" rotulo={d.rotulo} valor={n} aoMudar={setN} unidade={fica !== null && fica >= 0 ? `Fica com ${quantos(fica, p.unidade)}` : quantos(2, p.unidade).replace(/^2 /, "")} />
      {tipo === "entrada" ? <CampoEuros id="mv-custo" rotulo="Quanto custou cada, sem IVA (opcional)" ajuda={p.custo === null ? "Fica como o custo deste produto." : `O custo médio agora é ${euros(p.custo)}. Refaz-se sozinho.`} valor={custo} aoMudar={setCusto} /> : null}
      {tipo === "saida" ? <EscolherCliente valor={cliente} aoMudar={setCliente} /> : null}
      <Campo id="mv-notas" rotulo="Nota (opcional)"><Input id="mv-notas" value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} className="h-11" /></Campo>
    </JanelaForm>
  );
}

const LINHA: Record<TipoMovimento, { Icone: typeof Plus; tom: keyof typeof TOM; texto: (m: Movimento) => string }> = {
  entrada: { Icone: ArrowDownToLine, tom: "ok", texto: (m) => `Entraram ${numero(m.quantidade)}` }, saida: { Icone: ArrowUpFromLine, tom: "pessego", texto: (m) => `Saíram ${numero(m.quantidade)}` }, contagem: { Icone: ClipboardCheck, tom: "lilas", texto: (m) => `Contados ${numero(m.quantidade)}` },
};
/** A ficha: quantos há, o que fazer com ele e tudo o que lhe aconteceu. */
export function JanelaFicha({ produto: p, fornecedor, abrir, fechar }: { produto: Produto; fornecedor: string | null; abrir: (x: "editar" | TipoMovimento) => void; fechar: () => void }) {
  const q = useMovimentosDoProduto(p.id), clientes = useClientes(), nome = new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), s = situacao(p), a = ASPETO_SITUACAO[s];
  const dados = [[p.custo === null ? null : euros(p.custo), "cada, sem IVA"], [p.custo === null || !p.quantidade ? null : euros(p.custo * p.quantidade), "em casa"], [p.minimo === null ? null : quantos(p.minimo, p.unidade), "é o mínimo"]].filter((x) => x[0]);
  return (
    <JanelaForm larga titulo={p.nome} etiqueta={[categoria(p.categoria).nome, p.codigo].filter(Boolean).join(" · ")} descricao={[fornecedor, p.onde].filter(Boolean).join(" · ") || undefined} figura={<FiguraCategoria id={p.categoria} className="h-14 w-14" />} semGravar erro={null} aGravar={false} aoSubmeter={fechar} fechar={fechar}
      acaoExtra={<BotaoLigeiro type="button" onClick={() => abrir("editar")}><Pencil className="h-4 w-4" aria-hidden="true" />Editar</BotaoLigeiro>}>
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-5">
        <div><p className="text-4xl font-bold leading-none tabular-nums">{p.quantidade === null ? "?" : numero(p.quantidade)}</p><p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{p.quantidade === null ? "Ainda ninguém contou" : quantos(p.quantidade, p.unidade).replace(/^\S+ /, "")}<Chip tom={a.tom}>{a.nome}</Chip></p></div>
        {dados.length ? <dl className="flex flex-wrap gap-x-6 gap-y-2">{dados.map(([v, r]) => <div key={r} className="flex flex-col-reverse"><dt className="text-sm text-muted-foreground">{r}</dt><dd className="font-bold tabular-nums">{v}</dd></div>)}</dl> : null}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {p.quantidade === null ? <BotaoPrincipal type="button" className="sm:col-span-3" onClick={() => abrir("contagem")}><ClipboardCheck className="h-5 w-5" aria-hidden="true" />Contar pela primeira vez</BotaoPrincipal> : <>
          <BotaoSecundario type="button" onClick={() => abrir("saida")}><ArrowUpFromLine className="h-4 w-4" aria-hidden="true" />Tirar</BotaoSecundario><BotaoSecundario type="button" onClick={() => abrir("entrada")}><ArrowDownToLine className="h-4 w-4" aria-hidden="true" />Chegou</BotaoSecundario><BotaoSecundario type="button" onClick={() => abrir("contagem")}><ClipboardCheck className="h-4 w-4" aria-hidden="true" />Contar</BotaoSecundario></>}
      </div>
      {p.notas ? <p className="whitespace-pre-wrap break-words text-[15px]">{p.notas}</p> : null}
      <section aria-label="O que aconteceu" className="space-y-2">
        <h3 className="px-1 font-semibold">O que aconteceu</h3>
        {q.isLoading ? <Carregando /> : q.error ? <ErroLeitura erro={q.error} /> : !q.data?.length ? <p className="px-1 text-sm text-muted-foreground">Ainda nada.</p> : (
          <ul className={cn(CARTAO, "divide-y divide-border/50 overflow-hidden")}>{q.data.map((m) => { const l = LINHA[m.tipo]; return (
            <li key={m.id} className="flex items-start gap-3 p-3.5">
              <span aria-hidden="true" className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", TOM[l.tom])}><l.Icone className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1"><p className="break-words font-semibold leading-snug">{l.texto(m)}{m.cliente_id ? ` para ${nome.get(m.cliente_id) ?? "um cliente"}` : ""}</p><p className="break-words text-sm text-muted-foreground">{diaPorExtenso(diaLisboa(m.created_at))}, {horaLisboa(m.created_at)}{m.feito_por_nome ? ` · ${m.feito_por_nome}` : ""}{m.tipo === "entrada" && m.custo !== null ? ` · ${euros(m.custo)} cada` : ""}</p>{m.notas ? <p className="break-words text-sm">{m.notas}</p> : null}</div>
              <span className="shrink-0 text-sm text-muted-foreground">Ficaram <b className="tabular-nums text-foreground">{numero(m.saldo)}</b></span>
            </li>); })}</ul>
        )}
      </section>
    </JanelaForm>
  );
}

/** Contar tudo de seguida: um produto por ecrã, grava e passa ao próximo. A lista fica a que era no início, para não saltar enquanto se conta. */
export function JanelaContarTudo({ produtos, fechar }: { produtos: Produto[]; fechar: () => void }) {
  const [lista] = useState(produtos), [i, setI] = useState(0), [n, setN] = useState(""), [contados, setContados] = useState(0), mover = useMovimento(true), [erro, setErro] = useState<string | null>(null), p = lista[i], fim = !p;
  const seguir = () => { setN(""); setErro(null); setI((x) => x + 1); };
  const gravar = async () => {
    if (!p) return fechar();
    const e = erroMovimento("contagem", n, p); if (e) return setErro(e);
    try { await mover.mutateAsync({ produto: p.id, tipo: "contagem", quantidade: lerPreco(n)! }); setContados((x) => x + 1); seguir(); } catch { setErro("Não ficou gravado. Tenta outra vez."); }
  };
  return (
    <JanelaForm titulo={fim ? "Contagem acabada" : "Contar o armazém"} etiqueta={fim ? undefined : `${i + 1} de ${lista.length}`} descricao={fim ? `${contados} ${contados === 1 ? "produto contado" : "produtos contados"}${lista.length > contados ? `, ${lista.length - contados} por contar` : ""}.` : "Grava um a um. Podes parar quando quiseres."} erro={erro} aGravar={mover.isPending} gravarRotulo={i + 1 === lista.length ? "Gravar e acabar" : "Gravar e seguir"} semGravar={fim} fechar={fechar} aoSubmeter={gravar}
      acaoExtra={fim ? undefined : <BotaoLigeiro type="button" disabled={mover.isPending} onClick={seguir}>Saltar</BotaoLigeiro>}>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[hsl(var(--cartao-dentro))]"><div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${(i / Math.max(1, lista.length)) * 100}%` }} /></div>
      {p ? (
        <div key={p.id} className="bms-entra space-y-5">
          <div className="flex items-center gap-4"><FiguraCategoria id={p.categoria} className="h-16 w-16" /><div className="min-w-0"><p className="break-words text-lg font-bold leading-snug">{p.nome}</p><p className="break-words text-sm text-muted-foreground">{[p.codigo, p.onde, p.quantidade === null ? null : `Estava em ${numero(p.quantidade)}`].filter(Boolean).join(" · ")}</p></div></div>
          <Quantos id="ct-n" rotulo="Quantos há" valor={n} aoMudar={setN} unidade={quantos(2, p.unidade).replace(/^2 /, "")} />
        </div>
      ) : <div className="grid place-items-center py-6"><span aria-hidden="true" className={cn("bms-entra grid h-20 w-20 place-items-center rounded-full", TOM.ok)}><Check className="h-9 w-9" /></span></div>}
    </JanelaForm>
  );
}
