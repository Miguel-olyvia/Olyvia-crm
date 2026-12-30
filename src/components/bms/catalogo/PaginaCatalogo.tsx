// Catálogo e custos › Serviços (29/12/2026): os três serviços que se escolhem na ficha da lead, com o que cada um inclui, os preços, e com que
// equipamentos, consumíveis, técnicos e fornecedores se faz. Tudo sai do que já existe na plataforma; aqui só se acertam os preços da casa.
import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Boxes, Building2, ChevronDown, ConciergeBell, Package, SlidersHorizontal, Truck, Users, type LucideIcon } from "lucide-react";
import { useClientes, useEdificios, useEscopoBms, useNegocios, useSubempresas } from "@/hooks/bms/useBms";
import { useAtivosDoCatalogo } from "@/hooks/bms/useCatalogoBms";
import { useFornecedores } from "@/hooks/bms/useFornecedoresBms";
import { useGestao } from "@/hooks/bms/useGestaoBms";
import { useMapaOrcamento } from "@/hooks/bms/useMapaOrcamento";
import { useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { usePrecosDeCasa } from "@/hooks/bms/useOrcamentoBms";
import { useGerencia } from "@/hooks/bms/usePortariaBms";
import { useInventario } from "@/hooks/bms/useProdutosBms";
import { usePermissions } from "@/hooks/usePermissions";
import { SERVICOS, TIPO_NEGOCIO_DO_SERVICO, euros, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { ehDemonstracao } from "../clientes/regrasLista";
import { TAXAS_DA_CASA, fazerMapa } from "../gestao/mapaOrcamento";
import { ASPETO_SERVICO, BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Carregando, Chip, ErroLeitura, MaisDetalhes, Pastilhas, TOM, Vazio, ordem } from "../pecas";
import { dinheiro } from "../percurso/regrasPercurso";
import { metros } from "../percurso/regrasLevantamento";
import type { Precos } from "../percurso/orcamento/contas";
import { JanelaParametros } from "../percurso/orcamento/JanelaParametros";
import { FiguraCategoria, Procurar } from "../produtos/pecasProdutos";
import { JanelaPrecos } from "./JanelaPrecos";
import { O_QUE_INCLUI } from "./oQueInclui";
import { PERGUNTA_DA_LEAD, TIPO_DO_SERVICO, fornecedoresDoServico, gruposDeAtivos, gruposDeConsumiveis, leadsDoServico, pessoasDoCatalogo, precosDoCatalogo, tabelaDePrecos, type GrupoAtivos, type GrupoConsumiveis, type PessoaCatalogo } from "./regrasCatalogo";

type Ver = "servicos" | "equipamentos" | "consumiveis" | "tecnicos" | "ligacoes";
const VER: readonly Ver[] = ["servicos", "equipamentos", "consumiveis", "tecnicos", "ligacoes"], DE_CADA_VEZ = 48;
const conta = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-PT")} ${n === 1 ? um : varios}`;
const NOME = Object.fromEntries(SERVICOS.map((s) => [s.id, s.nome])) as Record<Servico, string>;
const GRELHA = "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3";

export function PaginaCatalogo() {
  const { ehMae, pronto } = useEscopoBms(), casa = usePrecosDeCasa(), inventario = useInventario(), ativos = useAtivosDoCatalogo(), clientes = useClientes(), edificios = useEdificios();
  const negocios = useNegocios(), tecnicos = useTecnicosBeta(), empresas = useSubempresas(), forn = useFornecedores(), { isSystemAdmin, hasPermission } = usePermissions();
  const [params, setParams] = useSearchParams(), [acertar, setAcertar] = useState(false), gerencia = useGerencia(), [valores, setValores] = useState(false);
  const ver = VER.find((v) => v === params.get("v")) ?? "servicos", so = SERVICOS.find((s) => s.id === params.get("s"))?.id;
  const ir = (v: Ver, s: Servico | undefined = undefined) => { const p = new URLSearchParams(params); if (v === "servicos") p.delete("v"); else p.set("v", v); if (s) p.set("s", s); else p.delete("s"); setParams(p); };

  // os edifícios de demonstração não contam
  const reais = useMemo(() => { const demo = new Set((clientes.data ?? []).filter(ehDemonstracao).map((c) => c.id)), fora = new Set((edificios.data ?? []).filter((e) => demo.has(e.cliente_id)).map((e) => e.id)); return clientes.data && edificios.data && ativos.data ? ativos.data.filter((a) => !fora.has(a.edificio_id)) : null; }, [clientes.data, edificios.data, ativos.data]);
  const pessoas = useMemo(() => {
    if (!tecnicos.data || !empresas.data || !forn.data) return null;
    const servico = new Map(empresas.data.flatMap((e) => { const s = SERVICOS.find((x) => TIPO_NEGOCIO_DO_SERVICO[x.id] === e.tipoNegocio)?.id; return s ? [[e.id, s] as const] : []; })), nome = new Map(forn.data.fornecedores.map((f) => [f.id, f.nome]));
    return pessoasDoCatalogo(tecnicos.data, servico, forn.data.tecnicos.map((t) => ({ ...t, fornecedor: nome.get(t.fornecedor_id ?? "") ?? "Fornecedor" })));
  }, [tecnicos.data, empresas.data, forn.data]);

  if (!pronto) return <Carregando />;
  if (!ehMae) return <Vazio titulo="O catálogo está na BMG Services" texto="Muda para a BMG Services para o ver." />;
  const falha = casa.erro ?? inventario.error ?? ativos.error ?? clientes.error ?? edificios.error ?? negocios.error ?? tecnicos.error ?? empresas.error ?? forn.error;
  if (casa.aLer || !reais || !pessoas || !inventario.data || !negocios.data || !forn.data) return <div className="space-y-6"><Cabecalho titulo="Serviços" />{falha ? <ErroLeitura erro={falha} /> : <Carregando />}</div>;

  const vePrecos = inventario.data.pode, veGestao = vePrecos && (isSystemAdmin || hasPermission("controlo_gestao.view")), { precos, porConfirmar, abaixo } = precosDoCatalogo(casa.precos, casa.guardados?.taxas), produtos = inventario.data.produtos, f = forn.data;
  const comServico = (s: Servico) => new Set([...f.servicos.filter((x) => x.estado === "aceite" && x.servico === s), ...f.tecnicos.filter((x) => x.estado === "aprovado" && x.servico === s)].map((x) => x.fornecedor_id ?? ""));
  const equipamentos = gruposDeAtivos(reais, "equipamento"), partes = SERVICOS.map(({ id: s, empresa }) => ({
    s, empresa, grupos: gruposDeAtivos(reais, TIPO_DO_SERVICO[s]), consumiveis: gruposDeConsumiveis(produtos, s), pessoas: pessoas.filter((p) => p.servico === s), fornecedores: fornecedoresDoServico(f.fornecedores, s, comServico(s)), leads: leadsDoServico(negocios.data!, s),
  }));
  return (
    <div className="space-y-6">
      <Cabecalho titulo="Serviços" descricao="Os mesmos que se escolhem na ficha da lead, com preços, material e equipa." acoes={vePrecos || gerencia ? <>{gerencia ? <BotaoSecundario type="button" onClick={() => setValores(true)}><ConciergeBell className="h-5 w-5" aria-hidden="true" />Valores da portaria</BotaoSecundario> : null}{vePrecos ? <BotaoPrincipal type="button" onClick={() => setAcertar(true)}><SlidersHorizontal className="h-5 w-5" aria-hidden="true" />Acertar preços</BotaoPrincipal> : null}</> : undefined} />
      {valores ? <JanelaParametros fechar={() => setValores(false)} /> : null}
      <Pastilhas rotulo="O que ver" valor={ver} aoMudar={(v) => ir(v)} opcoes={[
        { id: "servicos", nome: "Serviços", n: SERVICOS.length }, { id: "equipamentos", nome: "Equipamentos", n: equipamentos.reduce((t, g) => t + g.n, 0) }, { id: "consumiveis", nome: "Consumíveis", n: produtos.length }, { id: "tecnicos", nome: "Técnicos", n: pessoas.length }, { id: "ligacoes", nome: "Ligações" },
      ]} />
      {ver === "servicos" ? (
        <>
          {vePrecos && porConfirmar.length ? (
            <div role="status" className={cn("flex flex-col gap-3 rounded-[1.75rem] p-5 sm:flex-row sm:items-center", TOM.aviso)}>
              <p className="min-w-0 flex-1 font-semibold">O custo por hora ainda não foi confirmado.{abaixo.map((s) => ` ${NOME[s]}: ${euros(precos.taxas[s]!)} é a média das fichas, o método da casa diz ${euros(TAXAS_DA_CASA[s])}.`).join("")}</p>
              <BotaoSecundario type="button" onClick={() => setAcertar(true)}>Confirmar</BotaoSecundario>
            </div>
          ) : null}
          <ul className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 min-[1400px]:grid-cols-3">
            {partes.map((p, i) => (
              <li key={p.s} className="bms-entra min-w-0" style={ordem(i)}>
                <CartaoServico s={p.s} empresa={p.empresa} precos={vePrecos ? precos : null} leads={p.leads} contas={veGestao ? <Contas s={p.s} /> : null}
                  atalhos={[
                    { Icone: p.s === "manutencao" ? Package : Building2, texto: aCargo(p.s, p.grupos), abrir: () => (p.s === "manutencao" ? ir("equipamentos") : ir("ligacoes", p.s)) },
                    { Icone: Boxes, texto: conta(p.consumiveis.reduce((t, g) => t + g.n, 0), "consumível", "consumíveis"), abrir: () => ir("consumiveis", p.s) },
                    { Icone: Users, texto: conta(p.pessoas.length, "técnico", "técnicos"), abrir: () => ir("tecnicos", p.s) },
                    { Icone: Truck, texto: conta(p.fornecedores.length, "fornecedor", "fornecedores"), abrir: () => ir("ligacoes", p.s) },
                  ]} />
              </li>
            ))}
          </ul>
        </>
      ) : ver === "equipamentos" ? <Equipamentos grupos={equipamentos} /> : ver === "consumiveis" ? (
        <Consumiveis grupos={gruposDeConsumiveis(produtos, so)} so={so} mudar={(s) => ir("consumiveis", s)} vePrecos={vePrecos} semSql={inventario.data.semSql} />
      ) : ver === "tecnicos" ? <Tecnicos key={so ?? "todos"} l={so ? pessoas.filter((p) => p.servico === so) : pessoas} todos={pessoas} so={so} mudar={(s) => ir("tecnicos", s)} /> : (
        <>
          <PorServico so={so} mudar={(s) => ir("ligacoes", s)} />
          <ul className="space-y-4">{partes.filter((p) => !so || p.s === so).map((p) => <li key={p.s} className="bms-entra"><Ligacoes {...p} /></li>)}</ul>
        </>
      )}
      {acertar ? <JanelaPrecos precos={precos} fechar={() => setAcertar(false)} /> : null}
    </div>
  );
}

const aCargo = (s: Servico, g: readonly GrupoAtivos[]): string => {
  const n = g.reduce((t, x) => t + x.n, 0), m2 = g.reduce((t, x) => t + x.m2, 0);
  return s === "limpeza" ? `${conta(n, "espaço", "espaços")}${m2 ? `, ${metros(m2)}` : ""}` : s === "manutencao" ? conta(n, "equipamento", "equipamentos") : conta(n, "posto", "postos");
};

function CartaoServico({ s, empresa, precos, leads, contas, atalhos }: { s: Servico; empresa: string; /** `null`: esta pessoa não vê preços. */ precos: Precos | null; leads: number; contas: ReactNode; atalhos: { Icone: LucideIcon; texto: string; abrir: () => void }[] }) {
  const { Icone, tom } = ASPETO_SERVICO[s], p = PERGUNTA_DA_LEAD[s], [aberto, setAberto] = useState(false), tabela = precos ? tabelaDePrecos(s, precos) : [], visiveis = aberto ? tabela : tabela.slice(0, 3);
  return (
    <article aria-label={NOME[s]} className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
      <div className="flex items-center gap-4">
        <span aria-hidden="true" className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-7 w-7" /></span>
        <div className="min-w-0 flex-1"><h2 className="text-2xl font-semibold leading-tight">{NOME[s]}</h2><p className="text-sm text-muted-foreground">{empresa}</p></div>
        {leads ? <Link to="/bmg/pipeline" className={cn("inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-bold", TOM.azul)}>{conta(leads, "lead", "leads")}</Link> : null}
      </div>
      <section aria-label={`O que se preenche na lead: ${p.titulo}`} className="space-y-2">
        <h3 className="text-sm font-semibold text-muted-foreground">{p.titulo} que se preenchem na lead</h3>
        <ul className="flex flex-wrap gap-1.5">{p.itens.map((x) => <li key={x}><Chip>{x}</Chip></li>)}</ul>
      </section>
      {O_QUE_INCLUI[s].length ? (
        <details className="group rounded-2xl bg-[hsl(var(--cartao-dentro))]">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 text-[15px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden"><span className="min-w-0 flex-1">O que se faz</span><span className="text-sm font-semibold text-muted-foreground">{conta(O_QUE_INCLUI[s].length, "tarefa", "tarefas")}</span><ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" /></summary>
          <ul className="space-y-2 px-4 pb-4 text-[15px]">{O_QUE_INCLUI[s].map((x) => <li key={x.nome} className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="min-w-0 break-words font-semibold">{x.nome}</span><span className="text-sm text-muted-foreground">{x.quando}</span></li>)}</ul>
        </details>
      ) : null}
      {precos ? (
        <section aria-label={`Preços de ${NOME[s].toLowerCase()}`} className="space-y-2">
          <h3 className="text-sm font-semibold text-muted-foreground">Preço por mês, sem IVA</h3>
          <ul className="space-y-1.5">
            {visiveis.map((l) => (
              <li key={l.nome} className="flex items-center justify-between gap-3 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3">
                <span className="min-w-0"><span className="block break-words font-semibold leading-snug">{l.nome}</span><span className="block text-sm text-muted-foreground">{l.detalhe}</span></span>
                <span className="shrink-0 text-right"><span className="block font-bold tabular-nums">{dinheiro(l.preco)}</span><span className="block text-sm tabular-nums text-muted-foreground">custa {dinheiro(l.custo)}</span></span>
              </li>
            ))}
          </ul>
          {tabela.length > 3 ? <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)} className="min-h-11 px-2 text-sm font-bold text-primary">{aberto ? "Ver menos" : `Ver mais ${tabela.length - 3}`}</button> : null}
          <p className="px-1 text-sm text-muted-foreground">{euros(precos.taxas[s]!)} por hora{s === "limpeza" ? `, ${precos.ritmo.toLocaleString("pt-PT")} m² numa hora` : ""} e margem de {precos.margem}%.</p>
        </section>
      ) : null}
      {contas}
      <div role="group" aria-label={`Com quê e com quem se faz: ${NOME[s].toLowerCase()}`} className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
        {atalhos.map(({ Icone: I, texto, abrir }) => <button key={texto} type="button" onClick={abrir} className="bms-mola flex min-h-12 min-w-0 items-center gap-2.5 rounded-2xl bg-[hsl(var(--botao-suave))] px-3.5 py-2 text-left text-sm font-bold"><I className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 break-words">{texto}</span></button>)}
      </div>
    </article>
  );
}

/** O que este serviço dá por mês. À parte porque lê os contratos todos: só se monta para quem vê o controlo de gestão. */
function Contas({ s }: { s: Servico }) {
  const { dados, erro } = useGestao(), clientes = useClientes(), casa = usePrecosDeCasa(), orc = useMapaOrcamento(dados, casa.precos.taxas, true);
  const mapa = useMemo(() => (orc.dados && clientes.data ? fazerMapa({ ...orc.dados, semContar: new Set(clientes.data.filter(ehDemonstracao).map((c) => c.id)) }, s) : null), [orc.dados, clientes.data, s]);
  if (erro ?? orc.erro) return <p className="text-sm text-muted-foreground">Não foi possível ler os contratos deste serviço.</p>;
  if (!mapa) return <p className="text-sm text-muted-foreground">A ver os contratos…</p>;
  const n = mapa.clientes.filter((c) => c.avenca > 0).length, pct = orc.erroPessoas ? null : mapa.sabidos.pct;
  return (
    <Link to={`/bmg/gestao?sep=orcamento&empresa=${s}`} className={cn("bms-mola flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3", pct !== null && pct < 0 ? TOM.alerta : pct !== null && pct < casa.precos.margem ? TOM.aviso : TOM.ok)}>
      <span className="min-w-0 flex-1 text-sm font-semibold"><span className="block text-lg font-bold tabular-nums">{dinheiro(mapa.avenca)} por mês</span>{conta(n, "cliente", "clientes")}{pct === null ? "" : `, margem prevista de ${Math.round(pct)}%`}</span><ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
    </Link>
  );
}

function PorServico({ so, mudar }: { so: Servico | undefined; mudar: (s: Servico | undefined) => void }) {
  return <Pastilhas rotulo="De que serviço" valor={so ?? "todos"} aoMudar={(v) => mudar(v === "todos" ? undefined : v)} opcoes={[{ id: "todos", nome: "Todos" }, ...SERVICOS.map((s) => ({ id: s.id, nome: s.nome }))]} />;
}

const procurado = (t: string, ...onde: (string | null)[]) => { const f = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), h = f(onde.filter(Boolean).join(" ")); return f(t).split(/\s+/).every((p) => h.includes(p)); };

function Equipamentos({ grupos }: { grupos: GrupoAtivos[] }) {
  const [t, setT] = useState(""), l = grupos.filter((g) => procurado(t, g.nome, ...g.exemplos));
  if (!grupos.length) return <Vazio titulo="Ainda não há equipamentos" texto="Aparecem aqui os que se registarem em cada edifício." />;
  return (
    <>
      <Procurar valor={t} aoMudar={setT} rotulo="Procurar um equipamento" exemplo="Elevador, bomba, extintor…" />
      {!l.length ? <Vazio titulo="Nenhum equipamento assim" texto="Experimenta outra palavra." /> : <ul className={GRELHA}>{l.map((g, i) => (
        <li key={g.nome} className={cn(CARTAO, "bms-entra flex min-w-0 flex-col gap-3 p-5")} style={ordem(Math.min(i, 12))}>
          <div className="flex items-start justify-between gap-3"><h2 className="min-w-0 break-words text-lg font-semibold leading-snug">{g.nome}</h2><span className="shrink-0 text-2xl font-bold tabular-nums">{g.n}</span></div>
          <p className="text-sm text-muted-foreground">{g.exemplos.join(", ")}</p>
          <div className="mt-auto flex flex-wrap gap-1.5"><Chip tom="azul">{conta(g.edificios, "edifício", "edifícios")}</Chip>{g.comProblema ? <Chip tom="alerta">{g.comProblema} com problema</Chip> : null}</div>
        </li>
      ))}</ul>}
    </>
  );
}

function Consumiveis({ grupos, so, mudar, vePrecos, semSql }: { grupos: GrupoConsumiveis[]; so: Servico | undefined; mudar: (s: Servico | undefined) => void; vePrecos: boolean; semSql: boolean }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3"><PorServico so={so} mudar={mudar} /><BotaoSecundario asChild><Link to="/bmg/produtos">Abrir o inventário<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></BotaoSecundario></div>
      {!vePrecos ? <Vazio titulo="Sem permissão para ver o inventário" texto="Tem custos e quantidades. Quem gere a BMG Services pode dar-te acesso." /> : semSql ? <Vazio titulo="Falta ligar o inventário" texto="Falta correr o «BMG 42»." /> : !grupos.length ? <Vazio titulo="Ainda não há consumíveis" texto="Junta-os no inventário e aparecem aqui." /> : (
        <ul className={GRELHA}>{grupos.map((g, i) => (
          <li key={g.id} className={cn(CARTAO, "bms-entra flex min-w-0 items-start gap-3 p-5")} style={ordem(i)}>
            <FiguraCategoria id={g.id} />
            <div className="min-w-0 flex-1 space-y-2"><div className="flex items-baseline justify-between gap-3"><h2 className="min-w-0 break-words font-bold">{g.nome}</h2><span className="shrink-0 text-xl font-bold tabular-nums">{g.n}</span></div>
              <div className="flex flex-wrap gap-1.5">{g.valor ? <Chip>{euros(g.valor)} em casa</Chip> : null}{g.aAcabar ? <Chip tom="aviso">{g.aAcabar} a acabar</Chip> : null}{g.porContar ? <Chip tom="lilas">{g.porContar} por contar</Chip> : null}</div></div>
          </li>
        ))}</ul>
      )}
    </>
  );
}

function Tecnicos({ l, todos, so, mudar }: { l: PessoaCatalogo[]; todos: PessoaCatalogo[]; so: Servico | undefined; mudar: (s: Servico | undefined) => void }) {
  const [t, setT] = useState(""), [n, setN] = useState(DE_CADA_VEZ), achados = l.filter((p) => procurado(t, p.nome, p.cargo, p.de));
  if (!todos.length) return <Vazio titulo="Ainda não há técnicos" texto="Entram pelos Recursos Humanos de cada empresa ou pelos fornecedores." />;
  return (
    <>
      <PorServico so={so} mudar={mudar} />
      <Procurar valor={t} aoMudar={(v) => { setT(v); setN(DE_CADA_VEZ); }} rotulo="Procurar um técnico" exemplo="Nome, função ou empresa" />
      {!achados.length ? <Vazio titulo="Ninguém assim" texto="Experimenta outro nome ou outro serviço." /> : <ul className={GRELHA}>{achados.slice(0, n).map((p) => {
        const { Icone, tom } = ASPETO_SERVICO[p.servico];
        return (
          <li key={`${p.fora}${p.id}`} className={cn(CARTAO, "flex min-w-0 items-center gap-3 p-4")}>
            <span title={NOME[p.servico]} className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /><span className="sr-only">{NOME[p.servico]}</span></span>
            <span className="min-w-0 flex-1"><span className="block break-words font-bold leading-snug">{p.nome}</span><span className="block break-words text-sm text-muted-foreground">{[p.cargo, p.de].filter(Boolean).join(" · ")}</span></span>
            {p.fora ? <Chip tom="pessego">De fora</Chip> : null}
          </li>
        );
      })}</ul>}
      {achados.length > n ? <div className="flex justify-center"><BotaoSecundario type="button" onClick={() => setN((x) => x + DE_CADA_VEZ)}>Ver mais {Math.min(DE_CADA_VEZ, achados.length - n)}</BotaoSecundario></div> : null}
    </>
  );
}

const TITULO_A_CARGO: Record<Servico, string> = { limpeza: "O que se limpa", manutencao: "O que se mantém", concierge: "Onde se recebe" };
/** Um serviço e tudo o que está ligado a ele. */
function Ligacoes({ s, grupos, consumiveis, pessoas, fornecedores }: { s: Servico; grupos: GrupoAtivos[]; consumiveis: GrupoConsumiveis[]; pessoas: PessoaCatalogo[]; fornecedores: { id: string; nome: string }[] }) {
  const { Icone, tom } = ASPETO_SERVICO[s], porCargo = useMemo(() => { const m = new Map<string, number>(); for (const p of pessoas) { const k = p.cargo ?? "Sem função escrita"; m.set(k, (m.get(k) ?? 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); }, [pessoas]);
  return (
    <article aria-label={NOME[s]} className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
      <div className="flex items-center gap-3"><span aria-hidden="true" className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-6 w-6" /></span><h2 className="text-xl font-semibold">{NOME[s]}</h2></div>
      <div className="grid gap-x-6 gap-y-5 md:grid-cols-2 xl:grid-cols-4">
        <Lista titulo={TITULO_A_CARGO[s]} vazio="Ainda nada registado." itens={grupos.map((g) => [g.nome, g.n])} />
        <Lista titulo="Consumíveis" vazio="Nenhum no inventário." itens={consumiveis.map((g) => [g.nome, g.n])} />
        <Lista titulo="Técnicos" vazio="Ninguém ainda." itens={porCargo} />
        <Lista titulo="Fornecedores que ajudam" vazio="Nenhum ainda." itens={fornecedores.map((f) => [f.nome, null])} />
      </div>
    </article>
  );
}
function Lista({ titulo, itens, vazio }: { titulo: string; itens: readonly (readonly [string, number | null])[]; vazio: string }) {
  const [aberto, setAberto] = useState(false), linhas = (l: typeof itens) => <ul className="space-y-1.5">{l.map(([n, q], i) => <li key={`${n}${i}`} className="flex items-baseline justify-between gap-3 text-[15px]"><span className="min-w-0 break-words">{n}</span>{q === null ? null : <span className="shrink-0 font-bold tabular-nums">{q}</span>}</li>)}</ul>;
  return (
    <section aria-label={titulo} className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold text-muted-foreground">{titulo}</h3>
      {itens.length ? linhas(itens.slice(0, 6)) : <p className="text-[15px] text-muted-foreground">{vazio}</p>}
      {itens.length > 6 ? <MaisDetalhes rotulo={aberto ? "Ver menos" : `Ver mais ${itens.length - 6}`} aberto={aberto} aoMudar={setAberto}>{linhas(itens.slice(6))}</MaisDetalhes> : null}
    </section>
  );
}
