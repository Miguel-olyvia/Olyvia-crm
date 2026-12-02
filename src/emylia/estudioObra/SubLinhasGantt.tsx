// 2/12 (Rúben, 1050: «nestas tarefas, ter um drop down e ter a divisão: por exemplo a demolição leva X dias, abres o drop down e tens as
// divisões associadas à tarefa, cada uma com a sua duração e ajustável no Gantt»; «depois, opcionalmente, trazer as microtarefas para as
// destacar no drop down e poder ajustar no Gantt quando elas acontecem dentro do tempo da tarefa mãe»).
// As linhas por baixo de uma tarefa aberta no Gantt: uma por divisão da casa (a barra arrasta-se dentro da tarefa e a ponta muda os dias;
// passar do fim estica a tarefa-mãe) e, a pedido, uma por microtarefa (a barra arrasta-se para o dia em que acontece). Duplo clique numa
// barra repõe-na (volta a seguir as horas). Teclado: setas mexem um dia; Shift + setas mudam os dias.
import { Fragment, useRef, useState, type KeyboardEvent, type PointerEvent as RPE, type ReactNode } from "react";
import { ChevronDown, Clock, CornerDownRight, GripVertical, Home, Hourglass, ListChecks, Plus, UserRound, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { nfmt, TECS, type AreaTarefa, type Plano } from "../motor";
import { OpcoesTecnicos, opcaoDe, primeiroNome, quemPorEquipas, tecsDaOpcao } from "../equipa/OpcoesTecnicos";
import { grupoDe } from "../equipa/equipasObra";
import { AvatarTec } from "../AcompanhamentoObra";
import { COR_FASE } from "../fasesObra";
import { diasDasMicro, diasDeTrabalhoDaMicro, duracaoDaMicro, type MudancaMicro } from "../microtarefas";
import { diasDasAreas, type MedidasDaArea } from "../casa/areasDaTarefa";

const SUB = 36, ALTO = 22;
const diasTxt = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;
const ABRIR = "__abrir";

/** 2/12 (Rúben: «atribuir técnicos (por equipa ou subequipa)» direto na lista do Gantt): um botão pequeno com uma lista por baixo
 *  (a lista do telemóvel/browser): o técnico da tarefa, juntar ou tirar alguém, uma pessoa, ou uma equipa inteira (ou a de um responsável). */
function QuemFazLista({ tecs, tecTarefa, nome, escolher, abrir }: { tecs: readonly string[]; tecTarefa?: string | null; nome: string; escolher: (tecs: string[]) => void; abrir?: () => void }) {
  const valor = opcaoDe(tecs) ?? "varios";
  const mais = [...new Set(tecs.flatMap((x) => grupoDe(x)))].filter((x) => !tecs.includes(x));
  const donoN = tecTarefa ? TECS.find((x) => x.id === tecTarefa)?.n : null;
  return (
    <label className={cn("relative flex h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center rounded-full px-0.5 hover:bg-muted hover:text-foreground focus-within:ring-2 focus-within:ring-primary",
      tecs.length ? "text-primary" : "text-muted-foreground")} title={tecs.length ? `Quem faz: ${quemPorEquipas(tecs)}` : "Quem faz (o técnico da tarefa)"}>
      {/* 2/12 (Rúben: «o ícone com o nome do técnico»): as iniciais de quem faz */}
      {tecs.length ? (
        <span className="flex items-center">
          {tecs.slice(0, 3).map((x, j) => <span key={x} className={j ? "-ml-2" : ""}><AvatarTec id={x} tam="h-6 w-6" /></span>)}
          {tecs.length > 3 && <span className="-ml-2 grid h-6 w-6 place-items-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground ring-2 ring-card">+{tecs.length - 3}</span>}
        </span>
      ) : <UserRound className="h-3.5 w-3.5" aria-hidden="true" />}
      <select aria-label={`Quem faz ${nome}`} value={valor} className="absolute inset-0 cursor-pointer opacity-0"
        onChange={(e) => {
          const v = e.target.value;
          if (v === ABRIR) { abrir?.(); return; }
          if (v === "varios") return;
          if (v.startsWith("add:")) escolher([...tecs, v.slice(4)]);
          else if (v.startsWith("rm:")) escolher(tecs.filter((x) => x !== v.slice(3)));
          else escolher(tecsDaOpcao(v));
        }}>
        <option value="">{donoN ? `${donoN} (o técnico da tarefa)` : "O técnico da tarefa"}</option>
        {valor === "varios" && <option value="varios" disabled>Agora: {quemPorEquipas(tecs)}</option>}
        {tecs.length > 0 && mais.length > 0 && <optgroup label="Juntar mais alguém">{mais.map((x) => <option key={x} value={`add:${x}`}>+ {TECS.find((y) => y.id === x)?.n ?? x}</option>)}</optgroup>}
        {tecs.length > 1 && <optgroup label="Tirar">{tecs.map((x) => <option key={x} value={`rm:${x}`}>− {primeiroNome(x)}</option>)}</optgroup>}
        <OpcoesTecnicos />
        {abrir && <option value={ABRIR}>Mais opções (horas, pontos)…</option>}
      </select>
    </label>
  );
}

export function SubLinhasGantt({ p, ti, col: COL, nDias, rotulo, largura, fundo, medidas, podeDetalhar, podeEsticarMae, areas, esticarMae, diaMicro, ordemAreas, moverMicro, abrir, comMicro, trocarMicro, tirarMicro, juntarMicro, quemMicro, quemArea, mudarMicro }: {
  p: Plano; ti: number; col: number; nDias: number; rotulo: string; largura?: { width: number }; fundo: () => ReactNode; medidas: readonly MedidasDaArea[];
  podeDetalhar: boolean; podeEsticarMae: boolean; areas: (ti: number, L: AreaTarefa[]) => void; esticarMae: (ti: number, dur: number) => void;
  diaMicro: (ti: number, id: number, dia: number | null) => void; abrir: (ti: number) => void; comMicro: boolean; trocarMicro: () => void;
  /** 2/12 (Rúben: «drag and drop»): a ordem das divisões e das microtarefas */ ordemAreas?: (ti: number, L: AreaTarefa[]) => void; moverMicro?: (ti: number, id: number, para: number) => void;
  /** 2/12 (Rúben: «permitir remover diretamente aqui microtarefas e adicionar»; «e também atribuir técnicos (por equipa ou subequipa)») */
  tirarMicro?: (ti: number, id: number) => void; juntarMicro?: (ti: number, n: string, area?: string) => void;
  quemMicro?: (ti: number, id: number, tecs: string[]) => void; quemArea?: (ti: number, area: string, tecs: string[]) => void;
  /** 2/12 (Rúben: «permitir aqui diretamente meter tempo de espera, tempo da tarefa e alterar o nome») */ mudarMicro?: (ti: number, m: MudancaMicro) => void;
}) {
  const t = p.tasks[ti], D = Math.max(1, Math.round(t.dur || 1)), cor = COR_FASE[t.fase ?? 1];
  const A = diasDasAreas(t, medidas);
  const L = t.micro ?? [];
  const diaDe = diasDasMicro(t, L);
  const [ar, setAr] = useState<{ k: string; tipo: "mover" | "durar"; x0: number; dx: number } | null>(null);
  // 2/12 (Rúben: «cada uma das áreas fica com as microtarefas, com dropdown para esconder e mostrar»): as áreas com as microtarefas à vista
  const [microsDe, setMicrosDe] = useState<ReadonlySet<string>>(new Set());
  const comArea = L.some((m) => m.area);
  const soltas = comArea ? L.filter((m) => !m.area) : L;
  const arRef = useRef<typeof ar>(null);
  const largouEm = useRef(0);
  // 2/12 (Rúben: «permitir aqui diretamente meter tempo de espera, tempo da tarefa e alterar o nome»): o campo a editar numa microtarefa
  const [ed, setEd] = useState<{ id: number; campo: "n" | "h" | "e"; v: string } | null>(null);
  const gravarEd = () => {
    const e = ed;
    setEd(null);
    if (!e || !mudarMicro) return;
    if (e.campo === "n") { const n = e.v.replace(/\s+/g, " ").trim(); if (n) mudarMicro(ti, { k: "mudar", id: e.id, n }); return; }
    const x = Number(e.v.replace(",", "."));
    if (!Number.isFinite(x) || x < 0) return;
    mudarMicro(ti, e.campo === "h" ? { k: "horas", id: e.id, h: x } : { k: "espera", id: e.id, dias: Math.round(x) });
  };
  const campoEd = (rotulo: string, largura: string, modo: "text" | "decimal" | "numeric", sufixo?: string) => ed && (
    <span className="flex min-w-0 items-center gap-1">
      <input autoFocus value={ed.v} inputMode={modo} aria-label={rotulo} onChange={(e) => setEd({ ...ed, v: e.target.value })} onBlur={gravarEd}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); gravarEd(); } else if (e.key === "Escape") { e.preventDefault(); setEd(null); } }}
        onFocus={(e) => e.currentTarget.select()}
        className={cn("h-6 min-w-0 rounded border border-primary/50 bg-background px-1.5 text-[12px] tabular-nums", largura)} />
      {sufixo && <span className="shrink-0 text-[11px] text-muted-foreground">{sufixo}</span>}
    </span>
  );
  // 2/12: juntar uma microtarefa a uma divisão (o nome) ou às «outras» ("")
  const [novaEm, setNovaEm] = useState<string | null>(null);
  const [novaN, setNovaN] = useState("");
  const marcadas = new Set(t.exec?.passos ?? []);
  const acabada = t.exec?.estado === "feita" || t.exec?.estado === "validada";
  const mexeLista = podeDetalhar && !acabada;
  const gravarNova = () => {
    const n = novaN.trim();
    if (n && novaEm != null) juntarMicro?.(ti, n, novaEm || undefined);
    setNovaN("");
  };
  const juntarEm = (area: string) => {
    setNovaEm(area); setNovaN("");
    if (area) setMicrosDe((S) => new Set(S).add(area));
    else if (!comMicro) trocarMicro();
  };
  const botaoMais = (area: string, nomeA: string) => mexeLista && juntarMicro ? (
    <button type="button" onClick={() => juntarEm(area)} aria-label={`Juntar uma microtarefa a ${nomeA}`} title="Juntar uma microtarefa"
      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  ) : null;

  // 2/12 (Rúben: «drag and drop»): arrastar as divisões (e as microtarefas dentro de cada uma) para cima e para baixo muda a ordem.
  // grupo: "areas", ou "m:" + a divisão das microtarefas ("m:" sozinho: as que não são de nenhuma)
  const caixa = useRef<HTMLDivElement>(null);
  const [ord, setOrd] = useState<{ grupo: string; de: number; dy: number; alvo: number } | null>(null);
  const ordRef = useRef<{ grupo: string; de: number; y0: number; meios: number[] } | null>(null);
  const daOrdem = (grupo: string) => (grupo === "areas" ? (t.areas ?? []).length : L.filter((m) => (m.area ?? "") === grupo.slice(2)).length);
  const podeOrdem = (grupo: string) => podeDetalhar && daOrdem(grupo) > 1 && (grupo === "areas" ? !!ordemAreas : !!moverMicro);
  const aplicarOrdem = (grupo: string, de: number, para: number) => {
    if (de === para) return;
    if (grupo === "areas") {
      const N = [...(t.areas ?? [])], [x] = N.splice(de, 1);
      N.splice(para, 0, x);
      ordemAreas?.(ti, N);
      return;
    }
    const lista = L.filter((m) => (m.area ?? "") === grupo.slice(2)), alvo = lista[para];
    if (lista[de] && alvo) moverMicro?.(ti, lista[de].id, L.findIndex((m) => m.id === alvo.id));
  };
  const pegarOrdem = (e: RPE, grupo: string, i: number) => {
    e.stopPropagation(); e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* sem captura */ }
    const linhas = [...(caixa.current?.querySelectorAll<HTMLElement>("[data-ord]") ?? [])].filter((x) => x.dataset.ord === grupo);
    ordRef.current = { grupo, de: i, y0: e.clientY, meios: linhas.map((x) => { const b = x.getBoundingClientRect(); return b.top + b.height / 2; }) };
    setOrd({ grupo, de: i, dy: 0, alvo: i });
  };
  const alvoDe = (o: NonNullable<typeof ordRef.current>, y: number) => {
    const aqui = (o.meios[o.de] ?? o.y0) + (y - o.y0);
    let k = o.de, melhor = Infinity;
    o.meios.forEach((m, j) => { const d = Math.abs(m - aqui); if (d < melhor) { melhor = d; k = j; } });
    return k;
  };
  const arrastarOrdem = (e: RPE) => {
    const o = ordRef.current;
    if (!o) return;
    e.stopPropagation();
    setOrd({ grupo: o.grupo, de: o.de, dy: e.clientY - o.y0, alvo: alvoDe(o, e.clientY) });
  };
  const largarOrdem = (e: RPE) => {
    const o = ordRef.current;
    ordRef.current = null; setOrd(null);
    if (!o) return;
    e.stopPropagation();
    aplicarOrdem(o.grupo, o.de, alvoDe(o, e.clientY));
  };
  const teclaOrdem = (e: KeyboardEvent, grupo: string, i: number) => {
    const s = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!s) return;
    e.preventDefault();
    const para = i + s;
    if (para >= 0 && para < daOrdem(grupo)) aplicarOrdem(grupo, i, para);
  };
  const pegador = (grupo: string, i: number, nome: string) => podeOrdem(grupo) ? (
    <button type="button" aria-label={`Mudar a ordem de ${nome}: lugar ${i + 1} de ${daOrdem(grupo)}. Setas para cima e para baixo para mudar.`}
      title="Arraste para mudar a ordem"
      onPointerDown={(e) => pegarOrdem(e, grupo, i)} onPointerMove={arrastarOrdem} onPointerUp={largarOrdem} onPointerCancel={() => { ordRef.current = null; setOrd(null); }}
      onKeyDown={(e) => teclaOrdem(e, grupo, i)}
      className={cn("-ml-1 grid h-8 w-6 shrink-0 touch-none place-items-center rounded text-muted-foreground/60 hover:bg-muted hover:text-foreground focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        ord?.grupo === grupo && ord.de === i ? "cursor-grabbing" : "cursor-grab")}>
      <GripVertical className="h-4 w-4" aria-hidden="true" />
    </button>
  ) : undefined;

  const gravarArea = (i: number, de: number, dias: number) => {
    let dd = Math.max(1, dias);
    if (de + dd > D) {
      if (podeEsticarMae) esticarMae(ti, de + dd);
      else dd = Math.max(1, D - de);
    }
    const novo = (t.areas ?? []).map((a, j): AreaTarefa => (j === i ? { ...a, de, dias: dd } : a));
    areas(ti, novo);
  };
  const reporArea = (i: number) => areas(ti, (t.areas ?? []).map((a, j) => { if (j !== i) return a; const { de: _d, dias: _n, ...resto } = a; return resto; }));
  const pegar = (e: RPE, k: string, tipo: "mover" | "durar") => {
    if (!podeDetalhar) return;
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* sem captura */ }
    const v = { k, tipo, x0: e.clientX, dx: 0 };
    arRef.current = v; setAr(v);
  };
  const mexer = (e: RPE) => {
    const v = arRef.current;
    if (!v) return;
    e.stopPropagation();
    const n = { ...v, dx: e.clientX - v.x0 };
    arRef.current = n; setAr(n);
  };
  const largar = (e: RPE) => {
    const v = arRef.current;
    arRef.current = null; setAr(null);
    if (!v) return;
    e.stopPropagation();
    const passos = Math.round((e.clientX - v.x0) / COL);
    if (!passos) return;
    largouEm.current = Date.now();
    const [tipo, idx] = v.k.split(":"), i = Number(idx);
    if (tipo === "a") {
      const a = A[i];
      if (v.tipo === "mover") gravarArea(i, Math.max(0, Math.min(D - a.dias, a.de + passos)), a.dias);
      else gravarArea(i, a.de, a.dias + passos);
    } else {
      const d0 = diaDe.get(i) ?? 0;
      diaMicro(ti, i, Math.max(0, Math.min(D - 1, d0 + passos)));
    }
  };
  const teclaArea = (e: KeyboardEvent, i: number) => {
    const s = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!s || !podeDetalhar) return;
    e.preventDefault();
    const a = A[i];
    if (e.shiftKey) gravarArea(i, a.de, a.dias + s);
    else gravarArea(i, Math.max(0, Math.min(D - a.dias, a.de + s)), a.dias);
  };
  const teclaMicro = (e: KeyboardEvent, id: number) => {
    const s = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!s || !podeDetalhar) return;
    e.preventDefault();
    diaMicro(ti, id, Math.max(0, Math.min(D - 1, (diaDe.get(id) ?? 0) + s)));
  };
  const desvio = (k: string, tipo: "mover" | "durar") => (ar && ar.k === k && ar.tipo === tipo ? Math.round(ar.dx / COL) : 0);

  const nome = (conteudo: ReactNode, titulo?: string, pega?: ReactNode) => (
    <div className={cn("sticky left-0 z-10 flex shrink-0 items-center gap-1.5 bg-card pl-7 pr-3 text-left sm:pl-12 sm:pr-4", rotulo)} style={largura} title={titulo}>
      {pega ?? <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />}{conteudo}
    </div>
  );
  const linha = (key: string, esquerda: ReactNode, barra: ReactNode, titulo?: string, o?: { grupo: string; i: number; nome: string }) => {
    const aqui = !!o && ord?.grupo === o.grupo && ord.de === o.i, alvo = !!o && !aqui && ord?.grupo === o.grupo && ord.alvo === o.i;
    return (
      <div key={key} data-ord={o?.grupo} className={cn("group/sub flex border-b",
        key.startsWith("a:") ? "border-t border-border bg-muted/40" : "border-dashed border-border/70 bg-card", aqui && "relative z-30 bg-card shadow-lg ring-2 ring-primary/40",
        alvo && (ord!.alvo > ord!.de ? "shadow-[inset_0_-3px_0_hsl(var(--primary))]" : "shadow-[inset_0_3px_0_hsl(var(--primary))]"))}
        style={aqui ? { transform: `translateY(${ord!.dy}px)` } : undefined}>
        {nome(esquerda, titulo, o ? pegador(o.grupo, o.i, o.nome) : undefined)}
        <div className="relative" style={{ width: nDias * COL, height: SUB }}>{fundo()}{barra}</div>
      </div>
    );
  };
  // o contorno da tarefa-mãe nas linhas de baixo (para se ver o tempo dela)
  const mae = <div aria-hidden="true" className="absolute inset-y-1 rounded-md border border-dashed" style={{ left: t.dia * COL + 1, width: D * COL - 2, borderColor: cor, background: `color-mix(in srgb, ${cor} 6%, transparent)` }} />;

  const linhaMicro = (m: (typeof L)[number], j: number, lista: readonly (typeof L)[number][], fundo2 = false) => {
    const k = `m:${m.id}`, d0 = diaDe.get(m.id) ?? 0, dm = desvio(k, "mover");
    // ocupa até ao dia da seguinte (da mesma lista) que começa noutro dia (pelo menos um dia)
    const prox = lista.slice(j + 1).map((x) => diaDe.get(x.id) ?? d0).find((x) => x > d0);
    // 2/12 (Rúben: «ao esperar dois dias, deve criar um espaço temporal para as próximas»): com espera, a barra é o trabalho e,
    // a seguir, os dias de espera às riscas (as seguintes começam depois)
    const trab = m.dias ? diasDeTrabalhoDaMicro(m) : 0;
    const len = m.dias ? Math.max(trab ? 1 : 0, Math.min(D - d0, trab)) : Math.max(1, (prox ?? d0 + 1) - d0);
    const esp = m.dias ? Math.max(0, Math.min(D - d0 - len, m.dias)) : 0;
    const de = Math.max(0, d0 + dm), h = duracaoDaMicro(m);
    // 2/12 (Rúben: «no Gantt, à esquerda, identificar a equipa e o nome dos técnicos atribuídos»)
    const quem = m.tecs?.length ? quemPorEquipas(m.tecs) : "";
    const txt = `${m.n}: dia ${d0 + 1} da tarefa${h > 0 ? `, ${nfmt(Math.round(h * 100) / 100)} h` : ""}${m.dias ? `, ${diasTxt(m.dias)} de espera` : ""}${quem ? `, ${quem}` : ""}`;
    const feita = marcadas.has(m.id), edita = mexeLista && !feita && !!mudarMicro;
    return linha(k, (
      <span className="flex min-w-0 flex-1 items-center gap-0.5">
        <span className={cn("min-w-0 flex-1", fundo2 ? "ml-1 self-stretch border-l-2 pl-3 flex flex-col justify-center" : "")} style={fundo2 ? { borderColor: `color-mix(in srgb, ${cor} 40%, transparent)` } : undefined}>
          {ed?.id === m.id && ed.campo === "n" ? campoEd(`Nome de «${m.n}»`, "w-full", "text")
            : edita ? <button type="button" onClick={() => setEd({ id: m.id, campo: "n", v: m.n })} title="Mudar o nome" className="block max-w-full truncate text-left text-[12px] hover:underline">{m.n}</button>
            : <span className={cn("block truncate text-[12px]", feita && "text-muted-foreground line-through")}>{m.n}</span>}
          {ed?.id === m.id && ed.campo === "h" ? campoEd(`Horas de «${m.n}» nesta obra`, "w-14", "decimal", "h")
            : ed?.id === m.id && ed.campo === "e" ? campoEd(`Dias de espera de «${m.n}» nesta obra`, "w-12", "numeric", "dias de espera")
            : edita ? (
              <span className="flex min-w-0 items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
                <span className="shrink-0">dia {d0 + 1}</span>
                <button type="button" onClick={() => setEd({ id: m.id, campo: "h", v: m.h != null ? String(m.h).replace(".", ",") : "" })} title="Duração: as horas de trabalho, só nesta obra"
                  aria-label={`Duração de «${m.n}»: ${m.h != null ? nfmt(m.h) : "sem"} h. Mudar`}
                  className={cn("inline-flex shrink-0 items-center gap-0.5 rounded px-0.5 hover:bg-muted hover:text-foreground", m.hBase != null && "font-medium text-primary")}>
                  <Clock className="h-3 w-3" aria-hidden="true" />{m.h != null ? `${nfmt(Math.round(m.h * 100) / 100)} h` : "horas"}{m.tecs && m.tecs.length > 1 && h > 0 ? ` ÷ ${m.tecs.length}` : ""}
                </button>
                <button type="button" onClick={() => setEd({ id: m.id, campo: "e", v: String(m.dias ?? 0) })} title="Espera depois desta microtarefa (secagem, cura), em dias, só nesta obra"
                  aria-label={`${m.dias ? `Espera de ${diasTxt(m.dias)}` : "Sem espera"} em «${m.n}». Mudar`}
                  className={cn("inline-flex shrink-0 items-center gap-0.5 rounded px-0.5 hover:bg-muted hover:text-foreground", m.dias ? "text-primary" : "")}>
                  <Hourglass className="h-3 w-3" aria-hidden="true" />{m.dias ? `espera ${diasTxt(m.dias)}` : "sem espera"}
                </button>
                {quem && <span className="min-w-0 truncate" title={quem}>· {quem}</span>}
              </span>
            ) : <span className="block truncate text-[11px] tabular-nums text-muted-foreground" title={quem || undefined}>dia {d0 + 1}{h > 0 ? ` · ${nfmt(Math.round(h * 100) / 100)} h` : ""}{m.dias ? ` · espera ${diasTxt(m.dias)}` : ""}{quem ? ` · ${quem}` : ""}{m.dia != null ? " · à mão" : ""}</span>}
        </span>
        {mexeLista && !feita && (quemMicro || tirarMicro) && (
          <span className={cn("flex shrink-0 items-center", !m.tecs?.length && "opacity-0 focus-within:opacity-100 group-hover/sub:opacity-100 [@media(hover:none)]:opacity-100")}>
            {quemMicro && <QuemFazLista tecs={m.tecs ?? []} tecTarefa={t.tec} nome={`«${m.n}»`} escolher={(x) => quemMicro(ti, m.id, x)} abrir={() => abrir(ti)} />}
            {tirarMicro && (
              <button type="button" onClick={() => tirarMicro(ti, m.id)} aria-label={`Tirar «${m.n}»`} title="Tirar esta microtarefa"
                className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground opacity-0 hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary group-hover/sub:opacity-100 [@media(hover:none)]:opacity-100">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </span>
        )}
      </span>
    ), (
      <>
        {mae}
        <button type="button" aria-label={`${txt}. ${podeDetalhar ? "Setas mudam o dia; duplo clique volta ao dia pelas horas." : ""}`} title={`${txt}${m.dia != null ? " (posta à mão; duplo clique repõe)" : ""}`}
          onPointerDown={(e) => pegar(e, k, "mover")} onKeyDown={(e) => teclaMicro(e, m.id)}
          onClick={() => { if (Date.now() - largouEm.current > 350) abrir(ti); }}
          onDoubleClick={() => { if (podeDetalhar && m.dia != null) diaMicro(ti, m.id, null); }}
          className={cn("absolute z-[2] touch-none overflow-hidden whitespace-nowrap rounded-md border px-1.5 text-left text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground",
            podeDetalhar ? "cursor-grab active:cursor-grabbing" : "cursor-pointer")}
          style={{ left: (t.dia + de) * COL + 3, width: Math.max(10, len * COL - 6), top: (SUB - 20) / 2, height: 20, borderColor: cor, color: "hsl(var(--foreground))", backgroundColor: `color-mix(in srgb, ${cor} 18%, hsl(var(--card)))`,
            ...(len ? {} : { display: "none" }) }}>
          {len * COL > 60 ? m.n : ""}
        </button>
        {esp > 0 && (
          <span aria-hidden="true" title={`Espera de ${diasTxt(m.dias!)} depois de «${m.n}»`}
            className="pointer-events-none absolute z-[1] flex items-center gap-1 overflow-hidden whitespace-nowrap rounded-md border border-dashed px-1.5 text-[11px] font-medium text-muted-foreground"
            style={{ left: (t.dia + de + len) * COL + 3, width: Math.max(10, esp * COL - 6), top: (SUB - 20) / 2, height: 20, borderColor: cor,
              background: `repeating-linear-gradient(135deg, color-mix(in srgb, ${cor} 22%, transparent) 0 4px, transparent 4px 8px), hsl(var(--card))` }}>
            {esp * COL > 34 && <Hourglass className="h-3 w-3 shrink-0" />}{esp * COL > 90 ? `espera ${diasTxt(m.dias!)}` : ""}
          </span>
        )}
      </>
    ), txt, { grupo: `m:${m.area ?? ""}`, i: j, nome: m.n });
  };

  const linhaNova = (area: string) => novaEm === area && mexeLista && juntarMicro ? linha(`nova:${area}`, (
    <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); gravarNova(); }}>
      <input autoFocus value={novaN} onChange={(e) => setNovaN(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setNovaEm(null); setNovaN(""); } }}
        onBlur={() => { if (!novaN.trim()) setNovaEm(null); }} placeholder="Nova microtarefa…" aria-label={`Nome da microtarefa nova${area ? ` em ${area}` : ""}`}
        className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-[12px]" />
      <button type="submit" disabled={!novaN.trim()} aria-label="Juntar" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>
    </form>
  ), mae) : null;

  return (
    <div ref={caixa} role="group" aria-label={`Divisões e microtarefas de ${t.nomeObra ?? t.nome}`} onPointerMove={mexer} onPointerUp={largar} onPointerCancel={() => { arRef.current = null; setAr(null); }}>
      {A.length ? A.map((a, i) => {
        const k = `a:${i}`, dm = desvio(k, "mover"), dd = desvio(k, "durar");
        const de = Math.max(0, a.de + dm), dias = Math.max(1, a.dias + dd), md = medidas.find((m) => m.nome === a.nome);
        const ar0 = t.areas?.[i];
        const m2 = ar0?.m2 ?? md?.chao ?? null;
        const txt = `${a.nome}: ${diasTxt(a.dias)}${a.h > 0 ? `, ${nfmt(a.h)} h` : ""}${m2 != null ? `, ${nfmt(Math.round(m2 * 10) / 10)} m²` : ""}`;
        const minhas = comArea ? L.filter((m) => m.area === a.nome) : [], abertas = microsDe.has(a.nome);
        // 2/12: quem faz a divisão, pelas equipas (quando há microtarefas com pessoas escolhidas)
        const quemA = [...new Set(minhas.flatMap((m) => m.tecs ?? []))], quemTxt = quemA.length ? quemPorEquipas(quemA) : "";
        return <Fragment key={k}>{linha(k, (
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${cor} 16%, transparent)`, color: cor }}><Home className="h-3.5 w-3.5" /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{a.nome}</span>
              <span className="block truncate text-[11px] tabular-nums text-muted-foreground" title={quemTxt || undefined}>{diasTxt(a.dias)}{a.h > 0 ? ` · ${nfmt(a.h)} h` : ""}{m2 != null ? ` · ${nfmt(Math.round(m2 * 10) / 10)} m²` : ""}{quemTxt ? ` · ${quemTxt}` : ""}</span></span>
            {mexeLista && minhas.length > 0 && quemArea && (
              <span className={cn("shrink-0", !quemA.length && "opacity-0 focus-within:opacity-100 group-hover/sub:opacity-100 [@media(hover:none)]:opacity-100")}>
                <QuemFazLista tecs={minhas.every((m) => JSON.stringify(m.tecs ?? []) === JSON.stringify(minhas[0].tecs ?? [])) ? minhas[0].tecs ?? [] : quemA}
                  tecTarefa={t.tec} nome={`${a.nome} (todas as microtarefas)`} escolher={(x) => quemArea(ti, a.nome, x)} abrir={() => abrir(ti)} />
              </span>
            )}
            {comArea && <span className="shrink-0 opacity-0 focus-within:opacity-100 group-hover/sub:opacity-100 [@media(hover:none)]:opacity-100">{botaoMais(a.nome, a.nome)}</span>}
            {minhas.length > 0 && (
              <button type="button" aria-expanded={abertas} onClick={() => setMicrosDe((S) => { const n = new Set(S); if (n.has(a.nome)) n.delete(a.nome); else n.add(a.nome); return n; })}
                aria-label={`${abertas ? "Esconder" : "Mostrar"} as ${minhas.length} microtarefas de ${a.nome}`} title={`${minhas.length} microtarefas`}
                className="flex h-8 shrink-0 items-center gap-0.5 rounded-full px-1.5 text-[11px] font-semibold tabular-nums text-muted-foreground hover:bg-muted hover:text-foreground">
                <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />{minhas.length}<ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !abertas && "-rotate-90")} aria-hidden="true" />
              </button>
            )}
          </span>
        ), (
          <>
            {mae}
            <button type="button" aria-label={`${txt}. Dia ${a.de + 1} a ${a.de + a.dias} da tarefa. ${podeDetalhar ? "Setas mexem um dia; Shift e setas mudam os dias; duplo clique repõe." : ""}`}
              title={`${txt}${a.mao ? " (posta à mão; duplo clique repõe)" : ""}`}
              onPointerDown={(e) => pegar(e, k, "mover")} onKeyDown={(e) => teclaArea(e, i)}
              onClick={() => { if (Date.now() - largouEm.current > 350) abrir(ti); }}
              onDoubleClick={() => { if (podeDetalhar && a.mao) reporArea(i); }}
              className={cn("absolute z-[2] flex touch-none items-center gap-1 overflow-hidden whitespace-nowrap rounded-md px-1.5 text-[11px] font-semibold text-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground",
                podeDetalhar ? "cursor-grab active:cursor-grabbing" : "cursor-pointer", ar?.k === k && "ring-2 ring-foreground/60")}
              style={{ left: (t.dia + de) * COL + 2, width: Math.max(10, dias * COL - 4), top: (SUB - ALTO) / 2, height: ALTO, background: cor, opacity: a.mao ? 1 : 0.82 }}>
              <Home className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{dias * COL > 70 ? a.nome : ""}</span>
              {podeDetalhar && <span aria-hidden="true" onPointerDown={(e) => pegar(e, k, "durar")} className="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize hover:bg-white/30" />}
            </button>
            {(dm !== 0 || dd !== 0) && <span aria-hidden="true" className="pointer-events-none absolute z-[3] whitespace-nowrap rounded bg-foreground px-1.5 py-0.5 text-[11px] font-medium text-background" style={{ left: (t.dia + de + dias) * COL + 4, top: (SUB - 20) / 2 }}>{diasTxt(dias)}{de + dias > D ? (podeEsticarMae ? " · a tarefa estica" : " · até ao fim da tarefa") : ""}</span>}
          </>
        ), txt, { grupo: "areas", i, nome: a.nome })}{abertas && !(ord?.grupo === "areas") && minhas.map((m, j) => linhaMicro(m, j, minhas, true))}{!(ord?.grupo === "areas") && linhaNova(a.nome)}</Fragment>;
      }) : linha("sem", (
        <button type="button" onClick={() => abrir(ti)} className="flex min-h-8 items-center gap-1 text-[13px] font-medium text-primary hover:underline">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />Escolher as divisões
        </button>
      ), mae)}
      {(soltas.length > 0 || (mexeLista && !!juntarMicro)) && linha("m", (
        <span className="flex min-w-0 flex-1 items-center gap-1">
          {soltas.length > 0 ? (
            <button type="button" aria-expanded={comMicro} onClick={trocarMicro} className="flex min-h-8 min-w-0 flex-1 items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground">
              <ListChecks className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{comArea ? "Outras microtarefas" : "Microtarefas"} · {soltas.length}</span>
              <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", !comMicro && "-rotate-90")} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" onClick={() => juntarEm("")} className="flex min-h-8 min-w-0 flex-1 items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground">
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{comArea ? "Outra microtarefa" : "Juntar uma microtarefa"}</span>
            </button>
          )}
          {soltas.length > 0 && botaoMais("", comArea ? "outras microtarefas" : "microtarefas")}
        </span>
      ), mae)}
      {comMicro && soltas.map((m, j) => linhaMicro(m, j, soltas))}
      {linhaNova("")}
    </div>
  );
}
