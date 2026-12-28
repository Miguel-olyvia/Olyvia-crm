// Catálogo e custos › Produtos (28/12/2026): o que a BMG Services tem em casa. Quantos há, quanto custam, o que está a acabar e a quem se pede, e
// quanto se gasta em cada cliente. A quantidade só muda com entradas, saídas e contagens; tudo fica no histórico.
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowDownToLine, ArrowUpFromLine, ClipboardCheck, Copy, Mail, MessageCircle, PackageOpen, Plus, type LucideIcon } from "lucide-react";
import { useClientes, useEscopoBms } from "@/hooks/bms/useBms";
import { useFornecedores } from "@/hooks/bms/useFornecedoresBms";
import { useInventario, useSaidas } from "@/hooks/bms/useProdutosBms";
import { euros } from "@/lib/bms/tipos";
import { telefoneLimpo } from "../percurso/regrasPercurso";
import { cn } from "@/lib/utils";
import type { Fornecedor } from "../fornecedores/regrasFornecedores";
import { BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Carregando, Chip, ErroLeitura, Pastilhas, TOM, Vazio, type Tom } from "../pecas";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { JanelaContarTudo, JanelaFicha, JanelaMovimento, JanelaNosso } from "./janelasInventario";
import { FiguraCategoria, Procurar } from "./pecasProdutos";
import { ASPETO_SITUACAO, CATEGORIAS, aEncomendar, gastoPorCliente, numero, porCategoria, procurarProdutos, quantos, situacao, textoEncomenda, valorEmCasa, type Produto, type TipoMovimento } from "./regrasProdutos";

type Ver = "todos" | "acabar" | "contar" | "gastos";
type Janela = { que: "novo" } | { que: "ficha" | "editar" | TipoMovimento; id: string; /** Aberta a partir da ficha: volta para lá. */ deFicha?: boolean } | { que: "contar" };
const VER: readonly Ver[] = ["todos", "acabar", "contar", "gastos"], DE_CADA_VEZ = 60;

export function PaginaProdutos() {
  const { ehMae, pronto } = useEscopoBms(), q = useInventario(), forn = useFornecedores(), [params, setParams] = useSearchParams(), [janela, setJanela] = useState<Janela | null>(null);
  const ver = VER.find((v) => v === params.get("v")) ?? "todos", mudarVer = (v: Ver) => { const p = new URLSearchParams(params); if (v === "todos") p.delete("v"); else p.set("v", v); setParams(p); };
  const [procura, setProcura] = useState(""), [cat, setCat] = useState("todas"), [n, setN] = useState(DE_CADA_VEZ), produtos = useMemo(() => q.data?.produtos ?? [], [q.data]);
  const nomeF = useMemo(() => new Map((forn.data?.fornecedores ?? []).map((f) => [f.id, f.nome])), [forn.data]);
  if (!pronto) return <Carregando />;
  if (!ehMae) return <Vazio titulo="O inventário está na BMG Services" texto="Muda para a BMG Services para o ver." />;
  if (q.isLoading) return <Carregando />;
  if (q.error || !q.data) return <ErroLeitura erro={q.error} />;
  if (q.data.semSql) return <Vazio titulo="Falta ligar o inventário" texto="Esta base ainda não o tem. Falta correr o «BMG 42»." />;
  if (!q.data.pode) return <Vazio titulo="Sem permissão para ver o inventário" texto="Tem custos e quantidades. Quem gere a BMG Services pode dar-te acesso." />;

  const acabar = produtos.filter((p) => ["acabou", "pouco"].includes(situacao(p))), contar = produtos.filter((p) => situacao(p) === "contar"), base = ver === "acabar" ? acabar : ver === "contar" ? contar : produtos;
  const achados = procurarProdutos(base, procura, (p) => [p.codigo, p.onde, nomeF.get(p.fornecedor_id ?? "")]), visiveis = achados.filter((p) => cat === "todas" || p.categoria === cat), poucos = visiveis.length <= 12;
  // com poucos, os títulos das categorias só ocupam espaço: vai tudo numa grelha
  const grupos = poucos ? [{ c: { id: "todos", nome: "Produtos" }, itens: porCategoria(visiveis).flatMap((g) => g.itens) }] : porCategoria(visiveis);
  const novo = <BotaoPrincipal type="button" onClick={() => setJanela({ que: "novo" })}><Plus className="h-5 w-5" aria-hidden="true" />Novo produto</BotaoPrincipal>, fechar = () => setJanela(null);
  let resto = n;
  return (
    <div className="space-y-6">
      <Cabecalho titulo="Produtos" descricao="O que há em casa, quanto custa e o que está a acabar." acoes={produtos.length ? novo : undefined} />
      {!produtos.length ? <Vazio titulo="O inventário está vazio" texto="Junta o primeiro produto. Também podes trazê-los da lista de um fornecedor." acao={novo} /> : (
        <>
          <Numeros produtos={produtos} acabar={acabar.length} contar={contar.length} ver={ver} mudar={mudarVer} />
          {ver === "gastos" ? <Gastos /> : (
            <>
              {ver === "acabar" ? <Encomendar l={acabar} fornecedores={forn.data?.fornecedores ?? []} refs={new Map((forn.data?.produtos ?? []).map((p) => [p.id, p.referencia]))} /> : null}
              <Procurar valor={procura} aoMudar={(v) => { setProcura(v); setN(DE_CADA_VEZ); }} rotulo="Procurar um produto" exemplo="Papel, detergente, LP019…" />
              <Pastilhas rotulo="Categoria" valor={cat} aoMudar={(c) => { setCat(c); setN(DE_CADA_VEZ); }} opcoes={[{ id: "todas", nome: "Todas", n: achados.length }, ...CATEGORIAS.filter((c) => c.id === cat || achados.some((p) => p.categoria === c.id)).map((c) => ({ id: c.id as string, nome: c.nome, n: achados.filter((p) => p.categoria === c.id).length }))]} />
              {contar.length && ver !== "acabar" && visiveis.some((p) => p.quantidade === null) ? (
                <div className={cn(CARTAO, "bms-entra flex flex-col gap-3 p-5 sm:flex-row sm:items-center")}>
                  <span aria-hidden="true" className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM.lilas)}><ClipboardCheck className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1"><h2 className="font-bold">{contar.length === 1 ? "Falta contar 1 produto" : `Falta contar ${contar.length} produtos`}</h2><p className="text-sm text-muted-foreground">Com o telemóvel no armazém, passa um de cada vez.</p></div>
                  <BotaoSecundario type="button" onClick={() => setJanela({ que: "contar" })}>Começar a contar</BotaoSecundario>
                </div>
              ) : null}
              <p role="status" className="sr-only">{visiveis.length} {visiveis.length === 1 ? "produto" : "produtos"}</p>
              {!visiveis.length ? (ver === "acabar" && !procura && cat === "todas" ? <Vazio titulo="Nada a acabar" texto="Aparecem aqui os que chegam ao mínimo. O mínimo põe-se em cada produto." /> : ver === "contar" && !procura && cat === "todas" ? <Vazio titulo="Está tudo contado" /> : <Vazio titulo="Nenhum produto assim" texto="Experimenta outra palavra ou outra categoria." acao={<BotaoSecundario type="button" onClick={() => { setProcura(""); setCat("todas"); }}>Ver todos</BotaoSecundario>} />) : null}
              {grupos.map(({ c, itens }) => {
                const l = itens.slice(0, Math.max(0, resto)); resto -= itens.length;
                return l.length ? (
                  <section key={c.id} aria-label={c.nome} className="space-y-3">
                    {poucos ? null : <h2 className="px-1 text-lg font-semibold">{c.nome} <span className="tabular-nums text-muted-foreground">{itens.length}</span></h2>}
                    <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">{l.map((p) => <CartaoProduto key={p.id} p={p} fornecedor={nomeF.get(p.fornecedor_id ?? "") ?? null} abrir={(que) => setJanela({ que, id: p.id })} />)}</ul>
                  </section>
                ) : null;
              })}
              {visiveis.length > n ? <div className="flex justify-center"><BotaoSecundario type="button" onClick={() => setN((x) => x + DE_CADA_VEZ)}>Ver mais {Math.min(DE_CADA_VEZ, visiveis.length - n)} de {visiveis.length - n}</BotaoSecundario></div> : null}
            </>
          )}
        </>
      )}
      <Janelas j={janela} produtos={produtos} contar={porCategoria(visiveis.filter((p) => p.quantidade === null)).flatMap((g) => g.itens)} nomeF={nomeF} mudar={setJanela} fechar={fechar} />
    </div>
  );
}

function Janelas({ j, produtos, contar, nomeF, mudar, fechar }: { j: Janela | null; produtos: Produto[]; contar: Produto[]; nomeF: Map<string, string>; mudar: (j: Janela) => void; fechar: () => void }) {
  if (!j) return null;
  if (j.que === "novo") return <JanelaNosso produto={null} fechar={fechar} />;
  if (j.que === "contar") return <JanelaContarTudo produtos={contar} fechar={fechar} />;
  const p = produtos.find((x) => x.id === j.id), voltar = j.deFicha ? () => mudar({ que: "ficha", id: j.id }) : undefined;
  if (!p) return null;
  if (j.que === "ficha") return <JanelaFicha produto={p} fornecedor={nomeF.get(p.fornecedor_id ?? "") ?? null} fechar={fechar} abrir={(que) => mudar({ que, id: p.id, deFicha: true })} />;
  if (j.que === "editar") return <JanelaNosso key={p.id} produto={p} fechar={fechar} voltar={voltar} />;
  return <JanelaMovimento key={`${p.id}${j.que}`} produto={p} tipo={j.que} fechar={fechar} voltar={voltar} />;
}

/** Os números que filtram. */
function Numeros({ produtos, acabar, contar, ver, mudar }: { produtos: Produto[]; acabar: number; contar: number; ver: Ver; mudar: (v: Ver) => void }) {
  const itens: { v: Ver; numero: string; texto: string; tom: Tom; Icone: LucideIcon }[] = [
    { v: "todos", numero: euros(valorEmCasa(produtos)), texto: "em casa, sem IVA", tom: "azul", Icone: PackageOpen }, { v: "acabar", numero: String(acabar), texto: "a acabar", tom: acabar ? "aviso" : "ok", Icone: ArrowDownToLine },
    { v: "contar", numero: String(contar), texto: "por contar", tom: "lilas", Icone: ClipboardCheck }, { v: "gastos", numero: "Gastos", texto: "por cliente", tom: "pessego", Icone: ArrowUpFromLine },
  ];
  return (
    <div role="group" aria-label="O que ver" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {itens.map(({ v, numero: x, texto, tom, Icone }) => (
        <button key={v} type="button" aria-pressed={ver === v} onClick={() => mudar(v)} className={cn(CARTAO, "bms-mola flex min-w-0 flex-col items-start gap-2 p-4 text-left sm:flex-row sm:items-center sm:gap-3", ver === v && "ring-[3px] ring-primary")}>
          <span aria-hidden="true" className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-5 w-5" /></span>
          <span className="min-w-0 max-w-full"><span className="block break-words text-xl font-bold leading-tight tabular-nums">{x}</span><span className="block text-sm text-muted-foreground">{texto}</span></span>
        </button>
      ))}
    </div>
  );
}

function CartaoProduto({ p, fornecedor, abrir }: { p: Produto; fornecedor: string | null; abrir: (que: "ficha" | TipoMovimento) => void }) {
  const s = situacao(p), a = ASPETO_SITUACAO[s], botao = "bms-mola relative z-10 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[hsl(var(--cartao-dentro))]";
  return (
    <li className={cn(CARTAO, "bms-entra relative flex min-w-0 flex-col gap-3 p-4")}>
      <div className="flex min-w-0 items-start gap-3">
        <FiguraCategoria id={p.categoria} />
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-bold leading-snug"><button type="button" onClick={() => abrir("ficha")} className="text-left outline-none after:absolute after:inset-0 after:rounded-[1.75rem] after:content-['']">{p.nome}</button></h3>
          <p className="break-words text-sm text-muted-foreground">{[p.codigo, p.custo === null ? null : euros(p.custo), fornecedor].filter(Boolean).join(" · ")}</p>
        </div>
        {s === "bem" ? null : <Chip tom={a.tom}>{a.nome}</Chip>}
      </div>
      <div className="mt-auto flex items-center justify-between gap-3">
        {p.quantidade === null ? <><span className="text-sm text-muted-foreground">Quantos há?</span><button type="button" onClick={() => abrir("contagem")} aria-label={`Contar ${p.nome}`} className={cn("bms-mola relative z-10 min-h-11 rounded-full px-5 text-sm font-bold", TOM.azul)}>Contar</button></> : <>
          <p className="min-w-0"><span className="text-2xl font-bold tabular-nums">{numero(p.quantidade)}</span> <span className="text-sm text-muted-foreground">{quantos(p.quantidade, p.unidade).replace(/^\S+ /, "")}{p.minimo !== null ? `, mínimo ${numero(p.minimo)}` : ""}</span></p>
          <span className="flex shrink-0 gap-2"><button type="button" disabled={p.quantidade <= 0} onClick={() => abrir("saida")} aria-label={`Tirar ${p.nome}`} title="Tirar" className={cn(botao, "disabled:opacity-40")}><ArrowUpFromLine className="h-5 w-5" aria-hidden="true" /></button><button type="button" onClick={() => abrir("entrada")} aria-label={`Chegou ${p.nome}`} title="Chegou" className={botao}><ArrowDownToLine className="h-5 w-5" aria-hidden="true" /></button></span></>}
      </div>
    </li>
  );
}

/** O que está a acabar, por fornecedor, com a mensagem já escrita. */
function Encomendar({ l, fornecedores, refs }: { l: Produto[]; fornecedores: Fornecedor[]; refs: Map<string, string | null> }) {
  const [copiado, setCopiado] = useState<string | null>(null), grupos = fornecedores.map((f) => ({ f, itens: l.filter((p) => p.fornecedor_id === f.id && aEncomendar(p) > 0) })).filter((g) => g.itens.length);
  if (!grupos.length) return null;
  return (
    <section aria-label="A quem pedir" className="space-y-3">
      <div className="px-1"><h2 className="text-lg font-semibold">A quem pedir</h2><p className="text-sm text-muted-foreground">A conta é o dobro do mínimo, menos o que há.</p></div>
      <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {grupos.map(({ f, itens }) => {
          const porId = new Map(itens.map((p) => [p.nome, p.fornecedor_produto_id ? refs.get(p.fornecedor_produto_id) ?? null : null])), texto = textoEncomenda(f.contacto_nome, itens, (p) => porId.get(p.nome) ?? null), tel = telefoneLimpo(f.telefone);
          return (
            <li key={f.id} className={cn(CARTAO, "bms-entra space-y-3 p-5")}>
              <h3 className="break-words font-bold">{f.nome}</h3>
              <ul className="space-y-1 text-[15px]">{itens.slice(0, 6).map((p) => <li key={p.id} className="break-words"><b className="tabular-nums">{quantos(aEncomendar(p), p.unidade)}</b> de {p.nome}</li>)}{itens.length > 6 ? <li className="text-sm text-muted-foreground">E mais {itens.length - 6}, na mensagem.</li> : null}</ul>
              <div className="flex flex-wrap gap-2">
                <BotaoSecundario type="button" onClick={() => void navigator.clipboard.writeText(texto).then(() => setCopiado(f.id), () => setCopiado(`!${f.id}`))}><Copy className="h-4 w-4" aria-hidden="true" />{copiado === f.id ? "Copiado" : copiado === `!${f.id}` ? "Não copiou" : "Copiar pedido"}</BotaoSecundario>
                {tel ? <BotaoSecundario asChild><a href={`https://wa.me/${tel.slice(1)}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" aria-hidden="true" />WhatsApp</a></BotaoSecundario> : null}
                {f.email ? <BotaoSecundario asChild><a href={`mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent("Encomenda da BMG Services")}&body=${encodeURIComponent(texto)}`}><Mail className="h-4 w-4" aria-hidden="true" />Email</a></BotaoSecundario> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const PRAZOS = [{ id: "1", nome: "Este mês" }, { id: "3", nome: "3 meses" }, { id: "12", nome: "12 meses" }] as const;
/** O primeiro dia do mês, em Lisboa, há tantos meses. */
const inicio = (meses: number): string => { const [a, m] = diaLisboa(new Date()).split("-").map(Number) as [number, number]; return new Date(Date.UTC(a, m - meses, 1)).toISOString(); };
function Gastos() {
  const [prazo, setPrazo] = useState<(typeof PRAZOS)[number]["id"]>("1"), desde = inicio(Number(prazo)), q = useSaidas(desde, true), clientes = useClientes();
  const nome = new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), l = gastoPorCliente(q.data ?? [], desde), total = l.reduce((s, x) => s + x.valor, 0), maior = Math.max(...l.map((x) => x.valor), 0), semCusto = l.reduce((s, x) => s + x.semCusto, 0);
  return (
    <section aria-label="Gastos por cliente" className="space-y-4">
      <Pastilhas rotulo="Desde quando" valor={prazo} opcoes={PRAZOS} aoMudar={setPrazo} />
      {q.isLoading ? <Carregando /> : q.error ? <ErroLeitura erro={q.error} /> : !l.length ? <Vazio titulo="Ainda não saiu nada" texto="Quando tirares material para um cliente, aparece aqui quanto custou." /> : (
        <div className={cn(CARTAO, "bms-entra space-y-4 p-5")}>
          <p><span className="text-3xl font-bold tabular-nums">{euros(total)}</span> <span className="text-muted-foreground">em material, sem IVA</span></p>
          <ul className="space-y-4">{l.map((x) => (
            <li key={x.cliente ?? "sem"} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words font-semibold">{x.cliente ? nome.get(x.cliente) ?? "Cliente retirado" : "Sem dizer para onde"}</span><span className="shrink-0 font-bold tabular-nums">{euros(x.valor)}</span></div>
              <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[hsl(var(--cartao-dentro))]"><div className="h-full rounded-full bg-primary" style={{ width: `${maior ? (x.valor / maior) * 100 : 0}%` }} /></div>
              <p className="text-sm text-muted-foreground">{x.saidas} {x.saidas === 1 ? "saída" : "saídas"}</p>
            </li>
          ))}</ul>
          {semCusto ? <p className="text-sm text-muted-foreground">{semCusto} {semCusto === 1 ? "saída não conta: esse produto ainda não tinha custo" : "saídas não contam: esses produtos ainda não tinham custo"}.</p> : null}
        </div>
      )}
    </section>
  );
}
