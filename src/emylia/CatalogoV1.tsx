// O Catálogo do V1 (14/10/2026): seis secções em separadores (Serviços, Produtos, Equipamentos,
// Consumíveis, Técnicos e Ligações, o mapa das relações em LigacoesCatalogo.tsx), com o modelo completo da V2 (custos, receitas, produtos), no aspeto
// simples. Tocar num serviço abre a ficha do serviço no lugar da lista (FichaServicoSimples).
// Escala para centenas de serviços e milhares de produtos: as contas ficam em useMemo e as listas
// mostram aos poucos ("Mostrar mais").
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Clock, Plus, Trash2, TriangleAlert, UserX } from "lucide-react";
import { LISTA, NOTA, VALORES, REALCE, Novo, Procurar, Vazio } from "./pecasListaCatalogo";
import { ProdutosPagina } from "./ProdutosPagina";
import { FichaProdutoAberto } from "./FichaProdutoAberto";
import { FichaProduto } from "./FichaProduto";
import type { LinhaPaginaProduto } from "./real/produtosPaginados";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { eur, nfmt, pct, type SvcId } from "./motor";
import type { Ctx } from "./pecas";
import { aplicarTodos, dataPT, listaCatalogoCompleta, origemHora, pesquisar, type Custos, type ItemLista } from "./v2/custosModelo";
import { fasesDoServico } from "./fasesObra";
import { LigarMicrotarefas } from "./MicrotarefasServico";
import { lerCustos, mudarCustos, useCustos } from "./v2/custosStore";
import { caminho, noDoServico, oficios, type Catalogo } from "./v2/catalogoModelo";
import { useCatalogo } from "./v2/catalogoStore";
import { Escolha, ICONE_ALERTA, NumeroCelula, TextoCelula } from "./v2/pecasCustos";
import { FotoOuIlustracao, IconeServico } from "./ilustracoes";
import { desempenhoServicos, desempenhoTecnicos } from "./desempenhoCatalogo";
import { ENTRADA, NavCategorias, NavOficios, ORDENS, PainelDesempenho, PainelProdutos, usePrefsCatalogo, type Ordem } from "./PainelCatalogo";
import { FichaServicoSimples } from "./FichaServicoSimples";
import { tomarFichaPendente } from "./fichaNav";
import { montarCatalogo, type Ref } from "./ligacoes";
import { LigacoesCatalogo, abrirLigacoesEm } from "./LigacoesCatalogo";
import { GestaoCatalogo, type SeparadorGestao } from "./GestaoCatalogo";
import {
  FILTROS_V1, agruparPorOficio, iconeDoServico, margemEmPalavras, passaFiltroV1, pesquisarProdutos, precoProduto,
  quebraEquip, tecnicosCatalogo, usosEquip, type ConsCatalogo, type FiltroV1,
} from "./fichaServico";
import { useParamUrl } from "./usarParamUrl";
import { CriarNoCatalogo } from "./CriarNoCatalogo";
import { ComboPesquisa, type ItemCombo } from "./ComboPesquisa";
import { Campo } from "./pecasForm";
import { SEM_CATEGORIA_PRODUTO, SEM_FILTRO_PRODUTOS, haProdutosSemCategoria, modelosDeProdutos, normalizarMarca, categoriasDeProdutos, filtrarProdutosCatalogo, subcategoriasDeProdutos, type FiltroProdutos } from "./filtroProdutosCatalogo";
import { rotuloModelo } from "./modelosDados";
import { PROVISORIA } from "./ReferenciaFicha";
import { ResumoAtributos } from "./AtributosProduto";
import type { FichaProdutoReal } from "./fichaProdutoDados";
import { BarraSelecao, CaixaLinha, useSelecao } from "./MarcarArmazens";
import { TIPOS_CRIAR, consumiveisComCriados, type TipoCriar } from "./criarCatalogo";
import { ehCriado } from "./catalogo";
import { MateriaisModelo } from "./MateriaisModelo";
import { podeCriarTipo, usePermissoesCatalogo } from "./permissoesCatalogo";
import { CAMINHO_SECCAO, caminhoProduto, caminhoServico, grupoDaSeccao, idSeparadorCatalogo, separadorDaSeccao, usaLeituraLeve, type RotaCatalogo } from "./catalogoRotas";
import { SeparadoresCatalogo } from "./SeparadoresCatalogo";
import { catalogoParcial } from "./real/catalogoLeve";
import { servidorLigacoes } from "./real/ligacoesServidor";
import { opcoesArmazemEquip, useArmazensEquipamento, type ArmazemEquip } from "./real/armazensEquipamento";

type Seccao = "servicos" | "produtos" | "equipamentos" | "consumiveis" | "tecnicos" | "ligacoes";
const SECCOES: [Seccao, string][] = [["servicos", "Serviços"], ["produtos", "Produtos"], ["equipamentos", "Equipamentos"], ["consumiveis", "Consumíveis"], ["tecnicos", "Técnicos"], ["ligacoes", "Ligações"]];
const POR_GRUPO = 8, POR_PAGINA = 40;
const CHIP = (on: boolean) => cn("inline-flex min-h-11 items-center rounded-lg border px-4 text-[15px] transition-colors", on ? "border-primary bg-primary/10 font-medium" : "border-input bg-card hover:bg-muted");

// a página lembra-se do separador enquanto a sessão dura (ex.: ao voltar de um orçamento)
let ultimaSeccao: Seccao = "servicos";

function MostrarMais({ faltam, onClick }: { faltam: number; onClick: () => void }) {
  if (faltam <= 0) return null;
  return (
    <Button variant="outline" className="mt-3 min-h-11 text-[15px]" onClick={onClick}>
      Mostrar mais ({faltam})
    </Button>
  );
}
/** 27/10: as fórmulas ficam fechadas; quem quer saber abre. */
const ComoSeCalcula = ({ children }: { children: ReactNode }) => (
  <details className="group mt-6 text-[15px]">
    <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-primary underline-offset-4 hover:underline">Como se calcula</summary>
    <p className={cn(NOTA, "mt-1")}>{children}</p>
  </details>
);
/** A lista com o elemento realçado à cabeça. */
const primeiro = <T,>(L: readonly T[], e: (x: T) => boolean): T[] => { const i = L.findIndex(e); return i <= 0 ? [...L] : [L[i], ...L.slice(0, i), ...L.slice(i + 1)]; };

/* ------------------------------------------------------------------ serviços */
function LinhaServico({ i, K, onAbrir, min, alvo, compacta, semDesat }: { i: ItemLista & { caminho: string }; K: Catalogo; onAbrir: (sid: SvcId) => void; min: number; alvo: number; compacta?: boolean; semDesat?: boolean }) {
  // 27/10 (Rúben): o "Preço desatualizado" estava em quase todas as linhas; diz-se uma vez por cima da lista (semDesat) e fica por linha só nesse filtro
  const alertas = semDesat ? i.alertas.filter((a) => a.id !== "desatualizado") : i.alertas;
  // 27/10: duas linhas só. À esquerda o nome (e os alertas, se os há); à direita o preço e a margem com a cor dela.
  const baixa = i.alertas.some((a) => a.id === "abaixo-minimo" || a.id === "abaixo-custo");
  const corMargem = baixa ? "text-destructive" : i.m < alvo / 100 - 0.005 ? "text-warning" : "text-success";
  return (
    <li className={ENTRADA}>
      <button id={`svc-${i.sid}`} type="button" onClick={() => onAbrir(i.sid)} className={cn("group flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left transition-colors sm:flex-nowrap sm:gap-4", compacta ? "min-h-12 py-2" : "min-h-16 py-3")}>
        <span className={cn("grid shrink-0 place-items-center rounded-xl bg-muted text-foreground/70 transition-transform duration-200 group-hover:scale-105 group-hover:bg-primary/10 group-hover:text-primary", compacta ? "h-9 w-9" : "h-11 w-11")}><IconeServico k={iconeDoServico(K, i.sid, i.n, i.oficio)} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium group-hover:underline">{i.n}{ehCriado(i.sid) && <span className="ml-2 inline-flex rounded-full bg-sky-100 px-2 py-0.5 align-middle text-xs font-medium text-sky-800 dark:bg-sky-950 dark:text-sky-200">Criado aqui</span>}</span>
          {alertas.length > 0 && (
            <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[15px]">
              {alertas.map((a) => { const { I, cor } = ICONE_ALERTA[a.id]; return <span key={a.id} className="inline-flex items-center gap-1"><I className={cn("h-4 w-4", cor)} aria-hidden="true" />{a.t}</span>; })}
            </span>
          )}
        </span>
        <span className={cn(VALORES, "pl-14 sm:pl-0")}>
          <span className="block text-[15px] font-medium tabular-nums">{eur(i.preco)} €/{i.un}</span>
          <span className={cn("flex items-center gap-1 text-[15px] tabular-nums sm:justify-end", corMargem)}>
            {baixa && <TriangleAlert className="h-4 w-4" aria-hidden="true" />}margem {pct(i.m)}<span className="sr-only">, {margemEmPalavras(i.m, min, alvo)}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** 2/12: a ordem dos serviços como a lista os mostrou da última vez (pesquisa, filtro, ofício e ordem), para o «Seguinte» da ficha. */
let ordemVista: SvcId[] | null = null;

function Servicos({ S, itens, K, onAbrir, min, alvo }: { S: Ctx["S"]; itens: (ItemLista & { caminho: string; no: string | null })[]; K: Catalogo; onAbrir: (sid: SvcId) => void; min: number; alvo: number }) {
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<FiltroV1 | null>(null);
  const [of, setOf] = useState<string | null>(null);
  const [mais, setMais] = useState<Record<string, number>>({});
  const [prefs, setPrefs] = usePrefsCatalogo();
  const ordem = useMemo(() => oficios(K.arvore).map((o) => o.n), [K.arvore]);
  // 23/10: o desempenho (negócios ganhos, horas das obras, técnicos) — S muda no sítio: recalcula a cada render, é barato
  const ds = desempenhoServicos(S), tecs = desempenhoTecnicos(S);
  const comOficio = useMemo(() => itens.map((i) => ({ ...i, oficio: oficioDe(K, i.no) ?? i.oficio })), [itens, K]);
  const ordenar = (L: typeof comOficio, o: Ordem) => L.sort((a, b) =>
    o === "receita" ? (ds.get(b.sid)?.receita ?? 0) - (ds.get(a.sid)?.receita ?? 0) || b.usos - a.usos
      : o === "margem" ? a.m - b.m
        : o === "nome" ? a.n.localeCompare(b.n, "pt")
          : (Number(b.emUso) - Number(a.emUso)) || b.usos - a.usos); // em uso primeiro, depois os mais pedidos
  const grupos = useMemo(() => {
    const L = (pesquisar(comOficio, q) as typeof comOficio).filter((i) => passaFiltroV1(i, filtro) && (!of || i.oficio === of));
    return agruparPorOficio(ordenar(L, prefs.ordem), ordem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comOficio, q, filtro, of, ordem, prefs.ordem, ds]);
  // a coluna dos ofícios: todos (sem o filtro de ofício), com a margem média dos serviços em uso
  const nav = useMemo(() => agruparPorOficio((pesquisar(comOficio, q) as typeof comOficio).filter((i) => passaFiltroV1(i, filtro)), ordem).map((g) => {
    const u = g.itens.filter((i) => i.emUso);
    return { oficio: g.oficio, n: g.itens.length, m: u.length ? u.reduce((a, i) => a + i.m, 0) / u.length : null };
  }), [comOficio, q, filtro, ordem]);
  const total = grupos.reduce((a, g) => a + g.itens.length, 0);
  ordemVista = grupos.flatMap((g) => g.itens.map((i) => i.sid));
  const nDesat = grupos.reduce((a, g) => a + g.itens.filter((i) => i.alertas.some((x) => x.id === "desatualizado")).length, 0);
  const escolherFiltro = (f: FiltroV1 | null) => { setFiltro(f); setMais({}); };
  const podeServicos = usePermissoesCatalogo().servicos;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[13rem_minmax(0,1fr)_20rem]">
      <div className="min-w-0 xl:col-start-2 xl:row-start-1">
        {/* 25/11: as microtarefas das tarefas reais da Mudelar no Infraspeak, ligadas aos serviços de uma vez */}
        <LigarMicrotarefas pode={podeServicos} itens={comOficio.map((i) => ({ sid: i.sid, n: i.n, oficio: i.oficio, un: i.un }))}
          horas={(sid) => (comOficio.find((x) => x.sid === sid)?.rec.mo ?? []).reduce((a, m) => a + m.h, 0)}
          fase={(sid, n, o) => fasesDoServico(K, sid as SvcId, n, o)[0]} />
        <div className="flex flex-wrap items-center gap-3">
          <Procurar v={q} onChange={(v) => { setQ(v); setMais({}); }} rotulo="Procurar serviço" ph="Procurar serviço ou ofício" />
          <label className="flex items-center gap-2 text-[15px]"><span className="text-muted-foreground">Ordenar</span>
            <select value={prefs.ordem} onChange={(e) => setPrefs((p) => ({ ...p, ordem: e.target.value as Ordem }))} aria-label="Ordenar os serviços"
              className="h-11 rounded-lg border border-input bg-card px-3 text-[15px] outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25">
              {ORDENS.map((o) => <option key={o.id} value={o.id}>{o.t}</option>)}
            </select>
          </label>
        </div>
        <div role="group" aria-label="Mostrar" className="mt-3 flex flex-wrap gap-2 xl:hidden">
          {FILTROS_V1.map((f) => <button key={f.t} type="button" aria-pressed={filtro === f.id} onClick={() => escolherFiltro(f.id)} className={CHIP(filtro === f.id)}>{f.t}</button>)}
        </div>
        <p className={cn(NOTA, "mt-4")} aria-live="polite">{total === 1 ? "1 serviço" : `${total} serviços`}{q.trim() ? ` com «${q.trim()}»` : ""}{of ? ` em ${of}` : ""}
          {of && <button type="button" onClick={() => setOf(null)} className="ml-2 font-medium text-primary underline-offset-4 hover:underline">ver todos</button>}
        </p>
        {nDesat > 0 && filtro !== "desatualizado" && (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[15px]">
            <Clock className="h-4 w-4 text-warning" aria-hidden="true" />{nDesat === 1 ? "1 serviço" : `${nDesat} serviços`} com preço desatualizado
            <button type="button" onClick={() => escolherFiltro("desatualizado")} className="min-h-10 px-1 font-medium text-primary underline-offset-4 hover:underline">Ver</button>
          </p>
        )}
        {grupos.map((g) => {
          const n = mais[g.oficio] ?? POR_GRUPO;
          return (
            <section key={g.oficio} aria-label={g.oficio} className="mt-6">
              <h3 className="text-lg font-semibold">{g.oficio} <span className="font-normal text-muted-foreground">· {g.itens.length}</span></h3>
              <ul className={cn(LISTA, "mt-2")}>
                {g.itens.slice(0, n).map((i) => <LinhaServico key={i.sid} i={i} K={K} onAbrir={onAbrir} min={i.min} alvo={alvo} compacta={prefs.compacta} semDesat={filtro !== "desatualizado"} />)}
              </ul>
              <MostrarMais faltam={g.itens.length - n} onClick={() => setMais((m) => ({ ...m, [g.oficio]: n + 20 }))} />
            </section>
          );
        })}
        {!total && <ul className={cn(LISTA, "mt-3")}><Vazio>Nada com esse nome ou filtro.</Vazio></ul>}
      </div>
      <div className="xl:col-start-1 xl:row-start-1">
        <NavOficios grupos={nav} sel={of} onSel={(o) => { setOf(o); setMais({}); }} filtros={FILTROS_V1.map((f) => (
          <button key={f.t} type="button" aria-pressed={filtro === f.id} onClick={() => escolherFiltro(f.id)}
            className={cn("flex min-h-10 items-center rounded-lg px-3 text-left text-[15px] transition-colors", filtro === f.id ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            <span className="sr-only">Mostrar: </span>{f.t}
          </button>
        ))} />
      </div>
      <div className="hidden lg:col-start-2 lg:row-start-1 lg:block xl:col-start-3">
        <div className="lg:sticky lg:top-6">
          <PainelDesempenho itens={comOficio} ds={ds} tecs={tecs} prefs={prefs} setPrefs={setPrefs} onAbrir={onAbrir} />
        </div>
      </div>
    </div>
  );
}
/** O ofício (nome) de um nó da árvore. */
/** 2/12: o serviço anterior e o seguinte do aberto: pela ordem que a lista mostrou; aberto pelo endereço, os do mesmo ofício, em uso primeiro. */
function vizinhosDe(sid: SvcId, itens: (ItemLista & { no: string | null })[], K: Catalogo) {
  const nome = new Map(itens.map((i) => [i.sid, i.n]));
  let ordem = ordemVista && ordemVista.includes(sid) ? ordemVista : null;
  if (!ordem) {
    const of = (i: ItemLista & { no: string | null }) => oficioDe(K, i.no) ?? i.oficio;
    const meu = itens.find((i) => i.sid === sid);
    ordem = itens.filter((i) => !meu || of(i) === of(meu)).sort((a, b) => (Number(b.emUso) - Number(a.emUso)) || b.usos - a.usos).map((i) => i.sid);
  }
  const k = ordem.indexOf(sid);
  if (k < 0) return undefined;
  const de = (x?: SvcId) => (x && nome.has(x) ? { sid: x, n: nome.get(x)! } : undefined);
  return { ant: de(ordem[k - 1]), seg: de(ordem[k + 1]), pos: k + 1, total: ordem.length };
}

function oficioDe(K: Catalogo, no: string | null): string | null {
  if (!no) return null;
  const n = K.arvore.find((x) => x.id === no);
  if (!n) return null;
  return n.pai == null ? n.n : K.arvore.find((x) => x.id === n.pai)?.n ?? null;
}

/* ------------------------------------------------------------------ produtos */
function Produtos({ K, nomeServico, onAbrir, onAbrirProduto, margem, novo, real, anunciar, extra }: { K: Catalogo; nomeServico: (sid: SvcId) => string; onAbrir: (sid: SvcId) => void; onAbrirProduto: (id: string) => void; margem: number; novo?: string; real?: FichaProdutoReal; anunciar: (msg: string) => void; extra?: ReactNode }) {
  const sl = useSelecao();
  // 29/10: no modo Selecionar, tocar na linha (ou no nome) marca-a em vez de abrir a ficha
  const tocar = (id: string) => (sl.sel ? sl.alternar(id) : onAbrirProduto(id));
  const [q, setQ] = useState("");
  // 16/11: três filtros só de produtos (categoria, subcategoria, marca) em vez do «Ofício» dos serviços; ver filtroProdutosCatalogo.ts
  const [f, setF] = useState<FiltroProdutos>(SEM_FILTRO_PRODUTOS);
  const [n, setN] = useState(POR_PAGINA);
  const semCat = useMemo(() => haProdutosSemCategoria(K), [K.produtos, K.categoriasProduto]); // eslint-disable-line react-hooks/exhaustive-deps
  const nomeRamo = (x: { n: string; inativa?: true }) => (x.inativa ? `${x.n} (desativada)` : x.n);
  // «Sem categoria de produto» fecha a lista, e só se oferece se há produtos assim (os que só têm o ofício dos serviços não se alcançam de outra maneira)
  const cats = useMemo(() => [...categoriasDeProdutos(K).map((x): ItemCombo => ({ id: x.id, nome: nomeRamo(x) })), ...(semCat ? [{ id: SEM_CATEGORIA_PRODUTO, nome: "Sem categoria de produto" }] : [])], [K.arvore, K.produtos, K.categoriasProduto, semCat]); // eslint-disable-line react-hooks/exhaustive-deps
  const marcas = useMemo(() => { const vistas = new Set<string>(); return K.marcas.map((m) => m.trim()).filter((m) => { const k = normalizarMarca(m); if (!k || vistas.has(k)) return false; vistas.add(k); return true; }).map((m): ItemCombo => ({ id: m, nome: m })); }, [K.marcas]);
  // o filtro escolhido que deixou de existir na lista (releitura do Catálogo) repõe-se, em vez de mostrar o id
  const catOk = !f.cat || cats.some((x) => x.id === f.cat);
  const cat = catOk ? f.cat : "";
  const subs = useMemo(() => subcategoriasDeProdutos(K, cat).map((x): ItemCombo => ({ id: x.id, nome: nomeRamo(x) })), [K.arvore, K.produtos, K.categoriasProduto, cat]); // eslint-disable-line react-hooks/exhaustive-deps
  // 16/11: o modelo depende da subcategoria; só se oferece quando a base trouxe os modelos (K.modelos)
  const sub = cat && subs.some((x) => x.id === f.sub) ? f.sub : "";
  const modelosFiltro = useMemo(() => modelosDeProdutos(K, sub).map((x): ItemCombo => ({ id: x.id, nome: x.inativa ? `${x.n} (desativado)` : x.n })), [K.modelos, K.produtos, sub]); // eslint-disable-line react-hooks/exhaustive-deps
  const modelo = modelosFiltro.some((x) => x.id === f.modelo) ? f.modelo ?? "" : "";
  const fe: FiltroProdutos = { cat, sub, marca: marcas.some((x) => normalizarMarca(x.nome) === normalizarMarca(f.marca)) ? f.marca : "", modelo };
  useEffect(() => { if (fe.cat !== f.cat || fe.sub !== f.sub || fe.marca !== f.marca || modelo !== (f.modelo ?? "")) setF(fe); }, [fe.cat, fe.sub, fe.marca, modelo]); // eslint-disable-line react-hooks/exhaustive-deps
  const L = useMemo(() => primeiro(pesquisarProdutos(filtrarProdutosCatalogo(K, K.produtos, fe), q), (p) => p.id === novo), [K, q, fe.cat, fe.sub, fe.marca, modelo, novo]); // eslint-disable-line react-hooks/exhaustive-deps
  const mudar = (p: Partial<FiltroProdutos>) => { setF((a) => ({ ...a, ...p })); setN(POR_PAGINA); };
  const atual = (itens: readonly ItemCombo[], id: string): ItemCombo | null => (id ? itens.find((x) => normalizarMarca(x.id) === normalizarMarca(id)) ?? null : null);
  // 16/11: a coluna da esquerda (categorias, com o nº de produtos que a pesquisa e a marca deixam) e a do resumo (sobre o Catálogo todo)
  const nav = useMemo(() => {
    const base = pesquisarProdutos(K.produtos, q);
    const conta = (cat: string) => filtrarProdutosCatalogo(K, base, { cat, sub: "", marca: fe.marca }).length;
    return { total: conta(""), grupos: cats.map((c) => ({ id: c.id, nome: c.nome, n: conta(c.id) })) };
  }, [K, q, cats, fe.marca]);
  const resumo = useMemo(() => ({
    semReferencia: K.produtos.filter((p) => !p.sku || PROVISORIA.test(p.sku)).length,
    semCategoria: filtrarProdutosCatalogo(K, K.produtos, { cat: SEM_CATEGORIA_PRODUTO, sub: "", marca: "" }).length,
    semMarca: K.produtos.filter((p) => !p.marca?.trim()).length,
  }), [K]);
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[13rem_minmax(0,1fr)_20rem]">
      <div className="min-w-0 xl:col-start-2 xl:row-start-1">
      <div className="flex flex-wrap items-end gap-3">
        <Procurar v={q} onChange={(v) => { setQ(v); setN(POR_PAGINA); }} rotulo="Procurar produto" ph="Nome, marca, referência ou subcategoria" />
        <Campo rot="Categoria" className="w-full sm:w-56">{(id) => (
          <ComboPesquisa id={id} rotulo="Categoria" itens={cats} atual={atual(cats, fe.cat)} semValor="Todas as categorias" semValorComoValor placeholder="Todas as categorias" vazio="Nenhuma categoria encontrada"
            onEscolher={(i) => mudar({ cat: i.id, sub: "", modelo: "" })} />
        )}</Campo>
        <Campo rot="Subcategoria" dica={!fe.cat ? "Escolha primeiro a categoria." : fe.cat === SEM_CATEGORIA_PRODUTO ? "«Sem categoria de produto» não tem subcategorias." : undefined} className="w-full sm:w-56">{(id) => (
          <ComboPesquisa id={id} rotulo="Subcategoria" itens={subs} atual={atual(subs, fe.sub)} desativado={!fe.cat || fe.cat === SEM_CATEGORIA_PRODUTO} semValor="Todas as subcategorias" semValorComoValor placeholder="Todas as subcategorias" vazio="Nenhuma subcategoria encontrada"
            onEscolher={(i) => mudar({ sub: i.id, modelo: "" })} />
        )}</Campo>
        {K.modelos && (
          <Campo rot="Modelo" dica={!sub ? "Escolha primeiro a subcategoria." : undefined} className="w-full sm:w-56">{(id) => (
            <ComboPesquisa id={id} rotulo="Modelo" itens={modelosFiltro} atual={atual(modelosFiltro, modelo)} desativado={!sub} semValor="Todos os modelos" semValorComoValor placeholder="Todos os modelos" vazio="Esta subcategoria não tem modelos"
              onEscolher={(i) => mudar({ modelo: i.id })} />
          )}</Campo>
        )}
        <Campo rot="Marca" className="w-full sm:w-56">{(id) => (
          <ComboPesquisa id={id} rotulo="Marca" itens={marcas} atual={atual(marcas, fe.marca)} semValor="Todas as marcas" semValorComoValor placeholder="Todas as marcas" vazio="Nenhuma marca encontrada"
            onEscolher={(i) => mudar({ marca: i.id })} />
        )}</Campo>
        {!sl.sel && <BarraSelecao s={sl} filtrados={L} real={real} anunciar={anunciar} tipo="produtos" />}
      </div>
      {sl.sel && <BarraSelecao s={sl} filtrados={L} real={real} anunciar={anunciar} tipo="produtos" />}
      <p className={cn(NOTA, "mt-4")} aria-live="polite">{L.length === 1 ? "1 produto" : `${L.length} produtos`}</p>
      <ul className={cn(LISTA, "mt-2")}>
        {/* 29/10: tocar na linha abre a ficha do produto; o nome é o botão (teclado e leitor de ecrã); o «Traz:» abre o serviço */}
        {L.slice(0, n).map((p) => (
          <li key={p.id} onClick={() => tocar(p.id)} className={cn("group flex min-h-[4.5rem] cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 py-3 sm:flex-nowrap sm:gap-4", p.id === novo && REALCE)}>
            <CaixaLinha id={p.id} nome={p.n} s={sl} />
            <FotoOuIlustracao fotos={p.fotos} nome={p.n} k={p.img ?? "generico"} />
            <span className="min-w-0 flex-1">
              <button id={`prod-${p.id}`} type="button" onClick={(e) => { e.stopPropagation(); tocar(p.id); }} className="block text-left text-[15px] font-medium group-hover:underline">{p.n}{p.id === novo && <Novo />}</button>
              {(p.marca || p.sku || p.modelo) && <span className={cn(NOTA, "block")}>{[p.marca, p.modelo ? rotuloModelo({ numero: p.modeloNumero ?? 0, nome: p.modelo }) : "", p.sku ? `ref. ${p.sku}` : ""].filter(Boolean).join(" · ")}</span>}
              <ResumoAtributos p={p} defs={K.atributos} />
              {p.servico && (
                <button type="button" onClick={(e) => { e.stopPropagation(); onAbrir(p.servico!); }} className="mt-0.5 inline-flex min-h-11 items-center text-left text-[15px] font-medium text-primary underline-offset-4 hover:underline sm:min-h-0">
                  Traz: {nomeServico(p.servico)}
                </button>
              )}
            </span>
            <span className={cn(VALORES, "pl-[4.75rem] sm:pl-0")}>
              <span className="block text-[15px] font-medium tabular-nums">{eur(precoProduto(p, margem))} €/{p.un}</span>
            </span>
          </li>
        ))}
        {!L.length && <Vazio>Nenhum produto com esse nome.</Vazio>}
      </ul>
      <MostrarMais faltam={L.length - n} onClick={() => setN(n + POR_PAGINA)} />
      {extra}
      </div>
      <div className="xl:col-start-1 xl:row-start-1">
        <NavCategorias grupos={nav.grupos} total={nav.total} sel={fe.cat} onSel={(id) => mudar({ cat: id, sub: "" })} />
      </div>
      <div className="hidden lg:col-start-2 lg:row-start-1 lg:block xl:col-start-3">
        <div className="lg:sticky lg:top-6">
          <PainelProdutos total={K.produtos.length} {...resumo} onSemCategoria={semCat ? () => { setQ(""); mudar({ cat: SEM_CATEGORIA_PRODUTO, sub: "", marca: "" }); } : undefined} />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ equipamentos */
/** 26/11: o nome do armazém num distintivo pequeno (a lista e a ficha do equipamento). */
const SeloArmazem = ({ nome }: { nome: string }) => (
  <span className="ml-2 inline-flex max-w-full items-center truncate rounded-full bg-muted px-2 py-0.5 align-middle text-xs font-medium text-muted-foreground" title={`Armazém: ${nome}`}>
    <span className="sr-only">Armazém: </span>{nome}
  </span>
);
/** `armazens` (26/11): os armazéns da organização para o seletor «Armazém»; undefined = sem base (protótipo) ou ainda a ler, e o seletor não aparece. */
function Equipamentos({ S, C, mudar, novo, armazens }: { S: Ctx["S"]; C: Custos; mudar: (fn: (c: Custos) => void, msg: string) => void; novo?: string; armazens?: readonly ArmazemEquip[] }) {
  const [aberto, setAberto] = useState<string | null>(null);
  // 03/11: mudar um equipamento grava com cat_guardar_equipamento_horas (services.edit); sem a permissão não há «Editar».
  const pode = usePermissoesCatalogo().servicos;
  const campos: [keyof Custos["equip"][number], string, string][] = [["compra", "Compra", "€"], ["residual", "Valor residual", "€"], ["vida", "Vida útil", "h"], ["manutAno", "Manutenção", "€/ano"], ["usoAno", "Uso", "h/ano"]];
  return (
    <>
      <ul className={LISTA}>
        {primeiro(C.equip, (e) => e.id === novo).map((e) => {
          const q = quebraEquip(e), ab = aberto === e.id, u = usosEquip(S, C, e.id);
          return (
            <li key={e.id} className={cn("py-3", e.id === novo && REALCE)}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium">{e.n}{e.id === novo && <Novo />}{e.armazemId && <SeloArmazem nome={e.armazemNome?.trim() || armazens?.find((a) => a.id === e.armazemId)?.nome || "Armazém"} />}</span>
                  <span className={cn(NOTA, "block tabular-nums")}>compra {eur(e.compra)} € · vida útil {nfmt(e.vida)} h{u ? ` · em ${u} ${u === 1 ? "serviço" : "serviços"} em uso` : ""}</span>
                </span>
                <span className={VALORES}>
                  <span className="block text-[15px] font-medium tabular-nums">{eur(q.total)} €/h</span>
                </span>
              </div>
              {pode && <button type="button" aria-expanded={ab} aria-label={`${ab ? "Fechar" : "Editar"} ${e.n}`} onClick={() => setAberto(ab ? null : e.id)} className="mt-1 inline-flex min-h-11 items-center text-left text-[15px] font-medium text-primary underline-offset-4 hover:underline">
                {ab ? "Fechar" : "Editar"}
              </button>}
              {ab && pode && (
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <label className="col-span-2 grid gap-1 sm:col-span-5"><span className="text-[15px] font-medium">Nome</span>
                    <TextoCelula rotulo="Nome do equipamento" v={e.n} onSet={(v) => mudar((c) => { c.equip.find((x) => x.id === e.id)!.n = v; }, "Nome mudado")} /></label>
                  {campos.map(([k, t, un]) => (
                    <label key={k} className="grid gap-1"><span className="text-[15px] font-medium">{t} ({un})</span>
                      <NumeroCelula rotulo={`${t} de ${e.n}`} w="w-full" v={e[k] as number} onSet={(v) => mudar((c) => { (c.equip.find((x) => x.id === e.id)! as unknown as Record<string, number>)[k] = v; }, `${t} de ${e.n}: ${nfmt(v)} ${un}`)} /></label>
                  ))}
                  {armazens && (
                    <label className="col-span-2 grid gap-1 sm:col-span-5"><span className="text-[15px] font-medium">Armazém</span>
                      <Escolha rotulo={`Armazém de ${e.n}`} w="w-full sm:w-80" v={e.armazemId ?? ""} opcoes={opcoesArmazemEquip(armazens, { id: e.armazemId, nome: e.armazemNome })}
                        onSet={(v) => {
                          const nome = v ? armazens.find((a) => a.id === v)?.nome ?? e.armazemNome ?? null : null;
                          mudar((c) => { const x = c.equip.find((y) => y.id === e.id)!; x.armazemId = v || null; x.armazemNome = nome; }, v ? `${e.n}: armazém ${nome ?? ""}`.trim() : `${e.n}: sem armazém`);
                        }} />
                    </label>
                  )}
                  <p className={cn(NOTA, "col-span-2 tabular-nums sm:col-span-5")}>{q.texto}</p>
                </div>
              )}
            </li>
          );
        })}
        {!C.equip.length && <Vazio>Sem equipamentos.</Vazio>}
      </ul>
      <ComoSeCalcula>O €/h de cada equipamento: (compra − valor residual) ÷ vida útil + manutenção do ano ÷ horas de uso do ano. Entra no custo dos serviços que o usam.</ComoSeCalcula>
    </>
  );
}

/* ------------------------------------------------------------------ consumíveis */
function Consumiveis({ todos, C, nomeServico, novo, onAbrirConsumivel, real, anunciar }: { todos: ConsCatalogo[]; C: Custos; nomeServico: (sid: SvcId) => string; novo?: string; onAbrirConsumivel: (id: string) => void; real?: FichaProdutoReal; anunciar: (msg: string) => void }) {
  const sl = useSelecao();
  // 29/10: tocar na linha abre a ficha do consumível (se tem id de produto); no modo Selecionar, marca-a
  const tocar = (id?: string) => { if (!id) return; if (sl.sel) sl.alternar(id); else onAbrirConsumivel(id); };
  const [q, setQ] = useState("");
  const [n, setN] = useState(POR_PAGINA);
  const L = useMemo(() => { const qq = q.trim().toLowerCase(); return primeiro(qq ? todos.filter((x) => `${x.n} ${x.fornecedor}`.toLowerCase().includes(qq)) : todos, (x) => x.n === novo); }, [todos, q, novo]);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Procurar v={q} onChange={(v) => { setQ(v); setN(POR_PAGINA); }} rotulo="Procurar consumível" ph="Nome ou fornecedor" />
        {!sl.sel && <BarraSelecao s={sl} filtrados={L} real={real} anunciar={anunciar} tipo="consumíveis" />}
      </div>
      {sl.sel && <BarraSelecao s={sl} filtrados={L} real={real} anunciar={anunciar} tipo="consumíveis" />}
      <ul className={cn(LISTA, "mt-4")}>
        {L.slice(0, n).map((x) => (
          <li key={x.n} onClick={() => tocar(x.id)} className={cn("group flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 py-3 sm:flex-nowrap", x.id && "cursor-pointer", x.n === novo && REALCE)}>
            {x.id && <CaixaLinha id={x.id} nome={x.n} s={sl} />}
            <span className="min-w-0 flex-1">
              {x.id
                ? <button id={`cons-${x.id}`} type="button" onClick={(e) => { e.stopPropagation(); tocar(x.id); }} className="block text-left text-[15px] font-medium group-hover:underline">{x.n}{x.n === novo && <Novo />}</button>
                : <span className="block text-[15px] font-medium">{x.n}{x.n === novo && <Novo />}</span>}
              <span className={cn(NOTA, "block")}>{x.fornecedor} · {x.servicos.length === 0 ? "ainda em nenhum serviço" : `em ${x.servicos.length === 1 ? nomeServico(x.servicos[0]) : `${x.servicos.length} serviços`}`}{x.opcionalEm ? ` · opcional em ${x.opcionalEm}` : ""}</span>
            </span>
            <span className={VALORES}>
              {/* 05/11: o custo de compra do consumível só com products.view_cost */}
              <span className="block text-[15px] font-medium tabular-nums">{real?.podeVerCusto === false ? <span title="Sem permissão: products.view_cost">—</span> : <>{eur(x.preco)} €/{x.un}</>}</span>
              <span className={cn("flex items-center gap-1 sm:justify-end text-[15px] tabular-nums", x.desatualizado ? "text-foreground" : "text-muted-foreground")}>
                {x.desatualizado && <Clock className="h-4 w-4 text-warning" aria-hidden="true" />}{dataPT(x.data)}{x.desatualizado ? " · desatualizado" : ""}
              </span>
            </span>
          </li>
        ))}
        {!L.length && <Vazio>Nenhum consumível com esse nome.</Vazio>}
      </ul>
      <MostrarMais faltam={L.length - n} onClick={() => setN(n + POR_PAGINA)} />
    </>
  );
}

/* ------------------------------------------------------------------ técnicos */
function Tecnicos({ S, C, mudar, novo }: { S: Ctx["S"]; C: Custos; mudar: (fn: (c: Custos) => void, msg: string) => void; novo?: string }) {
  // 03/11: o salário do perfil grava com cat_guardar_perfil (services.edit).
  const pode = usePermissoesCatalogo().servicos;
  const L = primeiro(tecnicosCatalogo(S, C), (t) => t.p.id === novo), direcao = S.role === "direcao" && pode;
  // 17/11: eliminar um ofício (services.edit). Tirá-lo de C.perfis faz a página real chamar cat_retirar_perfil; a base recusa
  // se estiver em uso noutro lado (cargos, pessoas, obras…) e o ofício volta ao recarregar, com o motivo na linha de estado.
  const [aEliminar, setAEliminar] = useState<Custos["perfis"][number] | null>(null);
  return (
    <>
      <ul className={LISTA}>
        {L.map(({ p, eh, servicos, hora }) => (
          <li key={p.id} className={cn("flex min-h-16 flex-wrap items-center gap-3 py-3", p.id === novo && REALCE)}>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{p.n}{p.id === novo && <Novo />}</span>
              <span id={`uso-${p.id}`} className={cn(NOTA, "block")}>{servicos ? `${servicos} ${servicos === 1 ? "serviço" : "serviços"} em uso` : "sem serviços em uso"}{pode && servicos > 0 && ": não se pode eliminar"}</span>
              <span className={cn(NOTA, "block")}>{origemHora(hora)}</span>
              {hora.fonte === "rh" && hora.tecnicos.length > 1 && (
                <details className="text-[15px]">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-primary underline-offset-4 hover:underline">Ver os técnicos ({hora.tecnicos.length})</summary>
                  <ul className={cn(NOTA, "tabular-nums")}>{hora.tecnicos.map((t) => <li key={t.n}>{t.n} · {eur(t.custoHora)} €/h</li>)}</ul>
                </details>
              )}
              {eh == null && <span className="mt-0.5 flex items-start gap-1.5 text-[15px]"><UserX className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />Sem custo/hora: conta 0 €.</span>}
            </span>
            {direcao && (
              <label className="flex items-center gap-2"><span className={NOTA}>Salário</span>
                <NumeroCelula rotulo={`Salário de ${p.n}`} v={p.salario ?? 0} onSet={(v) => mudar((c) => { c.perfis.find((x) => x.id === p.id)!.salario = v > 0 ? v : null; }, `Salário de ${p.n}: ${eur(v)} €`)} /><span className={NOTA}>€</span></label>
            )}
            <span className="w-28 shrink-0 text-right text-[15px] font-medium tabular-nums">{eh == null ? "—" : `${eur(eh)} €/h`}</span>
            {pode && (
              <Button type="button" variant="outline" className="min-h-11 gap-2 text-[15px] text-destructive hover:text-destructive"
                aria-label={`Eliminar ${p.n}`} disabled={servicos > 0} aria-describedby={servicos > 0 ? `uso-${p.id}` : undefined}
                title={servicos > 0 ? `Em uso em ${servicos} ${servicos === 1 ? "serviço" : "serviços"}: não se pode eliminar` : undefined}
                onClick={() => setAEliminar(p)}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />Eliminar
              </Button>
            )}
          </li>
        ))}
      </ul>
      <AlertDialog open={aEliminar != null} onOpenChange={(o) => { if (!o) setAEliminar(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar o ofício «{aEliminar?.n}»?</AlertDialogTitle>
            <AlertDialogDescription>Esta ação não se desfaz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancelar</AlertDialogCancel>
            <AlertDialogAction className={cn(buttonVariants({ variant: "destructive" }), "min-h-11")}
              onClick={() => {
                const p = aEliminar;
                setAEliminar(null);
                if (p) mudar((c) => { c.perfis = c.perfis.filter((x) => x.id !== p.id); }, `${p.n} eliminado`);
              }}>Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ComoSeCalcula>O custo/hora de cada ofício é a média do custo/hora dos técnicos dele no RH (Recursos Humanos (exemplo) › Pessoas › ficha › Detalhes laborais › Ofícios de obra). Sem técnicos, usa o salário do perfil: salário × {nfmt(C.par.meses)} meses + TSU de {nfmt(C.par.tsu)}% + seguros (pelo menos 5 % do salário), a dividir por {nfmt(C.par.horasAno)} h produtivas por ano.</ComoSeCalcula>
    </>
  );
}

/* ------------------------------------------------------------------ a página */
const SECCAO_DO_TIPO: Record<TipoCriar, Seccao> = { servico: "servicos", produto: "produtos", equipamento: "equipamentos", consumivel: "consumiveis", tecnico: "tecnicos" };
const NOME_TIPO: Record<TipoCriar, string> = { servico: "Serviço", produto: "Produto", equipamento: "Equipamento", consumivel: "Consumível", tecnico: "Técnico" };
/** real (29/10): só na página real (CatalogoCustos), para a ficha do produto ler e ligar fornecedores. */
/** rota (17/11): debaixo de /catalogo/… a secção e a ficha vêm da rota e cada separador é uma rota (SeparadoresCatalogo, visíveis também nas fichas); o «Gestão» esconde-se. */
export function CatalogoV1({ S, run, real, rota }: Ctx & { real?: FichaProdutoReal; rota?: RotaCatalogo }) {
  const C = useCustos();
  const K = useCatalogo();
  const perms = usePermissoesCatalogo();
  // 26/10: a secção e a ficha aberta vão para o endereço (?sec=…, ?servico=…): o "voltar" do browser fecha a ficha e volta à secção
  const [seccaoEstado, setSeccaoE] = useParamUrl<Seccao>("sec", ultimaSeccao, SECCOES.map(([k]) => k));
  const seccao = rota ? rota.seccao : seccaoEstado;
  const setSeccao = (s: Seccao) => {
    // já na lista dessa secção (sem ficha): não há para onde ir, e navegar juntava ao histórico uma entrada repetida (o «voltar» ficava preso)
    if (rota) { if (!(s === rota.seccao && !rota.produto && !rota.servico)) rota.ir(CAMINHO_SECCAO[s]); return; }
    ultimaSeccao = s; setSeccaoE(s);
  };
  const [pendente] = useState<SvcId | null>(() => tomarFichaPendente());
  const [servicoEstado, setServicoEstado] = useParamUrl<string>("servico", "");
  const servicoUrl = rota ? rota.servico ?? "" : servicoEstado;
  const setServicoUrl = useCallback((v: string, op?: { substituir?: boolean }) => {
    if (rota) rota.ir(v ? caminhoServico(v) : CAMINHO_SECCAO.servicos, op); else setServicoEstado(v, op);
  }, [rota, setServicoEstado]);
  const aberto: SvcId | null = (servicoUrl || null) as SvcId | null;
  const setAberto = useCallback((sid: SvcId | null) => setServicoUrl(sid ?? ""), [setServicoUrl]);
  // 29/10: a ficha do produto também vai para o endereço (?produto=…)
  const [produtoEstado, setProdutoEstado] = useParamUrl<string>("produto", "");
  const produtoAberto = rota ? rota.produto ?? "" : produtoEstado;
  const setProdutoAberto = useCallback((v: string, op?: { substituir?: boolean }) => {
    if (rota) rota.ir(v ? caminhoProduto(v) : CAMINHO_SECCAO.produtos, op); else setProdutoEstado(v, op);
  }, [rota, setProdutoEstado]);
  // 29/10: e a do consumível (?consumivel=…), a mesma ficha na variante consumível
  const [consAberto, setConsAberto] = useParamUrl<string>("consumivel", "");
  const voltarProduto = useRef<string | null>(null);
  // 16/11: as linhas que a lista de Produtos por páginas trouxe (a ficha aberta delas tira daqui o modelo do produto)
  const linhasVistas = useRef(new Map<string, LinhaPaginaProduto>());
  const verLinhas = useCallback((L: readonly LinhaPaginaProduto[]) => { for (const l of L) linhasVistas.current.set(l.id, l); }, []);
  // vindo do orçamento ("Abrir a ficha do serviço"): a ficha abre na entrada do Catálogo (depois de a moldura a juntar ao histórico)
  useEffect(() => { if (pendente) { const t = window.setTimeout(() => setServicoUrl(pendente, { substituir: true }), 0); return () => window.clearTimeout(t); } return undefined; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 27/10: o Criar no Catálogo abre no lugar da lista (?criar=servico|produto|…): o "voltar" do browser fecha-o
  const [criar, setCriar] = useParamUrl<TipoCriar | "">("criar", "", ["", ...TIPOS_CRIAR.map((t) => t.k)]);
  // 18/11: as páginas de Serviços leem o Catálogo sem modelos nem atributos (soServicos): um produto criado aqui nasceria sem eles e com a referência (SKU) errada.
  // Criar um PRODUTO leva à página de Produtos, que lê tudo; o resto cria-se na própria página.
  const produtoNosProdutos = !!rota && usaLeituraLeve(rota.seccao);
  const criarProdutoAqui = produtoNosProdutos && criar === "produto";
  useEffect(() => { if (criarProdutoAqui) rota?.ir(`${CAMINHO_SECCAO.produtos}?criar=produto`, { substituir: true }); }, [criarProdutoAqui]); // eslint-disable-line react-hooks/exhaustive-deps
  const escolherTipoCriar = (t: TipoCriar) => { if (t === "produto" && produtoNosProdutos) rota?.ir(`${CAMINHO_SECCAO.produtos}?criar=produto`); else setCriar(t, { substituir: true }); };
  // 13/11: a gestão do Catálogo (categorias, marcas e atributos) abre no lugar da lista, só na página real. O separador vai no endereço:
  // ?atributos=categorias|subcategorias|modelos|marcas|sku|1 (o «1» é o endereço antigo da gestão dos atributos e continua a abrir os Atributos).
  const [atributosAberto, setAtributosAberto] = useParamUrl<"" | "1" | "categorias" | "subcategorias" | "modelos" | "marcas" | "sku">("atributos", "", ["", "1", "categorias", "subcategorias", "modelos", "marcas", "sku"]);
  const voltarAtributos = useRef(false);
  // 17/11: debaixo da rota, navegar pelo menu para outra rota irmã fecha o Criar e a ficha de consumível (?criar=, ?consumivel=), que são estado
  // desta página e sobreviveriam à mudança (a página não desmonta entre rotas, por causa do autosave)
  const chaveRota = rota ? `${rota.seccao}|${rota.produto ?? ""}|${rota.servico ?? ""}` : null;
  const chaveAnterior = useRef(chaveRota);
  useEffect(() => {
    if (chaveAnterior.current === chaveRota) return;
    chaveAnterior.current = chaveRota;
    setCriar("", { substituir: true });
    setConsAberto("", { substituir: true });
  }, [chaveRota]); // eslint-disable-line react-hooks/exhaustive-deps
  // ao sair da gestão, o foco regressa ao botão «Gestão» (como nas fichas)
  useEffect(() => {
    if (atributosAberto || !voltarAtributos.current) return;
    voltarAtributos.current = false;
    document.getElementById("btn-atributos")?.focus();
  }, [atributosAberto]);
  const [realce, setRealce] = useState<{ t: TipoCriar; id: string } | null>(null);
  const [aviso, setAviso] = useState<{ msg: string; n: number } | null>(null);
  const voltarPara = useRef<SvcId | null>(null);
  const anunciar = useCallback((msg: string) => setAviso((a) => ({ msg, n: (a?.n ?? 0) + 1 })), []);
  const abrir = useCallback((sid: SvcId) => { setAberto(sid); }, [setAberto]);

  /** Muda os custos e leva-os aos serviços em uso (o orçamento usa o mesmo custo). */
  const mudar = (fn: (c: Custos) => void, msg: string) => {
    mudarCustos(fn);
    run(() => aplicarTodos(S, lerCustos()));
    anunciar(msg);
  };

  // o separador escolhido fica à vista na barra (no telemóvel a barra desliza)
  useEffect(() => { document.getElementById(`tab-${seccao}`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [seccao, aberto]);

  // Ao voltar da ficha, o foco regressa ao serviço de onde se saiu.
  useEffect(() => {
    if (aberto || !voltarPara.current) return;
    document.getElementById(`svc-${voltarPara.current}`)?.focus();
    voltarPara.current = null;
  }, [aberto]);
  useEffect(() => {
    if (produtoAberto || consAberto || !voltarProduto.current) return;
    (document.getElementById(`prod-${voltarProduto.current}`) ?? document.getElementById(`cons-${voltarProduto.current}`))?.focus();
    voltarProduto.current = null;
  }, [produtoAberto, consAberto]);

  // S muda no sítio: a chave do que as contas leem (serviços e regras), para o useMemo.
  const chave = JSON.stringify(S.svc) + S.cfg.min + ":" + S.cfg.alvo + ":" + S.cfg.estrutura + ":" + S.deals.length;
  const itens = useMemo(
    () => listaCatalogoCompleta(S, C).map((i) => { const no = noDoServico(K, i.sid, i.oficio); return { ...i, no, caminho: no ? caminho(K.arvore, no) : i.oficio }; }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chave, C, K],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const consumiveis = useMemo(() => consumiveisComCriados(S, C, K), [chave, C, K]);
  const nomes = useMemo(() => new Map(itens.map((i) => [i.sid, i.n])), [itens]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const catLig = useMemo(() => montarCatalogo(S, C, K), [chave, C, K]);
  // 23/11: com o Catálogo leve (as Ligações já não leem os ~29 600 produtos) os produtos do mapa pedem-se ao servidor
  const parcial = !!real && catalogoParcial();
  const servidorLig = useMemo(() => (parcial && real ? servidorLigacoes(real.org) : undefined), [parcial, real?.org]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Abre o separador Ligações centrado num elemento (a partir da ficha). */
  const verLigacoes = useCallback((r: Ref) => {
    abrirLigacoesEm(r);
    if (rota) { rota.ir(CAMINHO_SECCAO.ligacoes); return; }
    setSeccao("ligacoes"); setAberto(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nomeServico = useCallback((sid: SvcId) => nomes.get(sid) ?? sid, [nomes]);
  // 26/11: os armazéns dos equipamentos lêem-se uma vez, só na página real e só quando o separador Equipamentos ou o Criar equipamento abrem
  const armazensEquip = useArmazensEquipamento(real?.org, seccao === "equipamentos" || criar === "equipamento");

  const regiao = (
    <div aria-live="polite" role="status" aria-label="Avisos" className="pointer-events-none sticky bottom-4 z-10 mt-6 flex justify-center">
      {aviso && <p key={aviso.n} className={cn("pointer-events-auto rounded-xl border border-border bg-card px-4 py-2 text-[15px] shadow-[var(--shadow-sm)]", ENTRADA)}>{aviso.msg}</p>}
    </div>
  );

  /** O tipo que o botão Criar escolhe, pelo separador aberto (03/11: se a permissão não deixar, o primeiro que deixe; nenhum = sem botão). */
  const tipoPedido: TipoCriar = seccao === "produtos" ? "produto" : seccao === "equipamentos" ? "equipamento" : seccao === "consumiveis" ? "consumivel" : seccao === "tecnicos" ? "tecnico" : "servico";
  const tipoDaSeccao: TipoCriar | undefined = podeCriarTipo(perms, tipoPedido) ? tipoPedido : TIPOS_CRIAR.find((x) => podeCriarTipo(perms, x.k))?.k;
  const criado = (t: TipoCriar, id: string, nome: string) => {
    anunciar(`${NOME_TIPO[t]} «${nome}» criado.`);
    setCriar("", { substituir: true });
    if (t === "servico") { setServicoUrl(id); return; }
    setRealce({ t, id: t === "consumivel" ? nome : id });
    setSeccao(SECCAO_DO_TIPO[t]);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  };

  if (atributosAberto && real) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-6 sm:px-8 sm:pt-10">
        <GestaoCatalogo real={real} separador={atributosAberto === "1" ? "atributos" : atributosAberto} voltar={() => setAtributosAberto("")} anunciar={anunciar}
          onSeparador={(s: SeparadorGestao) => setAtributosAberto(s === "atributos" ? "1" : s, { substituir: true })} />
        {regiao}
      </div>
    );
  }

  if (criarProdutoAqui) return null;
  if (criar) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-8 sm:pt-10">
        <CriarNoCatalogo S={S} C={C} K={K} run={run} tipo={criar} setTipo={escolherTipoCriar} voltar={() => setCriar("")} onCriado={criado} real={real} armazens={armazensEquip} />
        {regiao}
      </div>
    );
  }

  // 17/11: debaixo da rota, os separadores do grupo (Produtos ou Serviços) ficam no topo, também com uma ficha aberta (a ficha é o painel da Lista)
  const idPainel = `painel-${seccao}`;
  const barraRota = rota && (
    <div className="mb-6"><SeparadoresCatalogo grupo={grupoDaSeccao(rota.seccao)} ativo={separadorDaSeccao(rota.seccao)} ir={(c) => rota.ir(c)} painelId={idPainel} /></div>
  );
  const painelFicha = (filhos: ReactNode): ReactNode => (rota
    ? <div id={idPainel} role="tabpanel" aria-labelledby={idSeparadorCatalogo(separadorDaSeccao(rota.seccao))}>{filhos}</div>
    : filhos);

  if (aberto) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-6 sm:px-8 sm:pt-10">
        {barraRota}
        {painelFicha(<FichaServicoSimples key={aberto} S={S} C={C} run={run} sid={aberto} voltar={() => { voltarPara.current = aberto; setAberto(null); }} anunciar={anunciar} verLigacoes={verLigacoes}
          vizinhos={vizinhosDe(aberto, itens, K)} irPara={(sid) => { setAberto(sid); window.scrollTo({ top: 0 }); }} />)}
        {regiao}
      </div>
    );
  }

  if (produtoAberto) {
    return (
      // 26/11: a ficha do produto é mais larga (max-w-6xl, a partir de lg), como em pages/CatalogoProdutos.tsx (a rota /catalogo/produtos/:id, que é a que se usa de facto): com 768 px o 3D e o painel «Aspeto 3D» lado a lado ficavam apertados
      <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-6 sm:px-8 sm:pt-10 lg:max-w-6xl">
        {barraRota}
        {painelFicha(<FichaProdutoAberto id={produtoAberto} K={K} vistas={linhasVistas.current} min={S.cfg.min} alvo={S.cfg.alvo} real={real}
          voltar={() => { voltarProduto.current = produtoAberto; setProdutoAberto(""); }} anunciar={anunciar} nomeServico={nomeServico}
          onAbrirServico={(sid) => { setProdutoAberto("", { substituir: true }); setAberto(sid); }} />)}
        {regiao}
      </div>
    );
  }

  if (consAberto) {
    const x = consumiveis.find((c) => c.id === consAberto);
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-6 sm:px-8 sm:pt-10">
        {barraRota}
        {painelFicha(<FichaProduto key={consAberto} tipo="consumivel" min={S.cfg.min} alvo={S.cfg.alvo} real={real} anunciar={anunciar} nomeServico={nomeServico} onAbrirServico={(sid) => { setConsAberto("", { substituir: true }); setAberto(sid); }}
          p={x && x.id ? { id: x.id, n: x.n, custo: x.preco, un: x.un, marca: "", fornecedor: x.fornecedor, data: x.data, no: null } : undefined}
          voltar={() => { voltarProduto.current = consAberto; setConsAberto(""); }} />)}
        {regiao}
      </div>
    );
  }

  const tab = (s: Seccao, t: string) => (
    <button key={s} id={`tab-${s}`} type="button" role="tab" aria-selected={seccao === s} aria-controls={`painel-${s}`} tabIndex={seccao === s ? 0 : -1}
      onClick={() => setSeccao(s)}
      onKeyDown={(e) => {
        const i = SECCOES.findIndex(([x]) => x === s), d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        const nova = SECCOES[(i + d + SECCOES.length) % SECCOES.length][0];
        setSeccao(nova);
        requestAnimationFrame(() => document.getElementById(`tab-${nova}`)?.focus());
      }}
      className={cn("min-h-11 shrink-0 whitespace-nowrap border-b-2 px-3 text-[15px] font-medium transition-colors", seccao === s ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
      {t}
    </button>
  );
  const corpo: Record<Seccao, () => ReactNode> = {
    servicos: () => <Servicos S={S} itens={itens} K={K} onAbrir={abrir} min={S.cfg.min} alvo={S.cfg.alvo} />,
    // 29/10: o produto de cada material do modelo (o que vai à encomenda de cliente); só na página real, no fim da coluna da lista
    // 16/11: na página real a lista vem do servidor por páginas (ProdutosPagina); sem «real» (protótipo) fica em memória
    produtos: () => (real
      ? <ProdutosPagina K={K} real={real} nomeServico={nomeServico} onAbrir={abrir} onAbrirProduto={(id) => setProdutoAberto(id)} margem={S.cfg.alvo} novo={realce?.t === "produto" ? realce.id : undefined} anunciar={anunciar}
        onLinhas={verLinhas} extra={<MateriaisModelo K={K} real={real} anunciar={anunciar} />} />
      : <Produtos K={K} nomeServico={nomeServico} onAbrir={abrir} onAbrirProduto={(id) => setProdutoAberto(id)} margem={S.cfg.alvo} novo={realce?.t === "produto" ? realce.id : undefined} real={real} anunciar={anunciar} />),
    equipamentos: () => <Equipamentos S={S} C={C} mudar={mudar} novo={realce?.t === "equipamento" ? realce.id : undefined} armazens={armazensEquip} />,
    consumiveis: () => <Consumiveis todos={consumiveis} C={C} nomeServico={nomeServico} novo={realce?.t === "consumivel" ? realce.id : undefined} onAbrirConsumivel={(id) => setConsAberto(id)} real={real} anunciar={anunciar} />,
    tecnicos: () => <Tecnicos S={S} C={C} mudar={mudar} novo={realce?.t === "tecnico" ? realce.id : undefined} />,
    ligacoes: () => <LigacoesCatalogo K={catLig} onAbrirFicha={abrir} S={S} run={run} servidor={servidorLig} />,
  };

  return (
    <div className="mx-auto w-full max-w-[90rem] px-4 pb-24 pt-8 sm:px-8 sm:pt-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-semibold tracking-tight">Catálogo e custos</h1>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {real && !rota && (
            <Button id="btn-atributos" title="Atributos, categorias e marcas" variant="ghost" className="h-11 text-[15px] text-muted-foreground" onClick={() => { voltarAtributos.current = true; setAtributosAberto("categorias"); }}>Gestão</Button>
          )}
          {tipoDaSeccao && (
            <Button className="h-11 shrink-0 text-[15px] shadow-sm transition-transform hover:-translate-y-0.5" onClick={() => setCriar(tipoDaSeccao)}>
              <Plus className="mr-1 h-5 w-5" aria-hidden="true" />Criar
            </Button>
          )}
        </div>
      </div>
      {rota ? <div className="mt-6"><SeparadoresCatalogo grupo={grupoDaSeccao(rota.seccao)} ativo={separadorDaSeccao(rota.seccao)} ir={(c) => rota.ir(c)} painelId={idPainel} /></div> : (
        <div role="tablist" aria-label="Secções do Catálogo" className="mt-6 flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:none] sm:[mask-image:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,#000_calc(100%-2rem),transparent)]">
          {SECCOES.map(([s, t]) => tab(s, t))}
        </div>
      )}
      {/* 27/10: o contentor tem sempre a mesma largura (o título e os separadores não saltam); só o corpo das secções estreitas encolhe */}
      <div id={idPainel} role="tabpanel" aria-labelledby={rota ? idSeparadorCatalogo(separadorDaSeccao(seccao)) : `tab-${seccao}`} className={cn("pt-6", seccao === "ligacoes" ? "max-w-6xl" : seccao !== "servicos" && seccao !== "produtos" && "max-w-3xl")}>
        {corpo[seccao]()}
      </div>
      {regiao}
    </div>
  );
}

