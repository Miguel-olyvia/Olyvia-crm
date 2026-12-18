// BMG-Services (18/12): o Quadro de distribuição das Equipas. À esquerda «Por atribuir» (serviços sem pessoa, por edifício; os
// turnos sem pessoa são «vagos»); à direita uma faixa por empresa com uma coluna por pessoa e os serviços dela, por edifício.
//  - Arrastar um serviço para uma pessoa = atribuir; entre pessoas = trocar; para «Por atribuir» = tirar a pessoa (turno fica vago).
//  - Só pessoas da empresa da linha (destinos inválidos esbatidos durante o arrasto); o servidor decide (bmg_atribuir_servico).
//  - Otimista com reposição se o servidor recusar; «Desfazer» no aviso e Ctrl+Z (pilha das últimas 20).
//  - Teclado (@dnd-kit): Espaço pega, setas saltam para a coluna mais próxima nessa direção, Espaço larga, Escape cancela.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragStartEvent, type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import {
  AlertTriangle, ArrowUpRight, Building2, CalendarRange, Inbox, Layers, Lock, Plus, Search, TriangleAlert, Undo2, UserX, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { destinoBloco } from "./regrasEquipas";
import {
  TEXTO_DESTINO, agruparPorEdificio, alertasPessoa, chaveServico, filtrarServicos, inversoAtribuicao, resumoSemana, textoAtribuicao, validacoesPessoa, validarDestino,
  type DestinoServico, type EmpresaEquipa, type Feita,
} from "./regrasDistribuicao";
import { CorpoServico, MiniSemana, ResumoValidacao, descreverServico } from "./pecasServico";

const MAX_HISTORICO = 20;
const editavel = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

interface DadosArrasto { servico: ServicoEquipa }
interface DadosDestino extends DestinoServico { nome: string }

interface Ctx {
  arrastado: ServicoEquipa | null;
  pendentes: ReadonlySet<string>;
}
const CtxQuadro = createContext<Ctx>({ arrastado: null, pendentes: new Set() });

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
}

export function QuadroDistribuicao({ empresas, servicos, orgEquipas, blocos, dias, hoje, aoAtribuirServico }: QuadroDistribuicaoProps) {
  const atribuir = useAtribuirServico(orgEquipas);
  const [tipo, setTipo] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [edificio, setEdificio] = useState("");
  const [pesquisa, setPesquisa] = useState("");
  const [arrastado, setArrastado] = useState<ServicoEquipa | null>(null);
  const [pendentes, setPendentes] = useState<ReadonlySet<string>>(new Set());
  const [historico, setHistorico] = useState<Feita[]>([]);
  const historicoRef = useRef(historico);
  historicoRef.current = historico;

  const filtrados = useMemo(() => filtrarServicos(servicos, { tipo, empresa, edificio, pesquisa }), [servicos, tipo, empresa, edificio, pesquisa]);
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
  const contagem = {
    livres: livres.length,
    vagos: livres.filter((s) => s.tipo === "turno").length,
    atribuidos: filtrados.length - livres.length,
    atraso: filtrados.filter((s) => s.atraso).length,
  };
  const filtrosAtivos = !!(tipo || empresa || edificio || pesquisa);
  const limpar = () => { setTipo(""); setEmpresa(""); setEdificio(""); setPesquisa(""); };
  const empresasVisiveis = empresa ? empresas.filter((e) => e.id === empresa) : empresas;

  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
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
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || editavel(e.target)) return;
      if (!historicoRef.current.length) return;
      e.preventDefault();
      desfazerRef.current();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  function aoComecar(ev: DragStartEvent) {
    const d = ev.active.data.current as DadosArrasto | undefined;
    if (d) setArrastado(d.servico);
  }
  function aoLargar(ev: DragEndEvent) {
    const d = ev.active.data.current as DadosArrasto | undefined;
    const destino = ev.over?.data.current as DadosDestino | undefined;
    setArrastado(null);
    if (!d || !destino) return;
    const v = validarDestino(d.servico, destino);
    if ("motivo" in v) {
      if (v.motivo !== "mesmo") toast({ title: "Não é possível largar aqui", description: TEXTO_DESTINO[v.motivo] });
      return;
    }
    gravar(d.servico, destino.pessoa_id, destino.pessoa_id ? destino.nome : null);
  }

  const anuncios: Announcements = {
    onDragStart: ({ active }) => `Pegou em ${(active.data.current as DadosArrasto | undefined)?.servico.titulo ?? "serviço"}. Setas para escolher a pessoa, Espaço para largar, Escape para cancelar.`,
    onDragOver: ({ over }) => (over ? `Por cima de ${(over.data.current as DadosDestino | undefined)?.nome ?? ""}.` : "Fora do quadro."),
    onDragEnd: ({ active, over }) => `${(active.data.current as DadosArrasto | undefined)?.servico.titulo ?? "Serviço"} largado${over ? ` em ${(over.data.current as DadosDestino | undefined)?.nome ?? ""}` : ""}.`,
    onDragCancel: ({ active }) => `Cancelado. ${(active.data.current as DadosArrasto | undefined)?.servico.titulo ?? "O serviço"} ficou onde estava.`,
  };

  return (
    <CtxQuadro.Provider value={{ arrastado, pendentes }}>
      <div className="space-y-4" data-testid="bmg-quadro-distribuicao">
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
            <Contador icone={Inbox} valor={contagem.livres} rotulo="por atribuir" tom={contagem.livres ? "var(--bmg-warn)" : undefined} />
            <Contador icone={Layers} valor={contagem.atribuidos} rotulo={contagem.atribuidos === 1 ? "atribuído" : "atribuídos"} />
            <Contador icone={TriangleAlert} valor={contagem.atraso} rotulo="em atraso" tom={contagem.atraso ? "var(--bmg-bad)" : undefined} />
            <Button type="button" variant="outline" size="sm" className="ml-1" onClick={() => desfazerFeita()} disabled={!historico.length}
              aria-keyshortcuts="Control+Z" title="Desfazer a última atribuição (Ctrl+Z)">
              <Undo2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Desfazer
            </Button>
          </span>
        </div>

        <DndContext sensors={sensores} collisionDetection={colisao} onDragStart={aoComecar} onDragEnd={aoLargar} onDragCancel={() => setArrastado(null)}
          accessibility={{
            announcements: anuncios,
            screenReaderInstructions: { draggable: "Para atribuir um serviço: Espaço pega, as setas escolhem a pessoa, Espaço larga e Escape cancela." },
          }}>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)]">
            <ColunaLivres servicos={livres} total={contagem.livres} vagos={contagem.vagos} />
            <div className="min-w-0 space-y-4">
              {empresasVisiveis.map((e) => (
                <FaixaEmpresa key={e.id} empresa={e} porPessoa={porPessoa} todosPorPessoa={todosPorPessoa} blocos={blocos} dias={dias} hoje={hoje}
                  aoAtribuirServico={aoAtribuirServico} />
              ))}
            </div>
          </div>
          <DragOverlay dropAnimation={null}>
            {arrastado ? <CorpoServico s={arrastado} comEdificio flutuante /> : null}
          </DragOverlay>
        </DndContext>
      </div>
    </CtxQuadro.Provider>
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

/* ------------------------------------------------------------------ cartão arrastável ------------------------------------------------------------------ */

function CartaoServico({ s, comEdificio = false }: { s: ServicoEquipa; comEdificio?: boolean }) {
  const { arrastado, pendentes } = useContext(CtxQuadro);
  const k = chaveServico(s);
  const pendente = pendentes.has(k);
  const pode = s.pode_atribuir && !pendente;
  const { setNodeRef, attributes, listeners } = useDraggable({ id: `s|${k}`, data: { servico: s } satisfies DadosArrasto, disabled: !pode });
  const emArrasto = arrastado ? chaveServico(arrastado) === k : false;
  const destino = destinoBloco({ tipo: s.tipo, ref_id: s.ref_id, edificio_id: s.edificio_id });
  return (
    <li className={cn("group relative transition-opacity", emArrasto && "opacity-30")} data-testid="bmg-servico">
      <div ref={setNodeRef} {...(pode ? attributes : {})} {...(pode ? listeners : {})} aria-label={descreverServico(s, comEdificio)} title={descreverServico(s, comEdificio)}
        aria-busy={pendente || undefined}
        className={cn("rounded-[12px] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          pode ? "cursor-grab touch-none hover:-translate-y-px active:cursor-grabbing" : "cursor-default")}>
        <CorpoServico s={s} comEdificio={comEdificio} pendente={pendente}
          direita={!s.pode_atribuir ? <Lock className="mt-1 h-3 w-3 flex-none text-muted-foreground" aria-hidden="true" /> : <span className="w-4 flex-none" />} />
      </div>
      {destino ? (
        <Link to={destino} aria-label={`Abrir a origem de ${s.titulo}`} title="Abrir a origem"
          className="absolute bottom-1 right-1 grid h-6 w-6 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-background hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)] group-hover:opacity-100">
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ por atribuir ------------------------------------------------------------------ */

function ColunaLivres({ servicos, total, vagos }: { servicos: readonly ServicoEquipa[]; total: number; vagos: number }) {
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
        )) : (
          <div className="grid place-items-center gap-1 py-8 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-full" style={{ background: "color-mix(in srgb, var(--bmg-ok) 14%, transparent)", color: "var(--bmg-ok)" }}>
              <Inbox className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-sm font-semibold">Tudo atribuído</p>
            <p className="text-xs text-muted-foreground">Não há serviços sem pessoa{total ? "" : " com estes filtros"}.</p>
          </div>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ empresas e pessoas ------------------------------------------------------------------ */

function FaixaEmpresa({ empresa, porPessoa, todosPorPessoa, blocos, dias, hoje, aoAtribuirServico }: {
  empresa: EmpresaEquipa;
  porPessoa: ReadonlyMap<string, ServicoEquipa[]>;
  todosPorPessoa: ReadonlyMap<string, ServicoEquipa[]>;
  blocos: readonly BlocoAgendaF4[];
  dias: readonly string[];
  hoje: string;
  aoAtribuirServico: (p: PessoaEquipa, empresa: EmpresaEquipa) => void;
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
                  todos={todosPorPessoa.get(p.pessoa_id) ?? []} blocos={blocos} dias={dias} hoje={hoje} aoAtribuir={() => aoAtribuirServico(p, empresa)} />
              ))}
            </ul>
          </div>
        )}
    </section>
  );
}

function ColunaPessoa({ p, indice, empresa, editar, servicos, todos, blocos, dias, hoje, aoAtribuir }: {
  p: PessoaEquipa; indice: number; empresa: EmpresaEquipa; editar: boolean; servicos: readonly ServicoEquipa[]; todos: readonly ServicoEquipa[];
  blocos: readonly BlocoAgendaF4[]; dias: readonly string[]; hoje: string; aoAtribuir: () => void;
}) {
  const { arrastado } = useContext(CtxQuadro);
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
            <Anel pct={pct} tamanho={44} espessura={3.5} tom={pct >= 100 ? "alta" : pct >= 80 ? "media" : undefined} />
            <Avatar nome={p.nome} empresa={empresa.nome} tamanho={34} className="absolute" />
          </span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-sm leading-tight">{p.nome}</b>
            <small className="block truncate text-[11px] text-muted-foreground">{p.cargo ?? "—"}</small>
            <small className="block text-[11px] tabular-nums text-muted-foreground">Carga {pct}%{minutos ? ` · ${Math.round(minutos / 60)} h de turnos` : ""}</small>
          </span>
          {alertas.length ? (
            <span className="grid h-7 w-7 flex-none place-items-center rounded-full" style={{ background: "var(--bmg-quente-f)", color: "var(--bmg-warn)" }}
              title={alertas.map((a) => a.texto).join("\n")} role="img" aria-label={`${alertas.length} ${alertas.length === 1 ? "aviso" : "avisos"}: ${alertas.map((a) => a.texto).join(" ")}`}>
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          ) : null}
        </div>
        <MiniSemana resumo={resumo} hoje={hoje} compacta />
        <ResumoValidacao v={validacoes} />
      </div>
      <div className="min-h-[96px] flex-1 space-y-2.5 p-2.5">
        {isOver && valida && !origem ? (
          <p className="rounded-xl border-2 border-dashed p-2 text-center text-xs font-semibold text-[color:var(--bmg-a-t)]" style={{ borderColor: "var(--bmg-a)" }}>
            Largar para atribuir a {p.primeiro_nome ?? p.nome}
          </p>
        ) : null}
        {grupos.length ? grupos.map((g) => (
          <div key={g.edificio_id} className="space-y-1.5">
            <h4 className="flex items-center gap-1 truncate text-[11px] font-semibold text-muted-foreground"><Building2 className="h-3 w-3 flex-none" aria-hidden="true" />{g.edificio_nome}</h4>
            <ul className="space-y-1.5">{g.servicos.map((s) => <CartaoServico key={chaveServico(s)} s={s} />)}</ul>
          </div>
        )) : !(isOver && valida) ? (
          <p className="grid h-full min-h-[80px] place-items-center rounded-xl border border-dashed text-center text-xs text-muted-foreground" style={{ borderColor: "var(--bmg-line2)" }}>
            Sem serviços{editar ? <><br />Arraste um para aqui</> : null}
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
