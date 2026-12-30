// BMLar Beta (18/12/2026): a Agenda por técnico e por dia (especificação, secções 11.1, 4.2 e 4.3).
// Na BMG Services: os técnicos das três subempresas e uma linha «Por atribuir» presa em cima. Arrasta-se uma tarefa para um técnico ou para
// outro dia; tocar abre a tarefa, onde se faz o mesmo sem arrastar. Numa subempresa: só os seus técnicos, só para ver.
// Vista semana (linhas = técnicos, colunas = 7 dias) e vista dia (linha do tempo das 06:00 às 22:00). No telemóvel: a lista de um dia.
// Endereço: ?vista=semana|dia&dia=YYYY-MM-DD&empresas=<id,id>&clientes=<id,id>&quem=sem|com&tarefa=<id>.
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight, Building2, ChevronLeft, ChevronRight, Network, Search, UserRound, UserRoundCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";
import { useMudarTarefas } from "@/hooks/bms/useAgendaBms";
import { useEscopoBms, useSubempresas } from "@/hooks/bms/useBms";
import { useProximaTarefa, useTarefas, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { useAusenciasTecnicos, useHojeLisboa, useNomesTarefas, useTarefa, type NomesTarefas } from "@/hooks/bms/useTarefasBms";
import { NOME_ESTADO_TAREFA, type EstadoTarefa, type Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { casaCom } from "../clientes/regrasClientes";
import { BotaoLigeiro, BotaoSecundario, CARTAO, Cabecalho, Carregando, ErroLeitura, Etiqueta, PAINEL, Pastilhas, Vazio } from "../pecas";
import { PainelTarefa } from "../tarefas/PainelTarefa";
import { AvisoLeitura, CartaoTarefa, DadosTarefa } from "../tarefas/pecasTarefas";
import { diaLisboa, diaPorExtenso, instantesDosDias, nomeDiaSemana, somarDias, tituloDia } from "../tarefas/regrasTarefas";
import { PalcoAgenda } from "./Arrastar";
import { EscolherVarios } from "./EscolherVarios";
import { GrelhaSemana, LinhaDoTempo, MAIS, type Linha } from "./GrelhasAgenda";
import { JanelaSubstituir } from "./JanelaSubstituir";
import { CLASSES_ESTADO, LINHA_POR_ATRIBUIR, diasDaSemana, porLinhaEDia, tituloSemana } from "./regrasAgendaBms";
import { aoContrario, comMudanca, comTrabalhoPrimeiro, emCartoes, equipas, lerLista, opcoesClientes, passaNoFiltro, tituloSemNumero, type Mudanca, type Quem } from "./regrasTrabalhos";

const ESTADOS_MAE: readonly EstadoTarefa[] = ["por_atribuir", "atribuida", "em_curso", "concluida"];
const ESTADOS_FILHA: readonly EstadoTarefa[] = ["atribuida", "em_curso", "concluida"];
const DIA_VALIDO = /^\d{4}-\d{2}-\d{2}$/;
const SEM_AUSENCIAS: ReadonlyMap<string, "dia" | "parcial"> = new Map();

export function PaginaAgenda() {
  const { pronto } = useEscopoBms();
  if (!pronto) return <Carregando />;
  return <Agenda />;
}

function Agenda() {
  const { ehMae } = useEscopoBms();
  const [params, setParams] = useSearchParams();
  const hoje = useHojeLisboa();
  const diaParam = params.get("dia");
  const dia = diaParam && DIA_VALIDO.test(diaParam) ? diaParam : hoje;
  const vista = params.get("vista") === "dia" ? "dia" : "semana";
  // «empresa» (uma só) é o endereço antigo, que pode estar guardado
  const emps = ehMae ? params.get("empresas") ?? params.get("empresa") : null, clis = params.get("clientes"), q = params.get("quem");
  const filtro = useMemo(() => ({ empresas: lerLista(emps), clientes: lerLista(clis), quem: (ehMae && (q === "sem" || q === "com") ? q : "todas") as Quem }), [emps, clis, q, ehMae]);
  const tarefaAberta = params.get("tarefa"), [procura, setProcura] = useState(""), [aSubstituir, setASubstituir] = useState<{ sai?: string } | null>(null);
  const dias = useMemo(() => diasDaSemana(dia), [dia]), caixa = useRef<HTMLDivElement>(null);

  const mudar = (novos: Record<string, string | null>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(novos)) {
        if (v) n.set(k, v);
        else n.delete(k);
      }
      return n;
    });

  const janela = instantesDosDias(dias[0]!, somarDias(dias[6]!, 1));
  const { data: lidas, isLoading, error } = useTarefas(
    { de: janela.de, ate: janela.ate, estados: ehMae ? ESTADOS_MAE : ESTADOS_FILHA },
    { refazerMs: 60_000 },
  );
  const { data: tecnicos, isLoading: aCarregarTecnicos, error: erroTecnicos } = useTecnicosBeta();
  const { data: empresas } = useSubempresas();
  const nomes = useNomesTarefas(lidas ?? []);
  const porId = useMemo(() => new Map((tecnicos ?? []).map((t) => [t.pessoa_id, t])), [tecnicos]);
  const { data: ausencias = SEM_AUSENCIAS } = useAusenciasTecnicos(useMemo(() => (ehMae ? [...porId.keys()] : []), [porId, ehMae]), dias[0]!, dias[6]!);

  // O que se largou aparece logo no sítio novo; se a base recusar, volta ao sítio de onde saiu.
  const gravar = useMudarTarefas(), [aMudar, setAMudar] = useState<{ m: Mudanca; nome: string | null }[]>([]);
  const tarefas = useMemo(() => aMudar.reduce((l, x) => l.map((t) => comMudanca(t, x.m, x.nome)), lidas ?? []), [lidas, aMudar]);
  const nomeDe = (id: string | null) => (id ? porId.get(id)?.nome ?? lidas?.find((t) => t.tecnico_pessoa_id === id)?.tecnico_nome ?? "Técnico" : null);
  const aplicar = async (m: Mudanca, antes: Tarefa[] | null) => {
    const x = { m, nome: m.trocar ? nomeDe(m.pessoa) : null };
    setAMudar((l) => [...l, x]);
    try {
      await gravar.mutateAsync(m);
      const desfazer = antes?.[0] ? aoContrario(antes[0], m) : null;
      const onde = [m.trocar ? (m.pessoa ? `Vai ${x.nome}` : "Ficou por atribuir") : null, m.dia ? tituloDia(m.dia, hoje) : null, m.hora ? `às ${m.hora}` : null].filter(Boolean).join(" · ");
      // desfazer devolve ao dia de onde veio; um dia que já passou não se repõe
      toast({ title: antes ? onde : "Voltou a estar como estava", action: desfazer && !(desfazer.dia && desfazer.dia < hoje) ? <ToastAction altText="Desfazer a mudança" onClick={() => void aplicar(desfazer, null)}>Desfazer</ToastAction> : undefined });
    } catch { /* o aviso já apareceu: a tarefa volta ao sítio */ } finally { setAMudar((l) => l.filter((y) => y !== x)); }
  };

  // As tarefas e as linhas visíveis. Uma subempresa nunca vê a linha «Por atribuir».
  const { visiveis, linhas, base } = useMemo(() => {
    const doTecnico = new Map((tecnicos ?? []).map((t) => [t.pessoa_id, t.empresa_id])), todas = tarefas.filter((t) => (ehMae || t.tecnico_pessoa_id) && (vista !== "dia" || diaLisboa(t.inicio_previsto) === dia));
    const semQuem = todas.filter((t) => passaNoFiltro(t, { ...filtro, quem: "todas" }, doTecnico)), lista = semQuem.filter((t) => passaNoFiltro(t, filtro, doTecnico));
    const ls: Linha[] = [], vai = new Set(lista.map((t) => t.tecnico_pessoa_id).filter((x): x is string => !!x));
    for (const t of tecnicos ?? []) {
      if (filtro.empresas.length && !filtro.empresas.includes(t.empresa_id)) continue;
      // «Com técnico» mostra só quem tem trabalho
      if (filtro.quem === "com" && !vai.has(t.pessoa_id)) continue;
      ls.push({ id: t.pessoa_id, nome: t.nome, detalhe: [t.empresa_nome, t.subcontratado ? "Subcontratado" : null].filter(Boolean).join(" · ") });
    }
    // Tarefas de alguém que já não vem na lista de técnicos (por exemplo, saiu da empresa): fica com uma linha própria.
    const conhecidas = new Set(ls.map((l) => l.id));
    for (const t of lista) {
      if (t.tecnico_pessoa_id && !conhecidas.has(t.tecnico_pessoa_id)) {
        conhecidas.add(t.tecnico_pessoa_id);
        ls.push({ id: t.tecnico_pessoa_id, nome: t.tecnico_nome ?? "Técnico", detalhe: "Já não está na lista de técnicos" });
      }
    }
    return { visiveis: lista, linhas: comTrabalhoPrimeiro(ls, vai), base: semQuem };
  }, [tarefas, tecnicos, filtro, ehMae, vista, dia]);
  // a ordem das linhas não muda enquanto se arrasta: só quando se muda de semana ou de filtro
  const chaveOrdem = `${vista === "dia" ? dia : dias[0]}|${emps}|${clis}|${q}|${linhas.length}`, ordem = useRef<{ chave: string; ids: string[] }>({ chave: "", ids: [] });
  if (ordem.current.chave !== chaveOrdem) ordem.current = { chave: chaveOrdem, ids: linhas.map((l) => l.id) };
  const seguidas = [...linhas].sort((a, b) => ordem.current.ids.indexOf(a.id) - ordem.current.ids.indexOf(b.id));
  const mostradas: Linha[] = [...(ehMae && filtro.quem !== "com" ? [{ id: LINHA_POR_ATRIBUIR, nome: "Por atribuir", detalhe: "Sem técnico" }] : []), ...(procura.trim() ? seguidas.filter((l) => casaCom(procura, [l.nome, l.detalhe])) : seguidas)];

  const grelha = useMemo(() => porLinhaEDia(visiveis, dias), [visiveis, dias]), porEquipa = useMemo(() => equipas(tarefas), [tarefas]);
  const sabe = useMemo(() => ({ tarefas, ausencias, tecnicos: porId, hoje, soTecnico: !!tarefas[0] && !("reforco_de" in tarefas[0]) }), [tarefas, ausencias, porId, hoje]);
  const clientes = useMemo(() => opcoesClientes(tarefas, nomes.cliente, filtro.clientes), [tarefas, nomes.cliente, filtro.clientes]);
  const nCom = base.filter((t) => t.tecnico_pessoa_id).length, passo = vista === "dia" ? 1 : 7, haFiltro = filtro.empresas.length > 0 || filtro.clientes.length > 0 || filtro.quem !== "todas";
  const proxima = useProximaTarefa({ de: vista === "dia" ? instantesDosDias(somarDias(dia, 1), somarDias(dia, 2)).de : janela.ate, estados: ehMae ? ESTADOS_MAE : ESTADOS_FILHA, empresa: filtro.empresas.length === 1 ? filtro.empresas[0] : undefined, ativo: !!lidas && !visiveis.length && !filtro.clientes.length && filtro.empresas.length < 2 }).data;
  const diaProximo = !isLoading && !visiveis.length && proxima ? diaLisboa(proxima.inicio_previsto) : null;
  const abrir = (id: string) => mudar({ tarefa: id }), grelhaProps = { linhas: mostradas, grelha, porEquipa, ausencias, nomes, abrir, substituir: ehMae ? (sai: string) => setASubstituir({ sai }) : undefined };
  useEffect(() => { caixa.current?.scrollTo({ top: 0 }); }, [vista, dia]);

  return (
    <div className="space-y-5">
      <Cabecalho
        titulo="Agenda"
        descricao={ehMae ? <><span className="lg:hidden">Toca numa tarefa para escolher quem vai, o dia e a hora.</span><span className="hidden lg:inline">Arrasta uma tarefa para um técnico ou para outro dia. Ou toca nela para escolher.</span></> : "As tarefas dos técnicos desta empresa. Quem as atribui é a BMG Services."}
        acoes={ehMae ? <BotaoSecundario type="button" onClick={() => setASubstituir({})}><UserRoundCog className="h-4 w-4" aria-hidden="true" />Substituir um técnico</BotaoSecundario> : undefined}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="icon" className="bms-mola h-11 w-11 rounded-full bg-card shadow-cartao" aria-label={vista === "dia" ? "Dia anterior" : "Semana anterior"}
            onClick={() => mudar({ dia: somarDias(dia, -passo) })}>
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" className="bms-mola h-11 rounded-full bg-card px-5 text-sm font-bold shadow-cartao"
            onClick={() => mudar({ dia: null })} disabled={dia === hoje}>
            Hoje
          </Button>
          <Button type="button" variant="outline" size="icon" className="bms-mola h-11 w-11 rounded-full bg-card shadow-cartao" aria-label={vista === "dia" ? "Dia seguinte" : "Semana seguinte"}
            onClick={() => mudar({ dia: somarDias(dia, passo) })}>
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </Button>
          <h2 className="ml-1 text-lg font-semibold" aria-live="polite">
            <span className="lg:hidden">{tituloDia(dia, hoje)}</span>
            <span className="hidden lg:inline">{vista === "dia" ? tituloDia(dia, hoje) : tituloSemana(dias)}</span>
          </h2>
        </div>
        <Pastilhas rotulo="Vista" valor={vista} aoMudar={(v) => mudar({ vista: v === "semana" ? null : v })} opcoes={[{ id: "semana", nome: "Semana" }, { id: "dia", nome: "Dia" }]} className="hidden lg:flex" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {ehMae ? <Pastilhas<Quem> rotulo="Que tarefas" valor={filtro.quem} aoMudar={(v) => mudar({ quem: v === "todas" ? null : v })} opcoes={[{ id: "todas", nome: "Todas", n: lidas ? base.length : undefined }, { id: "sem", nome: "Sem técnico", n: lidas ? base.length - nCom : undefined }, { id: "com", nome: "Com técnico", n: lidas ? nCom : undefined }]} /> : null}
        {ehMae ? <EscolherVarios todos="Empresas" muitos="empresas" Icone={Network} opcoes={(empresas ?? []).map((e) => ({ id: e.id, nome: e.nome }))} escolhidos={filtro.empresas} aoMudar={(x) => mudar({ empresa: null, empresas: x.join(",") || null })} /> : null}
        <EscolherVarios todos="Clientes" muitos="clientes" Icone={Building2} opcoes={clientes} escolhidos={filtro.clientes} aoMudar={(x) => mudar({ clientes: x.join(",") || null })} nota="Só os clientes com trabalho nesta semana." />
        <div className="relative hidden w-56 lg:block">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label="Procurar um técnico" placeholder="Procurar técnico" value={procura} onChange={(e) => setProcura(e.target.value)} className="h-12 rounded-full border-0 bg-card pl-11 shadow-cartao" />
        </div>
        {haFiltro ? <BotaoLigeiro type="button" onClick={() => mudar({ empresa: null, empresas: null, clientes: null, quem: null })}>Limpar tudo</BotaoLigeiro> : null}
      </div>

      {isLoading || aCarregarTecnicos ? <Carregando texto="A carregar a agenda…" /> : error ? <ErroLeitura erro={error} /> : erroTecnicos ? <ErroLeitura erro={erroTecnicos} /> : !tecnicos?.length && !visiveis.length && !haFiltro ? (
        <Vazio titulo="Ainda não há técnicos." texto="Os técnicos são as pessoas ativas com a função de técnico, no RH de cada empresa." />
      ) : (
        <>
          <AvisoLeitura erro={nomes.erro} texto="Não foi possível ler todos os nomes: algumas tarefas aparecem sem cliente, edifício ou ativo." />
          {diaProximo ? (
            <div className={cn(CARTAO, "bms-entra flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between")}>
              <p className="text-[15px]"><b className="block text-base">{vista === "dia" ? "Nada marcado neste dia" : "Nada marcado nesta semana"}</b>O trabalho seguinte é {nomeDiaSemana(diaProximo).toLowerCase()}, {diaPorExtenso(diaProximo)}.</p>
              <BotaoSecundario type="button" className="shrink-0" onClick={() => mudar({ dia: diaProximo })}>Ir para esse dia<ArrowRight className="h-4 w-4" aria-hidden="true" /></BotaoSecundario>
            </div>
          ) : null}
          {/* Telemóvel e ecrãs estreitos: um dia de cada vez */}
          <div className="lg:hidden">
            <ListaDoDia key={dia} dias={dias} dia={dia} hoje={hoje} linhas={mostradas} grelha={grelha} porEquipa={porEquipa} nomes={nomes}
              escolherDia={(d) => mudar({ dia: d })} abrir={abrir} />
          </div>
          {filtro.quem === "com" && !mostradas.length ? <div className="hidden lg:block"><Vazio titulo={vista === "dia" ? "Ainda ninguém tem trabalho neste dia." : "Ainda ninguém tem trabalho nesta semana."} texto="Vê as tarefas sem técnico e arrasta-as para quem vai." acao={<BotaoSecundario type="button" onClick={() => mudar({ quem: null })}>Ver todas</BotaoSecundario>} /></div> : (
            <div className="hidden space-y-3 lg:block">
              <Legenda />
              <PalcoAgenda sabe={sabe} ligado={ehMae} caixa={caixa} dia={vista === "dia" ? dia : undefined} nomeLinha={(id) => (id === LINHA_POR_ATRIBUIR ? "Por atribuir" : nomeDe(id) ?? "")} aoMudar={(m, antes) => void aplicar(m, antes)}>
                <div ref={caixa} className="relative max-h-[max(32rem,calc(100dvh-9rem))] overflow-auto rounded-[1.75rem] bg-card shadow-cartao">
                  {vista === "semana" ? <GrelhaSemana {...grelhaProps} dias={dias} hoje={hoje} verDia={(d) => mudar({ dia: d, vista: "dia" })} /> : <LinhaDoTempo key={dia} {...grelhaProps} dia={dia} />}
                  {procura.trim() && mostradas.every((l) => l.id === LINHA_POR_ATRIBUIR) ? <p className="p-5 text-sm text-muted-foreground">Nenhum técnico com esse nome.</p> : null}
                </div>
              </PalcoAgenda>
            </div>
          )}
        </>
      )}

      {!tarefaAberta ? null : ehMae ? <PainelTarefa id={tarefaAberta} fechar={() => mudar({ tarefa: null })} irPara={abrir} /> : <DetalheAgenda id={tarefaAberta} fechar={() => mudar({ tarefa: null })} />}
      {aSubstituir ? <JanelaSubstituir sai={aSubstituir.sai} de={vista === "dia" ? (dia < hoje ? hoje : dia) : dias[0]! < hoje ? hoje : dias[0]!} ate={vista === "dia" ? (dia < hoje ? hoje : dia) : dias[6]! < hoje ? hoje : dias[6]!} clientes={filtro.clientes} hoje={hoje} nomes={nomes} fechar={() => setASubstituir(null)} /> : null}
    </div>
  );
}

function Legenda() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs" aria-label="Legenda dos estados">
      {(["por_atribuir", "atribuida", "em_curso", "concluida"] as const).map((e) => (
        <li key={e} className="flex items-center gap-2">
          <span className={cn("inline-block h-3 w-5 rounded-full", CLASSES_ESTADO[e])} aria-hidden="true" />
          {NOME_ESTADO_TAREFA[e]}
        </li>
      ))}
    </ul>
  );
}

const CABEM = 8;

function ListaDoDia({ dias, dia, hoje, linhas, grelha, porEquipa, nomes, escolherDia, abrir }: {
  dias: string[]; dia: string; hoje: string; linhas: Linha[]; grelha: Map<string, Tarefa[]>; porEquipa: ReadonlyMap<string, readonly Tarefa[]>; nomes: NomesTarefas;
  escolherDia: (d: string) => void; abrir: (id: string) => void;
}) {
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(new Set());
  const comTarefas = linhas.filter((l) => (grelha.get(`${l.id}|${dia}`) ?? []).length > 0);
  const semTarefas = linhas.filter((l) => l.id !== LINHA_POR_ATRIBUIR && (grelha.get(`${l.id}|${dia}`) ?? []).length === 0);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-7 gap-1 rounded-3xl bg-card p-1.5 shadow-cartao" role="group" aria-label="Escolher o dia">
        {dias.map((d, i) => {
          const n = linhas.reduce((s, l) => s + (grelha.get(`${l.id}|${d}`)?.length ?? 0), 0);
          return (
            <button key={d} type="button" onClick={() => escolherDia(d)} aria-pressed={d === dia}
              aria-label={`${tituloDia(d, hoje)}, ${n === 1 ? "1 tarefa" : `${n} tarefas`}`}
              className={cn("flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 py-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                "rounded-2xl", d === dia ? "bg-primary text-primary-foreground" : d === hoje ? "bg-secondary" : "bg-transparent")}>
              <span className="text-[13px] font-semibold">{nomeDiaSemana(d).slice(0, 3)}</span>
              <span className="text-base font-semibold leading-none">{Number(d.slice(8, 10))}</span>
              <span className={cn("text-xs", d === dia ? "opacity-80" : "text-muted-foreground")}>{n}</span>
            </button>
          );
        })}
      </div>

      {comTarefas.length === 0 ? (
        <Vazio titulo="Não há tarefas neste dia." texto="Escolhe outro dia da semana ou muda de semana." />
      ) : (
        comTarefas.map((l) => {
          const todos = emCartoes(grelha.get(`${l.id}|${dia}`) ?? [], porEquipa), vistos = abertas.has(l.id) || todos.length <= CABEM + 1 ? todos : todos.slice(0, CABEM);
          return (
            <section key={l.id} aria-labelledby={`linha-${l.id}`} className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                <h3 id={`linha-${l.id}`} className={cn("flex items-center gap-2 text-lg font-semibold", l.id === LINHA_POR_ATRIBUIR && "text-warning-text")}>
                  <UserRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="break-words">{l.nome}</span>
                </h3>
                <Etiqueta>{l.detalhe}</Etiqueta>
              </div>
              <ul className="space-y-2">
                {vistos.map((c) => (
                  <li key={c.chave}><CartaoTarefa tarefa={{ ...c.tarefas[0]!, titulo: tituloSemNumero(c.tarefas[0]!.titulo) }} nomes={nomes} equipa={c.lugares > 1 ? `${c.ocupados} de ${c.lugares} técnicos` : undefined} abrir={() => abrir(c.tarefas[0]!.id)} /></li>
                ))}
              </ul>
              {vistos.length < todos.length ? <button type="button" onClick={() => setAbertas((a) => new Set([...a, l.id]))} className={cn(MAIS, "w-full text-center text-[15px]")}>Mais {todos.length - vistos.length}</button> : null}
            </section>
          );
        })
      )}

      {semTarefas.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">Sem tarefas neste dia:</span> {semTarefas.length > 12 ? `${semTarefas.length} técnicos` : semTarefas.map((l) => l.nome).join(", ")}.
        </p>
      ) : null}
    </div>
  );
}

/** O detalhe para uma subempresa: só para ver. */
function DetalheAgenda({ id, fechar }: { id: string; fechar: () => void }) {
  const { data: tarefa, isLoading, error } = useTarefa(id);
  const nomes = useNomesTarefas(tarefa ? [tarefa] : []);
  return (
    <Sheet open onOpenChange={(o) => { if (!o) fechar(); }}>
      <SheetContent side="right" closeLabel="Fechar" className={PAINEL}>
        <SheetHeader className="space-y-2 pr-10 text-left">
          <Etiqueta>Tarefa</Etiqueta>
          <SheetTitle className="break-words text-2xl font-semibold leading-tight">{tarefa?.titulo ?? "Tarefa"}</SheetTitle>
          <SheetDescription className="sr-only">O detalhe da tarefa na agenda.</SheetDescription>
        </SheetHeader>
        <div className="mt-6 space-y-6">
          {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : !tarefa ? (
            <Vazio titulo="Esta tarefa não existe ou já não está disponível." />
          ) : (
            <>
              <AvisoLeitura erro={nomes.erro} texto="Faltam nomes de clientes, edifícios ou ativos." />
              <DadosTarefa tarefa={tarefa} nomes={nomes} />
              <p className="text-sm text-muted-foreground">Só para ver. Para mudar o técnico, fala com a BMG Services.</p>
            </>
          )}
          <div className="pt-2">
            <BotaoSecundario type="button" onClick={fechar} className="w-full sm:w-auto">Fechar</BotaoSecundario>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
