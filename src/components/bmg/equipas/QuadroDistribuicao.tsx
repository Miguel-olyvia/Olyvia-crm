// BMG-Services (18/12): o Quadro de distribuição das Equipas. À esquerda «Por atribuir» (serviços sem pessoa, por edifício; os
// turnos sem pessoa são «vagos»); à direita uma faixa por empresa com uma coluna por pessoa e os serviços dela, por edifício.
//  - Arrastar um serviço para uma pessoa = atribuir; entre pessoas = trocar; para «Por atribuir» = tirar a pessoa (turno fica vago).
//  - Só pessoas da empresa da linha (destinos inválidos esbatidos durante o arrasto); o servidor decide (bmg_atribuir_servico).
//  - Otimista com reposição se o servidor recusar; «Desfazer» no aviso e Ctrl+Z (pilha das últimas 20).
//  - Teclado (@dnd-kit): Espaço pega, setas saltam para a coluna mais próxima nessa direção, Espaço larga, Escape cancela.
//  - 22/12 (acrescentos): «Atribuir a…» no cartão (botão «⋯» ou Enter) com a mesma mutação e validações do arrastar; chips
//    «por atribuir», «em atraso» e «turnos vagos» como filtros; prazo relativo ao lado da data; horas de turnos sobre o contrato do RH;
//    no telemóvel arrasta-se com o dedo parado ~¼ s (o scroll fica livre).
//  - 23/12: clicar no cartão abre o próprio item na ficha do edifício (destinoServico); o clique que o browser emite ao largar não conta.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as CliqueReact, type MutableRefObject } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragStartEvent, type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import {
  AlertTriangle, ArrowUpRight, Building2, CalendarRange, Inbox, Layers, Lock, MoreHorizontal, Plus, Search, Siren, TriangleAlert, Undo2, UserX, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NativeSelect } from "@/components/ui/native-select";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";
import { useEquipas } from "@/hooks/bmg/useEquipas";
import { useAtribuirServico } from "@/hooks/bmg/useServicos";
import type { BlocoAgendaF4, PessoaEquipa } from "@/hooks/bmg/tiposF4";
import { ROTULO_TIPO_SERVICO, TIPOS_SERVICO, type ServicoEquipa } from "@/hooks/bmg/tiposServicos";
import { cn } from "@/lib/utils";
import { codigoBmg, mensagemBmg } from "@/hooks/bmg/rpcBmg";
import { Anel, Avatar, Carregando, ChipEmpresa, ErroLeitura } from "../pecas";
import { destinoServico } from "./regrasEquipas";
import {
  CARGA_ALTA, TEXTO_CARGA, TEXTO_DESTINO, TEXTO_HORAS, agruparPorEdificio, alertasPessoa, chaveServico, filtrarPorEstado, filtrarServicos, inversoAtribuicao,
  resumoSemana, textoAtribuicao, textoHorasTurnos, turnoForaDoHorario, turnosSobrepostos, validacoesPessoa, validarDestino,
  type DestinoServico, type EmpresaEquipa, type EstadoFiltro, type Feita,
} from "./regrasDistribuicao";
import { BotaoExplicacao, CorpoServico, MiniSemana, NomePessoa, ResumoValidacao, descreverServico } from "./pecasServico";

const MAX_HISTORICO = 20;
const editavel = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
/** 22/12: há um diálogo, painel (assistente), popover ou menu aberto? (o Ctrl+Z do quadro não atua por baixo deles). */
const sobreposicaoAberta = () => typeof document !== "undefined"
  && !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]');

interface DadosArrasto { servico: ServicoEquipa }
interface DadosDestino extends DestinoServico { nome: string }

interface Ctx {
  arrastado: ServicoEquipa | null;
  pendentes: ReadonlySet<string>;
  /** 22/12: o dia de hoje (Lisboa), para o prazo relativo. */
  hoje: string;
  /** Os serviços de cada pessoa (sem filtros) e a semana da agenda: para os avisos e as horas no menu «Atribuir a…». */
  todosPorPessoa: ReadonlyMap<string, ServicoEquipa[]>;
  blocos: readonly BlocoAgendaF4[];
  dias: readonly string[];
  /** Atribuir como no largar: valida (validarDestino) e grava com «Desfazer». */
  pedir: (s: ServicoEquipa, destino: DadosDestino) => void;
  /** As empresas com faixa no quadro: o menu «Atribuir a…» só existe para serviços destas (como o arrastar). */
  orgsListadas: ReadonlySet<string>;
  /** Há filtros ativos (para dizer quantos serviços da pessoa ficaram escondidos). */
  filtrosAtivos: boolean;
  /** 23/12: pode abrir a ficha do edifício (bmg.edificios.ver). */
  verEdificio: boolean;
  /** 23/12: houve um arrasto (rato ou dedo) e ainda não se voltou a carregar: o clique que aí vem é do largar. */
  arrastouRef: MutableRefObject<boolean>;
}
const CtxQuadro = createContext<Ctx>({ arrastado: null, pendentes: new Set(), hoje: "", todosPorPessoa: new Map(), blocos: [], dias: [], pedir: () => undefined, orgsListadas: new Set(), filtrosAtivos: false, verEdificio: false, arrastouRef: { current: false } });

/** Rato primeiro; no teclado conta a área do cartão. */
const colisao: CollisionDetection = (args) => { const p = pointerWithin(args); return p.length ? p : rectIntersection(args); };

const SETAS: Record<string, readonly [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

/** As setas saltam para o destino (coluna) mais próximo nessa direção. */
const coordenadas: KeyboardCoordinateGetter = (event, { currentCoordinates: c, context }) => {
  const dir = SETAS[event.code];
  if (!dir) return undefined;
  event.preventDefault();
  const r = context.collisionRect;
  if (!r) return undefined;
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let melhor: { dx: number; dy: number; d: number } | null = null;
  for (const cont of context.droppableContainers.getEnabled()) {
    const rr = context.droppableRects.get(cont.id);
    if (!rr) continue;
    if (cx >= rr.left && cx <= rr.left + rr.width && cy >= rr.top && cy <= rr.top + rr.height) continue;
    const rx = rr.left + rr.width / 2, ry = Math.min(Math.max(cy, rr.top + 24), rr.top + rr.height - 24);
    const dx = rx - cx, dy = ry - cy;
    const ao = dir[0] ? dx * dir[0] : dy * dir[1];
    if (ao <= 1) continue;
    const d = ao + Math.abs(dir[0] ? dy : dx) * 2;
    if (!melhor || d < melhor.d) melhor = { dx, dy, d };
  }
  return melhor ? { x: c.x + melhor.dx, y: c.y + melhor.dy } : c;
};

export interface QuadroDistribuicaoProps {
  empresas: readonly EmpresaEquipa[];
  servicos: readonly ServicoEquipa[];
  /** O p_org das leituras (null na gestora). */
  orgEquipas: string | null;
  blocos: readonly BlocoAgendaF4[];
  dias: readonly string[];
  hoje: string;
  aoAtribuirServico: (p: PessoaEquipa, empresa: EmpresaEquipa) => void;
  /** 22/12: as ocorrências abertas de cada pessoa (como nos Cartões); ausente = não se mostram (sem permissão). */
  abertasDe?: (pessoa: string) => number;
  /** 23/12: a sessão pode abrir a ficha do edifício (bmg.edificios.ver). */
  verEdificio: boolean;
}

export function QuadroDistribuicao({ empresas, servicos, orgEquipas, blocos, dias, hoje, aoAtribuirServico, abertasDe, verEdificio }: QuadroDistribuicaoProps) {
  const atribuir = useAtribuirServico(orgEquipas);
  const [tipo, setTipo] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [edificio, setEdificio] = useState("");
  const [pesquisa, setPesquisa] = useState("");
  const [estado, setEstado] = useState<EstadoFiltro>("");
  const [arrastado, setArrastado] = useState<ServicoEquipa | null>(null);
  const [pendentes, setPendentes] = useState<ReadonlySet<string>>(new Set());
  const [historico, setHistorico] = useState<Feita[]>([]);
  const arrastouRef = useRef(false);
  const historicoRef = useRef(historico);
  historicoRef.current = historico;

  /** Os filtros da barra (sem o dos chips): é sobre estes que os chips contam. */
  const base = useMemo(() => filtrarServicos(servicos, { tipo, empresa, edificio, pesquisa }), [servicos, tipo, empresa, edificio, pesquisa]);
  const filtrados = useMemo(() => filtrarPorEstado(base, estado), [base, estado]);
  const livres = useMemo(() => filtrados.filter((s) => !s.pessoa_id), [filtrados]);
  const porPessoa = useMemo(() => {
    const m = new Map<string, ServicoEquipa[]>();
    for (const s of filtrados) if (s.pessoa_id) { const l = m.get(s.pessoa_id) ?? []; l.push(s); m.set(s.pessoa_id, l); }
    return m;
  }, [filtrados]);
  /** Os turnos de cada pessoa (sem filtros), para os avisos de horário e sobreposição. */
  const todosPorPessoa = useMemo(() => {
    const m = new Map<string, ServicoEquipa[]>();
    for (const s of servicos) if (s.pessoa_id) { const l = m.get(s.pessoa_id) ?? []; l.push(s); m.set(s.pessoa_id, l); }
    return m;
  }, [servicos]);
  const opEmpresas = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of empresas) m.set(e.id, e.nome);
    for (const s of servicos) if (!m.has(s.organization_id)) m.set(s.organization_id, s.empresa_nome ?? "Empresa");
    return [...m].sort((a, b) => a[1].localeCompare(b[1], "pt"));
  }, [empresas, servicos]);
  const opEdificios = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of servicos) m.set(s.edificio_id, s.edificio_nome || "Sem nome");
    return [...m].sort((a, b) => a[1].localeCompare(b[1], "pt"));
  }, [servicos]);
  const livresBase = base.filter((s) => !s.pessoa_id);
  const contagem = {
    livres: livresBase.length,
    vagos: livresBase.filter((s) => s.tipo === "turno").length,
    atribuidos: base.length - livresBase.length,
    atraso: base.filter((s) => s.atraso).length,
  };
  const filtrosAtivos = !!(tipo || empresa || edificio || pesquisa || estado);
  const limpar = () => { setTipo(""); setEmpresa(""); setEdificio(""); setPesquisa(""); setEstado(""); };
  const alternar = (e: EstadoFiltro) => setEstado((x) => (x === e ? "" : e));
  const empresasVisiveis = empresa ? empresas.filter((e) => e.id === empresa) : empresas;
  const orgsListadas = useMemo(() => new Set(empresasVisiveis.map((e) => e.id)), [empresasVisiveis]);

  const sensores = useSensors(
    // 22/12: rato aos 5 px; no ecrã tátil só depois de ~¼ s com o dedo parado (antes disso o dedo faz scroll).
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: coordenadas, keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] } }),
  );

  function gravar(s: ServicoEquipa, para: string | null, paraNome: string | null, desfazer = false) {
    const k = chaveServico(s);
    setPendentes((p) => new Set(p).add(k));
    const feita: Feita = { tipo: s.tipo, ref: s.ref_id, titulo: s.titulo, de: s.pessoa_id, deNome: s.pessoa_nome, para, paraNome };
    atribuir.mutateAsync({ tipo: s.tipo, ref: s.ref_id, pessoa: para, pessoaNome: paraNome })
      .then(() => {
        if (desfazer) { toast({ title: "Equipas", description: "Atribuição desfeita." }); return; }
        setHistorico((h) => [...h, feita].slice(-MAX_HISTORICO));
        toast({
          title: para ? (s.pessoa_id ? "Serviço trocado" : "Serviço atribuído") : s.tipo === "turno" ? "Turno vago" : "Serviço por atribuir",
          description: `${textoAtribuicao(feita)} Já aparece na agenda.`,
          action: <ToastAction altText="Desfazer a atribuição" onClick={() => desfazerFeita(feita)}>Desfazer</ToastAction>,
        });
      })
      .catch(() => { /* reposto e avisado pelo hook */ })
      .finally(() => setPendentes((p) => { const n = new Set(p); n.delete(k); return n; }));
  }

  function desfazerFeita(f?: Feita) {
    const alvo = f ?? historicoRef.current[historicoRef.current.length - 1];
    if (!alvo) return;
    setHistorico((h) => h.filter((x) => x !== alvo));
    const s = servicos.find((x) => x.tipo === alvo.tipo && x.ref_id === alvo.ref);
    const inv = inversoAtribuicao(alvo);
    if (!s) { atribuir.mutate(inv); return; }
    gravar({ ...s, pessoa_id: alvo.para, pessoa_nome: alvo.paraNome }, inv.pessoa, inv.pessoaNome ?? null, true);
  }
  const desfazerRef = useRef(desfazerFeita);
  desfazerRef.current = desfazerFeita;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || editavel(e.target) || sobreposicaoAberta()) return;
      if (!historicoRef.current.length) return;
      e.preventDefault();
      desfazerRef.current();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  /** No teclado não há clique ao largar. Ao cancelar (Escape com o botão carregado) o clique ainda vem quando se solta. */
  const marcarArrasto = (ev: { activatorEvent: Event }) => { if (!(ev.activatorEvent instanceof KeyboardEvent)) arrastouRef.current = true; };
  function aoComecar(ev: DragStartEvent) {
    marcarArrasto(ev);
    const d = ev.active.data.current as DadosArrasto | undefined;
    if (d) setArrastado(d.servico);
  }
  function aoLargar(ev: DragEndEvent) {
    const d = ev.active.data.current as DadosArrasto | undefined;
    const destino = ev.over?.data.current as DadosDestino | undefined;
    setArrastado(null);
    if (!d || !destino) return;
    pedir(d.servico, destino);
  }
  /** Largar ou escolher no menu «Atribuir a…»: as mesmas validações e a mesma gravação. */
  function pedir(s: ServicoEquipa, destino: DadosDestino) {
    const v = validarDestino(s, destino);
    if ("motivo" in v) {
      if (v.motivo !== "mesmo") toast({ title: "Não é possível largar aqui", description: TEXTO_DESTINO[v.motivo] });
      return;
    }
    gravar(s, destino.pessoa_id, destino.pessoa_id ? destino.nome : null);
  }

  const anuncios: Announcements = {
    onDragStart: ({ active }) => `Pegou em ${(active.data.current as DadosArrasto | undefined)?.servico.titulo ?? "serviço"}. Setas para escolher a pessoa, Espaço para largar, Escape para cancelar.`,
    onDragOver: ({ over }) => (over ? `Por cima de ${(over.data.current as DadosDestino | undefined)?.nome ?? ""}.` : "Fora do quadro."),
    onDragEnd: ({ active, over }) => `${(active.data.current as DadosArrasto | undefined)?.servico.titulo ?? "Serviço"} largado${over ? ` em ${(over.data.current as DadosDestino | undefined)?.nome ?? ""}` : ""}.`,
    onDragCancel: ({ active }) => `Cancelado. ${(active.data.current as DadosArrasto | undefined)?.servico.titulo ?? "O serviço"} ficou onde estava.`,
  };

  return (
    <CtxQuadro.Provider value={{ arrastado, pendentes, hoje, todosPorPessoa, blocos, dias, pedir, orgsListadas, filtrosAtivos, verEdificio, arrastouRef }}>
      <div className="space-y-4" data-testid="bmg-quadro-distribuicao" onPointerDownCapture={() => { arrastouRef.current = false; }}>
        <div className="bmg-painel flex flex-wrap items-center gap-2.5 p-2.5" role="toolbar" aria-label="Filtros do quadro">
          <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-[color:var(--bmg-a)] focus-within:shadow-[var(--bmg-halo)]" role="search">
            <Search className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
            <span className="sr-only">Procurar serviço</span>
            <input value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} placeholder="Procurar serviço, edifício ou pessoa…" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
            {pesquisa ? <button type="button" onClick={() => setPesquisa("")} aria-label="Limpar pesquisa" className="rounded p-0.5 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" aria-hidden="true" /></button> : null}
          </label>
          <div className="w-[160px]"><NativeSelect aria-label="Tipo de serviço" value={tipo} onValueChange={setTipo}
            options={[{ value: "", label: "Todos os tipos" }, ...TIPOS_SERVICO.map((t) => ({ value: t, label: ROTULO_TIPO_SERVICO[t] }))]} /></div>
          <div className="w-[170px]"><NativeSelect aria-label="Empresa" value={empresa} onValueChange={setEmpresa}
            options={[{ value: "", label: "Todas as empresas" }, ...opEmpresas.map(([id, n]) => ({ value: id, label: n }))]} /></div>
          <div className="w-[190px]"><NativeSelect aria-label="Edifício" value={edificio} onValueChange={setEdificio}
            options={[{ value: "", label: "Todos os edifícios" }, ...opEdificios.map(([id, n]) => ({ value: id, label: n }))]} /></div>
          {filtrosAtivos ? <Button type="button" variant="ghost" size="sm" onClick={limpar}>Limpar</Button> : null}
          <span className="ml-auto flex flex-wrap items-center gap-1.5" aria-live="polite">
            <Contador icone={Inbox} valor={contagem.livres} rotulo="por atribuir" tom={contagem.livres ? "var(--bmg-warn)" : undefined}
              ativo={estado === "livres"} aoClicar={() => alternar("livres")} />
            {contagem.vagos || estado === "vagos" ? (
              <Contador icone={UserX} valor={contagem.vagos} rotulo={contagem.vagos === 1 ? "turno vago" : "turnos vagos"} tom={contagem.vagos ? "var(--bmg-warn)" : undefined}
                ativo={estado === "vagos"} aoClicar={() => alternar("vagos")} />
            ) : null}
            <Contador icone={Layers} valor={contagem.atribuidos} rotulo={contagem.atribuidos === 1 ? "atribuído" : "atribuídos"} />
            <Contador icone={TriangleAlert} valor={contagem.atraso} rotulo="em atraso" tom={contagem.atraso ? "var(--bmg-bad)" : undefined}
              ativo={estado === "atraso"} aoClicar={() => alternar("atraso")} />
            <Button type="button" variant="outline" size="sm" className="ml-1" onClick={() => desfazerFeita()} disabled={!historico.length}
              aria-keyshortcuts="Control+Z" title="Desfazer a última atribuição (Ctrl+Z)">
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Desfazer
            </Button>
          </span>
        </div>

        <DndContext sensors={sensores} collisionDetection={colisao} onDragStart={aoComecar} onDragEnd={aoLargar} onDragCancel={() => setArrastado(null)}
          accessibility={{
            announcements: anuncios,
            screenReaderInstructions: { draggable: "Para atribuir um serviço: Espaço pega, as setas escolhem a pessoa, Espaço larga e Escape cancela. Enter abre «Atribuir a…»." },
          }}>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)]">
            <ColunaLivres servicos={livres} total={livres.length} vagos={livres.filter((s) => s.tipo === "turno").length} filtrosAtivos={filtrosAtivos} aoLimpar={limpar} />
            <div className="min-w-0 space-y-4">
              {empresasVisiveis.map((e) => (
                <FaixaEmpresa key={e.id} empresa={e} porPessoa={porPessoa} todosPorPessoa={todosPorPessoa} blocos={blocos} dias={dias} hoje={hoje}
                  aoAtribuirServico={aoAtribuirServico} abertasDe={abertasDe} />
              ))}
            </div>
          </div>
          <DragOverlay dropAnimation={null}>
            {arrastado ? <CorpoServico s={arrastado} comEdificio flutuante hoje={hoje} /> : null}
          </DragOverlay>
        </DndContext>
      </div>
    </CtxQuadro.Provider>
  );
}

function Contador({ icone: Icone, valor, rotulo, tom, ativo, aoClicar }: {
  icone: typeof Layers; valor: number; rotulo: string; tom?: string;
  /** 22/12: com `aoClicar` o chip é um filtro (botão com aria-pressed); o aspeto mantém-se. */
  ativo?: boolean; aoClicar?: () => void;
}) {
  const conteudo = (
    <>
      <Icone className="h-3.5 w-3.5" aria-hidden="true" />
      <b className="bmg-num tabular-nums">{valor}</b>
      <span className={tom ? undefined : "text-muted-foreground"}>{rotulo}</span>
    </>
  );
  const classe = "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold";
  if (!aoClicar) return <span className={classe} style={{ borderColor: tom ?? "var(--bmg-line2)", color: tom }}>{conteudo}</span>;
  const cor = tom ?? "var(--bmg-a)";
  return (
    <button type="button" aria-pressed={!!ativo} onClick={aoClicar} aria-label={`${valor} ${rotulo}`} title={ativo ? `Mostrar tudo (tirar o filtro «${rotulo}»)` : `Mostrar só ${rotulo}`}
      className={cn(classe, "outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)] focus-visible:ring-offset-1", ativo && "shadow-[inset_0_0_0_1px_currentColor]")}
      style={{ borderColor: ativo ? cor : tom ?? "var(--bmg-line2)", color: ativo ? cor : tom, background: ativo ? `color-mix(in srgb, ${cor} 12%, transparent)` : undefined }}>
      {conteudo}
    </button>
  );
}

/* ------------------------------------------------------------------ cartão arrastável ------------------------------------------------------------------ */

function CartaoServico({ s, comEdificio = false }: { s: ServicoEquipa; comEdificio?: boolean }) {
  const { arrastado, pendentes, hoje, orgsListadas, verEdificio, arrastouRef } = useContext(CtxQuadro);
  const navegar = useNavigate();
  const [menu, setMenu] = useState(false);
  const comMenu = s.pode_atribuir && orgsListadas.has(s.organization_id);
  const k = chaveServico(s);
  const pendente = pendentes.has(k);
  const pode = s.pode_atribuir && !pendente;
  const { setNodeRef, attributes, listeners } = useDraggable({ id: `s|${k}`, data: { servico: s } satisfies DadosArrasto, disabled: !pode });
  const emArrasto = arrastado ? chaveServico(arrastado) === k : false;
  const destino = destinoServico(s, verEdificio);
  const texto = descreverServico(s, comEdificio, hoje);
  const abrivel = !!destino && !pendente;
  function abrir(e: CliqueReact) {
    if (arrastouRef.current) { arrastouRef.current = false; return; }
    if (!destino || pendente || arrastado) return;
    if (e.ctrlKey || e.metaKey) window.open(destino, "_blank", "noopener");
    else navegar(destino);
  }
  return (
    <li className={cn("group relative transition-opacity", emArrasto && "opacity-30")} data-testid="bmg-servico">
      <div ref={setNodeRef} {...(pode ? attributes : { role: "group" })} {...(pode ? listeners : {})} aria-label={texto} title={texto}
        aria-busy={pendente || undefined} aria-keyshortcuts={pode && comMenu ? "Enter" : undefined}
        onClick={abrir}
        onKeyDown={pode && comMenu ? (e) => {
          listeners?.onKeyDown?.(e);
          // 22/12: Enter (fora do arrasto por teclado, que pega com Espaço) abre «Atribuir a…».
          if (e.key === "Enter" && !e.repeat && !arrastado && !e.defaultPrevented && e.target === e.currentTarget) { e.preventDefault(); setMenu(true); }
        } : undefined}
        className={cn("rounded-[12px] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          pode && "touch-manipulation select-none hover:-translate-y-px active:cursor-grabbing",
          abrivel ? "cursor-pointer" : pode ? "cursor-grab" : "cursor-default")}>
        <CorpoServico s={s} comEdificio={comEdificio} pendente={pendente} hoje={hoje}
          direita={!s.pode_atribuir
            ? <span className="mt-1 flex-none text-muted-foreground" role="img" aria-label="Sem permissão para mudar" title="Sem permissão para mudar"><Lock className="h-3 w-3" aria-hidden="true" /></span>
            : <span className={cn("w-4 flex-none", destino && "min-h-[42px]")} />} />
      </div>
      {comMenu ? <MenuAtribuir s={s} aberto={menu} aoMudar={setMenu} desativado={pendente || !!arrastado} /> : null}
      {destino ? (
        <Link to={destino} aria-label={`Abrir ${s.titulo}`} title="Abrir"
          className="absolute bottom-1 right-1 grid h-6 w-6 place-items-center rounded-md text-muted-foreground opacity-60 transition-opacity hover:bg-background hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)] group-hover:opacity-100 [@media(hover:hover)]:opacity-0">
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ «Atribuir a…» ------------------------------------------------------------------ */

/** 22/12: o menu «Atribuir a…» do cartão: as pessoas da empresa do serviço (com carga, horas e avisos) e «Deixar por atribuir». */
function MenuAtribuir({ s, aberto, aoMudar, desativado }: { s: ServicoEquipa; aberto: boolean; aoMudar: (v: boolean) => void; desativado: boolean }) {
  return (
    <DropdownMenu open={aberto && !desativado} onOpenChange={aoMudar}>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={desativado} aria-label={`Atribuir «${s.titulo}» a…`} title="Atribuir a…" data-testid="bmg-servico-menu"
          className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)] disabled:opacity-40">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[300px]">
        {aberto ? <ConteudoMenuAtribuir s={s} /> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ConteudoMenuAtribuir({ s }: { s: ServicoEquipa }) {
  const { pedir, todosPorPessoa, blocos, dias } = useContext(CtxQuadro);
  const { dados, carregando, erro } = useEquipas(s.organization_id);
  const pessoas = dados?.pessoas ?? [];
  const editar = !!dados?.permissoes?.editar;
  return (
    <>
      <DropdownMenuLabel className="text-xs">
        Atribuir a…<span className="block truncate font-normal text-muted-foreground">{s.titulo} · pessoas de {s.empresa_nome ?? "a empresa do serviço"}</span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      {erro ? <p className="px-2 py-1.5 text-xs text-muted-foreground">{codigoBmg(erro) === "BMG002" ? mensagemBmg(erro) : "Não foi possível ler as pessoas."}</p>
        : carregando && !dados ? <p className="px-2 py-1.5 text-xs text-muted-foreground">A carregar as pessoas…</p>
        : !pessoas.length ? <p className="px-2 py-1.5 text-xs text-muted-foreground">Sem pessoas ativas no RH desta empresa.</p>
        : pessoas.map((p) => {
          const destino: DadosDestino = { pessoa_id: p.pessoa_id, organization_id: s.organization_id, editar, nome: p.nome };
          const v = validarDestino(s, destino);
          const pct = Math.max(0, Math.min(100, Math.round(Number(p.carga_pct) || 0)));
          const horas = textoHorasTurnos(resumoSemana(blocos, p.pessoa_id, dias).reduce((a, d) => a + d.minutos, 0), p.horas_semanais);
          const avisos = avisosTurno(s, p, todosPorPessoa.get(p.pessoa_id) ?? []);
          const motivo = "motivo" in v ? (v.motivo === "mesmo" ? "Já está atribuído a esta pessoa." : TEXTO_DESTINO[v.motivo]) : null;
          return (
            <DropdownMenuItem key={p.pessoa_id} disabled={!v.ok} onSelect={() => pedir(s, destino)} className="items-start gap-2" data-testid="bmg-menu-pessoa">
              <Avatar nome={p.nome} empresa={s.empresa_nome} tamanho={26} className="mt-0.5 flex-none" />
              <span className="min-w-0 flex-1">
                <NomePessoa nome={p.nome} className="text-sm font-medium" />
                <span className="block text-[11px] tabular-nums text-muted-foreground">Carga {pct}%{horas ? ` · ${horas}` : ""}</span>
                {motivo ? <span className="block text-[11px] text-muted-foreground">{motivo}</span> : null}
                {avisos.map((a) => (
                  <span key={a} className="flex items-center gap-1 text-[11px] font-medium" style={{ color: "var(--bmg-warn)" }}>
                    <AlertTriangle className="h-3 w-3 flex-none" aria-hidden="true" />{a}
                  </span>
                ))}
              </span>
            </DropdownMenuItem>
          );
        })}
      {s.pessoa_id ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => pedir(s, { pessoa_id: null, nome: "Por atribuir" })} className="gap-2" data-testid="bmg-menu-por-atribuir">
            <UserX className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
            {s.tipo === "turno" ? "Deixar o turno vago" : "Deixar por atribuir"}
          </DropdownMenuItem>
        </>
      ) : null}
    </>
  );
}

/** 22/12: os avisos (não bloqueiam) de dar um turno a uma pessoa: fora do horário do RH e turnos dela que se sobrepõem. */
function avisosTurno(s: ServicoEquipa, p: Pick<PessoaEquipa, "horario" | "pessoa_id">, todos: readonly ServicoEquipa[]): string[] {
  if (s.tipo !== "turno" || s.pessoa_id === p.pessoa_id) return [];
  const out: string[] = [];
  if (turnoForaDoHorario(p.horario, s)) out.push("Fica fora do horário do RH");
  const n = turnosSobrepostos(todos.filter((t) => t.tipo === "turno").map((t) => ({ ...t, chave: chaveServico(t) })), { ...s, chave: chaveServico(s) }).length;
  if (n) out.push(`Sobrepõe-se a ${n} ${n === 1 ? "turno" : "turnos"} desta pessoa`);
  return out;
}

/* ------------------------------------------------------------------ por atribuir ------------------------------------------------------------------ */

function ColunaLivres({ servicos, total, vagos, filtrosAtivos, aoLimpar }: {
  servicos: readonly ServicoEquipa[]; total: number; vagos: number; filtrosAtivos: boolean; aoLimpar: () => void;
}) {
  const { arrastado } = useContext(CtxQuadro);
  const destino: DadosDestino = { pessoa_id: null, nome: "Por atribuir" };
  const valida = !arrastado || validarDestino(arrastado, destino).ok;
  const origem = !!arrastado && !arrastado.pessoa_id;
  const { setNodeRef, isOver } = useDroppable({ id: "livres", data: destino, disabled: !valida });
  const grupos = useMemo(() => agruparPorEdificio(servicos), [servicos]);
  return (
    <section ref={setNodeRef} aria-labelledby="quadro-livres"
      className={cn(
        "bmg-painel relative flex flex-col overflow-hidden transition-[opacity,box-shadow] duration-150 lg:sticky lg:top-4 lg:max-h-[calc(100vh-7rem)]",
        arrastado && !valida && !origem && "opacity-40 saturate-50",
        arrastado && valida && !origem && "shadow-[inset_0_0_0_2px_var(--bmg-a)]",
        isOver && valida && !origem && "shadow-[inset_0_0_0_3px_var(--bmg-a),var(--bmg-glow)]",
      )}
      data-testid="bmg-por-atribuir">
      <header className="relative overflow-hidden px-4 pb-3 pt-4" style={{ background: "var(--bmg-mesh)" }}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Fila</p>
        <h2 id="quadro-livres" className="flex items-center gap-2 text-lg font-semibold">
          Por atribuir
          <span className="bmg-num rounded-full px-2 py-px text-sm font-bold tabular-nums text-white" style={{ background: total ? "var(--bmg-warn)" : "var(--bmg-ok)" }}>{total}</span>
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {vagos ? <><UserX className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />{vagos} {vagos === 1 ? "turno vago" : "turnos vagos"} · </> : null}
          Arraste para uma pessoa para atribuir; largue aqui para tirar a pessoa.
        </p>
      </header>
      <div className="min-h-[140px] flex-1 space-y-3 overflow-y-auto p-3">
        {isOver && valida && !origem ? (
          <p className="rounded-xl border-2 border-dashed p-3 text-center text-xs font-semibold text-[color:var(--bmg-a-t)]" style={{ borderColor: "var(--bmg-a)" }}>
            Largar para deixar {arrastado?.tipo === "turno" ? "o turno vago" : "por atribuir"}
          </p>
        ) : null}
        {grupos.length ? grupos.map((g) => (
          <div key={g.edificio_id} className="space-y-1.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="truncate">{g.edificio_nome}</span>
              <span className="ml-auto tabular-nums">{g.servicos.length}</span>
            </h3>
            <ul className="space-y-1.5">{g.servicos.map((s) => <CartaoServico key={chaveServico(s)} s={s} />)}</ul>
          </div>
        )) : filtrosAtivos ? (
          <div className="grid place-items-center gap-1 py-8 text-center" data-testid="bmg-fila-vazia">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-muted text-muted-foreground">
              <Search className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-sm font-semibold">Nada com estes filtros</p>
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={aoLimpar}>Limpar os filtros</Button>
          </div>
        ) : (
          <div className="grid place-items-center gap-1 py-8 text-center" data-testid="bmg-fila-vazia">
            <span className="grid h-11 w-11 place-items-center rounded-full" style={{ background: "color-mix(in srgb, var(--bmg-ok) 14%, transparent)", color: "var(--bmg-ok)" }}>
              <Inbox className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-sm font-semibold">Tudo atribuído</p>
            <p className="text-xs text-muted-foreground">Não há serviços sem pessoa.</p>
          </div>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ empresas e pessoas ------------------------------------------------------------------ */

function FaixaEmpresa({ empresa, porPessoa, todosPorPessoa, blocos, dias, hoje, aoAtribuirServico, abertasDe }: {
  empresa: EmpresaEquipa;
  porPessoa: ReadonlyMap<string, ServicoEquipa[]>;
  todosPorPessoa: ReadonlyMap<string, ServicoEquipa[]>;
  blocos: readonly BlocoAgendaF4[];
  dias: readonly string[];
  hoje: string;
  aoAtribuirServico: (p: PessoaEquipa, empresa: EmpresaEquipa) => void;
  abertasDe?: (pessoa: string) => number;
}) {
  const { dados, carregando, erro, recarregar } = useEquipas(empresa.id);
  const { arrastado } = useContext(CtxQuadro);
  const pessoas = dados?.pessoas ?? [];
  const editar = !!dados?.permissoes?.editar;
  const outraEmpresa = !!arrastado && arrastado.organization_id !== empresa.id;
  const n = pessoas.reduce((a, p) => a + (porPessoa.get(p.pessoa_id)?.length ?? 0), 0);
  return (
    <section aria-label={`Equipa ${empresa.nome}`} className={cn("bmg-painel overflow-hidden transition-opacity duration-150", outraEmpresa && "opacity-40 saturate-50")}>
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5" style={{ borderColor: "var(--bmg-line)" }}>
        <ChipEmpresa nome={empresa.nome} />
        <span className="text-sm text-muted-foreground">{carregando || erro ? "" : `${pessoas.length} ${pessoas.length === 1 ? "pessoa" : "pessoas"} · ${n} ${n === 1 ? "serviço" : "serviços"}`}</span>
        {outraEmpresa ? <span className="ml-auto text-xs font-semibold text-muted-foreground">Outra empresa: não recebe este serviço</span> : null}
      </header>
      {erro && codigoBmg(erro) === "BMG002" ? <p className="p-4 text-sm text-muted-foreground">{mensagemBmg(erro)}</p>
        : erro ? <div className="p-4"><ErroLeitura erro={erro} aoTentar={() => recarregar()} /></div>
        : carregando ? <div className="p-4"><Carregando /></div>
        : !pessoas.length ? <p className="p-4 text-sm text-muted-foreground">Sem pessoas ativas no RH desta empresa.</p>
        : (
          <div className="overflow-x-auto">
            <ul className="flex gap-3 p-3" aria-label={`Pessoas de ${empresa.nome}`}>
              {pessoas.map((p, i) => (
                <ColunaPessoa key={p.pessoa_id} p={p} indice={i} empresa={empresa} editar={editar} servicos={porPessoa.get(p.pessoa_id) ?? []}
                  todos={todosPorPessoa.get(p.pessoa_id) ?? []} blocos={blocos} dias={dias} hoje={hoje} aoAtribuir={() => aoAtribuirServico(p, empresa)}
                  abertas={abertasDe ? abertasDe(p.pessoa_id) : 0} />
              ))}
            </ul>
          </div>
        )}
    </section>
  );
}

function ColunaPessoa({ p, indice, empresa, editar, servicos, todos, blocos, dias, hoje, aoAtribuir, abertas = 0 }: {
  p: PessoaEquipa; indice: number; empresa: EmpresaEquipa; editar: boolean; servicos: readonly ServicoEquipa[]; todos: readonly ServicoEquipa[];
  blocos: readonly BlocoAgendaF4[]; dias: readonly string[]; hoje: string; aoAtribuir: () => void;
  /** 22/12: ocorrências abertas com esta pessoa como responsável (0 = não se mostra). */
  abertas?: number;
}) {
  const { arrastado, filtrosAtivos } = useContext(CtxQuadro);
  const destino: DadosDestino = { pessoa_id: p.pessoa_id, organization_id: empresa.id, editar, nome: p.nome };
  const valida = !arrastado || validarDestino(arrastado, destino).ok;
  const origem = !!arrastado && arrastado.pessoa_id === p.pessoa_id;
  const { setNodeRef, isOver } = useDroppable({ id: `p|${p.pessoa_id}`, data: destino, disabled: !valida });
  const grupos = useMemo(() => agruparPorEdificio(servicos), [servicos]);
  const resumo = useMemo(() => resumoSemana(blocos, p.pessoa_id, dias), [blocos, p.pessoa_id, dias]);
  const validacoes = useMemo(() => validacoesPessoa(blocos, p.pessoa_id), [blocos, p.pessoa_id]);
  const alertas = useMemo(() => alertasPessoa(p.horario, todos), [p.horario, todos]);
  const pct = Math.max(0, Math.min(100, Math.round(Number(p.carga_pct) || 0)));
  const minutos = resumo.reduce((a, d) => a + d.minutos, 0);
  const horas = textoHorasTurnos(minutos, p.horas_semanais);
  const emAtraso = todos.filter((s) => s.atraso).length;
  /** 22/12: serviços da pessoa que os filtros escondem. */
  const escondidos = filtrosAtivos ? Math.max(0, todos.length - servicos.length) : 0;
  /** 22/12: ao passar com um turno por cima, os avisos (não bloqueiam): fora do horário do RH e sobreposições. */
  const avisosLargar = isOver && valida && !origem && arrastado ? avisosTurno(arrastado, p, todos) : [];
  return (
    <li ref={setNodeRef} aria-label={`${p.nome}: ${servicos.length} ${servicos.length === 1 ? "serviço" : "serviços"}`}
      className={cn(
        "bmg-cascata flex w-[272px] flex-none flex-col rounded-[var(--bmg-r-card)] border bg-card transition-[opacity,box-shadow,transform] duration-150",
        arrastado && !valida && !origem && "opacity-40 saturate-50",
        arrastado && valida && !origem && "border-dashed",
        isOver && valida && !origem && "-translate-y-0.5 shadow-[inset_0_0_0_2px_var(--bmg-a),var(--bmg-glow)]",
      )}
      style={{ borderColor: arrastado && valida && !origem ? "var(--bmg-a)" : "var(--bmg-line)", ["--i" as string]: Math.min(indice, 12) } as CSSProperties}
      data-testid="bmg-coluna-pessoa">
      <div className="space-y-2 border-b p-3" style={{ borderColor: "var(--bmg-line)" }}>
        <div className="flex items-center gap-2.5">
          <span className="relative grid flex-none place-items-center">
            <Anel pct={pct} tamanho={44} espessura={3.5} tom={pct >= 100 ? "alta" : pct >= CARGA_ALTA ? "media" : undefined} />
            <Avatar nome={p.nome} empresa={empresa.nome} tamanho={34} className="absolute" />
          </span>
          <span className="min-w-0 flex-1">
            <b className="block text-sm leading-tight"><NomePessoa nome={p.nome} /></b>
            <small className="block truncate text-[11px] text-muted-foreground">{p.cargo ?? "—"}</small>
            <small className="flex items-center gap-0.5 text-[11px] tabular-nums text-muted-foreground">
              <span className="min-w-0 truncate">Carga {pct}%{horas ? ` · ${horas}` : ""}</span>
              <BotaoExplicacao rotulo={`O que é a carga de ${p.nome}`} className="-my-1.5">
                <p>{TEXTO_CARGA}</p>
                <p className="mt-1.5">{TEXTO_HORAS}</p>
                <p className="mt-1.5 font-semibold tabular-nums">
                  {p.nome}: {p.blocos_semana} {p.blocos_semana === 1 ? "tarefa" : "tarefas"} esta semana = {pct}%{horas ? ` · ${horas}` : ""}{p.horas_semanais ? "" : " · sem horas de contrato no RH"}.
                </p>
              </BotaoExplicacao>
            </small>
          </span>
          {alertas.length ? (
            <BotaoExplicacao icone={AlertTriangle} tamanho={28} className="text-[color:var(--bmg-warn)] hover:text-[color:var(--bmg-warn)]" style={{ background: "var(--bmg-quente-f)" }}
              rotulo={`${alertas.length} ${alertas.length === 1 ? "aviso" : "avisos"} de ${p.nome}: ver`}>
              <p className="mb-1.5 font-semibold">{alertas.length === 1 ? "Aviso" : "Avisos"}</p>
              <ul className="space-y-1">{alertas.map((a, k) => <li key={k} className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-3 w-3 flex-none" style={{ color: "var(--bmg-warn)" }} aria-hidden="true" />{a.texto}</li>)}</ul>
            </BotaoExplicacao>
          ) : null}
        </div>
        {emAtraso || abertas ? (
          <div className="flex flex-wrap gap-1.5" data-testid="bmg-selos-pessoa">
            {emAtraso ? (
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-px text-[10.5px] font-bold" style={{ background: "var(--bmg-quente-f)", color: "var(--bmg-warn)" }}>
                <TriangleAlert className="h-3 w-3" aria-hidden="true" />{emAtraso} em atraso
              </span>
            ) : null}
            {abertas ? (
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-px text-[10.5px] font-semibold" style={{ background: "color-mix(in srgb, var(--bmg-bad) 10%, transparent)", color: "var(--bmg-bad)" }}>
                <Siren className="h-3 w-3" aria-hidden="true" />{abertas} {abertas === 1 ? "ocorrência aberta" : "ocorrências abertas"}
              </span>
            ) : null}
          </div>
        ) : null}
        <MiniSemana resumo={resumo} hoje={hoje} compacta />
        <ResumoValidacao v={validacoes} />
      </div>
      <div className="min-h-[96px] flex-1 space-y-2.5 p-2.5">
        {isOver && valida && !origem ? (
          <p className="rounded-xl border-2 border-dashed p-2 text-center text-xs font-semibold text-[color:var(--bmg-a-t)]" style={{ borderColor: "var(--bmg-a)" }}>
            Largar para atribuir a {p.primeiro_nome ?? p.nome}
          </p>
        ) : null}
        {avisosLargar.length ? (
          <ul className="space-y-0.5 rounded-lg px-2 py-1.5 text-[11px] font-medium" style={{ background: "var(--bmg-quente-f)", color: "var(--bmg-warn)" }} role="status" data-testid="bmg-aviso-largar">
            {avisosLargar.map((a) => <li key={a} className="flex items-center gap-1"><AlertTriangle className="h-3 w-3 flex-none" aria-hidden="true" />{a} (pode largar na mesma)</li>)}
          </ul>
        ) : null}
        {grupos.length ? grupos.map((g) => (
          <div key={g.edificio_id} className="space-y-1.5">
            <h4 className="flex items-center gap-1 truncate text-[11px] font-semibold text-muted-foreground"><Building2 className="h-3 w-3 flex-none" aria-hidden="true" />{g.edificio_nome}</h4>
            <ul className="space-y-1.5">{g.servicos.map((s) => <CartaoServico key={chaveServico(s)} s={s} />)}</ul>
          </div>
        )) : !(isOver && valida) ? (
          <p className="grid h-full min-h-[80px] place-items-center rounded-xl border border-dashed text-center text-xs text-muted-foreground" style={{ borderColor: "var(--bmg-line2)" }}>
            {escondidos ? <span data-testid="bmg-escondidos">{escondidos} {escondidos === 1 ? "escondido" : "escondidos"} pelos filtros</span>
              : <>Sem serviços{editar ? <><br />Arraste um para aqui</> : null}</>}
          </p>
        ) : null}
      </div>
      <div className="flex gap-1.5 border-t p-2" style={{ borderColor: "var(--bmg-line)" }}>
        {editar ? (
          <Button type="button" size="sm" variant="ghost" className="flex-1 gap-1.5 text-[color:var(--bmg-a-t)]" onClick={aoAtribuir}>
            <Plus className="h-4 w-4" aria-hidden="true" />Atribuir serviço<span className="sr-only"> a {p.nome}</span>
          </Button>
        ) : null}
        <Button asChild size="sm" variant="ghost" className={editar ? "px-2" : "flex-1 gap-1.5"}>
          <Link to={`/edificios/agenda?pessoa=${encodeURIComponent(p.pessoa_id)}`} aria-label={`Ver ${p.nome} na agenda`} title="Ver na agenda">
            <CalendarRange className="h-4 w-4" aria-hidden="true" />{editar ? null : "Ver na agenda"}
          </Link>
        </Button>
      </div>
    </li>
  );
}
