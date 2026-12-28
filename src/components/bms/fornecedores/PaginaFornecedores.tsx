// Fornecedores e subcontratados (23/12/2026): as empresas de fora que trabalham para a BMG Services, o que fazem e as pessoas que
// mandam. Cada uma tem um portal próprio; aqui dá-se a ligação e aceita-se o que propõem. Um técnico aceite atribui-se como os da casa.
// 28/12/2026: escreve-se o problema e aparece quem se chama, com o telefone à mão; especialidades, 1.ª escolha, atividade e alternativas.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, ClipboardPaste, Eye, Link2, Package, Pencil, Plus, Search, Star, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  useApagarFornecedor, useColarProdutos, useCriarLigacaoParceiro, useDecidirProdutos, useDecidirServico, useDecidirTecnico, useDesligarParceiro, useFornecedores, useGravarFornecedor, useGravarProdutoFornecedor, useGravarServico, useJuntarTecnico, usePrimeiraEscolha, useRetirarTecnico,
  useTirarProdutoFornecedor, useTirarServico, type DadosFornecedor, type Fornecedores,
} from "@/hooks/bms/useFornecedoresBms";
import { mensagemErro, useEscopoBms } from "@/hooks/bms/useBms";
import { useInventario } from "@/hooks/bms/useProdutosBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Campo, Carregando, ErroLeitura, MaisDetalhes, Pastilhas, TOM, Vazio } from "../pecas";
import { PartilharLigacao } from "../portal/LigacaoDoPortal";
import { JanelaNosso } from "../produtos/janelasInventario";
import { JanelaColar, JanelaProduto, LinhaProduto, ListaProdutos } from "../produtos/pecasProdutos";
import { mudancaDePreco, outrasMudancas, type ProdutoFornecedor } from "../produtos/regrasProdutos";
import { diaLisboa, normalizar } from "../tarefas/regrasTarefas";
import { AREAS, EMPRESAS_GRUPO, IDS_AREAS, alternativas, areasDaProcura, ePrimeiro, mesEAno, nomeDaArea, ordenarParaChamar, porOrdem, procurarFornecedores, trabalhaConnosco } from "./areasFornecedor";
import { Atividade, CartaoFornecedor, ChamaPrimeiro, Contactar, Especialidades, FiguraArea, VariasPastilhas } from "./cartoesFornecedor";
import { JanelaMotivo, JanelaServico, JanelaTecnico, LinhaServico, LinhaTecnico, OQueFornece, useGravarJanela } from "./pecasFornecedor";
import { PortalVistoPelaEquipa } from "./PortalVistoPelaEquipa";
import { ligacaoDoParceiro, nomeDoQueFornece, oQueFornece, ordenarTecnicos, textoParaFornecedor, textoParaTecnico, type Fornecedor, type LigacaoFornecedor, type ServicoFornecedor, type TecnicoFornecedor } from "./regrasFornecedores";

const NOME_ESPERA = { por_aprovar: "Por decidir", aprovado: "Ativo" } as const;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
type Janela =
  | { que: "fornecedor"; f: Fornecedor | null } | { que: "ligacao"; f: Fornecedor; t: TecnicoFornecedor | null } | { que: "servico"; f: Fornecedor; s: ServicoFornecedor | null } | { que: "tecnico"; f: Fornecedor; t: TecnicoFornecedor | null }
  | { que: "produto"; f: Fornecedor; p: ProdutoFornecedor | null } | { que: "colar"; f: Fornecedor } | { que: "inventario"; p: ProdutoFornecedor }
  | { que: "nao"; t?: TecnicoFornecedor; s?: ServicoFornecedor; p?: ProdutoFornecedor } | { que: "retirar"; t: TecnicoFornecedor };

export function PaginaFornecedores() {
  const navegar = useNavigate(), { ehMae, pronto } = useEscopoBms(), q = useFornecedores({ refazerMs: 60_000 }), [params, setParams] = useSearchParams(), [janela, setJanela] = useState<Janela | null>(null), [todos, setTodos] = useState(false);
  const aberto = q.data?.fornecedores.find((f) => f.id === params.get("f")) ?? null;
  // a ficha abre no topo; ao voltar, a lista está onde se tinha deixado
  const onde = useRef(0), aVer = aberto?.id ?? null, antes = useRef(aVer);
  useLayoutEffect(() => { if (antes.current === aVer) return; antes.current = aVer; window.scrollTo({ top: aVer ? 0 : onde.current }); }, [aVer]);
  const abrir = (id: string | null) => { if (id && !aberto) onde.current = window.scrollY; const p = new URLSearchParams(params); if (id) p.set("f", id); else p.delete("f"); setParams(p); };
  if (!pronto) return <Carregando />;
  if (aberto && params.get("ver") === "portal") return <PortalVistoPelaEquipa key={aberto.id} f={aberto} doOverview={params.get("de") === "overview"} voltar={() => { if (params.get("de") === "overview") return navegar("/bmg/overview?v=fornecedores"); const p = new URLSearchParams(params); p.delete("ver"); setParams(p); }} />;
  if (!ehMae) return <Vazio titulo="Os fornecedores estão na BMG Services" texto="Muda para a BMG Services para os ver." />;
  return (
    <div className="space-y-6">
      {q.isLoading ? <Carregando /> : q.error || !q.data ? <ErroLeitura erro={q.error} /> : q.data.semSql ? <Vazio titulo="Falta ligar os fornecedores" texto="Esta base ainda não os tem. Falta correr o «BMG 14»." />
        : aberto ? <Ficha f={aberto} d={q.data} voltar={() => abrir(null)} abrir={setJanela} ir={abrir} verPortal={() => { const p = new URLSearchParams(params); p.set("ver", "portal"); setParams(p); }} /> : <Lista d={q.data} escolher={abrir} abrir={setJanela} perdido={!!params.get("f")} params={params} todos={todos} verTodos={() => setTodos(true)}
          mudar={(k, v) => { const p = new URLSearchParams(params); if (k && v) p.set(k, v); else (k ? [k] : ["q", "area", "tipo", "empresa", "f"]).forEach((x) => p.delete(x)); setParams(p, { replace: true }); }} />}
      {janela ? <Janelas j={janela} d={q.data} fechar={() => setJanela(null)} criado={abrir} /> : null}
    </div>
  );
}

/** Os produtos que cada fornecedor propôs. Só se aceita o que se está a ver: o que mudar depois fica à espera. */
const vistoAte = (l: readonly ProdutoFornecedor[]) => l.reduce((m, p) => (p.updated_at! > m ? p.updated_at! : m), "");
const subidas = (l: readonly ProdutoFornecedor[]) => { const n = l.filter((p) => (mudancaDePreco(p)?.dif ?? 0) > 0).length, m = l.filter((p) => outrasMudancas(p).length > 0).length; return `${n ? `, ${plural(n, "sobe de preço", "sobem de preço")}` : ""}${m ? `, ${plural(m, "mudou de nome ou de unidade", "mudaram de nome ou de unidade")}` : ""}`; };

function PorDecidir({ servicos, tecnicos, produtos, nomeDe, abrir, ir }: { servicos: ServicoFornecedor[]; tecnicos: TecnicoFornecedor[]; produtos: ProdutoFornecedor[]; nomeDe?: (id: string) => string; abrir: (j: Janela) => void; /** Na lista geral, os produtos decidem-se na ficha. */ ir?: (id: string) => void }) {
  const servico = useDecidirServico(), tecnico = useDecidirTecnico(), produto = useDecidirProdutos(), ocupado = servico.isPending || tecnico.isPending || produto.isPending;
  if (!servicos.length && !tecnicos.length && !produtos.length) return null;
  const porFornecedor = [...new Set(produtos.map((p) => p.fornecedor_id!))].map((id) => ({ id, l: produtos.filter((p) => p.fornecedor_id === id) }));
  const botoes = (sim: () => void, nao: () => void, nome: string) => (
    <>
      <BotaoPrincipal type="button" disabled={ocupado} aria-label={`Aceitar ${nome}`} onClick={sim}><Check className="h-4 w-4" aria-hidden="true" />Aceitar</BotaoPrincipal>
      <BotaoLigeiro type="button" disabled={ocupado} aria-label={`Não aceitar ${nome}`} onClick={nao}><X className="h-4 w-4" aria-hidden="true" />Não aceitar</BotaoLigeiro>
    </>
  );
  return (
    <section aria-labelledby="por-decidir" className="space-y-2">
      <h2 id="por-decidir" className="px-1 text-lg font-semibold">À espera da tua decisão</h2>
      <ul className={cn(CARTAO, "bms-entra divide-y divide-border/50 overflow-hidden empty:hidden")}>
        {tecnicos.map((t) => <LinhaTecnico key={t.id} tecnico={t} nomes={NOME_ESPERA} detalhe={nomeDe?.(t.fornecedor_id!)}>{botoes(() => tecnico.mutate({ id: t.id, nome: t.nome, aceitar: true, motivo: null }), () => abrir({ que: "nao", t }), t.nome)}</LinhaTecnico>)}
        {ir ? porFornecedor.map(({ id, l }) => (
          <li key={id} className="flex flex-wrap items-center gap-3 p-4">
            <span aria-hidden="true" className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM.pessego)}><Package className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1 basis-40"><p className="break-words font-bold leading-snug">{nomeDe?.(id)}</p><p className="text-sm text-muted-foreground">{plural(l.length, "produto por decidir", "produtos por decidir")}{subidas(l)}</p></div>
            <BotaoSecundario type="button" aria-label={`Ver os produtos de ${nomeDe?.(id)}`} onClick={() => ir(id)}>Ver</BotaoSecundario>
          </li>
        )) : null}
        {servicos.map((s) => <LinhaServico key={s.id} servico={s} nomeEstado={nomeDe?.(s.fornecedor_id!) ?? "Por decidir"}>{botoes(() => servico.mutate({ id: s.id, visto: s.updated_at, aceitar: true, motivo: null }), () => abrir({ que: "nao", s }), s.nome)}</LinhaServico>)}
      </ul>
      {ir ? null : porFornecedor.map(({ id, l }) => (
        <div key={id} className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1"><p className="font-semibold">{plural(l.length, "produto", "produtos")}<span className="font-normal text-muted-foreground">{subidas(l)}</span></p>
            {l.length > 1 ? <BotaoPrincipal type="button" disabled={ocupado} onClick={() => produto.mutate({ fornecedor: id, id: null, visto: vistoAte(l), quantos: l.length, aceitar: true, motivo: null })}><Check className="h-4 w-4" aria-hidden="true" />Aceitar os {l.length}</BotaoPrincipal> : null}</div>
          <ListaProdutos produtos={l} linha={(p) => <LinhaProduto key={p.id} produto={p} nomeEstado={p.preco_aceite === null && !p.nome_aceite ? "Novo" : "Mudou"}>{botoes(() => produto.mutate({ fornecedor: id, id: p.id, visto: p.updated_at!, quantos: 1, aceitar: true, motivo: null }), () => abrir({ que: "nao", p }), p.nome)}</LinhaProduto>} />
        </div>
      ))}
    </section>
  );
}

type Tipo = "todos" | "servicos" | "produtos";
const TIPOS: readonly { id: Exclude<Tipo, "todos">; nome: string }[] = [{ id: "servicos", nome: "Fazem serviços" }, { id: "produtos", nome: "Vendem produtos" }];
/** A nota de baixo de cada cartão: quem tem técnicos nossos, ou quando foi o último trabalho. */
const notaDe = (f: Fornecedor, d: Fornecedores): string | null => {
  const ativos = d.tecnicos.filter((t) => t.fornecedor_id === f.id && t.estado === "aprovado").length;
  return ativos ? plural(ativos, "técnico ativo", "técnicos ativos") : f.ultimo_movimento_em ? `Último trabalho em ${mesEAno(f.ultimo_movimento_em)}` : null;
};

function Lista({ d, escolher, abrir, perdido, params, mudar, todos, verTodos }: { d: Fornecedores; escolher: (id: string) => void; abrir: (j: Janela) => void; perdido: boolean; params: URLSearchParams; mudar: (k: string | null, v: string | null) => void; todos: boolean; verTodos: () => void }) {
  const area = AREAS.some((a) => a.id === params.get("area")) ? params.get("area") : null, tipo: Tipo = TIPOS.find((t) => t.id === params.get("tipo"))?.id ?? "todos", empresa = params.get("empresa") ?? "todas";
  const [procura, setProcura] = useState(params.get("q") ?? ""), nome = useMemo(() => new Map(d.fornecedores.map((f) => [f.id, f.nome])), [d.fornecedores]);
  const extra = useMemo(() => {
    const m = new Map<string, string>(), junta = (id: string | undefined, x: string) => id && m.set(id, `${m.get(id) ?? ""} ${x}`);
    d.servicos.forEach((s) => junta(s.fornecedor_id, s.nome)); d.tecnicos.forEach((t) => junta(t.fornecedor_id, `${t.nome} ${t.oficios.join(" ")}`)); d.produtos.forEach((p) => junta(p.fornecedor_id, `${p.nome} ${p.referencia ?? ""}`));
    return m;
  }, [d.servicos, d.tecnicos, d.produtos]);
  const contagem = useMemo(() => { const m = new Map<string, number>(); d.fornecedores.forEach((f) => f.areas.forEach((a) => m.set(a, (m.get(a) ?? 0) + 1))); return m; }, [d.fornecedores]);
  // as áreas de que se está a falar: a que se tocou, ou as que se percebem do que se escreveu
  const areas = area ? [area] : areasDaProcura(procura), aProcurar = !!area || !!procura.trim();
  const achados = procurarFornecedores(d.fornecedores, procura, (f) => extra.get(f.id) ?? "").filter((f) => !area || f.areas.includes(area)), daEmpresa = achados.filter((f) => empresa === "todas" || f.empresas.includes(empresa));
  const visiveis = daEmpresa.filter((f) => tipo === "todos" || oQueFornece(f)[tipo]), ordenados = aProcurar ? ordenarParaChamar(visiveis, areas) : visiveis;
  const primeiro = aProcurar && areas.length ? ordenados.find((f) => ePrimeiro(f, areas)) ?? null : null, outros = ordenados.filter((f) => f !== primeiro);
  const comNos = (f: Fornecedor) => trabalhaConnosco(f) || d.tecnicos.some((t) => t.fornecedor_id === f.id && t.estado === "aprovado");
  const novo = <BotaoPrincipal onClick={() => abrir({ que: "fornecedor", f: null })}><Plus className="h-5 w-5" aria-hidden="true" />Novo fornecedor</BotaoPrincipal>;
  const grupo = (titulo: string | null, l: Fornecedor[], texto?: string, corta?: boolean) => (l.length ? (
    <section aria-label={titulo ?? "Fornecedores"} className="space-y-3">
      {titulo ? <div className="px-1"><h2 className="text-lg font-semibold">{titulo} <span className="font-bold tabular-nums text-muted-foreground">{l.length}</span></h2>{texto ? <p className="text-sm text-muted-foreground">{texto}</p> : null}</div> : null}
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{(corta && l.length > 15 ? l.slice(0, 12) : l).map((f, i) => <CartaoFornecedor key={f.id} f={f} i={i} areas={areas} nota={notaDe(f, d)} abrir={() => escolher(f.id)} />)}</ul>
      {corta && l.length > 15 ? <div className="flex justify-center pt-1"><BotaoSecundario onClick={verTodos}>Ver os outros {l.length - 12}</BotaoSecundario></div> : null}
    </section>
  ) : null);
  const limpar = () => { setProcura(""); mudar(null, null); };
  return (
    <>
      <Cabecalho titulo="Fornecedores" descricao="Escreve o que se passa e vê logo quem chamar." acoes={d.fornecedores.length ? novo : undefined} />
      {perdido ? <p role="status" className="text-sm text-muted-foreground">Esse fornecedor já não existe.</p> : null}
      <PorDecidir servicos={d.servicos.filter((s) => s.estado === "proposto")} tecnicos={d.tecnicos.filter((t) => t.estado === "por_aprovar")} produtos={d.produtos.filter((p) => p.estado === "proposto")} nomeDe={(id) => nome.get(id) ?? ""} abrir={abrir} ir={escolher} />
      {d.fornecedores.length === 0 ? <Vazio titulo="Ainda não há fornecedores" texto="Junta o primeiro e envia-lhe o portal: é lá que põe os produtos, os serviços e a equipa." acao={novo} /> : (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" value={procura} onChange={(e) => { setProcura(e.target.value); mudar("q", e.target.value.trim() || null); }} aria-label="Quem chamo para" placeholder="Bomba, portão, ratos…" className="h-14 rounded-full border-0 bg-card pl-14 pr-14 text-base shadow-cartao [&::-webkit-search-cancel-button]:hidden" />
            {procura ? <button type="button" aria-label="Limpar a procura" onClick={() => { setProcura(""); mudar("q", null); }} className="absolute right-1.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground"><X className="h-5 w-5" aria-hidden="true" /></button> : null}
          </div>
          {d.semAreas ? <p role="status" className="px-1 text-sm text-muted-foreground">As especialidades e a 1.ª escolha aparecem depois de correr o «BMG 27».</p> : area ? (
            <button type="button" onClick={() => mudar("area", null)} aria-label={`Tirar ${nomeDaArea(area)} e ver todas as especialidades`} className="group bms-entra bms-mola flex min-h-14 items-center gap-3 rounded-full bg-primary py-1 pl-1.5 pr-5 font-bold text-primary-foreground shadow-cartao"><FiguraArea area={area} />{nomeDaArea(area)}<X className="h-5 w-5" aria-hidden="true" /></button>
          ) : contagem.size && !procura.trim() ? <Especialidades contagem={contagem} escolher={(a) => mudar("area", a)} /> : null}
          {d.fornecedores.length > 6 ? (
            <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap">
              <Pastilhas rotulo="O que fazem" valor={tipo} opcoes={[{ id: "todos", nome: "Todos", n: daEmpresa.length }, ...TIPOS.map((t) => ({ ...t, n: daEmpresa.filter((f) => oQueFornece(f)[t.id]).length }))]} aoMudar={(v) => mudar("tipo", v === "todos" ? null : v)} />
              {d.semAreas ? null : <Pastilhas rotulo="Empresa que os usa" valor={empresa} opcoes={[{ id: "todas", nome: "Todas" }, ...EMPRESAS_GRUPO.filter((e) => e === empresa || d.fornecedores.some((f) => f.empresas.includes(e))).map((e) => ({ id: e as string, nome: e as string }))]} aoMudar={(v) => mudar("empresa", v === "todas" ? null : v)} />}
            </div>
          ) : null}
          <p role="status" className="sr-only">{plural(ordenados.length, "fornecedor", "fornecedores")}</p>
          {ordenados.length === 0 ? <Vazio titulo="Ninguém para isso" texto="Experimenta outra palavra ou tira os filtros." acao={<BotaoSecundario onClick={limpar}>Ver todos</BotaoSecundario>} />
            : aProcurar ? <>{primeiro ? <ChamaPrimeiro key={primeiro.id} f={primeiro} areas={areas} abrir={() => escolher(primeiro.id)} /> : null}{grupo(primeiro ? "Também podes chamar" : area ? nomeDaArea(area) : null, outros)}</>
              : d.semAreas ? grupo(null, ordenados)
                : <>{grupo("Trabalham connosco", ordenados.filter(comNos), undefined, !todos)}{grupo("Na lista, para quando for preciso", ordenados.filter((f) => !comNos(f)), "Sem trabalho no último ano. Confirma o contacto antes de contar com eles.", !todos)}</>}
        </>
      )}
    </>
  );
}

/** As especialidades dele. A estrela diz quem se chama primeiro em cada uma. */
function SuasAreas({ f, abrir }: { f: Fornecedor; abrir: (j: Janela) => void }) {
  const primeira = usePrimeiraEscolha();
  return (
    <section aria-label="Especialidades" className={cn(CARTAO, "bms-entra space-y-3 p-5")}>
      <h2 className="text-lg font-semibold">Especialidades</h2>
      {f.areas.length ? (
        <ul className="space-y-1">
          {f.areas.map((a) => {
            const sim = f.primeira_escolha.includes(a);
            return (
              <li key={a} className="group flex min-w-0 items-center gap-3 py-1.5">
                <FiguraArea area={a} /><span className="min-w-0 flex-1 break-words font-bold leading-tight">{nomeDaArea(a)}</span>
                <button type="button" aria-pressed={sim} disabled={primeira.isPending} aria-label={`Chamar ${f.nome} primeiro em ${nomeDaArea(a)}`} onClick={() => primeira.mutate({ id: f.id, nome: f.nome, area: a, nomeArea: nomeDaArea(a), sim: !sim })}
                  className={cn("bms-mola flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold disabled:opacity-60", sim ? TOM.aviso : "bg-[hsl(var(--cartao-dentro))] text-muted-foreground")}><Star className={cn("h-4 w-4", sim && "fill-current")} aria-hidden="true" />{sim ? "1.ª escolha" : "Chamar primeiro"}</button>
              </li>
            );
          })}
        </ul>
      ) : <div className="space-y-3"><p className="text-[15px] text-muted-foreground">Diz o que faz para aparecer quando alguém precisar.</p><BotaoSecundario onClick={() => abrir({ que: "fornecedor", f })}><Plus className="h-4 w-4" aria-hidden="true" />Escolher</BotaoSecundario></div>}
    </section>
  );
}

function Ficha({ f, d, voltar, abrir, verPortal, ir }: { f: Fornecedor; d: Fornecedores; voltar: () => void; abrir: (j: Janela) => void; verPortal: () => void; ir: (id: string) => void }) {
  const servicos = d.servicos.filter((s) => s.fornecedor_id === f.id), tecnicos = ordenarTecnicos(d.tecnicos.filter((t) => t.fornecedor_id === f.id)), portal = d.ligacoes.find((l) => l.fornecedor_id === f.id && !l.tecnico_id) ?? null, produtos = d.produtos.filter((p) => p.fornecedor_id === f.id), prontos = produtos.filter((p) => p.estado !== "proposto");
  const certos = servicos.filter((s) => s.estado !== "proposto"), decididos = tecnicos.filter((t) => t.estado !== "por_aprovar");
  const outros = alternativas(f, d.fornecedores), usado = !!portal || servicos.length > 0 || tecnicos.length > 0, [verPortalDele, setVerPortalDele] = useState(false);
  const x = oQueFornece(f, { produtos: produtos.length, servicos: servicos.length, tecnicos: tecnicos.length }), inventario = useInventario({ ativo: !d.semProdutos && prontos.length > 0 }), emCasa = new Set((inventario.data?.produtos ?? []).map((p) => p.fornecedor_produto_id));
  const cartaoPortal = (
      <section aria-label="Portal do fornecedor" className={cn(CARTAO, "bms-entra flex flex-col gap-4 p-5 sm:flex-row sm:items-center")}>
        <span aria-hidden="true" className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[portal ? "ok" : "aviso"])}><Link2 className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1"><h2 className="font-bold">Portal do fornecedor</h2><p className="text-sm text-muted-foreground">{frasePortal(portal)}</p></div>
        <BotaoLigeiro type="button" onClick={verPortal}><Eye className="h-4 w-4" aria-hidden="true" />Ver como ele vê</BotaoLigeiro>
        {portal ? <BotaoSecundario onClick={() => abrir({ que: "ligacao", f, t: null })}>Ligação</BotaoSecundario> : <BotaoPrincipal onClick={() => abrir({ que: "ligacao", f, t: null })}>Dar o portal</BotaoPrincipal>}
      </section>
  );
  const trabalho = (
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <Bloco titulo="Equipa" botao="Juntar técnico" aoJuntar={() => abrir({ que: "tecnico", f, t: null })} vazio={decididos.length ? null : "Ainda não há técnicos aceites."}>
          {decididos.map((t) => (
            <LinhaTecnico key={t.id} tecnico={t} nomes={NOME_ESPERA} detalhe={t.estado === "aprovado" ? (t.ligacao ? (t.ligacao.ultima_visita_em ? `Abriu a agenda a ${dataPorExtenso(diaLisboa(t.ligacao.ultima_visita_em))}` : "Tem a ligação e ainda não a abriu") : "Ainda não tem a ligação para a agenda") : null}>
              {t.estado === "aprovado" ? <BotaoSecundario type="button" aria-label={`Ligação de ${t.nome}`} onClick={() => abrir({ que: "ligacao", f, t })}><Link2 className="h-4 w-4" aria-hidden="true" />Agenda</BotaoSecundario> : null}
              <BotaoLigeiro type="button" aria-label={`${t.estado === "aprovado" ? "Editar" : "Voltar a propor"} ${t.nome}`} onClick={() => abrir({ que: "tecnico", f, t })}>{t.estado === "aprovado" ? "Editar" : "Voltar a propor"}</BotaoLigeiro>
              {t.estado === "aprovado" ? <BotaoLigeiro type="button" aria-label={`Retirar ${t.nome}`} onClick={() => abrir({ que: "retirar", t })}>Retirar</BotaoLigeiro> : null}
            </LinhaTecnico>
          ))}
        </Bloco>
        <Bloco titulo="Serviços e preços" botao="Juntar serviço" aoJuntar={() => abrir({ que: "servico", f, s: null })} vazio={certos.length ? null : "Ainda não há serviços aceites."}>
          {certos.map((s) => <LinhaServico key={s.id} servico={s}><BotaoLigeiro type="button" aria-label={`Editar ${s.nome}`} onClick={() => abrir({ que: "servico", f, s })}>Editar</BotaoLigeiro></LinhaServico>)}
        </Bloco>
      </div>
  );
  const venda = (
    <section aria-label="Produtos e preços" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1"><h2 className="text-lg font-semibold">Produtos e preços {prontos.length ? <span className="tabular-nums text-muted-foreground">{prontos.length}</span> : null}</h2>
        <div className="flex flex-wrap gap-2"><BotaoLigeiro type="button" onClick={() => abrir({ que: "colar", f })}><ClipboardPaste className="h-4 w-4" aria-hidden="true" />Colar lista</BotaoLigeiro><BotaoLigeiro type="button" onClick={() => abrir({ que: "produto", f, p: null })}><Plus className="h-4 w-4" aria-hidden="true" />Juntar produto</BotaoLigeiro></div></div>
      {!prontos.length ? <p className={cn(CARTAO, "p-5 text-sm text-muted-foreground")}>Ainda não há produtos. Cola a lista de preços dele, ou dá-lhe o portal para a pôr lá.</p> : (
        <ListaProdutos produtos={prontos} linha={(p) => (
          <LinhaProduto key={p.id} produto={p}>
            {p.estado !== "aceite" || !inventario.data || inventario.data.semSql ? null : emCasa.has(p.id) ? <span className="inline-flex min-h-11 items-center gap-1.5 px-3 text-sm font-semibold text-muted-foreground"><Check className="h-4 w-4" aria-hidden="true" />No inventário</span> : <BotaoLigeiro type="button" aria-label={`Juntar ${p.nome} ao nosso inventário`} onClick={() => abrir({ que: "inventario", p })}>Ter em casa</BotaoLigeiro>}
            <BotaoLigeiro type="button" aria-label={`Editar ${p.nome}`} onClick={() => abrir({ que: "produto", f, p })}>Editar</BotaoLigeiro>
          </LinhaProduto>
        )} />
      )}
    </section>
  );
  return (
    <>
      <button type="button" onClick={voltar} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Voltar aos fornecedores</button>
      <Cabecalho figura={<FiguraArea area={f.areas[0]} grande />} etiqueta={[nomeDoQueFornece(x), f.zona].filter(Boolean).join(" · ")} titulo={f.nome} descricao={f.descricao ?? undefined}
        acoes={<BotaoSecundario onClick={() => abrir({ que: "fornecedor", f })}><Pencil className="h-4 w-4" aria-hidden="true" />Editar</BotaoSecundario>} />
      <section aria-label="Contacto" className={cn(CARTAO, "bms-entra flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between")}>
        <div className="min-w-0"><h2 className="break-words text-lg font-semibold">{f.contacto_nome ? `Falar com ${f.contacto_nome}` : "Contacto"}</h2>{f.email || f.nif ? <p className="break-words text-sm text-muted-foreground">{[f.email, f.nif ? `NIF ${f.nif}` : null].filter(Boolean).join(" · ")}</p> : null}</div>
        <Contactar f={f} grande />
      </section>
      <PorDecidir servicos={servicos.filter((s) => s.estado === "proposto")} tecnicos={tecnicos.filter((t) => t.estado === "por_aprovar")} produtos={produtos.filter((p) => p.estado === "proposto")} abrir={abrir} />
      {d.semAreas ? null : <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2"><SuasAreas f={f} abrir={abrir} /><Atividade f={f} /></div>}
      {outros.length ? (
        <section aria-label="Se não puder ir" className="space-y-2">
          <h2 className="px-1 text-lg font-semibold">Se não puder, chama</h2>
          <ul className={cn(CARTAO, "divide-y divide-border/50 overflow-hidden")}>
            {outros.map((x) => (
              <li key={x.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <button type="button" onClick={() => ir(x.id)} className="group flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left"><FiguraArea area={x.areas.find((a) => f.areas.includes(a))} /><span className="min-w-0"><span className="block break-words font-bold leading-tight">{x.nome}</span><span className="block text-sm text-muted-foreground">{[x.contacto_nome, x.zona].filter(Boolean).join(" · ")}</span></span></button>
                <Contactar f={x} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {f.notas ? <section aria-label="Notas da equipa" className={cn(CARTAO, "bms-entra space-y-1 p-5")}><h2 className="text-lg font-semibold">Notas da equipa</h2><p className="max-w-2xl whitespace-pre-wrap break-words text-[15px] leading-relaxed">{f.notas}</p></section> : null}
      {/* sem o «BMG 42» não há produtos: quem só vende material tem o portal e a equipa fechados, como antes */}
      {d.semProdutos ? (x.servicos || usado ? <>{cartaoPortal}{trabalho}</> : <MaisDetalhes rotulo="Portal, equipa e serviços" aberto={verPortalDele} aoMudar={setVerPortalDele}><div className="space-y-6">{cartaoPortal}{trabalho}</div></MaisDetalhes>) : <>{cartaoPortal}{x.servicos ? trabalho : null}{x.produtos ? venda : null}</>}
    </>
  );
}
const frasePortal = (l: LigacaoFornecedor | null) => (!l ? "Ainda não tem ligação. Sem ela, é a equipa que junta tudo à mão." : l.ultima_visita_em ? `Entrou pela última vez a ${dataPorExtenso(diaLisboa(l.ultima_visita_em))}.` : `Tem ligação desde ${dataPorExtenso(diaLisboa(l.created_at))} e ainda não entrou.`);

function Bloco({ titulo, botao, aoJuntar, vazio, children }: { titulo: string; botao: string; aoJuntar: () => void; vazio: string | null; children: React.ReactNode }) {
  return (
    <section aria-label={titulo} className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1"><h2 className="text-lg font-semibold">{titulo}</h2><BotaoLigeiro type="button" onClick={aoJuntar}><Plus className="h-4 w-4" aria-hidden="true" />{botao}</BotaoLigeiro></div>
      {vazio ? <p className={cn(CARTAO, "p-5 text-sm text-muted-foreground")}>{vazio}</p> : <ul className={cn(CARTAO, "divide-y divide-border/50 overflow-hidden")}>{children}</ul>}
    </section>
  );
}

function Janelas({ j, d, fechar, criado }: { j: Janela; d: Fornecedores | undefined; fechar: () => void; criado: (id: string) => void }) {
  const servico = useGravarServico(), tirar = useTirarServico(), tecnico = useJuntarTecnico(), decidirT = useDecidirTecnico(), decidirS = useDecidirServico(), retirar = useRetirarTecnico(), produto = useGravarProdutoFornecedor(), tirarP = useTirarProdutoFornecedor(), decidirP = useDecidirProdutos(), colar = useColarProdutos();
  switch (j.que) {
    case "fornecedor": return <JanelaFornecedor f={j.f} semAreas={d?.semAreas ?? true} semProdutos={d?.semProdutos ?? true} fechar={fechar} criado={criado} />;
    case "produto": return (
      <JanelaProduto produto={j.p} nota={j.p?.estado === "recusado" ? "Este produto não foi aceite. Se gravares, fica aceite com o preço que está aqui." : undefined} fechar={fechar} gravar={(form) => produto.mutateAsync({ id: j.p?.id ?? null, fornecedor: j.f.id, form })}
        acaoExtra={j.p ? <BotaoLigeiro type="button" className="text-destructive" disabled={tirarP.isPending} onClick={() => void tirarP.mutateAsync(j.p!.id).then(fechar, () => undefined)}>Retirar</BotaoLigeiro> : undefined} />
    );
    case "colar": return <JanelaColar nota="Ficam logo aceites. Quem já cá está é atualizado pela referência, ou pelo nome." fechar={fechar} gravar={(lista) => colar.mutateAsync({ fornecedor: j.f.id, lista })} />;
    case "inventario": return <JanelaNosso produto={null} de={j.p} fechar={fechar} />;
    case "ligacao": return <JanelaLigacao f={j.f} t={j.t} viva={d?.ligacoes.find((l) => l.fornecedor_id === j.f.id && l.tecnico_id === (j.t?.id ?? null)) ?? null} semProdutos={d?.semProdutos ?? true} fechar={fechar} />;
    case "servico": return (
      <JanelaServico servico={j.s} fechar={fechar} gravar={(form) => servico.mutateAsync({ id: j.s?.id ?? null, fornecedor: j.f.id, form })}
        acaoExtra={j.s ? <BotaoLigeiro type="button" className="text-destructive" disabled={tirar.isPending} onClick={() => void tirar.mutateAsync(j.s!.id).then(fechar, () => undefined)}>Retirar</BotaoLigeiro> : undefined} />
    );
    case "tecnico": return <JanelaTecnico tecnico={j.t} nota="Fica por decidir: aceita-o a seguir para poder receber serviços." fechar={fechar} gravar={(form) => tecnico.mutateAsync({ id: j.t?.id ?? null, fornecedor: j.f.id, form })} />;
    case "nao": return (
      <JanelaMotivo titulo={`Não aceitar ${j.t?.nome ?? j.s?.nome ?? j.p?.nome}`} descricao="O fornecedor vê o motivo no portal." botao="Não aceitar" exemplo={j.t ? "Por exemplo: falta o certificado" : "Por exemplo: preço acima do combinado"} fechar={fechar}
        gravar={(motivo) => (j.p ? decidirP.mutateAsync({ fornecedor: j.p.fornecedor_id!, id: j.p.id, visto: j.p.updated_at!, quantos: 1, aceitar: false, motivo }) : j.t ? decidirT.mutateAsync({ id: j.t.id, nome: j.t.nome, aceitar: false, motivo }) : decidirS.mutateAsync({ id: j.s!.id, visto: j.s!.updated_at, aceitar: false, motivo }))} />
    );
    case "retirar": return <JanelaMotivo titulo={`Retirar ${j.t.nome}`} descricao="Deixa de receber serviços e a agenda dele deixa de abrir. O que tinha marcado fica sem técnico. O fornecedor vê o motivo." botao="Retirar" obrigatorio={false} fechar={fechar} gravar={(motivo) => retirar.mutateAsync({ id: j.t.id, motivo: motivo || null })} />;
  }
}

type Texto = Exclude<keyof DadosFornecedor, "areas" | "primeira_escolha" | "empresas" | "vende_produtos" | "faz_servicos">;
function JanelaFornecedor({ f, semAreas, semProdutos, fechar, criado }: { f: Fornecedor | null; semAreas: boolean; semProdutos: boolean; fechar: () => void; criado: (id: string) => void }) {
  const [v, setV] = useState({ nome: f?.nome ?? "", nif: f?.nif ?? "", contacto_nome: f?.contacto_nome ?? "", email: f?.email ?? "", telefone: f?.telefone ?? "", zona: f?.zona ?? "", notas: f?.notas ?? "", descricao: f?.descricao ?? "" } as Record<Texto, string>);
  const [x, setX] = useState(f ? oQueFornece(f) : { produtos: true, servicos: false }), gravarF = useGravarFornecedor(), apagar = useApagarFornecedor(), { erro, aGravar, gravar } = useGravarJanela(fechar), [certo, setCerto] = useState(false);
  const [areas, setAreas] = useState<string[]>(f?.areas ?? []), [empresas, setEmpresas] = useState<string[]>(f?.empresas ?? []), alternar = (l: string[], x: string) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]);
  const linha = (k: Texto, rotulo: string, x: React.ComponentProps<typeof Input> = {}) => <Campo id={`f-${k}`} rotulo={rotulo}><Input id={`f-${k}`} value={v[k]} maxLength={200} onChange={(e) => setV((a) => ({ ...a, [k]: e.target.value }))} className="h-11" {...x} /></Campo>;
  const nif = v.nif.replace(/\s/g, "").toUpperCase(), ou = (x: string) => x.trim() || null;
  const falta = !v.nome.trim() ? "Falta o nome da empresa." : nif && !/^[0-9A-Z]{5,15}$/.test(nif) ? "O NIF não está bem escrito." : !x.produtos && !x.servicos ? "Escolhe o que fornece: produtos, serviços ou os dois." : areas.length > 12 ? "Escolhe no máximo 12 especialidades." : null;
  return (
    <JanelaForm titulo={f ? "Editar fornecedor" : "Novo fornecedor"} descricao={f ? undefined : "Basta o nome. O resto pode o fornecedor completar no portal dele."} erro={erro} aGravar={aGravar} fechar={fechar}
      aoSubmeter={() => gravar(falta, async () => { const id = await gravarF.mutateAsync({ id: f?.id ?? null, dados: { nome: v.nome.trim(), tipo: x.servicos ? "subcontratado" : "fornecedor", ...(semProdutos ? {} : { vende_produtos: x.produtos, faz_servicos: x.servicos }), nif: ou(nif), contacto_nome: ou(v.contacto_nome), email: ou(v.email), telefone: ou(v.telefone), zona: ou(v.zona), notas: ou(v.notas),
        ...(semAreas ? {} : { descricao: ou(v.descricao), areas: porOrdem(areas, IDS_AREAS), empresas: porOrdem(empresas, EMPRESAS_GRUPO), primeira_escolha: (f?.primeira_escolha ?? []).filter((a) => areas.includes(a)) }) } }); if (!f) criado(id); })}
      acaoExtra={f ? certo ? <BotaoLigeiro type="button" className="text-destructive" disabled={apagar.isPending} onClick={() => void apagar.mutateAsync(f.id).then(fechar, () => setCerto(false))}>Apagar mesmo</BotaoLigeiro> : <BotaoLigeiro type="button" onClick={() => setCerto(true)}>Apagar</BotaoLigeiro> : undefined}>
      {linha("nome", "Nome da empresa")}
      <OQueFornece rotulo="O que fornece" valor={x} aoMudar={setX} />
      {semAreas ? null : <>
        <Campo id="f-descricao" rotulo="O que faz" ajuda="Uma frase curta. Aparece no cartão dele."><Textarea id="f-descricao" value={v.descricao} maxLength={500} rows={2} onChange={(e) => setV((a) => ({ ...a, descricao: e.target.value }))} /></Campo>
        <div className="space-y-2"><p className="pl-1 text-sm font-semibold">Especialidades</p><VariasPastilhas rotulo="Especialidades" opcoes={AREAS} escolhidas={areas} tocar={(x) => setAreas((l) => alternar(l, x))} /></div>
      </>}
      <div className="grid gap-5 sm:grid-cols-2">{linha("contacto_nome", "Com quem falar")}{linha("telefone", "Telefone", { type: "tel", maxLength: 40 })}{linha("email", "Email", { type: "email" })}{linha("zona", "Zona")}{linha("nif", "NIF", { maxLength: 20 })}</div>
      {semAreas ? null : <div className="space-y-2"><p className="pl-1 text-sm font-semibold">Empresas que o usam</p><VariasPastilhas rotulo="Empresas que o usam" opcoes={EMPRESAS_GRUPO.map((e) => ({ id: e, nome: e }))} escolhidas={empresas} tocar={(x) => setEmpresas((l) => alternar(l, x))} /></div>}
      <Campo id="f-notas" rotulo="Notas da equipa" ajuda="O fornecedor não as vê."><Textarea id="f-notas" value={v.notas} maxLength={4000} rows={3} onChange={(e) => setV((a) => ({ ...a, notas: e.target.value }))} /></Campo>
    </JanelaForm>
  );
}

/** A ligação do fornecedor, ou a de um técnico dele. O código só se vê quando se cria. */
function JanelaLigacao({ f, t, viva, semProdutos, fechar }: { f: Fornecedor; t: TecnicoFornecedor | null; viva: LigacaoFornecedor | null; semProdutos: boolean; fechar: () => void }) {
  const x = semProdutos ? { produtos: false, servicos: true } : oQueFornece(f), criar = useCriarLigacaoParceiro(), desligar = useDesligarParceiro(), [url, setUrl] = useState<string | null>(null), [erro, setErro] = useState<string | null>(null), alvo = { fornecedor: f.id, tecnico: t?.id ?? null };
  const gerar = () => { setErro(null); criar.mutateAsync(alvo).then((c) => setUrl(ligacaoDoParceiro(window.location.origin, c)), (e) => setErro(mensagemErro(e))); };
  return (
    <JanelaForm etiqueta={f.nome} titulo={t ? `A agenda de ${t.nome}` : "O portal do fornecedor"} semGravar erro={erro} aGravar={false} aoSubmeter={fechar} fechar={fechar}
      descricao={t ? "Os serviços marcados, a morada, o edifício em 3D e o check-in. Abre no telemóvel, sem conta." : x.produtos && !x.servicos ? "Os produtos que vende e os preços. Abre no telemóvel, sem conta e sem palavra-passe." : "Os serviços que faz, a equipa e a agenda. Abre no telemóvel, sem conta e sem palavra-passe."}>
      {url ? (
        <PartilharLigacao url={url} assunto={t ? "A sua agenda da BMG Services" : "O vosso portal da BMG Services"} texto={t ? textoParaTecnico(t.nome, url) : textoParaFornecedor(f.contacto_nome, url, x)} telefone={t ? t.telefone : f.telefone} email={t ? t.email : f.email}
          quem={t ? "Quem a tiver vê a agenda deste técnico e age em nome dele." : "Quem a tiver age em nome deste fornecedor."} />
      ) : (
        <div className={cn(CARTAO, "space-y-3 p-5")}>
          {viva ? <p className="text-sm">{t ? (viva.ultima_visita_em ? `Abriu a agenda pela última vez a ${dataPorExtenso(diaLisboa(viva.ultima_visita_em))}.` : "Ainda não a abriu.") : frasePortal(viva)} Por segurança, a ligação não volta a aparecer.</p> : null}
          <BotaoPrincipal type="button" className="w-full" disabled={criar.isPending} onClick={gerar}>{criar.isPending ? "A criar…" : viva ? "Criar uma ligação nova" : "Criar a ligação"}</BotaoPrincipal>
          {viva ? <p className="text-sm text-muted-foreground">Criar outra faz a antiga deixar de abrir.{t ? "" : " Desligar fecha também as agendas dos técnicos dele."}</p> : null}
          {viva ? <BotaoLigeiro type="button" className="w-full" disabled={desligar.isPending} onClick={() => void desligar.mutateAsync(alvo).then(fechar, () => undefined)}>Desligar</BotaoLigeiro> : null}
        </div>
      )}
    </JanelaForm>
  );
}
