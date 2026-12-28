// O que a equipa e o fornecedor partilham sobre produtos: a linha, a lista por categorias, a janela de um produto e a de colar a lista de preços.
import { useMemo, useState, type ReactNode } from "react";
import { Brush, ClipboardPaste, Coffee, Cog, Hammer, Hand, Package, ScrollText, Search, ShoppingBag, SprayCan, TrendingDown, TrendingUp, X, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { euros } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { ASPETO_SERVICO_FORNECEDOR } from "../fornecedores/regrasFornecedores";
import { useGravarJanela } from "../fornecedores/pecasFornecedor";
import { BotaoSecundario, CARTAO, Campo, Chip, TOM } from "../pecas";
import { CATEGORIAS, UNIDADES_PRODUTO, adivinharCategoria, categoria, dadosDaLista, erroProduto, formProduto, lerLista, mudancaDePreco, outrasMudancas, porCategoria, precoProduto, procurarProdutos, type Categoria, type FormProduto, type ProdutoFornecedor, type UnidadeProduto } from "./regrasProdutos";

const ICONE: Record<Categoria, LucideIcon> = { limpeza: SprayCan, higiene: ScrollText, sacos: ShoppingBag, utensilios: Brush, maquinas: Cog, protecao: Hand, ferramentas: Hammer, copa: Coffee, outro: Package };
export function FiguraCategoria({ id, className }: { id: string; className?: string }) {
  const c = categoria(id), I = ICONE[c.id];
  return <span aria-hidden="true" className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[c.tom], className)}><I className="h-5 w-5" /></span>;
}

const SELECT = "h-11 w-full rounded-2xl border border-input bg-background px-3.5 text-base";
export function EscolherCategoria({ id, valor, aoMudar }: { id: string; valor: Categoria; aoMudar: (c: Categoria) => void }) {
  return <Campo id={id} rotulo="Categoria"><select id={id} value={valor} onChange={(e) => aoMudar(e.target.value as Categoria)} className={SELECT}>{CATEGORIAS.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>;
}
export function EscolherUnidade({ id, valor, aoMudar, rotulo = "Vende-se à" }: { id: string; valor: UnidadeProduto; aoMudar: (u: UnidadeProduto) => void; rotulo?: string }) {
  return <Campo id={id} rotulo={rotulo}><select id={id} value={valor} onChange={(e) => aoMudar(e.target.value as UnidadeProduto)} className={SELECT}>{UNIDADES_PRODUTO.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></Campo>;
}
export function CampoEuros({ id, rotulo, ajuda, valor, aoMudar, autoFocus }: { id: string; rotulo: string; ajuda?: string; valor: string; aoMudar: (v: string) => void; autoFocus?: boolean }) {
  return <Campo id={id} rotulo={rotulo} ajuda={ajuda}><div className="relative"><Input id={id} inputMode="decimal" autoFocus={autoFocus} value={valor} onChange={(e) => aoMudar(e.target.value)} placeholder="4,70" className="h-11 pr-9" /><span aria-hidden="true" className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground">€</span></div></Campo>;
}

export function Procurar({ valor, aoMudar, rotulo, exemplo }: { valor: string; aoMudar: (v: string) => void; rotulo: string; exemplo: string }) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input type="search" value={valor} onChange={(e) => aoMudar(e.target.value)} aria-label={rotulo} placeholder={exemplo} className="h-14 rounded-full border-0 bg-card pl-14 pr-14 text-base shadow-cartao [&::-webkit-search-cancel-button]:hidden" />
      {valor ? <button type="button" aria-label="Limpar a procura" onClick={() => aoMudar("")} className="absolute right-1.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground"><X className="h-5 w-5" aria-hidden="true" /></button> : null}
    </div>
  );
}

export function LinhaProduto({ produto: p, nomeEstado, children }: { produto: ProdutoFornecedor; nomeEstado?: string; children?: ReactNode }) {
  const e = ASPETO_SERVICO_FORNECEDOR[p.estado], m = p.estado === "aceite" ? null : mudancaDePreco(p), Seta = m && m.dif > 0 ? TrendingUp : TrendingDown;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4">
      <div className={cn("flex min-w-0 flex-1 basis-56 items-center gap-3", !p.disponivel && "opacity-60")}>
        <FiguraCategoria id={p.categoria} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-bold leading-snug">{p.nome}</span>{p.estado !== "aceite" ? <Chip tom={e.tom}>{nomeEstado ?? e.nome}</Chip> : null}{p.disponivel ? null : <Chip>Esgotado</Chip>}</p>
          <p className="break-words text-sm text-muted-foreground"><span className="tabular-nums">{precoProduto(p)}</span>{p.referencia ? ` · ref. ${p.referencia}` : ""}</p>
          {m ? <p className={cn("flex items-center gap-1 text-sm font-semibold", m.dif > 0 ? "text-destructive" : "text-[hsl(var(--bms-menta-t))]")}><Seta className="h-4 w-4 shrink-0" aria-hidden="true" />Era {euros(m.antes)}{m.pct ? `, ${m.dif > 0 ? "sobe" : "desce"} ${Math.abs(m.pct)} %` : ""}</p> : null}
          {p.estado === "aceite" ? null : outrasMudancas(p).map((x) => <p key={x} className="break-words text-sm font-semibold">{x}</p>)}
          {p.motivo && p.estado === "recusado" ? <p className="break-words text-sm">{p.motivo}</p> : null}
        </div>
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </li>
  );
}

const DE_CADA_VEZ = 60;
/** Os produtos por categoria, com procura quando são muitos. Mostra 60 de cada vez: há fornecedores com mais de mil. */
export function ListaProdutos({ produtos, linha }: { produtos: ProdutoFornecedor[]; linha: (p: ProdutoFornecedor) => ReactNode }) {
  const [procura, setProcura] = useState(""), [n, setN] = useState(DE_CADA_VEZ);
  // com poucos, os títulos das categorias só ocupam espaço: vai tudo num cartão
  const grupos = useMemo(() => { const g = porCategoria(procurarProdutos(produtos, procura, (p) => [p.referencia])), l = g.flatMap((x) => x.itens); return l.length && l.length <= 12 ? [{ c: { id: "todos", nome: "Produtos" }, itens: l }] : g; }, [produtos, procura]), total = grupos.reduce((s, g) => s + g.itens.length, 0);
  let resto = n;
  return (
    <div className="space-y-4">
      {produtos.length > 8 ? <Procurar valor={procura} aoMudar={(v) => { setProcura(v); setN(DE_CADA_VEZ); }} rotulo="Procurar um produto" exemplo="Nome ou referência" /> : null}
      <p role="status" className={cn("px-1 text-sm text-muted-foreground", total > 0 && "sr-only")}>{total ? `${total} ${total === 1 ? "produto" : "produtos"}` : "Nenhum produto com esse nome."}</p>
      {grupos.map(({ c, itens }) => {
        const l = itens.slice(0, Math.max(0, resto)); resto -= itens.length;
        return l.length ? (
          <section key={c.id} aria-label={c.nome} className="space-y-2">
            {grupos.length > 1 ? <h3 className="px-1 font-semibold">{c.nome} <span className="tabular-nums text-muted-foreground">{itens.length}</span></h3> : null}
            <ul className={cn(CARTAO, "bms-entra divide-y divide-border/50 overflow-hidden")}>{l.map(linha)}</ul>
          </section>
        ) : null;
      })}
      {total > n ? <div className="flex justify-center"><BotaoSecundario type="button" onClick={() => setN((x) => x + DE_CADA_VEZ)}>Ver mais {Math.min(DE_CADA_VEZ, total - n)} de {total - n}</BotaoSecundario></div> : null}
    </div>
  );
}

export function JanelaProduto({ produto: p, nota, gravar: aoGravar, fechar, acaoExtra }: { produto: ProdutoFornecedor | null; nota?: string; gravar: (f: FormProduto) => Promise<unknown>; fechar: () => void; acaoExtra?: ReactNode }) {
  const [f, setF] = useState(() => formProduto(p)), [escolheu, setEscolheu] = useState(!!p), { erro, aGravar, gravar } = useGravarJanela(fechar), muda = (x: Partial<FormProduto>) => setF((a) => ({ ...a, ...x }));
  return (
    <JanelaForm titulo={p ? "Mudar o produto" : "Juntar um produto"} descricao={nota} erro={erro} aGravar={aGravar} acaoExtra={acaoExtra} fechar={fechar} aoSubmeter={() => gravar(erroProduto(f), () => aoGravar(f))}>
      <Campo id="fp-nome" rotulo="Produto"><Input id="fp-nome" value={f.nome} maxLength={200} onChange={(e) => muda({ nome: e.target.value, ...(escolheu || e.target.value.trim().length < 4 ? {} : { categoria: adivinharCategoria(e.target.value) }) })} placeholder="Por exemplo: papel higiénico jumbo, 12 rolos" className="h-11" /></Campo>
      <CampoEuros id="fp-preco" rotulo="Preço sem IVA" ajuda="Vazio fica «a combinar»." valor={f.preco} aoMudar={(preco) => muda({ preco })} />
      <div className="grid gap-5 sm:grid-cols-2">
        <EscolherUnidade id="fp-un" valor={f.unidade} aoMudar={(unidade) => muda({ unidade })} />
        <EscolherCategoria id="fp-cat" valor={f.categoria} aoMudar={(c) => { setEscolheu(true); muda({ categoria: c }); }} />
      </div>
      <Campo id="fp-ref" rotulo="Referência (opcional)"><Input id="fp-ref" value={f.referencia} maxLength={60} autoComplete="off" onChange={(e) => muda({ referencia: e.target.value })} className="h-11" /></Campo>
    </JanelaForm>
  );
}

const MAXIMO = 300;
/** Copia-se do Excel e cola-se aqui. Antes de gravar, vê-se o que se percebeu. */
export function JanelaColar({ nota, gravar: aoGravar, fechar }: { nota: string; gravar: (l: ReturnType<typeof dadosDaLista>) => Promise<unknown>; fechar: () => void }) {
  const [texto, setTexto] = useState(""), { linhas, ignoradas } = useMemo(() => lerLista(texto), [texto]), { erro, aGravar, gravar } = useGravarJanela(fechar), semPreco = linhas.filter((l) => l.preco === null).length;
  const falta = !linhas.length ? "Falta colar a lista." : linhas.length > MAXIMO ? `São ${linhas.length} produtos. Cole até ${MAXIMO} de cada vez.` : null;
  return (
    <JanelaForm larga titulo="Colar a lista de preços" descricao="No Excel, selecione as colunas com o nome, a referência e o preço. Copie e cole aqui." erro={erro} aGravar={aGravar} fechar={fechar} gravarRotulo={linhas.length ? `Gravar ${linhas.length} ${linhas.length === 1 ? "produto" : "produtos"}` : "Gravar"} aoSubmeter={() => gravar(falta, () => aoGravar(dadosDaLista(linhas)))}>
      <Campo id="colar" rotulo="A lista"><Textarea id="colar" value={texto} onChange={(e) => setTexto(e.target.value)} rows={linhas.length ? 4 : 7} spellCheck={false} placeholder={"LC001\tPapel higiénico jumbo\t8,87\nLP019\tDetergente para o chão\t10,85"} className="whitespace-pre font-mono text-sm" /></Campo>
      {linhas.length ? (
        <section aria-label="O que se percebeu" className="space-y-2">
          <p role="status" className="px-1 text-sm font-semibold">{linhas.length} {linhas.length === 1 ? "produto" : "produtos"}{semPreco ? `, ${semPreco} sem preço` : ""}{ignoradas.length ? `. ${ignoradas.length} ${ignoradas.length === 1 ? "linha que não se percebeu fica" : "linhas que não se perceberam ficam"} de fora` : ""}</p>
          <ul className="max-h-72 divide-y divide-border/50 overflow-y-auto rounded-3xl bg-[hsl(var(--cartao-dentro))]">
            {linhas.slice(0, 50).map((l, i) => <li key={`${i}${l.nome}`} className="flex items-center gap-3 px-4 py-2 text-sm"><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{l.nome}</span>{l.referencia ? <span className="block text-muted-foreground">ref. {l.referencia}</span> : null}</span><span className="shrink-0 font-bold tabular-nums">{l.preco === null ? "Sem preço" : euros(l.preco)}</span></li>)}
            {linhas.length > 50 ? <li className="px-4 py-3 text-sm text-muted-foreground">E mais {linhas.length - 50}.</li> : null}
          </ul>
          {ignoradas.length ? <details className="px-1 text-sm text-muted-foreground"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">Ver as que ficam de fora</summary><ul className="space-y-1">{ignoradas.slice(0, 30).map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul></details> : null}
        </section>
      ) : null}
      <p className="flex gap-2 px-1 text-sm text-muted-foreground"><ClipboardPaste className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{nota}</p>
    </JanelaForm>
  );
}
