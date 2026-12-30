// O «Hoje» da BMG Services (23/12/2026): o primeiro ecrã do dia. Uma só fila com tudo o que espera pela equipa, das leads aos técnicos,
// e em cada linha um botão que trata do assunto aqui mesmo, sem andar de ecrã em ecrã. Ao lado, o Pipeline e o terreno em números.
import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, BellRing, Boxes, CalendarOff, CalendarPlus, CalendarX2, Clock, HandCoins, Handshake, Inbox, MessageSquareText, Plus, TriangleAlert, UserPlus, UserX, type LucideIcon } from "lucide-react";
import { useClientes, useEdificios, useEscopoBms } from "@/hooks/bms/useBms";
import { useCobrancas, useTemCobrancas } from "@/hooks/bms/useCobrancasBms";
import { useRenovarContrato } from "@/hooks/bms/useHistoricoBms";
import { useEntradasPorJuntar } from "@/hooks/bms/useEntradasBms";
import { useFornecedores } from "@/hooks/bms/useFornecedoresBms";
import { useAvaliacoesRecentes, useAvencasAtivas, useEquipamentosPorDecidir } from "@/hooks/bms/useHojeBms";
import { useSemQuemVa } from "@/hooks/bms/usePessoalBms";
import { useTarefas } from "@/hooks/bms/useOperacao";
import { usePedidos } from "@/hooks/bms/usePedidosBms";
import { useAgora } from "@/hooks/bms/usePulseBms";
import { useVendasBms } from "@/hooks/bms/useVendasBms";
import type { EstadoTarefa, Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaCobranca } from "../cobrancas/JanelasCobranca";
import { Festa, useFesta } from "../jogo/Festa";
import { EstrelasFixas } from "../jogo/saudePecas";
import { PedidosAbertos } from "../pedidos/PedidosAbertos";
import { AcoesVenda, abrirSeguinte, type Aberto } from "../percurso/AcoesVenda";
import { ICONE_SEGUINTE, TOM_PASSO } from "../percurso/iconesVenda";
import { BotaoLigeiro, BotaoPrincipal, CARTAO, Cabecalho, Carregando, ErroLeitura, Pastilhas, TOM, ordem } from "../pecas";
import { CartaoPonto } from "../ponto/PontoNoSitio";
import { dinheiro } from "../percurso/regrasPercurso";
import { PASSOS_A_MAO, PASSOS_VENDA } from "../regrasFluxo";
import { PainelTarefa } from "../tarefas/PainelTarefa";
import { diaLisboa, instantesDosDias, somarDias, tituloDia } from "../tarefas/regrasTarefas";
import { GRUPOS_HOJE, encurtar, filaDeHoje, media, numerosDoDia, saudacao, textoMais, type GrupoHoje, type ItemHoje, type TipoHoje } from "./regrasHoje";

const ICONE: Record<TipoHoje, LucideIcon> = { venda: ArrowRight, entradas: Inbox, avaria: TriangleAlert, pedido: MessageSquareText, equipamento: Boxes, atraso: Clock, sem_quem_va: UserX, sem_tecnico: UserPlus, sem_tecnico_depois: UserPlus, fornecedores: Handshake, sem_plano: CalendarPlus, acaba: CalendarX2, pagou: HandCoins, por_pagar: BellRing, cobranca_falhou: TriangleAlert };
const EM_CURSO: readonly EstadoTarefa[] = ["em_curso"], ATRIBUIDAS: readonly EstadoTarefa[] = ["atribuida"], POR_ATRIBUIR: readonly EstadoTarefa[] = ["por_atribuir"];
const REFAZER_MS = 60_000;

export function PaginaHoje() {
  const { ehMae, pronto } = useEscopoBms();
  if (!pronto) return <Carregando />;
  return ehMae ? <Hoje /> : <Navigate to="/bmg/agenda" replace />;
}

function Hoje() {
  const navigate = useNavigate(), agora = useAgora(REFAZER_MS), dia = diaLisboa(agora);
  const [, setParams] = useSearchParams();
  const fornecedores = useFornecedores({ refazerMs: 5 * REFAZER_MS }), porDecidir = (fornecedores.data?.tecnicos.filter((t) => t.estado === "por_aprovar").length ?? 0) + (fornecedores.data?.servicos.filter((s) => s.estado === "proposto").length ?? 0) + new Set(fornecedores.data?.produtos.filter((p) => p.estado === "proposto").map((p) => p.fornecedor_id)).size;
  const v = useVendasBms({ refazerMs: REFAZER_MS }), porJuntar = useEntradasPorJuntar(v.entrada.tem);
  const clientes = useClientes(), edificios = useEdificios(), pedidos = usePedidos({ abertos: true, refazerMs: REFAZER_MS });
  const equipamentos = useEquipamentosPorDecidir(), avencas = useAvencasAtivas(), cobrancas = useCobrancas({ soAbertas: true }), renovar = useRenovarContrato();
  const [cobranca, setCobranca] = useState<string | null>(null), temRenovar = useTemCobrancas();
  const janela = useMemo(() => instantesDosDias(dia, somarDias(dia, 8)), [dia]);
  const proximas = useTarefas(janela, { refazerMs: REFAZER_MS });
  // de dias anteriores só interessa o que ficou a meio ou por começar
  const antigas = useTarefas({ ate: janela.de, estados: ATRIBUIDAS }, { refazerMs: REFAZER_MS }), aDecorrer = useTarefas({ ate: janela.de, estados: EM_CURSO }, { refazerMs: REFAZER_MS });
  // o que um fornecedor devolveu vê-se sempre, seja para que dia for: ele já não vai, e ninguém mais o sabe
  const devolvidas = useTarefas({ estados: POR_ATRIBUIR, devolvidas: true }, { refazerMs: REFAZER_MS });
  // quem entrou de férias ou saiu depois de receber o serviço: ninguém mais o avisa
  const semQuemVa = useSemQuemVa(5 * REFAZER_MS);
  const [aberto, setAberto] = useState<Aberto | null>(null), [tarefa, setTarefa] = useState<string | null>(null);
  const [grupo, setGrupo] = useState<GrupoHoje | "tudo">("tudo"), [inteiros, setInteiros] = useState<ReadonlySet<string>>(new Set());
  const { quando, festejar } = useFesta();

  const nomeCliente = useMemo(() => new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), [clientes.data]);
  const nomeEdificio = useMemo(() => new Map((edificios.data ?? []).map((e) => [e.id, e.nome])), [edificios.data]);
  const tarefas = useMemo((): Tarefa[] => [...new Map([...(antigas.data ?? []), ...(aDecorrer.data ?? []), ...(devolvidas.data ?? []), ...(proximas.data ?? [])].map((t) => [t.id, t])).values()], [antigas.data, aDecorrer.data, devolvidas.data, proximas.data]);
  // o primeiro pagamento de um contrato é ainda da venda, e já lá aparece
  const porComecar = new Set((cobrancas.data?.contratos ?? []).filter((c) => c.estado === "assinado").map((c) => c.id)), cobrancaViva = cobrancas.data?.cobrancas.find((c) => c.id === cobranca);
  const fila = filaDeHoje({
    cobrancas: (cobrancas.data?.cobrancas ?? []).filter((c) => !c.contrato_id || !porComecar.has(c.contrato_id)), dinheiro, cobrancasFalhadas: cobrancas.data?.falhas.length,
    emRenovacao: temRenovar ? new Set((v.negocios ?? []).flatMap((n) => (n.renova_contrato_id && n.fase !== "perdido" ? [n.renova_contrato_id] : []))) : null,
    fornecedoresPorDecidir: porDecidir, semQuemVa: semQuemVa.data, agora, vendas: (v.negocios ?? []).map((n) => ({ negocio: n, aviso: v.aviso(n), seguinte: v.seguinte(n), situacao: v.situacao(n) })), entradas: porJuntar.data ?? [], pedidos: pedidos.data ?? [], equipamentos: equipamentos.data ?? [],
    tarefas, contratos: avencas.data?.contratos ?? [], comRotinas: avencas.data?.comRotinas ?? null, cliente: (id) => (id ? nomeCliente.get(id) : undefined), edificio: (id) => (id ? nomeEdificio.get(id) : undefined),
  });
  const leituras = [semQuemVa, clientes, edificios, pedidos, equipamentos, avencas, cobrancas, proximas, antigas, aDecorrer, devolvidas, fornecedores];
  const erro = v.error ?? v.erroParcial ?? porJuntar.error ?? leituras.find((q) => q.error)?.error;
  const aLer = v.isLoading || v.entrada.aLer || porJuntar.isLoading || leituras.some((q) => q.isLoading) || (!v.lido && !v.erroParcial);
  // se o grupo escolhido ficou vazio (tratou-se o último), volta-se a ver tudo
  const conta = (g: GrupoHoje) => fila.filter((x) => x.grupo === g).length, visto = grupo !== "tudo" && !conta(grupo) ? "tudo" : grupo;
  const linhas = encurtar(visto === "tudo" ? fila : fila.filter((x) => x.grupo === visto), inteiros);

  function tratar(x: ItemHoje) {
    const a = x.acao;
    if (a.que === "ir") return navigate(a.para);
    if (a.que === "tarefa") return setTarefa(a.id);
    if (a.que === "cobranca") return setCobranca(a.id);
    if (a.que === "renovar") return renovar.isPending ? undefined : void renovar.mutateAsync(a.contrato).then((id) => navigate(`/bmg/pipeline?negocio=${id}`), () => undefined);
    if (a.que === "entradas") return setAberto({ que: "entradas" });
    if (a.que === "pedido") return setParams((p) => { const y = new URLSearchParams(p); y.set("pedido", a.id); return y; }, { replace: true });
    const n = (v.negocios ?? []).find((y) => y.id === a.id), s = n && abrirSeguinte(v, n);
    if (!s) return;
    if ("ir" in s) navigate(s.ir); else setAberto(s);
  }
  const comecou = (clienteId: string) => { setAberto(null); festejar(); window.setTimeout(() => navigate(`/bmg/clientes/${clienteId}?sep=contratos`), 1100); };

  return (
    <div className="space-y-6">
      <Festa quando={quando} />
      <Cabecalho
        etiqueta={tituloDia(dia, dia)} titulo={saudacao(agora)}
        descricao={aLer ? undefined : fila.length === 0 ? (erro ? undefined : "Não há nada à tua espera.") : fila.length === 1 ? "Há uma coisa à tua espera." : `Há ${fila.length} coisas à tua espera.`}
        acoes={<BotaoPrincipal onClick={() => setAberto({ que: "novo" })}><Plus className="h-5 w-5" aria-hidden="true" />Nova lead</BotaoPrincipal>}
      />
      {erro ? <ErroLeitura erro={erro} /> : null}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <section aria-label="À tua espera" className="min-w-0 space-y-4">
          {aLer && !fila.length ? <Carregando texto="A ver o que há para hoje…" /> : fila.length ? (
            <>
              <Pastilhas rotulo="O que mostrar" valor={visto} aoMudar={setGrupo} opcoes={[{ id: "tudo" as const, nome: "Tudo", n: fila.length }, ...GRUPOS_HOJE.map((g) => ({ ...g, n: conta(g.id) })).filter((g) => g.n)]} />
              <ul className="space-y-3">
                {linhas.map((l, i) => "item" in l ? <Linha key={l.item.id} item={l.item} i={i} tratar={() => tratar(l.item)} /> : (
                  <li key={`mais-${l.mais}`} className="flex justify-center"><BotaoLigeiro type="button" onClick={() => setInteiros((s) => new Set([...s, l.mais]))}>{textoMais(l.tipo, l.n)}</BotaoLigeiro></li>
                ))}
              </ul>
            </>
          ) : erro ? null : (
            <div className={cn(CARTAO, "bms-entra flex flex-col items-center gap-3 px-6 py-12 text-center")}>
              <Predio semente="em-dia" humor="feliz" className="h-28" />
              <h2 className="text-2xl font-semibold">Está tudo em dia</h2>
              <p className="max-w-md text-[15px] text-muted-foreground">Quando um cliente responder ou faltar um técnico, aparece aqui.</p>
            </div>
          )}
        </section>
        <aside className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-1">
          <CartaoPipeline v={v} />
          <CartaoPonto />
          <CartaoTerreno tarefas={tarefas} agora={agora} aLer={proximas.isLoading || antigas.isLoading || aDecorrer.isLoading} erro={proximas.error ?? antigas.error ?? aDecorrer.error} />
          <CartaoEstrelas nomeEdificio={nomeEdificio} abrir={setTarefa} />
        </aside>
      </div>

      <AcoesVenda v={v} aberto={aberto} mudar={setAberto} podeEditar festejar={festejar} comecou={comecou} />
      {/* sempre montado: depois de marcar a tarefa, é ele que abre a escolha do técnico */}
      <PedidosAbertos soPainel todos={pedidos.data ?? []} mostrar={[]} nomeCliente={nomeCliente} nomeEdificio={nomeEdificio} />
      {cobrancaViva ? <JanelaCobranca key={cobrancaViva.id} cobranca={cobrancaViva} nome={nomeCliente.get(cobrancaViva.cliente_id) ?? "Cliente"} primeiro={false} fechar={() => setCobranca(null)} /> : null}
      {tarefa ? <PainelTarefa id={tarefa} fechar={() => setTarefa(null)} irPara={setTarefa} /> : null}
    </div>
  );
}

function Linha({ item: x, i, tratar }: { item: ItemHoje; i: number; tratar: () => void }) {
  const Icone = (x.passo && ICONE_SEGUINTE[x.passo]) || ICONE[x.tipo];
  return (
    <li style={ordem(i)} className="bms-entra">
      {/* o cartão todo é o botão: no telemóvel é onde o polegar cai */}
      <button type="button" onClick={tratar} className={cn(CARTAO, "bms-mola bms-levanta group flex w-full items-center gap-3 p-4 text-left sm:gap-4")}>
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[x.tom])}><Icone className="h-5 w-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words font-bold leading-snug">{x.titulo}</span>
          <span className="mt-0.5 line-clamp-2 break-words text-sm text-muted-foreground">{x.texto}</span>
          <span className="mt-1 block text-sm font-bold text-primary sm:hidden">{x.botao}</span>
        </span>
        <span className="hidden min-h-11 shrink-0 items-center rounded-full bg-secondary px-5 text-sm font-bold text-secondary-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground sm:inline-flex">{x.botao}</span>
      </button>
    </li>
  );
}

const TITULO = "text-lg font-semibold";

/** Os seis passos e quantos negócios há em cada um. */
function CartaoPipeline({ v }: { v: ReturnType<typeof useVendasBms> }) {
  const passos = v.vias.lidas && !v.vias.tem ? PASSOS_A_MAO : PASSOS_VENDA, n = new Map<string, number>();
  for (const x of v.negocios ?? []) { const p = v.passo(x); if (p) n.set(p, (n.get(p) ?? 0) + 1); }
  return (
    <section aria-label="Pipeline" className={cn(CARTAO, "bms-entra p-5")} style={ordem(1)}>
      <h2 className={TITULO}>Pipeline</h2>
      <ul className="mt-2">
        {passos.map((p) => (
          <li key={p.id}>
            <Link to={`/bmg/pipeline?passo=${p.id}`} className="bms-mola -mx-2 flex min-h-11 items-center justify-between gap-3 rounded-2xl px-2 font-medium hover:bg-muted">
              {p.nome}
              <span className={cn("grid h-8 min-w-8 place-items-center rounded-full px-2 text-sm font-bold tabular-nums", n.get(p.id) ? TOM[TOM_PASSO[p.id]] : "text-muted-foreground")}>{v.negocios ? n.get(p.id) ?? 0 : ""}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CartaoTerreno({ tarefas, agora, aLer, erro }: { tarefas: readonly Tarefa[]; agora: Date; aLer: boolean; erro: unknown }) {
  const n = numerosDoDia(tarefas, agora), total = n.porComecar + n.emCurso + n.feitas;
  const caixas = [{ nome: "Por começar", n: n.porComecar, tom: "neutro" }, { nome: "A decorrer", n: n.emCurso, tom: "azul" }, { nome: "Feitas", n: n.feitas, tom: "ok" }, { nome: "Atrasadas", n: n.atrasadas, tom: n.atrasadas ? "alerta" : "neutro" }] as const;
  return (
    <section aria-label="No terreno" className={cn(CARTAO, "bms-entra p-5")} style={ordem(2)}>
      <h2 className={TITULO}>No terreno</h2>
      {erro ? <ErroLeitura erro={erro} /> : aLer ? <Carregando /> : total + n.atrasadas === 0 ? <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><CalendarOff className="h-4 w-4 shrink-0" aria-hidden="true" />Hoje não há serviços marcados.</p> : (
        <dl className="mt-3 grid grid-cols-2 gap-2">
          {caixas.map((c) => (
            <div key={c.nome} className={cn("flex flex-col-reverse rounded-2xl px-4 py-3", TOM[c.tom])}>
              <dt className="text-[13px] font-semibold">{c.nome}</dt>
              <dd className="text-2xl font-bold tabular-nums leading-tight">{c.n}</dd>
            </div>
          ))}
        </dl>
      )}
      <Link to="/bmg/overview" className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-primary hover:underline">Ver cada técnico<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
    </section>
  );
}

const DIAS_ESTRELAS = 30;
/** O que os clientes acharam nos últimos 30 dias. Sem estrelas, o cartão não aparece. */
function CartaoEstrelas({ nomeEdificio, abrir }: { nomeEdificio: ReadonlyMap<string, string>; abrir: (tarefa: string) => void }) {
  const { lista, titulo, error } = useAvaliacoesRecentes(), desde = Date.now() - DIAS_ESTRELAS * 864e5;
  const l = lista.filter((a) => Date.parse(a.created_at) >= desde), m = media(l.filter((a) => !a.pre_visualizacao)) ?? media(l);
  if (error) return <ErroLeitura erro={error} />;
  if (m == null) return null;
  // primeiro o que correu mal, depois o que veio com palavras; dentro disso, o mais recente
  const peso = (a: (typeof l)[number]) => (a.estrelas <= 3 ? 0 : a.comentario ? 1 : 2);
  const ver = l.map((a, i) => ({ a, i })).sort((x, y) => peso(x.a) - peso(y.a) || x.i - y.i).slice(0, 3).map((x) => x.a);
  return (
    <section aria-label="O que os clientes acharam" className={cn(CARTAO, "bms-entra p-5 md:max-xl:col-span-2")} style={ordem(3)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={TITULO}>O que os clientes acharam</h2>
        <p className="shrink-0 text-2xl font-bold tabular-nums">{m.toLocaleString("pt-PT")}<span className="text-sm font-semibold text-muted-foreground"> de 5</span></p>
      </div>
      <ul className="mt-2 space-y-1">
        {ver.map((a) => (
          <li key={a.tarefa_id}>
            <button type="button" onClick={() => abrir(a.tarefa_id)} className="bms-mola -mx-2 w-[calc(100%+1rem)] rounded-2xl px-2 py-2 text-left hover:bg-muted">
              <span className="flex items-center justify-between gap-2"><span className="min-w-0 truncate text-sm font-bold">{titulo.get(a.tarefa_id) ?? "Um serviço"}</span><EstrelasFixas n={a.estrelas} className="shrink-0" /></span>
              {a.comentario ? <span className="line-clamp-2 break-words text-sm">«{a.comentario}»</span> : null}
              <span className="block truncate text-[13px] text-muted-foreground">{[nomeEdificio.get(a.edificio_id), a.pre_visualizacao && "dada pela equipa"].filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
