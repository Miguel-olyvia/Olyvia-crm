// Controlo de Gestão da BMG (24/12/2026, 2.ª versão): o painel da Mudelar refeito para as quatro empresas, com o nosso aspeto. O pulso mostra um
// edifício vivo com cinco números à volta; os separadores abrem cada parte; os meses passam sozinhos; dá para simular, perguntar e apresentar.
// O mês, a empresa e o separador vão no endereço. A simulação só vive neste ecrã.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, MessageCircleQuestion, Pause, Play, Presentation, SlidersHorizontal } from "lucide-react";
import { useClientes } from "@/hooks/bms/useBms";
import { MESES, useGestao } from "@/hooks/bms/useGestaoBms";
import { useMapaOrcamento } from "@/hooks/bms/useMapaOrcamento";
import { usePrecosDeCasa } from "@/hooks/bms/useOrcamentoBms";
import { useAgora } from "@/hooks/bms/usePulseBms";
import { SERVICOS, type Negocio, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Carregando, ErroLeitura, Pastilhas, TOM, Vazio } from "../pecas";
import { ehDemonstracao } from "../clientes/regrasLista";
import { Perguntar, Reuniao, Simulador, type Folha } from "./Ferramentas";
import { GraficoMeses } from "./GraficoMeses";
import { Clientes, Empresas, Historia, Pessoas } from "./Listas";
import { AteAoBanco, CadaEuro, Idades, LinhaDasLigacoes, MapaClientes } from "./Mapas";
import { OrcamentoClientes } from "./OrcamentoClientes";
import { Decisoes, Fecho, Heroi, Orbe } from "./Pulso";
import { contasDoMes, decisoes, mesDe, nomeDoMes, somarAoMes, type DadosGestao, type Mes } from "./contasGestao";
import { contaDoMapa, fazerMapa, quantosDoMapa, simularMapa } from "./mapaOrcamento";
import { ChipEstado, Contar, Faisca, Quadro, escrever, horas, inteiro } from "./pecasGestao";
import { SEM_SIMULAR, aSimular, ateAoBanco, cadaEuro, cincoNumeros, fraseDaCasa, ligacoes, oQueAconteceu, perguntas, pontosDoDia, porCobrarNoMes, porIdade, semanasDasPessoas, simular, type Separador } from "./pulsoGestao";

type Vista = "todas" | Servico;
const SEPARADORES: readonly { id: Separador; nome: string }[] = [{ id: "pulso", nome: "Pulso" }, { id: "orcamento", nome: "Orçamento" }, { id: "empresas", nome: "Empresas" }, { id: "clientes", nome: "Clientes" }, { id: "pessoas", nome: "Pessoas" }, { id: "dinheiro", nome: "Dinheiro" }, { id: "ligacoes", nome: "Ligações" }];
const CADA_MES_MS = 1800;
const diaPorExtenso = new Intl.DateTimeFormat("pt-PT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export function PaginaGestao() {
  const { dados: lidos, dia, primeiro, ehMae, pronto, semCobrancas, negocios, erro } = useGestao(), clientes = useClientes(), casa = usePrecosDeCasa(), agora = useAgora();
  const [params, setParams] = useSearchParams(), atual = mesDe(dia), [s, setS] = useState(SEM_SIMULAR), [ferramenta, setFerramenta] = useState<"simular" | null>(null), [janela, setJanela] = useState<"perguntar" | "reuniao" | null>(null), [aPassar, setAPassar] = useState(false);
  const pedido = params.get("mes") ?? "", mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(pedido) && pedido >= primeiro && pedido <= atual ? pedido : atual;
  const vista = (SERVICOS.some((x) => x.id === params.get("empresa")) ? params.get("empresa") : "todas") as Vista, so = vista === "todas" ? undefined : vista, sep = SEPARADORES.find((x) => x.id === params.get("sep"))?.id ?? "pulso";
  const mudar = useCallback((x: { mes?: string; empresa?: Vista; sep?: Separador }) => setParams((p) => {
    const n = new URLSearchParams(p), por = (k: string, v: string | undefined, normal: string) => { if (v === undefined) return; if (v === normal) n.delete(k); else n.set(k, v); };
    por("mes", x.mes, atual); por("empresa", x.empresa, "todas"); por("sep", x.sep, "pulso"); return n;
  }, { replace: true }), [setParams, atual]);
  const ir = (x: Separador) => { mudar({ sep: x }); document.getElementById("gestao-separadores")?.scrollIntoView?.({ behavior: "smooth", block: "start" }); };

  // a demonstração não é um cliente: não entra em conta nenhuma
  const demo = useMemo(() => new Set((clientes.data ?? []).filter(ehDemonstracao).map((c) => c.id)), [clientes.data]), reais = useMemo(() => (lidos && demo.size ? semClientes(lidos, demo) : lidos), [lidos, demo]);
  const contas = useCallback((d: DadosGestao) => Array.from({ length: MESES }, (_, i) => contasDoMes(d, somarAoMes(primeiro, i), so)), [primeiro, so]);
  const dados = useMemo(() => (reais ? simular(reais, s) : null), [reais, s]), meses = useMemo(() => (dados ? contas(dados) : []), [dados, contas]);
  const mesesReais = useMemo(() => (reais && aSimular(s) ? contas(reais) : meses), [reais, s, contas, meses]);
  const nomes = useMemo(() => new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), [clientes.data]), nome = (id: string) => nomes.get(id) ?? "Um cliente";
  const m = meses.find((x) => x.mes === mes), alvo = casa.erro ? null : casa.precos.margem, noOrcamento = sep === "orcamento";
  // o orçamento é o plano de agora: não muda com o mês. No separador dele também não muda com a simulação; no pulso muda
  const orc = useMapaOrcamento(reais, casa.precos.taxas, noOrcamento || mes === atual), plano = useMemo(() => (orc.dados ? { ...orc.dados, semContar: demo } : null), [orc.dados, demo]), previsto = useMemo(() => (plano ? fazerMapa(plano, so) : null), [plano, so]);
  // se o custo das pessoas falhou, a margem não se diz por metade
  const orcSimulado = useMemo(() => (plano && aSimular(s) ? fazerMapa(simularMapa(plano, s), so) : previsto), [plano, s, so, previsto]), noPulso = mes === atual && !orc.erroPessoas ? orcSimulado : null, orcFalhou = mes === atual && !noOrcamento ? orc.erro ?? (orc.erroPessoas ? new Error(orc.erroPessoas) : null) : null;

  // a máquina do tempo: os meses passam um a um até ao atual
  useEffect(() => {
    if (!aPassar) return;
    if (mes === atual) { setAPassar(false); return; }
    const t = window.setTimeout(() => mudar({ mes: somarAoMes(mes, 1) }), CADA_MES_MS);
    return () => window.clearTimeout(t);
  }, [aPassar, mes, atual, mudar]);
  const tocar = () => { if (aPassar) return setAPassar(false); if (mes === atual) mudar({ mes: primeiro }); setAPassar(true); };
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setJanela((j) => j ?? "perguntar"); } };
    window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f);
  }, []);

  if (!pronto) return <Carregando />;
  if (!ehMae) return <Vazio titulo="O controlo de gestão é da BMG Services." />;
  const falha = erro ?? clientes.error ?? casa.erro ?? orcFalhou;
  if (!m || !dados || !reais || casa.aLer) return <div className="space-y-6"><Cabecalho titulo="Controlo de gestão" />{falha ? <ErroLeitura erro={falha} /> : <Carregando texto="A fazer as contas…" />}</div>;

  const emRenovacao = negocios && new Set(negocios.flatMap((n) => (n.renova_contrato_id && n.fase !== "perdido" ? [n.renova_contrato_id] : []))), meus = so ? daEmpresa(dados, m) : dados, abertos: readonly Negocio[] = negocios ?? [];
  const numeros = cincoNumeros({ d: meus, meses, mes, alvo, emRenovacao, semDividas: !!so || semCobrancas, dinheiro: inteiro, orcamento: noPulso ?? (orc.aLer ? "aLer" : null) }), decidir = decisoes({ d: meus, m, alvo, cliente: nome, dinheiro: inteiro, emRenovacao, orcamento: noPulso, porCobrar: so || semCobrancas || mes !== atual ? 0 : porCobrarNoMes(meus, m) });
  const contaPrevista = contaDoMapa(noPulso), contaDeAntes = contaDoMapa(noPulso && previsto);
  const pontos = pontosDoDia({ d: meus, negocios: abertos, agora, dinheiro: inteiro, so }), fluxo = cadaEuro(m), degraus = ateAoBanco(meus, m), estacoes = ligacoes({ d: meus, m: meses[meses.length - 1]!, negocios, agora, so, semCobrancas });
  const semFluxo = <p className="text-[15px] text-muted-foreground">{m.total.semCusto ? `Falta o custo de ${m.total.semCusto === 1 ? "um serviço" : `${m.total.semCusto} serviços`}. Sem isso não se sabe para onde vai cada euro.` : m.total.semTrabalho ? "Ainda não há serviços registados neste mês. Sem isso não se sabe para onde vai cada euro." : "Ainda não entrou nem saiu dinheiro neste mês."}</p>;
  const semDinheiro = <p className="text-[15px] text-muted-foreground">{so ? "As cobranças são do cliente inteiro. Vê-as em «Todas»." : "As cobranças ainda não foram lidas."}</p>, comDinheiro = !so && !semCobrancas;
  const mapa = <MapaClientes m={m} alvo={alvo} nome={nome} />;

  const folhas = (): Folha[] => [
    { id: "capa", titulo: `${nomeDoMes(mes)[0]!.toUpperCase()}${nomeDoMes(mes).slice(1)} de ${mes.slice(0, 4)}`, corpo: <div className="grid items-center gap-8 md:grid-cols-2"><Orbe numeros={numeros} className="max-w-[17rem] md:max-w-md" /><p className="text-balance text-center text-4xl font-semibold leading-tight md:text-left md:text-6xl">{fraseDaCasa(numeros)}</p></div> },
    ...numeros.map((n): Folha => ({ id: n.id, titulo: n.nome, corpo: <div className="space-y-5 text-center"><p className="text-6xl font-bold leading-none sm:text-8xl">{n.valor === null ? "Por saber" : <Contar valor={n.valor} escreve={(v) => escrever(v, n.formato)} />}</p><p><ChipEstado estado={n.estado} className="text-lg" /></p><p className="text-xl sm:text-2xl">{n.nota}</p>{n.serie ? <Faisca serie={n.serie} className="mx-auto h-24 max-w-sm" /> : null}<p className="mx-auto max-w-lg text-[15px] text-muted-foreground">{n.regra}</p></div> })),
    { id: "decisoes", titulo: "O que é preciso decidir", corpo: <Decisoes l={decidir} grandes /> },
    ...(so ? [] : [{ id: "empresas", titulo: "As três empresas", corpo: <Empresas m={m} alvo={alvo} abrir={(x) => { mudar({ empresa: x }); setJanela(null); }} /> }]),
    { id: "mapa", titulo: "Os clientes, pelo que pagam e pelo que deixam", corpo: <div className={cn(CARTAO, "p-5 sm:p-8")}>{mapa}</div> },
    ...(fluxo ? [{ id: "euro", titulo: "Para onde vai cada euro", corpo: <div className={cn(CARTAO, "p-5 sm:p-8")}><CadaEuro f={fluxo} /></div> }] : []),
    ...(comDinheiro ? [{ id: "banco", titulo: "Do contrato ao banco", corpo: <div className={cn(CARTAO, "p-5 sm:p-8")}><AteAoBanco l={degraus} /></div> }] : []),
  ];

  return (
    <div className="space-y-6">
      <Cabecalho titulo="Controlo de gestão" descricao="Quanto entra, quanto custa o trabalho e o que sobra, nas quatro empresas." acoes={(
        <>
          <BotaoSecundario type="button" onClick={() => setJanela("perguntar")} title="Ctrl K"><MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />Perguntar</BotaoSecundario>
          {noOrcamento ? null : <BotaoSecundario type="button" aria-expanded={ferramenta === "simular"} onClick={() => setFerramenta((f) => (f ? null : "simular"))}><SlidersHorizontal className="h-4 w-4" aria-hidden="true" />Simular</BotaoSecundario>}
          <BotaoPrincipal type="button" onClick={() => setJanela("reuniao")}><Presentation className="h-4 w-4" aria-hidden="true" />Reunião</BotaoPrincipal>
        </>
      )} />
      <div className="flex flex-wrap items-center gap-3">
        {noOrcamento ? null : <div role="group" aria-label="Mês" className="flex items-center rounded-full bg-card p-1 shadow-cartao">
          <button type="button" aria-label="Mês anterior" disabled={mes <= primeiro} onClick={() => { setAPassar(false); mudar({ mes: somarAoMes(mes, -1) }); }} className={SETA}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
          <span aria-live="polite" className="min-w-32 text-center font-bold first-letter:uppercase">{nomeDoMes(mes)} {mes.slice(0, 4)}</span>
          <button type="button" aria-label="Mês seguinte" disabled={mes >= atual} onClick={() => { setAPassar(false); mudar({ mes: somarAoMes(mes, 1) }); }} className={SETA}><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
          <button type="button" aria-label={aPassar ? "Parar" : "Ver passar os meses"} title={aPassar ? "Parar" : "Ver passar os meses"} onClick={tocar} className={cn(SETA, "bg-secondary text-secondary-foreground", aPassar && "bg-primary text-primary-foreground")}>{aPassar ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}</button>
        </div>}
        <Pastilhas rotulo="Empresa" valor={vista} aoMudar={(v) => mudar({ empresa: v })} opcoes={[{ id: "todas" as Vista, nome: "Todas" }, ...SERVICOS.map((x) => ({ id: x.id as Vista, nome: x.empresa }))]} />
      </div>
      {falha ? <ErroLeitura erro={falha} /> : null}
      {reais.veCustos === false ? <p role="note" className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.aviso)}>Não tens permissão para ver o custo de todos os técnicos. Onde ele falta, o custo e a margem ficam por saber.</p> : null}
      {ferramenta === "simular" && !noOrcamento ? <Simulador s={s} mudar={setS} antes={contaPrevista && contaDeAntes ? contaDeAntes : mesesReais.find((x) => x.mes === mes)!.total} depois={contaPrevista && contaDeAntes ? contaPrevista : m.total} nota={contaPrevista && contaDeAntes ? `Pelo orçamento de um mês, ${quantosDoMapa(noPulso!)}.` : undefined} fechar={() => { setS(SEM_SIMULAR); setFerramenta(null); }} /> : null}
      <div id="gestao-separadores" className="scroll-mt-20"><Pastilhas rotulo="O que ver" valor={sep} opcoes={SEPARADORES} aoMudar={(x) => mudar({ sep: x })} /></div>

      <div key={sep} className="space-y-6">
        {sep === "pulso" ? (
          <>
            <Heroi numeros={numeros} pontos={pontos} dia={diaPorExtenso.format(new Date(`${dia}T12:00:00Z`))} simulado={aSimular(s)} ir={ir} apresentar={() => setJanela("reuniao")} perguntar={() => setJanela("perguntar")} historia={() => ir("dinheiro")} />
            <section aria-label="Precisa de decisão" className="space-y-3"><h2 className="px-1 text-2xl font-semibold">{decidir.length > 1 ? "Para decidir primeiro" : "Para decidir"}</h2><Decisoes l={decidir} />{decidir.length > 3 ? <p className="px-1 text-sm text-muted-foreground">E mais {decidir.length - 3}, que se veem em «Clientes».</p> : null}</section>
            <div className={cn("grid grid-cols-1 items-stretch gap-6", mes === atual && "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]")}><GraficoMeses meses={meses} escolhido={mes} escolher={(x) => { setAPassar(false); mudar({ mes: x }); }} atual={atual} />{mes === atual ? <Fecho m={m} alvo={alvo} orcamento={noPulso} /> : null}</div>
            <Caminho l={abertos.filter((n) => (n.fase === "proposta" || n.fase === "contrato") && (!so || n.servicos.includes(so)))} />
          </>
        ) : noOrcamento ? (
          !orc.veCustos ? <Vazio titulo="Não podes ver os custos" texto="O mapa de orçamento mostra quanto custa cada cliente. Pede a permissão a quem gere os acessos." />
            : orc.erro ? <ErroLeitura erro={orc.erro} /> : !previsto ? <Carregando texto="A fazer as contas…" />
              : <OrcamentoClientes mapa={previsto} alvo={alvo} nome={nome} hoje={dia} semSql={orc.semSql} erroPessoas={orc.erroPessoas} escondidas={orc.dados?.pessoas?.escondidas ?? 0} umaEmpresa={!!so} />
        ) : sep === "empresas" ? (
          <>
            {so ? null : <Empresas m={m} alvo={alvo} abrir={(x) => mudar({ empresa: x })} />}
            <Quadro titulo="Para onde vai cada euro" nota="À esquerda o que cada empresa traz, à direita o que o trabalho leva e o que sobra. Sem IVA.">{fluxo ? <CadaEuro f={fluxo} /> : semFluxo}</Quadro>
            <GraficoMeses meses={meses} escolhido={mes} escolher={(x) => mudar({ mes: x })} atual={atual} />
          </>
        ) : sep === "clientes" ? (
          <>
            <Quadro titulo="Quem paga e quem deixa margem" nota="Cada ponto é um cliente. Toca num para o abrir.">{mapa}</Quadro>
            {decidir.length ? <section aria-label="Precisa de decisão" className="space-y-3"><h2 className="px-1 text-2xl font-semibold">Para decidir</h2><TodasAsDecisoes l={decidir} /></section> : null}
            <Clientes m={m} alvo={alvo} nome={nome} />
          </>
        ) : sep === "pessoas" ? <Pessoas m={m} s={semanasDasPessoas(dados, mes, so)} /> : sep === "dinheiro" ? (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <Quadro titulo="Do contrato ao banco" nota={`O dinheiro de ${nomeDoMes(mes)}, sem IVA, e onde parou.`}>{comDinheiro ? <AteAoBanco l={degraus} /> : semDinheiro}</Quadro>
            <Quadro titulo="O que falta receber" nota="Hoje, com IVA, pelo tempo que já passou do prazo." acao={<Link to="/bmg/cobrancas" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary">Abrir Cobranças<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}>{comDinheiro ? <Idades l={porIdade(dados.faturas, dia)} /> : semDinheiro}</Quadro>
            <Quadro titulo={`O que aconteceu em ${nomeDoMes(mes)}`} nota="Contratos, pagamentos e serviços, dia a dia. Carrega em ▶ em cima para ver passar os meses." className="xl:col-span-2"><Historia key={mes} dias={oQueAconteceu({ ...meus, contratos: so ? reais.contratos.filter((c) => m.porCliente.has(c.cliente_id)) : reais.contratos }, mes, so)} nome={nome} mes={mes} /></Quadro>
          </div>
        ) : (
          <section aria-label="Ligações" className="space-y-4"><p className="px-1 text-[15px] text-muted-foreground">Do primeiro contacto ao dinheiro no banco, como está agora. Onde pulsa, está parado.</p><LinhaDasLigacoes l={estacoes} /></section>
        )}
      </div>
      <p className="max-w-3xl text-sm text-muted-foreground">
        {noOrcamento ? "O orçamento é o plano de agora: os contratos em vigor e os que começam nos próximos dois meses, sem IVA. Quem trabalha em vários edifícios divide-se pelas horas das rotinas de cada um. Sem pessoas colocadas, ou quando o custo delas não bate certo com as horas marcadas, contam essas horas vezes o custo de uma hora. O que já aconteceu está em «Clientes»." : <>A receita é a parte do mês de cada avença em vigor, mais o que se cobrou à parte, sem IVA. O custo são as horas entre o check-in e o check-out vezes o custo por hora de cada pessoa; o que ainda não se fez conta pela duração prevista. Materiais, viagens e custos de escritório não estão incluídos: esses veem-se em «Orçamento».{contaPrevista ? " A margem prevista deste mês é a exceção: vem do orçamento e já os conta." : ""}</>}
      </p>
      {janela === "perguntar" ? <Perguntar simulado={aSimular(s)} perguntas={perguntas({ m, numeros, cliente: nome, dinheiro: inteiro, alvo, horas })} clientes={clientes.data ?? []} ir={ir} fechar={() => setJanela(null)} /> : null}
      {janela === "reuniao" ? <Reuniao simulado={aSimular(s)} folhas={folhas()} fechar={() => setJanela(null)} /> : null}
    </div>
  );
}
/** Numa só empresa: os contratos dos clientes dela. As dívidas são do cliente inteiro e veem-se em «Todas». */
const daEmpresa = (d: DadosGestao, m: Mes): DadosGestao => ({ ...d, faturas: [], contratos: d.contratos.filter((c) => m.porCliente.has(c.cliente_id)), tarefas: d.tarefas.filter((t) => m.porServico.has(t.servico)), marcadas: d.marcadas?.filter((t) => m.porServico.has(t.servico)) });
function semClientes(d: DadosGestao, fora: ReadonlySet<string>): DadosGestao { const f = <T extends { cliente_id: string }>(l: readonly T[]): T[] => l.filter((x) => !fora.has(x.cliente_id)); return { ...d, contratos: f(d.contratos), faturas: f(d.faturas), tarefas: f(d.tarefas), marcadas: d.marcadas && f(d.marcadas) }; }
const SETA = "bms-mola grid h-11 w-11 place-items-center rounded-full disabled:opacity-30";

function TodasAsDecisoes({ l }: { l: ReturnType<typeof decisoes> }) {
  return <ul className={cn(CARTAO, "max-h-[30rem] divide-y divide-border/50 overflow-y-auto px-2 py-1")}>{l.map((d) => <li key={d.id}><Link to={d.para} className="flex min-h-14 items-center gap-3 rounded-2xl p-3 hover:bg-muted/60"><span className="min-w-0 flex-1"><span className="block break-words font-bold leading-snug">{d.titulo}</span><span className="block text-sm text-muted-foreground">{d.detalhe}</span></span><ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /></Link></li>)}</ul>;
}

function Caminho({ l }: { l: readonly { id: string; fase: string; valor_mensal: number | null }[] }) {
  const v = l.reduce((x, n) => x + Number(n.valor_mensal ?? 0), 0);
  // os trabalhos de uma só vez não entram por mês: aqui não contam
  l = l.filter((n) => n.valor_mensal != null);
  if (!v) return null;
  return (
    <Link to="/bmg/pipeline" className={cn(CARTAO, "bms-mola bms-levanta flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 p-5")}>
      <span className="min-w-0 flex-1 basis-60"><span className="block text-lg font-bold">Podem entrar mais {inteiro(v)} por mês</span><span className="block text-sm text-muted-foreground">{l.length === 1 ? "Um negócio com proposta ou contrato por assinar" : `${l.length} negócios com proposta ou contrato por assinar`}</span></span>
      <span className="inline-flex items-center gap-2 font-semibold text-primary">Ver no Pipeline<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
    </Link>
  );
}
