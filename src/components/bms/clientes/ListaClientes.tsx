// A lista de clientes (refeita a 24/12/2026: «não consigo ver nada do que está a decorrer, nem rotinas»). Cada cliente diz quem lá está agora,
// o próximo serviço, o contrato, as rotinas e o que precisa de alguém. Abre-se ali mesmo para ver tudo, sem sair da lista.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, CalendarClock, ChevronDown, FileText, LayoutGrid, Plus, Repeat, Rows3 } from "lucide-react";
import { useResumoArquivo } from "@/hooks/bms/useArquivoBms";
import { useClientes, useContagemAtivos, useEdificios, useNegocios, useSubempresas } from "@/hooks/bms/useBms";
import { useEmpresasDosClientes } from "@/hooks/bms/useClientesEmpresasBms";
import { useListaClientes } from "@/hooks/bms/useListaClientesBms";
import { useAgora } from "@/hooks/bms/usePulseBms";
import { GRUPOS_DOCUMENTO } from "@/lib/bms/arquivo";
import { NOME_FASE, type Cliente, type Edificio } from "@/lib/bms/tipos";
import { ESTADOS_PEDIDO } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { diaMes } from "../cobrancas/regrasCobrancas";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { Predio, humorDoEdificio, type Humor } from "../Predio";
import { ASPETO_SERVICO, BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Carregando, Chip, ChipServico, ErroLeitura, Pastilhas, Vazio, ordem } from "../pecas";
import { diaLisboa, diaPorExtenso, horaLisboa } from "../tarefas/regrasTarefas";
import { AoVivo } from "../aovivo/AoVivo";
import { ArquivoGeral } from "./ArquivoGeral";
import { Procurar } from "./ClientesDaEmpresa";
import { Escolha } from "./Escolha";
import { Paginas } from "./Paginas";
import { ParaMostrar } from "./ParaMostrar";
import { TabelaClientes } from "./TabelaClientes";
import { TabelaEdificios } from "./TabelaEdificios";
import { casaCom } from "./regrasClientes";
import { FILTROS_LISTA, ORDENS_LISTA, ehDemonstracao, ordenarClientes, passaNoFiltro, problemasPorCliente, quando, quandoSeFaz, resumirClientes, ritmo, type FiltroLista, type OrdemLista, type ResumoCliente } from "./regrasLista";

const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const curto = (n: string) => n.replace(/\s*Beta$/, "");
const inteiros = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const dinheiro = (n: number) => inteiros.format(n);
/** «21 ago 2027»: nas colunas, a data por extenso parte em duas linhas. */
const curta = (d: string) => `${diaMes(d)} ${d.slice(0, 4)}`;

type Vista = "aovivo" | "clientes" | "edificios" | "arquivo";
const POR_PAGINA = { tabela: 50, cartoes: 24 } as const;

/** Sem nada pedido abre-se «Ao vivo». Um endereço que já traz uma pesquisa, um filtro ou uma ordem é da lista. */
const DA_LISTA = ["q", "empresa", "ver", "ordem", "modo", "pag"];
const vistaDe = (sp: URLSearchParams, comArquivo: boolean): Vista => { const v = sp.get("vista"); return v === "edificios" || v === "clientes" || v === "aovivo" ? v : v === "arquivo" ? (comArquivo ? v : "clientes") : DA_LISTA.some((k) => sp.has(k)) ? "clientes" : "aovivo"; };

export function ListaClientes({ aoCriar }: { /** Só quem pode criar clientes o recebe. */ aoCriar?: () => void }) {
  const clientes = useClientes(), edificios = useEdificios(), negocios = useNegocios(), lista = useListaClientes(), deQuem = useEmpresasDosClientes(), empresas = useSubempresas(), arquivo = useResumoArquivo(), agora = useAgora(60_000);
  const contagem = useContagemAtivos((edificios.data ?? []).map((e) => e.id));
  const [sp, setSp] = useSearchParams(), [aberto, setAberto] = useState<string | null>(null), topo = useRef<HTMLDivElement>(null);
  const pesquisa = sp.get("q") ?? "", empresa = sp.get("empresa") ?? "todas", pedido = FILTROS_LISTA.find((f) => f.id === sp.get("ver"))?.id ?? "todos", porOrdem = ORDENS_LISTA.find((o) => o.id === sp.get("ordem"))?.id ?? "urgentes";
  const modo = sp.get("modo") === "cartoes" ? "cartoes" : "tabela", comArquivo = !!arquivo.data, ha = (id: FiltroLista) => (comArquivo ? id !== "semContrato" : !["antigos", "propostas", "semMovimento"].includes(id)), filtro = arquivo.data === undefined || ha(pedido) ? pedido : "todos", vista: Vista = vistaDe(sp, comArquivo);
  const pedida = Math.max(0, (Number(sp.get("pag")) || 1) - 1);
  // no endereço: voltar da ficha do cliente devolve a lista como estava. Mudar o que se vê volta à primeira página
  const mudar = (k: string, v: string, omissao: string) => setSp((a) => { const n = new URLSearchParams(a); if (k !== "pag") n.delete("pag"); if (v === omissao) n.delete(k); else n.set(k, v); if (k === "vista" && v === "aovivo") n.delete("q"); if (k !== "vista" && !n.has("vista")) n.set("vista", vistaDe(a, comArquivo)); return n; }, { replace: true });
  const virar = (p: number) => { mudar("pag", String(p + 1), "1"); topo.current?.scrollIntoView?.({ block: "start", behavior: "smooth" }); };
  // o que se escreve fica aqui e só depois passa ao endereço: a escrever depressa, o endereço chega atrasado e comia letras
  const [escrito, setEscrito] = useState(pesquisa), enviados = useRef([pesquisa]);
  useEffect(() => { const i = enviados.current.lastIndexOf(pesquisa); if (i >= 0) enviados.current.splice(0, i); else { enviados.current = [pesquisa]; setEscrito(pesquisa); } }, [pesquisa]);
  useEffect(() => { if (escrito === enviados.current[enviados.current.length - 1]) return; const t = setTimeout(() => { enviados.current.push(escrito); mudar("q", escrito, ""); }, vista === "arquivo" ? 400 : 200); return () => clearTimeout(t); });
  const hoje = diaLisboa(agora);

  const porCliente = useMemo(() => { const m = new Map<string, Edificio[]>(); for (const e of edificios.data ?? []) m.set(e.cliente_id, [...(m.get(e.cliente_id) ?? []), e]); return m; }, [edificios.data]);
  const resumos = useMemo(() => (lista.data ? resumirClientes({ d: lista.data, negocios: negocios.data ?? [], problemas: problemasPorCliente(edificios.data ?? [], contagem.data), agora, hoje, dinheiro }) : null), [lista.data, negocios.data, edificios.data, contagem.data, agora, hoje]);
  const procurados = useMemo(() => (clientes.data ?? []).filter((c) => {
    const suas = deQuem.data?.get(c.id) ?? [], r = resumos?.get(c.id);
    return (empresa === "todas" || suas.some((x) => x.empresa_id === empresa)) && casaCom(pesquisa, [c.nome, c.nif, c.codigo, c.contacto_nome, c.morada_faturacao, ...suas.map((x) => x.codigo), ...(porCliente.get(c.id) ?? []).flatMap((e) => [e.nome, e.morada]), ...(r?.rotinas.map((x) => x.nome) ?? [])]);
  }), [clientes.data, pesquisa, porCliente, deQuem.data, empresa, resumos]);
  // com o arquivo lido, «sem contrato» divide-se em três: já foi cliente, só teve propostas, só tem ficha
  const filtros = FILTROS_LISTA.filter((f) => ha(f.id));
  // a demonstração vê-se à parte, no filtro dela; a procurar pelo nome também aparece
  const aProcurar = !!pesquisa.trim();
  const passa = useCallback((c: Cliente, f: FiltroLista) => (ehDemonstracao(c) ? f === "demo" || (f === "todos" && aProcurar) : passaNoFiltro(resumos?.get(c.id), f, arquivo.data?.get(c.id))), [resumos, arquivo.data, aProcurar]);
  const quantos = useMemo(() => new Map(FILTROS_LISTA.map((f) => [f.id, resumos ? procurados.filter((c) => passa(c, f.id)).length : null])), [procurados, resumos, passa]);
  const vistos = useMemo(() => {
    const l = resumos ? ordenarClientes(procurados.filter((c) => passa(c, filtro)), resumos, porOrdem, arquivo.data) : procurados.filter((c) => !ehDemonstracao(c) || aProcurar);
    // a procurar, quem tem o texto no nome vem antes de quem só o tem na morada ou numa rotina
    return pesquisa.trim() ? [...l].sort((x, y) => Number(casaCom(pesquisa, [y.nome])) - Number(casaCom(pesquisa, [x.nome]))) : l;
  }, [procurados, resumos, filtro, porOrdem, pesquisa, aProcurar, arquivo.data, passa]);
  const deDemo = useMemo(() => new Set((clientes.data ?? []).filter(ehDemonstracao).map((c) => c.id)), [clientes.data]);
  const mostras = useMemo(() => (edificios.data ?? []).filter((e) => deDemo.has(e.cliente_id)).sort((a, b) => b.nome.localeCompare(a.nome, "pt")), [edificios.data, deDemo]);
  const nomeCliente = useMemo(() => new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), [clientes.data]);
  const casas = useMemo(() => (vista === "edificios" ? (edificios.data ?? []).filter((e) => (aProcurar || !deDemo.has(e.cliente_id)) && (empresa === "todas" || !!deQuem.data?.get(e.cliente_id)?.some((x) => x.empresa_id === empresa)) && casaCom(pesquisa, [e.nome, e.sigla, e.morada, nomeCliente.get(e.cliente_id)])).sort((a, b) => a.nome.localeCompare(b.nome, "pt", { numeric: true })) : []), [vista, edificios.data, empresa, deQuem.data, pesquisa, aProcurar, deDemo, nomeCliente]);
  const anos = useMemo(() => { let de = Infinity, ate = 0; for (const a of arquivo.data?.values() ?? []) { if (a.de) de = Math.min(de, a.de); if (a.ate) ate = Math.max(ate, a.ate); } return ate ? Array.from({ length: ate - de + 1 }, (_, i) => ate - i) : []; }, [arquivo.data]);

  const nomeEmpresa = new Map((empresas.data ?? []).map((e) => [e.id, curto(e.nome)])), nomeEdificio = new Map((edificios.data ?? []).map((e) => [e.id, e.nome]));
  const botaoNovo = aoCriar ? <BotaoPrincipal onClick={aoCriar}><Plus className="h-5 w-5" aria-hidden="true" />Novo cliente</BotaoPrincipal> : undefined, n = clientes.data?.length ?? 0;
  // só se escolhe a empresa quando já há clientes ligados a alguma
  const comEmpresas = !!deQuem.data?.size || empresa !== "todas", empresaPorLer = empresa !== "todas" && deQuem.data === undefined, arquivoPorLer = arquivo.data === undefined && !ha(pedido), porPagina = vista === "edificios" ? POR_PAGINA.tabela : POR_PAGINA[modo], total = vista === "edificios" ? casas.length : vistos.length, pagina = Math.min(pedida, Math.max(0, Math.ceil(total / porPagina) - 1)), de = pagina * porPagina;
  const verTodos = <BotaoSecundario type="button" onClick={() => setSp((a) => { const x = new URLSearchParams(); for (const k of ["vista", "modo"]) { const v = a.get(k); if (v) x.set(k, v); } return x; }, { replace: true })}>Ver todos</BotaoSecundario>;
  // só com a lista inteira à frente: a procurar ou a filtrar, a faixa atrapalhava
  const faixa = !aProcurar && !pedida && empresa === "todas" && (vista === "edificios" || filtro === "todos") && mostras[0] ? <ParaMostrar edificios={mostras} clienteId={mostras[0].cliente_id} /> : null;
  const erros = [lista.error, deQuem.error, edificios.error, negocios.error, contagem.error, arquivo.error].filter(Boolean).slice(0, 1).map((e, i) => <ErroLeitura key={i} erro={e} />);

  return (
    <div ref={topo} className="scroll-mt-4 space-y-5">
      <Cabecalho titulo="Clientes" descricao={n ? [contar(n - deDemo.size, "cliente", "clientes"), edificios.data ? contar(edificios.data.filter((e) => !deDemo.has(e.cliente_id)).length, "edifício", "edifícios") : null].filter(Boolean).join(" · ") : undefined} acoes={botaoNovo} />
      {clientes.isLoading ? <Carregando /> : clientes.error && !clientes.data ? <ErroLeitura erro={clientes.error} /> : !n ? (
        <Vazio titulo="Ainda não há clientes" texto="Quando um negócio do Pipeline é aceite, o cliente aparece aqui sozinho." acao={botaoNovo} />
      ) : (
        <>
          <Pastilhas rotulo="O que ver" valor={vista} opcoes={[{ id: "aovivo", nome: "Ao vivo" }, { id: "clientes", nome: "Clientes" }, { id: "edificios", nome: "Edifícios" }, ...(comArquivo ? [{ id: "arquivo" as const, nome: "Arquivo" }] : [])]} aoMudar={(v) => { if (v === "aovivo") { enviados.current = [""]; setEscrito(""); } mudar("vista", v, ""); }} />
          {vista === "aovivo" ? <AoVivo aoVerLista={() => mudar("vista", "clientes", "")} /> : <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full max-w-md"><Procurar valor={escrito} aoMudar={setEscrito} /></div>
            {comEmpresas ? <Escolha rotulo="Clientes de que empresa" valor={empresa} opcoes={[{ id: "todas", nome: "Todas as empresas" }, ...[...nomeEmpresa].map(([id, nome]) => ({ id, nome })), ...(empresa !== "todas" && !nomeEmpresa.has(empresa) ? [{ id: empresa, nome: "Outra empresa" }] : [])]} aoMudar={(v) => mudar("empresa", v, "todas")} /> : null}
            {vista === "clientes" && resumos ? <Escolha rotulo="Ordenar" valor={porOrdem} opcoes={ORDENS_LISTA.filter((o) => comArquivo || o.id !== "arquivo")} aoMudar={(v) => mudar("ordem", v, "urgentes")} /> : null}
            {vista === "clientes" ? (
              <button type="button" aria-label={modo === "tabela" ? "Ver em cartões" : "Ver em tabela"} title={modo === "tabela" ? "Ver em cartões" : "Ver em tabela"} onClick={() => mudar("modo", modo === "tabela" ? "cartoes" : "tabela", "tabela")} className="bms-mola grid h-12 w-12 place-items-center rounded-full bg-card shadow-cartao">{modo === "tabela" ? <LayoutGrid className="h-5 w-5" aria-hidden="true" /> : <Rows3 className="h-5 w-5" aria-hidden="true" />}</button>
            ) : null}
          </div>
          {vista === "arquivo" ? (
            <>{erros}<ArquivoGeral texto={pesquisa} grupo={GRUPOS_DOCUMENTO.find((g) => g.id === sp.get("tipo"))?.id ?? "tudo"} ano={Number(sp.get("ano")) || null} empresa={empresa === "todas" ? null : empresa} pagina={pedida} anos={anos} aoMudar={(k, v, omissao) => (k === "pag" ? virar(Number(v) - 1) : mudar(k, v, omissao))} /></>
          ) : vista === "edificios" ? (
            <>
              {erros}
              {faixa}
              {edificios.error || (empresaPorLer && deQuem.error) ? null : !edificios.data || empresaPorLer ? <Carregando /> : !casas.length ? <Vazio titulo="Nenhum edifício assim" texto="Procura pela morada ou pelo cliente, ou vê todos." acao={verTodos} /> : <TabelaEdificios linhas={casas.slice(de, de + porPagina)} nomeCliente={(id) => nomeCliente.get(id) ?? ""} contagem={contagem.data} />}
              <Paginas total={casas.length} pagina={pagina} porPagina={porPagina} aoMudar={virar} />
            </>
          ) : (
            <>
              {resumos ? (
                <div role="group" aria-label="Que clientes ver" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
                  {filtros.map((f) => <PastilhaFiltro key={f.id} id={f.id} nome={f.nome} n={quantos.get(f.id) ?? 0} ativo={filtro === f.id} aoTocar={() => mudar("ver", f.id, "todos")} />)}
                </div>
              ) : null}
              {erros}
              {faixa}
              {lista.isLoading ? <Carregando texto="A ver o que está a decorrer…" /> : null}
              {empresaPorLer || arquivoPorLer ? ((empresaPorLer && deQuem.error) || (arquivoPorLer && arquivo.error) ? null : <Carregando />) : vistos.length === 0 ? <Vazio titulo="Nenhum cliente assim" texto="Procura por outro nome, ou vê todos." acao={verTodos} /> : modo === "tabela" ? (
                <TabelaClientes linhas={vistos.slice(de, de + porPagina).map((c) => ({ c, edificios: porCliente.get(c.id) ?? [], r: resumos?.get(c.id), arquivo: arquivo.data?.get(c.id), empresas: (deQuem.data?.get(c.id) ?? []).map((x) => [nomeEmpresa.get(x.empresa_id) ?? "Outra empresa", x.codigo].filter(Boolean).join(" ")) }))}
                  lido={!!resumos && arquivo.data !== undefined} comArquivo={comArquivo} hoje={hoje} ordem={porOrdem} aoOrdenar={(o) => mudar("ordem", o, "urgentes")} dinheiro={dinheiro} curta={curta} />
              ) : (
                <ul className="space-y-3">
                  {vistos.slice(de, de + porPagina).map((c, i) => {
                    const seus = porCliente.get(c.id) ?? [];
                    return (
                      <li key={c.id} className="bms-entra" style={ordem(Math.min(i, 12))}>
                        <Linha c={c} seus={seus} semEdificio={!!edificios.data && !seus.length} humor={(id) => (contagem.data ? humorDoEdificio(contagem.data.get(id)) : "feliz")} r={resumos?.get(c.id)} lido={!!resumos} hoje={hoje} aberto={aberto === c.id} aoAbrir={() => setAberto((a) => (a === c.id ? null : c.id))}
                          empresas={(deQuem.data?.get(c.id) ?? []).map((x) => nomeEmpresa.get(x.empresa_id) ?? "Outra empresa")} nomeEdificio={(id) => nomeEdificio.get(id) ?? ""} />
                      </li>
                    );
                  })}
                </ul>
              )}
              <Paginas total={vistos.length} pagina={pagina} porPagina={porPagina} aoMudar={virar} />
            </>
          )}
          </>}
        </>
      )}
    </div>
  );
}

function PastilhaFiltro({ id, nome, n, ativo, aoTocar }: { id: FiltroLista; nome: string; n: number; ativo: boolean; aoTocar: () => void }) {
  if (!n && !ativo && id !== "todos") return null;
  return (
    <button type="button" aria-pressed={ativo} onClick={aoTocar} className={cn("bms-mola inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] font-bold", ativo ? "bg-primary text-primary-foreground" : "bg-card shadow-cartao")}>
      {id === "agora" ? <span className={cn("h-2.5 w-2.5 rounded-full bms-bate", ativo ? "bg-primary-foreground" : "bg-emerald-600")} aria-hidden="true" /> : null}
      {nome}<span className={cn("tabular-nums", ativo ? "opacity-80" : "text-muted-foreground")}>{n}</span>
    </button>
  );
}

const OUTRO = { suspenso: "Contrato suspenso", terminado: "Contrato terminado" } as const;

function Linha({ c, seus, semEdificio, humor, r, lido, hoje, aberto, aoAbrir, empresas, nomeEdificio }: { c: Cliente; seus: readonly Edificio[]; /** Já se leram os edifícios e não tem nenhum. */ semEdificio: boolean; humor: (id: string) => Humor; r: ResumoCliente | undefined; lido: boolean; hoje: string; aberto: boolean; aoAbrir: () => void; empresas: readonly string[]; nomeEdificio: (id: string) => string }) {
  const id = useId(), emServico = !!r?.contratos.length, temMais = !!r && !!(r.rotinas.length || r.seguintes.length || r.agora.length || r.pedidos.length || r.contratos.length || r.futuros.length);
  return (
    <article aria-label={c.nome} className={cn(CARTAO, "relative")}>
      <div className="grid items-center gap-x-6 gap-y-4 p-4 sm:grid-cols-3 sm:items-start lg:items-center sm:p-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1.1fr)_minmax(0,.85fr)_minmax(0,1fr)_2.75rem]">
        <div className="flex min-w-0 items-center gap-3 pr-12 sm:col-span-3 lg:col-span-1 lg:pr-0">
          <span className="flex h-12 w-14 shrink-0 items-end justify-center">{seus.length ? seus.slice(0, 2).map((e, i) => <Predio key={e.id} semente={e.id} humor={humor(e.id)} className={cn("h-12", i && "-ml-3")} />) : <Predio semente={c.id} humor="dorme" className="h-11 opacity-60" />}</span>
          <span className="min-w-0">
            {/* a linha toda abre a ficha; o botão de abrir fica por cima */}
            <Link to={`/bmg/clientes/${c.id}`} className="bms-titulo block break-words text-lg font-semibold leading-tight after:absolute after:inset-0 after:rounded-[1.75rem]">{c.nome}</Link>
            <span className="mt-0.5 block break-words text-sm text-muted-foreground">{[seus.length === 1 ? seus[0]!.nome : seus.length ? contar(seus.length, "edifício", "edifícios") : semEdificio ? "Falta o edifício" : null, c.codigo ? `n.º ${c.codigo}` : null].filter(Boolean).join(" · ")}</span>
            {empresas.length ? <span className="mt-1 block text-sm font-semibold text-muted-foreground">{empresas.join(", ")}</span> : null}
          </span>
        </div>
        {!lido ? null : (
          <>
            <Parte Icone={CalendarClock} rotulo={r?.agora.length ? "Agora" : "A seguir"} vivo={!!r?.agora.length}>
              {r?.agora.length ? <><b className="block break-words">{r.agora[0]!.titulo}</b><span className="block text-sm text-muted-foreground">{r.agora[0]!.tecnico_nome ?? "Sem nome"}, desde as {horaLisboa(r.agora[0]!.checkin_em!)}{r.agora.length > 1 ? ` e mais ${r.agora.length - 1}` : ""}</span></>
                : r?.seguintes.length ? <><b className="block">{quando(r.seguintes[0]!.inicio_previsto, hoje)}</b><span className="block break-words text-sm text-muted-foreground">{r.seguintes[0]!.titulo}, {r.seguintes[0]!.tecnico_nome ?? "sem técnico"}</span></>
                  : <span className="block text-muted-foreground">{r?.ultimo ? `Último a ${diaPorExtenso(diaLisboa(r.ultimo.inicio_previsto))}` : "Nada marcado"}</span>}
            </Parte>
            <Parte Icone={FileText} rotulo="Contrato">
              {emServico ? <><b className="block tabular-nums">{r!.porMes ? `${dinheiro(r!.porMes)} por mês` : "Em vigor"}</b><span className="block text-sm text-muted-foreground">{r!.acaba ? `Até ${curta(r!.acaba)}` : "Sem data de fim"}</span></>
                : r?.comeca ? <><b className="block tabular-nums">{r.porMesFuturo ? `${dinheiro(r.porMesFuturo)} por mês` : "Fechado"}</b><span className="block text-sm font-semibold text-primary">Começa a {curta(r.comeca)}</span></>
                : <><span className="block text-muted-foreground">{r?.outro ? OUTRO[r.outro] : "Sem contrato"}</span>{r?.venda ? <span className="block text-sm font-semibold text-primary">Em venda: {NOME_FASE[r.venda].toLowerCase()}</span> : null}</>}
            </Parte>
            <Parte Icone={Repeat} rotulo="Rotinas">
              {r?.rotinas.length ? <><b className="block">{contar(r.rotinas.length, "rotina", "rotinas")}</b><span className="block text-sm text-muted-foreground">{ritmo(r.rotinas)}</span></> : <span className="block text-muted-foreground">Nenhuma</span>}
            </Parte>
          </>
        )}
        {temMais ? (
          <button type="button" aria-expanded={aberto} aria-controls={id} aria-label={aberto ? `Fechar o que decorre em ${c.nome}` : `Ver o que decorre em ${c.nome}`} onClick={aoAbrir} className="bms-mola absolute right-3 top-4 z-10 grid h-11 w-11 place-items-center rounded-full bg-muted lg:static"><ChevronDown className={cn("h-5 w-5 transition-transform", aberto && "rotate-180")} aria-hidden="true" /></button>
        ) : null}
      </div>
      {r?.avisos.length || r?.servicos.length ? (
        <div className="flex flex-wrap gap-1.5 px-4 pb-4 sm:px-5 sm:pb-5">
          {r.avisos.slice(0, 3).map((a) => <Chip key={a.id} tom={a.tom}><AlertTriangle className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />{a.texto}</Chip>)}
          {r.avisos.length > 3 ? <Chip>mais {r.avisos.length - 3}</Chip> : null}
          {r.servicos.map((s) => <ChipServico key={s} servico={s} />)}
        </div>
      ) : null}
      {aberto && r ? <Detalhe id={id} c={c} r={r} hoje={hoje} nomeEdificio={seus.length > 1 ? nomeEdificio : () => ""} /> : null}
    </article>
  );
}

function Parte({ Icone, rotulo, vivo, children }: { Icone: typeof Repeat; rotulo: string; vivo?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 gap-3">
      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", vivo ? "bms-bate bg-emerald-600 text-white" : "bg-muted text-muted-foreground")}><Icone className="h-4 w-4" aria-hidden="true" /></span>
      <div className="min-w-0 text-[15px] leading-snug"><span className={cn("block text-sm", vivo ? "font-bold text-emerald-700" : "text-muted-foreground")}>{rotulo}</span>{children}</div>
    </div>
  );
}

const TODAS = 6;
function Detalhe({ id, c, r, hoje, nomeEdificio }: { id: string; c: Cliente; r: ResumoCliente; hoje: string; nomeEdificio: (id: string) => string }) {
  const servicos = [...r.agora, ...r.seguintes], onde = (e: string) => { const n = nomeEdificio(e); return n ? `${n} · ` : ""; };
  return (
    <div id={id} className="bms-entra relative z-10 space-y-5 rounded-b-[1.75rem] bg-muted/50 p-4 sm:p-5">
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Bloco titulo="Rotinas" vazio="Ainda não tem rotinas." sobra={r.rotinas.length - TODAS}>
          {r.rotinas.slice(0, TODAS).map((x) => { const { Icone } = ASPETO_SERVICO[x.servico]; return <Item key={x.id} Icone={Icone} titulo={x.nome} texto={`${onde(x.edificio_id)}${quandoSeFaz(x)}${x.hora_inicio ? ` às ${x.hora_inicio.slice(0, 5)}` : ""}`} />; })}
        </Bloco>
        <Bloco titulo="Próximos serviços" vazio="Nada marcado nas próximas 3 semanas." sobra={servicos.length - TODAS}>
          {servicos.slice(0, TODAS).map((x) => { const { Icone } = ASPETO_SERVICO[x.servico], la = r.agora.includes(x); return <Item key={x.id} Icone={Icone} vivo={la} titulo={x.titulo} texto={`${onde(x.edificio_id)}${la ? "A decorrer" : quando(x.inicio_previsto, hoje)}, ${x.tecnico_nome ?? "sem técnico"}`} />; })}
        </Bloco>
        <Bloco titulo={r.pedidos.length ? "Pedidos em aberto" : "Contrato"} vazio="Sem contrato." sobra={r.pedidos.length - TODAS}>
          {r.pedidos.length ? r.pedidos.slice(0, TODAS).map((p) => <Item key={p.id} titulo={p.titulo} texto={ESTADOS_PEDIDO.find((e) => e.id === p.estado)?.nome ?? ""} />)
            : [...r.contratos, ...r.futuros].map((k) => <Item key={k.id} titulo={k.titulo} texto={`${k.data_inicio > hoje ? "Começa a" : "Desde"} ${dataPorExtenso(k.data_inicio)}${k.data_fim ? `, até ${dataPorExtenso(k.data_fim)}` : ""}`} />)}
        </Bloco>
      </div>
      <Link to={`/bmg/clientes/${c.id}`} className="bms-mola inline-flex min-h-11 items-center gap-2 rounded-full bg-card px-5 text-[15px] font-bold text-primary shadow-cartao">Abrir a ficha<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
    </div>
  );
}
function Bloco({ titulo, vazio, sobra, children }: { titulo: string; vazio: string; sobra: number; children: React.ReactNode[] }) {
  return <section aria-label={titulo}><h3 className="mb-2 font-semibold">{titulo}</h3>{children.length ? <ul className="space-y-3">{children}</ul> : <p className="text-[15px] text-muted-foreground">{vazio}</p>}{sobra > 0 ? <p className="mt-2 text-sm text-muted-foreground">e mais {sobra}, na ficha</p> : null}</section>;
}
function Item({ Icone, titulo, texto, vivo }: { Icone?: typeof Repeat; titulo: string; texto: string; vivo?: boolean }) {
  return <li className="flex gap-2.5 text-[15px] leading-snug">{Icone ? <Icone className={cn("mt-0.5 h-4 w-4 shrink-0", vivo ? "text-emerald-700" : "text-muted-foreground")} aria-hidden="true" /> : null}<span className="min-w-0"><span className="block break-words font-semibold">{titulo}</span><span className="block break-words text-sm text-muted-foreground">{texto}</span></span></li>;
}
