// BMG-Services (fase 4; Gantt editável a 18/12): Agenda operacional (/edificios/agenda). Cabeçalho, navegação (Semana: anterior,
// seguinte, «Esta semana»; Dia: anterior, seguinte, «Hoje»), filtros (empresa, tipo de bloco, edifício, pessoa), contadores (blocos, em
// atraso, sobreposições), a legenda das empresas e o Gantt (GanttAgenda). Os blocos vêm de bmg_ler_agenda (calculados na leitura):
// turnos da portaria, limpezas, revisões e inspeções (do técnico), ocorrências abertas, backlog e prazos FM sem decisão (do gestor do
// edifício) e prazos de denúncia dos contratos. Em atraso = âmbar. Clique num bloco = painel com o detalhe e «Abrir origem».
// Arrastar grava com bmg_mover_bloco (otimista, reposto se o servidor recusar); «Desfazer» (Ctrl+Z) faz o movimento inverso.
// Pessoas: as das empresas onde a sessão tem bmg.equipas.ver (na BMGest, todas as empresas); sem ela, só a própria (so_proprio).
// Duração (23/12): o contador «sem duração» filtra as tarefas por medir e abre a lista para as preencher de seguida.
// Turnos vagos (pessoa_id null): linha fixa no topo, com contador; não contam na carga nem nas sobreposições.
// ?pessoa=<id> (vindo de Equipas › «Ver na agenda») mostra só essa pessoa, com um distintivo para voltar a ver todas.
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock3, Info, Layers, Search, TriangleAlert, Undo2, UserX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useAgenda, useMoverBloco } from "@/hooks/bmg/useEquipas";
import type { BlocoAgendaF4, TipoBlocoAgenda } from "@/hooks/bmg/tiposF4";
import { cn } from "@/lib/utils";
import { Cabecalho, Carregando, EmPreparacao, ErroLeitura, Segmento, VazioIlustrado } from "../pecas";
import { BotaoDecisoes } from "../comando/BotaoDecisoes";
import { NotaApoio } from "../contratos/pecasSemDados";
import { ROTULO_TIPO_BLOCO, segundaDaSemana } from "../equipas/regrasEquipas";
import { cabecalhoDia, diaCurto, diaLocal, diasDaSemana } from "./regrasAgenda";
import { chaveBloco, inversoMovimento, semDuracao, somarDias, sobreposicoes, type Movimento } from "./regrasGantt";
import { ListaSemDuracao, tarefasSemDuracao } from "./SemDuracao";
import { COR_VAGO, GanttAgenda, LEGENDA, descreverAlteracao } from "./GanttAgenda";

type Vista = "semana" | "dia";
const VISTAS = [
  { valor: "semana", rotulo: "Semana", icone: CalendarRange },
  { valor: "dia", rotulo: "Dia", icone: CalendarDays },
] as const;
const TIPOS = Object.keys(ROTULO_TIPO_BLOCO) as TipoBlocoAgenda[];

const paraData = (dia: string): Date => { const [a, m, d] = dia.split("-").map(Number); return new Date(a ?? 1970, (m ?? 1) - 1, d ?? 1); };
const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt");
const editavel = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const MAX_HISTORICO = 20;

export function AgendaPagina() {
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const gestora = tipoNegocio === "gestao_fm";
  const orgEmpresa = gestora ? null : activeCompany?.id ?? null;

  const hojeLocal = diaLocal(new Date());
  const [vista, setVista] = useState<Vista>("semana");
  const [ancora, setAncora] = useState(hojeLocal);
  const dataAncora = useMemo(() => paraData(ancora), [ancora]);
  const inicioPedido = useMemo(() => segundaDaSemana(0, dataAncora), [dataAncora]);
  const { dados, carregando, emPreparacao, erro, recarregar } = useAgenda(orgEmpresa, inicioPedido, true, true);
  const mover = useMoverBloco(orgEmpresa, inicioPedido);

  const [empresa, setEmpresa] = useState("");
  const [tipo, setTipo] = useState("");
  const [edificio, setEdificio] = useState("");
  const [pesquisa, setPesquisa] = useState("");
  const [soSemDuracao, setSoSemDuracao] = useState(false);
  const [params, setParams] = useSearchParams();
  const soPessoa = params.get("pessoa") ?? "";
  const limparSoPessoa = () => setParams((p) => { const n = new URLSearchParams(p); n.delete("pessoa"); return n; }, { replace: true });

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Agenda operacional"; return () => { document.title = antes; }; }, []);

  const diasLocais = useMemo(() => diasDaSemana(0, dataAncora), [dataAncora]);
  const dias = dados?.dias?.length === 7 && dados.inicio === inicioPedido ? dados.dias : diasLocais;
  const hoje = dados?.hoje ?? hojeLocal;
  const inicio = dias[0] ?? hoje, fim = dias[6] ?? hoje;
  const naSemanaDeHoje = segundaDaSemana(0, paraData(hoje)) === inicioPedido;
  const pessoas = useMemo(() => dados?.pessoas ?? [], [dados]);
  const todos = useMemo(() => dados?.blocos ?? [], [dados]);

  // Filtros: empresa e pesquisa escolhem as pessoas (linhas); tipo e edifício escolhem os blocos.
  const empresas = useMemo(() => [...new Set(pessoas.map((p) => p.empresa).filter((e): e is string => !!e))].sort((a, b) => a.localeCompare(b, "pt")), [pessoas]);
  const edificios = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of todos) if (b.edificio_id) m.set(b.edificio_id, b.edificio_nome ?? "Sem nome");
    return [...m].sort((a, b) => a[1].localeCompare(b[1], "pt"));
  }, [todos]);
  const pessoasVisiveis = useMemo(() => {
    const q = normalizar(pesquisa.trim());
    return pessoas.filter((p) => (!soPessoa || p.pessoa_id === soPessoa) && (!empresa || p.empresa === empresa) && (!q || normalizar(p.nome).includes(q)));
  }, [pessoas, empresa, pesquisa, soPessoa]);
  const mostrarVagos = !dados?.so_proprio;
  const blocosVisiveis = useMemo(() => {
    const ids = new Set(pessoasVisiveis.map((p) => p.pessoa_id));
    return todos.filter((b) => (b.pessoa_id === null ? mostrarVagos : ids.has(b.pessoa_id)) && (!tipo || b.tipo === tipo) && (!edificio || b.edificio_id === edificio));
  }, [todos, pessoasVisiveis, tipo, edificio, mostrarVagos]);
  const nomeSoPessoa = soPessoa ? pessoas.find((p) => p.pessoa_id === soPessoa)?.nome ?? null : null;
  const sobrepostos = useMemo(() => sobreposicoes(todos), [todos]);
  const porMedir = useMemo(() => tarefasSemDuracao(vista === "dia" ? blocosVisiveis.filter((b) => b.dia === ancora) : blocosVisiveis), [blocosVisiveis, vista, ancora]);
  const noAlcance: BlocoAgendaF4[] = vista === "dia" ? blocosVisiveis.filter((b) => b.dia === ancora) : blocosVisiveis;
  const contagem = {
    blocos: noAlcance.filter((b) => b.pessoa_id !== null).length,
    vagos: noAlcance.filter((b) => b.pessoa_id === null).length,
    atraso: noAlcance.filter((b) => b.atraso && b.pessoa_id !== null).length,
    sobrepostos: noAlcance.filter((b) => sobrepostos.has(chaveBloco(b))).length,
  };
  const filtrosAtivos = !!(empresa || tipo || edificio || pesquisa || soPessoa);
  const limparFiltros = () => { setEmpresa(""); setTipo(""); setEdificio(""); setPesquisa(""); if (soPessoa) limparSoPessoa(); };

  // Movimentos e desfazer (pilha dos últimos; Ctrl+Z desfaz o mais recente).
  const [historico, setHistorico] = useState<Movimento[]>([]);
  const historicoRef = useRef(historico);
  historicoRef.current = historico;
  const nomeDe = useMemo(() => new Map(pessoas.map((p) => [p.pessoa_id, p.nome])), [pessoas]);

  function desfazer(m?: Movimento) {
    const alvo = m ?? historicoRef.current[historicoRef.current.length - 1];
    if (!alvo || mover.isPending) return;
    setHistorico((h) => h.filter((x) => x !== alvo));
    mover.mutate(inversoMovimento(alvo), { onSuccess: () => toast({ title: "Agenda", description: "Movimento desfeito." }) });
  }
  function aoMover(m: Movimento) {
    const b = todos.find((x) => x.tipo === m.tipo && x.ref_id === m.ref && x.pessoa_id === m.pessoa && x.dia === m.diaAtual);
    const texto = b ? descreverAlteracao(b, { dia: m.novoDia, pessoa: m.novaPessoa, vagar: m.vagar, horaInicio: m.horaInicio, horaFim: m.horaFim, duracao: m.duracao, semHora: m.semHora }, nomeDe) : "";
    // mutateAsync: várias durações seguidas ficam todas no histórico (o mutate só avisa da última)
    mover.mutateAsync(m).then(() => {
        setHistorico((h) => [...h, m].slice(-MAX_HISTORICO));
        toast({
          title: m.duracao !== undefined && !m.novoDia && !m.novaPessoa && m.horaInicio === null && !m.semHora ? "Duração guardada" : m.vagar ? "Turno vago" : m.pessoa === null && m.novaPessoa ? "Turno atribuído" : m.ambito === "serie" && m.serie ? "Série atualizada" : "Bloco movido",
          description: `${b ? `«${b.titulo}». ` : ""}${texto}`.trim() || undefined,
          action: <ToastAction altText="Desfazer o movimento" onClick={() => desfazer(m)}>Desfazer</ToastAction>,
        });
    }, () => undefined); // o erro já foi dito por useMoverBloco
  }
  const desfazerRef = useRef(desfazer);
  desfazerRef.current = desfazer;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || editavel(e.target)) return;
      if (!historicoRef.current.length) return;
      e.preventDefault();
      desfazerRef.current();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  const passo = vista === "semana" ? 7 : 1;
  const navegacao = (
    <div className="flex items-center gap-2" role="group" aria-label={vista === "semana" ? "Semana" : "Dia"}>
      <Button type="button" variant="outline" size="icon" onClick={() => setAncora((a) => somarDias(a, -passo))} aria-label={vista === "semana" ? "Semana anterior" : "Dia anterior"}>
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </Button>
      <span className="bmg-num min-w-[11.5rem] text-center font-semibold" aria-live="polite">
        {vista === "semana" ? `${diaCurto(inicio)} – ${diaCurto(fim)}` : <><span className="capitalize">{cabecalhoDia(ancora)}</span> · {diaCurto(ancora)}</>}
      </span>
      <Button type="button" variant="outline" size="icon" onClick={() => setAncora((a) => somarDias(a, passo))} aria-label={vista === "semana" ? "Semana seguinte" : "Dia seguinte"}>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Button>
      {vista === "semana" && !naSemanaDeHoje ? <Button type="button" variant="outline" size="sm" onClick={() => setAncora(hoje)}>Esta semana</Button> : null}
      {vista === "dia" && ancora !== hoje ? <Button type="button" variant="outline" size="sm" onClick={() => setAncora(hoje)}>Hoje</Button> : null}
    </div>
  );

  const temGrelha = !emPreparacao && !erro && !(carregando && !dados) && pessoas.length > 0;

  return (
    <div className="space-y-5" data-testid="bmg-agenda">
      <Cabecalho
        migalha={`${gestora ? "Todas as empresas" : activeCompany?.name ?? "Edifícios"} · pessoas do RH da Olyvia`}
        titulo="Agenda operacional"
        texto="Turnos, limpezas, revisões, inspeções e ocorrências atribuídas, por pessoa e por dia. Clique num bloco para o abrir; arraste para o mudar de dia, de pessoa ou de horas. Cada tarefa diz quanto demora."
        acoes={(
          <div className="flex flex-wrap items-center gap-3">
            <BotaoDecisoes />
            <Segmento<Vista> rotulo="Vista da agenda" valor={vista} opcoes={VISTAS} aoMudar={(v) => setVista(v)} />
            {navegacao}
          </div>
        )}
      />

      {dados?.so_proprio ? <NotaApoio icone={Info}>Mostra só a sua agenda: ver a das equipas pede a permissão «Equipas».</NotaApoio> : null}

      {temGrelha ? (
        <div className="bmg-painel flex flex-wrap items-center gap-2.5 p-2.5" role="toolbar" aria-label="Filtros da agenda">
          <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-[color:var(--bmg-a)] focus-within:shadow-[var(--bmg-halo)]" role="search">
            <Search className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
            <span className="sr-only">Procurar pessoa</span>
            <input value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} placeholder="Procurar pessoa…" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
            {pesquisa ? <button type="button" onClick={() => setPesquisa("")} aria-label="Limpar pesquisa" className="rounded p-0.5 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" aria-hidden="true" /></button> : null}
          </label>
          <div className="w-[170px]"><NativeSelect aria-label="Empresa" value={empresa} onValueChange={setEmpresa}
            options={[{ value: "", label: "Todas as empresas" }, ...empresas.map((e) => ({ value: e, label: e }))]} /></div>
          <div className="w-[170px]"><NativeSelect aria-label="Tipo de bloco" value={tipo} onValueChange={setTipo}
            options={[{ value: "", label: "Todos os tipos" }, ...TIPOS.map((t) => ({ value: t, label: ROTULO_TIPO_BLOCO[t].replace(/^./, (c) => c.toUpperCase()) }))]} /></div>
          <div className="w-[190px]"><NativeSelect aria-label="Edifício" value={edificio} onValueChange={setEdificio}
            options={[{ value: "", label: "Todos os edifícios" }, ...edificios.map(([id, nome]) => ({ value: id, label: nome }))]} /></div>
          {soPessoa ? (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full border bg-[color:var(--bmg-linha-hover)] pl-3 pr-1 text-xs font-semibold" style={{ borderColor: "var(--bmg-a)" }}>
              Só {nomeSoPessoa ?? "uma pessoa"}
              <button type="button" onClick={limparSoPessoa} aria-label="Ver todas as pessoas" className="rounded-full p-1 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)]">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          ) : null}
          {filtrosAtivos ? <Button type="button" variant="ghost" size="sm" onClick={limparFiltros}>Limpar</Button> : null}
          <span className="ml-auto flex flex-wrap items-center gap-1.5" aria-live="polite">
            <Contador icone={Layers} valor={contagem.blocos} rotulo={contagem.blocos === 1 ? "bloco" : "blocos"} />
            {mostrarVagos ? <Contador icone={UserX} valor={contagem.vagos} rotulo={contagem.vagos === 1 ? "vago" : "vagos"} tom={contagem.vagos ? COR_VAGO : undefined} /> : null}
            {porMedir.length || soSemDuracao ? (
              <button type="button" aria-pressed={soSemDuracao} onClick={() => setSoSemDuracao((v) => !v)} title="Ver e preencher as tarefas sem duração"
                className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed px-3 text-xs font-semibold hover:bg-[color:var(--bmg-linha-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)]", soSemDuracao && "border-solid bg-[color:var(--bmg-linha-hover)]")}
                style={{ borderColor: soSemDuracao ? "var(--bmg-a)" : "var(--bmg-line2)" }}>
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" /><b className="bmg-num tabular-nums">{porMedir.length}</b><span className="text-muted-foreground">sem duração</span>
              </button>
            ) : null}
            <Contador icone={TriangleAlert} valor={contagem.atraso} rotulo="em atraso" tom={contagem.atraso ? "var(--bmg-warn)" : undefined} />
            <Contador icone={AlertTriangle} valor={contagem.sobrepostos} rotulo={contagem.sobrepostos === 1 ? "sobreposição" : "sobreposições"} tom={contagem.sobrepostos ? "var(--bmg-bad)" : undefined} />
            <Button type="button" variant="outline" size="sm" className="ml-1" onClick={() => desfazer()} disabled={!historico.length || mover.isPending}
              aria-keyshortcuts="Control+Z" title="Desfazer o último movimento (Ctrl+Z)">
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Desfazer
            </Button>
          </span>
        </div>
      ) : null}

      {temGrelha && soSemDuracao ? <ListaSemDuracao tarefas={porMedir} nomeDe={nomeDe} aoMover={aoMover} aoFechar={() => setSoSemDuracao(false)} /> : null}

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Legenda">
        {LEGENDA.map(([n, c]) => (
          <li key={n} className="inline-flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded-sm" style={{ background: c }} aria-hidden="true" />{n}</li>
        ))}
        <li className="inline-flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded-sm ring-2 ring-[color:var(--bmg-bad)]" aria-hidden="true" />Sobreposição</li>
        {mostrarVagos ? <li className="inline-flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded-sm border-2 border-dashed" style={{ borderColor: COR_VAGO }} aria-hidden="true" />Turno vago</li> : null}
      </ul>

      {emPreparacao ? <EmPreparacao /> : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : carregando && !dados ? <Carregando /> : pessoas.length === 0 ? (
        <VazioIlustrado titulo="Sem pessoas para mostrar." texto="As pessoas vêm do RH da Olyvia: aparecem as das empresas cujas equipas pode ver." />
      ) : pessoasVisiveis.length === 0 ? (
        <VazioIlustrado titulo="Ninguém corresponde aos filtros." texto="Mude a empresa ou a pesquisa para voltar a ver pessoas.">
          <Button type="button" variant="outline" size="sm" onClick={limparFiltros}>Limpar filtros</Button>
        </VazioIlustrado>
      ) : (
        <div className={cn("transition-opacity", carregando && "opacity-70")} aria-busy={carregando || undefined}>
          <GanttAgenda vista={vista} dias={dias} dia={ancora} hoje={hoje} pessoas={pessoasVisiveis} blocos={soSemDuracao ? blocosVisiveis.filter(semDuracao) : blocosVisiveis} todos={todos}
            sobrepostos={sobrepostos} aoMover={aoMover} mostrarVagos={mostrarVagos} />
        </div>
      )}
    </div>
  );
}

function Contador({ icone: Icone, valor, rotulo, tom }: { icone: typeof Layers; valor: number; rotulo: string; tom?: string }) {
  return (
    <span className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold" style={{ borderColor: tom ?? "var(--bmg-line2)", color: tom }}>
      <Icone className="h-3.5 w-3.5" aria-hidden="true" />
      <b className="bmg-num tabular-nums">{valor}</b>
      <span className={tom ? undefined : "text-muted-foreground"}>{rotulo}</span>
    </span>
  );
}

export default AgendaPagina;
