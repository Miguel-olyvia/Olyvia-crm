// BMLar Beta: o modo «Construir» do 3D do edifício. A pessoa faz o edifício à mão, numa grelha: arrasta para desenhar salas e paredes,
// toca para pôr portas, janelas e objetos de um catálogo de modelos genéricos, junta andares e caves, e guarda.
// Este ficheiro é leve (não importa three): a cena (CenaConstruir.tsx) carrega-se à parte. Não lê nem escreve na base: recebe os
// ativos e a planta de partida e devolve o que se construiu (ConstruirEdificio.tsx liga-o à base).
//  - a barra de baixo tem as ferramentas; por cima dela, o painel do que está escolhido ou o catálogo;
//  - «Desfazer» e «Refazer» (também Ctrl+Z e Ctrl+Y), «Apagar» (Delete), «Rodar» (R), Esc volta à mão;
//  - os equipamentos e postos do edifício (os ativos) aparecem no seu piso e arrastam-se para o sítio certo;
//  - uma sala pode ser ligada a um ativo «espaço»: é assim que a avaria, a tarefa e o técnico sabem onde é.
import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AppWindow, Armchair, BrickWall, Copy, DoorOpen, Eye, Hammer, Hand, Layers, Minus, Plus, Redo2, RotateCw, Square, Trash2, Undo2, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AtivoNoPiso, Ferramenta } from "./CenaConstruir";
import {
  CATEGORIAS, CHAOS, GRELHA, MODELOS, adicionarPiso, apagarItem, copiarPiso, duplicarObjeto, limitesDaConstrucao, medidasDaSala, modeloPorId, moverItem,
  mudarPiso, mudarSala, nivelNovo, nomeDoNivel, novaAbertura, novaParede, novaSala, novoObjeto, pisoDaConstrucao, redimensionarSala, removerPiso, rodar, rodarObjeto,
  temConteudo,
  type Construcao, type IdCategoria, type ItemRef, type Limites, type ModeloC, type PisoC, type Rot,
} from "./regrasConstrucao";
import { gerarPlanta, type AtivoPlanta } from "./regrasPlanta";

const CenaConstruir = lazy(() => import("./CenaConstruir"));

export interface ConstrutorProps {
  nomeEdificio: string;
  ativos: readonly AtivoPlanta[];
  /** A planta de partida (a gravada, ou a automática convertida). */
  inicial: Construcao;
  /** Uma frase por cima do editor (por exemplo, que ainda não se pode guardar nesta base). */
  aviso?: string | null;
  aGravar: boolean;
  /** Nesta base não se pode guardar (falta a tabela): o botão «Guardar» fica desligado e o aviso diz porquê. */
  semGuardar?: boolean;
  /** Guarda. Devolve true se ficou guardado. */
  aoGuardar: (c: Construcao, movidos: Readonly<Record<string, { x: number; z: number }>>) => Promise<boolean>;
  aoSair: () => void;
}

interface Estado { c: Construcao; mov: Record<string, { x: number; z: number }> }
const MAX_HISTORIA = 80;
const arred2 = (v: number) => Math.round(v * 100) / 100;

const FERRAMENTAS: readonly { id: Ferramenta; nome: string; icone: typeof Hand; dica: string }[] = [
  { id: "mao", nome: "Mão", icone: Hand, dica: "Toque para escolher. Arraste o que está escolhido para o mudar de sítio." },
  { id: "sala", nome: "Sala", icone: Square, dica: "Arraste no chão para desenhar uma sala." },
  { id: "parede", nome: "Parede", icone: BrickWall, dica: "Arraste no chão para fazer uma parede." },
  { id: "porta", nome: "Porta", icone: DoorOpen, dica: "Toque numa parede para pôr uma porta." },
  { id: "janela", nome: "Janela", icone: AppWindow, dica: "Toque numa parede para pôr uma janela." },
  { id: "objeto", nome: "Objetos", icone: Armchair, dica: "Escolha um objeto e toque no chão para o pousar." },
  { id: "apagar", nome: "Apagar", icone: Hammer, dica: "Toque no que quer tirar." },
];

/** A miniatura de um modelo do catálogo, visto de cima (as próprias peças, pela ordem das alturas). */
export function MiniaturaModelo({ modelo, tamanho = 52 }: { modelo: ModeloC; tamanho?: number }) {
  const escala = (tamanho - 6) / Math.max(modelo.larg, modelo.prof);
  const pecas = [...modelo.pecas].sort((a, b) => a.y + a.a - (b.y + b.a));
  const c = tamanho / 2;
  return (
    <svg width={tamanho} height={tamanho} viewBox={`0 0 ${tamanho} ${tamanho}`} aria-hidden="true" className="shrink-0">
      {pecas.map((p, i) => (p.f === "cil" ? (
        <ellipse key={i} cx={c + p.x * escala} cy={c + p.z * escala} rx={(p.l / 2) * escala} ry={(p.p / 2) * escala} fill={p.cor} stroke="#1B1D22" strokeWidth={0.6} />
      ) : (
        <rect key={i} x={c + (p.x - p.l / 2) * escala} y={c + (p.z - p.p / 2) * escala} width={Math.max(1, p.l * escala)} height={Math.max(1, p.p * escala)} fill={p.cor} stroke="#1B1D22" strokeWidth={0.6} />
      )))}
    </svg>
  );
}

/** Se a cena falhar, o editor continua de pé: diz o que se passou e deixa tentar de novo ou sair. */
class FalhaCena extends Component<{ aoTentar: () => void; children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() { return { falhou: true }; }
  componentDidCatch(e: unknown) { console.warn("[Construir] a cena falhou:", e); }
  render() {
    if (!this.state.falhou) return this.props.children;
    return (
      <div role="status" className="grid h-full place-items-center p-6 text-center text-sm">
        <div className="space-y-3">
          <p>O 3D não abriu neste momento. O que já construiu continua aqui.</p>
          <Button variant="outline" className="min-h-11 rounded-none" onClick={this.props.aoTentar}>Tentar de novo</Button>
        </div>
      </div>
    );
  }
}

const botaoIcone = "h-11 w-11 shrink-0 rounded-none p-0";
/** Uma fila que rola de lado com o dedo, sem a barra de rolar à vista. */
const filaQueRola = "overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const chip = (ativo: boolean) => cn(
  "min-h-11 shrink-0 border px-3 text-xs font-semibold uppercase tracking-[0.12em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
  ativo ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground hover:border-foreground",
);

export function Construtor({ nomeEdificio, ativos, inicial, aviso, aGravar, semGuardar = false, aoGuardar, aoSair }: ConstrutorProps) {
  const [estado, setEstado] = useState<Estado>(() => ({ c: inicial, mov: {} }));
  const passado = useRef<Estado[]>([]);
  const futuro = useRef<Estado[]>([]);
  const [, redesenhar] = useState(0);
  const guardado = useRef<Estado>(estado);
  const [nivelPedido, setNivel] = useState(() => (pisoDaConstrucao(inicial, 0) ? 0 : inicial.pisos[0]?.nivel ?? 0));
  const [ferramenta, setFerramenta] = useState<Ferramenta>("mao");
  const [categoria, setCategoria] = useState<IdCategoria>("escritorio");
  const [modelo, setModelo] = useState<string>("secretaria");
  const [rot, setRot] = useState<Rot>(0);
  const [sel, setSel] = useState<ItemRef | null>(null);
  const [vista, setVista] = useState<"3d" | "cima">("3d");
  const [enquadrar, setEnquadrar] = useState(0);
  const [recado, setRecado] = useState<string | null>(null);
  const [aSair, setASair] = useState(false);
  const [menuPiso, setMenuPiso] = useState(false);
  const [cena, setCena] = useState(0);

  // o estado mais recente, para as mudanças não dependerem de quando o React volta a desenhar
  const atual = useRef(estado);
  atual.current = estado;
  const { c, mov } = estado;
  // o piso à vista existe sempre: se «Desfazer» tirou o piso onde se estava, passa-se para o RC (ou para o primeiro que houver)
  const nivel = pisoDaConstrucao(c, nivelPedido) ? nivelPedido : pisoDaConstrucao(c, 0) ? 0 : c.pisos[0]!.nivel;
  const piso = pisoDaConstrucao(c, nivel)!;
  const antesDoArrasto = useRef<Estado | null>(null);
  const aGuardarAgora = useRef(false);
  const sujo = estado !== guardado.current;

  // um recado curto por cima do 3D (some sozinho)
  useEffect(() => {
    if (!recado) return;
    const t = setTimeout(() => setRecado(null), 3500);
    return () => clearTimeout(t);
  }, [recado]);

  /** Uma mudança que fica na história (desfazer volta atrás). */
  const mudar = useCallback((fn: (e: Estado) => Estado) => {
    const antes = atual.current, depois = fn(antes);
    if (depois === antes) return;
    passado.current = [...passado.current.slice(-MAX_HISTORIA + 1), antes];
    futuro.current = [];
    atual.current = depois;
    setEstado(depois);
  }, []);
  const mudarOPiso = useCallback((fn: (p: PisoC) => PisoC) => mudar((e) => {
    const novo = mudarPiso(e.c, nivel, fn);
    return novo.pisos.every((p, i) => p === e.c.pisos[i]) ? e : { ...e, c: novo };
  }), [mudar, nivel]);
  const desfazer = useCallback(() => {
    if (antesDoArrasto.current) return; // a meio de um arrasto não se desfaz
    const antes = passado.current.pop();
    if (!antes) return;
    futuro.current.push(atual.current);
    atual.current = antes;
    setEstado(antes);
    setSel(null);
    redesenhar((n) => n + 1);
  }, []);
  const refazer = useCallback(() => {
    if (antesDoArrasto.current) return;
    const depois = futuro.current.pop();
    if (!depois) return;
    passado.current.push(atual.current);
    atual.current = depois;
    setEstado(depois);
    setSel(null);
    redesenhar((n) => n + 1);
  }, []);

  // Os equipamentos e postos sem posição gravada arrumam-se sozinhos à volta do que está construído; se nada os segurasse, saltavam
  // de sítio a cada sala nova. Por isso ficam onde estavam ao abrir (e gravam-se aí, para o 3D do edifício mostrar o mesmo).
  // Os que pertencem a um espaço ligado a uma sala não se seguram: andam com a sala.
  const aoAbrir = useRef<Record<string, { x: number; z: number }> | null>(null);
  if (!aoAbrir.current) {
    const p0 = gerarPlanta(ativos, { construcao: inicial });
    aoAbrir.current = {};
    for (const a of ativos) {
      const col = p0.porAtivo[a.id];
      if (a.tipo !== "espaco" && col?.automatica) aoAbrir.current[a.id] = { x: arred2(col.x + p0.origemX), z: arred2(col.z + p0.origemZ) };
    }
  }
  const espacosLigados = useMemo(() => new Set(c.pisos.flatMap((p) => p.salas.map((s) => s.ativoId)).filter(Boolean) as string[]), [c]);
  const seguros = useMemo(() => {
    const out: Record<string, { x: number; z: number }> = {};
    for (const a of ativos) {
      const p = aoAbrir.current?.[a.id];
      if (p && !(a.espaco_id && espacosLigados.has(a.espaco_id))) out[a.id] = p;
    }
    return out;
  }, [ativos, espacosLigados]);
  // a planta com o que está construído agora: diz onde fica cada equipamento e posto
  const planta = useMemo(() => gerarPlanta(ativos, { construcao: c, provisorias: { ...seguros, ...mov } }), [ativos, c, mov, seguros]);
  const chave = `n:${nivel}`;
  const idsDoPiso = useMemo(() => planta.pisos.find((p) => p.chave === chave)?.ids ?? [], [planta, chave]);
  const ativosNoPiso = useMemo<AtivoNoPiso[]>(() => idsDoPiso.flatMap((id) => {
    const col = planta.porAtivo[id];
    const a = ativos.find((x) => x.id === id);
    if (!col || !a || col.tipo === "espaco") return [];
    return [{ id, nome: a.nome, x: arred2(col.x + planta.origemX), z: arred2(col.z + planta.origemZ), c: col }];
  }), [idsDoPiso, planta, ativos]);
  const espacosDoPiso = useMemo(() => idsDoPiso.map((id) => ativos.find((a) => a.id === id)).filter((a): a is AtivoPlanta => !!a && a.tipo === "espaco"), [idsDoPiso, ativos]);
  const espacosPorLigar = espacosDoPiso.filter((a) => !espacosLigados.has(a.id));

  // o que há (construído e ativos); a grelha é isso com muita folga, e a câmara enquadra isso com pouca
  const { area, areaCamara } = useMemo<{ area: Limites; areaCamara: Limites }>(() => {
    let l = limitesDaConstrucao(c);
    for (const p of planta.pisos) for (const id of p.ids) {
      const col = planta.porAtivo[id];
      if (!col || col.tipo === "espaco") continue;
      const x = col.x + planta.origemX, z = col.z + planta.origemZ;
      l = l ? { minX: Math.min(l.minX, x), minZ: Math.min(l.minZ, z), maxX: Math.max(l.maxX, x), maxZ: Math.max(l.maxZ, z) } : { minX: x, minZ: z, maxX: x, maxZ: z };
    }
    const b = l ?? { minX: 0, minZ: 0, maxX: 12, maxZ: 8 };
    const com = (fx: number, fz: number): Limites => ({ minX: Math.floor(b.minX - fx), minZ: Math.floor(b.minZ - fz), maxX: Math.ceil(b.maxX + fx), maxZ: Math.ceil(b.maxZ + fz) });
    const falta = (min: number, lado: number) => Math.max(0, (min - lado) / 2);
    return {
      area: com(14 + falta(12, b.maxX - b.minX), 14 + falta(8, b.maxZ - b.minZ)),
      areaCamara: com(2 + falta(12, b.maxX - b.minX), 2 + falta(8, b.maxZ - b.minZ)),
    };
  }, [c, planta]);

  const escolherFerramenta = (f: Ferramenta) => {
    setFerramenta(f);
    if (f !== "mao") setSel(null);
    setMenuPiso(false);
  };

  // ------------------------------------------------------------------------------------------------ o que a cena pede
  const aoCriarSala = (ax: number, az: number, bx: number, bz: number) => {
    const s = novaSala(piso, ax, az, bx, bz);
    if (!s) { setRecado("A sala tem de ter pelo menos 1 m de lado."); return; }
    mudarOPiso((p) => ({ ...p, salas: [...p.salas, s] }));
    setSel({ tipo: "sala", id: s.id });
  };
  const aoCriarParede = (ax: number, az: number, bx: number, bz: number) => {
    const w = novaParede(piso, ax, az, bx, bz);
    if (!w) { setRecado("A parede tem de ter pelo menos meio metro."); return; }
    mudarOPiso((p) => ({ ...p, paredes: [...p.paredes, w] }));
  };
  const aoTocar = (ponto: { x: number; z: number }, item: ItemRef | null) => {
    if (ferramenta === "mao" || ferramenta === "sala" || ferramenta === "parede") { setSel(item); return; }
    if (ferramenta === "porta" || ferramenta === "janela") {
      const a = novaAbertura(piso, ferramenta, ponto.x, ponto.z);
      if (!a) { setRecado(`Toque em cima de uma parede com espaço para a ${ferramenta}.`); return; }
      mudarOPiso((p) => ({ ...p, aberturas: [...p.aberturas, a] }));
      return;
    }
    if (ferramenta === "objeto") {
      const o = novoObjeto(piso, modelo, ponto.x, ponto.z, rot);
      if (!o) { setRecado("Não foi possível pousar o objeto aqui."); return; }
      mudarOPiso((p) => ({ ...p, objetos: [...p.objetos, o] }));
      return;
    }
    if (ferramenta === "apagar") {
      if (!item) return;
      if (item.tipo === "ativo") { setRecado("Os ativos do edifício tiram-se na lista de ativos, não aqui."); return; }
      mudarOPiso((p) => apagarItem(p, item));
    }
  };
  const aoArrastar = (fase: "inicio" | "meio" | "fim" | "cancelar", item: ItemRef, x: number, z: number) => {
    if (fase === "inicio") {
      // a história guarda o estado de antes do arrasto uma vez só (os passos do meio não contam)
      antesDoArrasto.current = atual.current;
      return;
    }
    const antes = antesDoArrasto.current;
    if (!antes) return;
    if (fase === "cancelar") {
      atual.current = antes;
      setEstado(antes);
      antesDoArrasto.current = null;
      return;
    }
    const e = atual.current;
    let depois = e;
    if (item.tipo === "ativo") {
      const nx = arred2(Math.round(x / 0.25) * 0.25), nz = arred2(Math.round(z / 0.25) * 0.25);
      const m = e.mov[item.id];
      if (!m || m.x !== nx || m.z !== nz) depois = { ...e, mov: { ...e.mov, [item.id]: { x: nx, z: nz } } };
    } else {
      const novo = mudarPiso(e.c, nivel, (p) => moverItem(p, item, x, z));
      if (!novo.pisos.every((p, i) => p === e.c.pisos[i])) depois = { ...e, c: novo };
    }
    if (depois !== e) { atual.current = depois; setEstado(depois); }
    if (fase === "fim") {
      // a história guarda o estado de antes do arrasto, uma vez só (os passos do meio não contam)
      if (atual.current !== antes) { passado.current = [...passado.current.slice(-MAX_HISTORIA + 1), antes]; futuro.current = []; redesenhar((n) => n + 1); }
      antesDoArrasto.current = null;
    }
  };

  // ------------------------------------------------------------------------------------------------ o que está escolhido
  const salaSel = sel?.tipo === "sala" ? piso.salas.find((s) => s.id === sel.id) : undefined;
  const objSel = sel?.tipo === "objeto" ? piso.objetos.find((o) => o.id === sel.id) : undefined;
  const ativoSel = sel?.tipo === "ativo" ? ativosNoPiso.find((a) => a.id === sel.id) : undefined;
  const outroSel = sel && (sel.tipo === "parede" || sel.tipo === "abertura") ? sel : null;
  const apagarSel = useCallback(() => {
    if (!sel || sel.tipo === "ativo") return;
    mudarOPiso((p) => apagarItem(p, sel));
    setSel(null);
  }, [sel, mudarOPiso]);
  const rodarSel = useCallback(() => {
    if (sel?.tipo === "objeto") mudarOPiso((p) => rodarObjeto(p, sel.id));
    else setRot((r) => rodar(r));
  }, [sel, mudarOPiso]);

  // ------------------------------------------------------------------------------------------------ pisos
  const juntarPiso = (para: "cima" | "baixo") => {
    const r = adicionarPiso(c, para);
    if (!r) { setRecado(para === "cima" ? "Não dá para juntar mais andares." : "Não dá para juntar mais caves."); return; }
    mudar((e) => ({ ...e, c: r.c }));
    setNivel(r.nivel);
    setSel(null);
    setEnquadrar((n) => n + 1);
  };
  const pisoDeBaixo = [...c.pisos].filter((p) => p.nivel < nivel).sort((a, b) => b.nivel - a.nivel)[0] ?? null;
  const pisoDeCima = [...c.pisos].filter((p) => p.nivel > nivel).sort((a, b) => a.nivel - b.nivel)[0] ?? null;
  const copiarDe = (origem: PisoC) => { mudar((e) => ({ ...e, c: copiarPiso(e.c, origem.nivel, nivel) })); setMenuPiso(false); setSel(null); };
  const tirarPiso = () => {
    const resto = c.pisos.filter((p) => p.nivel !== nivel);
    if (!resto.length) return;
    mudar((e) => ({ ...e, c: removerPiso(e.c, nivel) }));
    setNivel((pisoDeBaixo ?? pisoDeCima ?? resto[0]!).nivel);
    setMenuPiso(false);
    setSel(null);
  };

  // ------------------------------------------------------------------------------------------------ guardar e sair
  const guardar = async (): Promise<boolean> => {
    if (semGuardar || aGuardarAgora.current) return false; // um toque a dobrar não grava duas vezes
    aGuardarAgora.current = true;
    try {
      return await guardarAgora();
    } finally {
      aGuardarAgora.current = false;
    }
  };
  const guardarAgora = async (): Promise<boolean> => {
    const agora = atual.current;
    // com o que foi arrastado vão os equipamentos seguros dos pisos construídos: ficam gravados onde se veem
    const fixar: Record<string, { x: number; z: number }> = {};
    for (const [id, p] of Object.entries(seguros)) {
      const chavePiso = planta.porAtivo[id]?.piso;
      if (chavePiso && planta.pisos.some((x) => x.chave === chavePiso && x.construido)) fixar[id] = p;
    }
    const ok = await aoGuardar(agora.c, { ...fixar, ...agora.mov });
    // As posições dos ativos já estão na base. «Desfazer» não as traria de volta, por isso a história recomeça aqui.
    if (ok) { guardado.current = agora; passado.current = []; futuro.current = []; redesenhar((n) => n + 1); }
    return ok;
  };
  const pedirSair = () => { if (sujo) setASair(true); else aoSair(); };

  // teclado: desfazer, refazer, apagar, rodar, Esc
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      const alvo = ev.target as HTMLElement | null;
      if (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.tagName === "SELECT" || alvo.isContentEditable)) return;
      const ctrl = ev.ctrlKey || ev.metaKey;
      if (ctrl && ev.key.toLowerCase() === "z") { ev.preventDefault(); if (ev.shiftKey) refazer(); else desfazer(); }
      else if (ctrl && ev.key.toLowerCase() === "y") { ev.preventDefault(); refazer(); }
      else if (ev.key === "Delete" || ev.key === "Backspace") { if (sel) { ev.preventDefault(); apagarSel(); } }
      else if (ev.key.toLowerCase() === "r" && !ctrl) rodarSel();
      else if (ev.key === "Escape") { if (sel) setSel(null); else if (ferramenta !== "mao") setFerramenta("mao"); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [desfazer, refazer, apagarSel, rodarSel, sel, ferramenta]);

  // a página por baixo não rola enquanto se constrói
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = antes; };
  }, []);
  // fechar o separador com alterações por guardar: o navegador pergunta
  useEffect(() => {
    if (!sujo) return;
    const aviso = (ev: BeforeUnloadEvent) => { ev.preventDefault(); };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [sujo]);

  const dica = FERRAMENTAS.find((f) => f.id === ferramenta)!.dica;
  const modelosDaCategoria = MODELOS.filter((m) => m.categoria === categoria);
  const nCima = nivelNovo(c, "cima"), nBaixo = nivelNovo(c, "baixo");
  const rotulo = `Construir ${nomeEdificio}, ${nomeDoNivel(nivel)}: ${piso.salas.length} salas, ${piso.objetos.length} objetos e ${ativosNoPiso.length} equipamentos. Ferramenta: ${FERRAMENTAS.find((f) => f.id === ferramenta)!.nome}.`;

  // z-[620]: por cima do menu, da barra de cima e dos botões flutuantes da aplicação (até 605) e dos painéis (610);
  // por baixo das confirmações (650) e dos avisos, que têm de se ver com o Construir aberto.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Construir ${nomeEdificio}`} className="fixed inset-0 z-[620] flex flex-col bg-background text-foreground">
      {/* cabeçalho */}
      <header className="flex items-center gap-2 border-b border-border px-2 py-2 sm:px-4">
        <Button variant="ghost" className={botaoIcone} aria-label="Sair do Construir" onClick={pedirSair}><X className="h-5 w-5" aria-hidden="true" /></Button>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Construir</p>
          <p className="truncate text-sm font-semibold sm:text-base">{nomeEdificio}</p>
        </div>
        <Button variant="outline" className={botaoIcone} aria-label="Desfazer" disabled={!passado.current.length} onClick={desfazer}><Undo2 className="h-4 w-4" aria-hidden="true" /></Button>
        <Button variant="outline" className={botaoIcone} aria-label="Refazer" disabled={!futuro.current.length} onClick={refazer}><Redo2 className="h-4 w-4" aria-hidden="true" /></Button>
        <Button className="h-11 rounded-none px-4 text-xs font-semibold uppercase tracking-[0.16em]" disabled={!sujo || aGravar || semGuardar} onClick={() => void guardar()}>
          {aGravar ? "A guardar…" : sujo ? "Guardar" : "Guardado"}
        </Button>
      </header>

      {/* pisos */}
      <div className={cn("flex items-center gap-2 border-b border-border px-2 py-2 sm:px-4", filaQueRola)} role="group" aria-label="Piso a construir">
        <Layers className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        {c.pisos.map((p) => (
          <button key={p.nivel} type="button" aria-pressed={p.nivel === nivel} className={chip(p.nivel === nivel)} onClick={() => { setNivel(p.nivel); setSel(null); setMenuPiso(false); }}>
            {nomeDoNivel(p.nivel)}
          </button>
        ))}
        <button type="button" className={chip(false)} disabled={nCima == null} aria-label={nCima != null ? `Juntar ${nomeDoNivel(nCima)}` : "Não cabem mais andares"} onClick={() => juntarPiso("cima")}>
          <span className="inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{nCima != null ? nomeDoNivel(nCima) : "Andar"}</span>
        </button>
        <button type="button" className={chip(false)} disabled={nBaixo == null} aria-label={nBaixo != null ? `Juntar ${nomeDoNivel(nBaixo)}` : "Não cabem mais caves"} onClick={() => juntarPiso("baixo")}>
          <span className="inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{nBaixo != null ? nomeDoNivel(nBaixo) : "Cave"}</span>
        </button>
        <span className="mx-1 h-6 w-px shrink-0 bg-border" aria-hidden="true" />
        <button type="button" aria-expanded={menuPiso} className={chip(menuPiso)} onClick={() => setMenuPiso((m) => !m)}>Este piso</button>
        <button type="button" aria-pressed={vista === "cima"} className={chip(vista === "cima")} onClick={() => setVista((v) => (v === "cima" ? "3d" : "cima"))}>
          <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" aria-hidden="true" />{vista === "cima" ? "Ver em 3D" : "Ver de cima"}</span>
        </button>
        <button type="button" className={chip(false)} onClick={() => setEnquadrar((n) => n + 1)}>Centrar</button>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {menuPiso ? (
          <div className="absolute inset-x-0 top-0 z-40 flex flex-wrap items-center gap-2 border-b border-border bg-card px-2 py-2 text-sm sm:px-4">
            <span className="font-semibold">{nomeDoNivel(nivel)}</span>
            {pisoDeBaixo && temConteudo(pisoDeBaixo) ? <Button variant="outline" className="min-h-11 rounded-none" onClick={() => copiarDe(pisoDeBaixo)}>Copiar de {nomeDoNivel(pisoDeBaixo.nivel)}</Button> : null}
            {pisoDeCima && temConteudo(pisoDeCima) ? <Button variant="outline" className="min-h-11 rounded-none" onClick={() => copiarDe(pisoDeCima)}>Copiar de {nomeDoNivel(pisoDeCima.nivel)}</Button> : null}
            {c.pisos.length > 1 ? <Button variant="outline" className="min-h-11 rounded-none text-destructive" onClick={tirarPiso}>Tirar este piso</Button> : null}
            <span className="text-xs text-muted-foreground">Copiar substitui o que está neste piso. Dá para desfazer.</span>
          </div>
        ) : null}
        {/* a cena */}
      <div className="relative min-h-0 flex-1">
        <FalhaCena key={cena} aoTentar={() => setCena((n) => n + 1)}>
          <Suspense fallback={<p role="status" className="grid h-full place-items-center text-sm text-muted-foreground">A abrir o 3D…</p>}>
            <CenaConstruir
              piso={piso}
              pisoAbaixo={nivel < 0 ? pisoDeCima : pisoDeBaixo}
              ativos={ativosNoPiso}
              ferramenta={ferramenta}
              modelo={ferramenta === "objeto" ? modelo : null}
              rot={rot}
              sel={sel}
              area={area}
              enquadramento={areaCamara}
              vista={vista}
              enquadrar={enquadrar}
              aoCriarSala={aoCriarSala}
              aoCriarParede={aoCriarParede}
              aoTocar={aoTocar}
              aoArrastar={aoArrastar}
              aoPerderContexto={() => setCena((n) => n + 1)}
              rotulo={rotulo}
            />
          </Suspense>
        </FalhaCena>
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col items-start gap-1 p-2">
          <p className="max-w-full border border-border bg-background/95 px-2 py-1 text-xs">{dica}</p>
          {aviso ? <p role="status" className="max-w-full border border-warning/60 bg-background/95 px-2 py-1 text-xs">{aviso}</p> : null}
          {espacosPorLigar.length && ferramenta === "mao" && !sel ? (
            <p className="max-w-full border border-border bg-background/95 px-2 py-1 text-xs">
              {espacosPorLigar.length === 1 ? "1 espaço deste piso ainda não tem sala" : `${espacosPorLigar.length} espaços deste piso ainda não têm sala`}: escolha uma sala e ligue-a.
            </p>
          ) : null}
          {recado ? <p role="status" aria-live="polite" className="max-w-full border border-primary bg-background px-2 py-1 text-xs font-semibold">{recado}</p> : null}
        </div>
      </div>

        {/* o que está escolhido e o catálogo ficam por cima da cena (a cena não muda de tamanho, por isso nada salta):
            em baixo no telemóvel; o que está escolhido passa a um cartão ao lado no computador */}
        {sel && (salaSel || objSel || ativoSel || outroSel) ? (
          <div className="absolute inset-x-0 bottom-0 z-30 max-h-[55%] overflow-y-auto border-t border-border bg-card sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-3 sm:max-h-[calc(100%-1.5rem)] sm:w-80 sm:border">
        {salaSel ? (
          <div className="space-y-3 p-3 sm:px-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-0 flex-1 basis-48 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Nome da sala
                <input
                  className="mt-1 block h-11 w-full border border-border bg-background px-3 text-sm font-normal normal-case tracking-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={salaSel.nome}
                  maxLength={60}
                  onChange={(ev) => mudarOPiso((p) => mudarSala(p, salaSel.id, { nome: ev.target.value }))}
                />
              </label>
              <label className="min-w-0 flex-1 basis-48 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                É o espaço
                <select
                  className="mt-1 block h-11 w-full border border-border bg-background px-2 text-sm font-normal normal-case tracking-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={salaSel.ativoId ?? ""}
                  onChange={(ev) => {
                    const id = ev.target.value || null;
                    const a = id ? espacosDoPiso.find((x) => x.id === id) : undefined;
                    mudarOPiso((p) => mudarSala(p, salaSel.id, { ativoId: id, ...(a && /^Sala \d+$/.test(salaSel.nome) ? { nome: a.nome } : {}) }));
                  }}
                >
                  <option value="">Nenhum (só desenho)</option>
                  {espacosDoPiso.map((a) => <option key={a.id} value={a.id}>{a.nome}{espacosLigados.has(a.id) && a.id !== salaSel.ativoId ? " (já noutra sala)" : ""}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {([["Largura", "larg"], ["Profundidade", "prof"]] as const).map(([nome, campo]) => (
                <div key={campo} className="flex items-center gap-2">
                  <span className="w-24 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{nome}</span>
                  <Button variant="outline" className={botaoIcone} aria-label={`Menos ${nome.toLowerCase()}`} onClick={() => mudarOPiso((p) => redimensionarSala(p, salaSel.id, salaSel.larg - (campo === "larg" ? GRELHA : 0), salaSel.prof - (campo === "prof" ? GRELHA : 0)))}><Minus className="h-4 w-4" aria-hidden="true" /></Button>
                  <span className="w-14 text-center text-sm tabular-nums">{salaSel[campo].toLocaleString("pt-PT")} m</span>
                  <Button variant="outline" className={botaoIcone} aria-label={`Mais ${nome.toLowerCase()}`} onClick={() => mudarOPiso((p) => redimensionarSala(p, salaSel.id, salaSel.larg + (campo === "larg" ? GRELHA : 0), salaSel.prof + (campo === "prof" ? GRELHA : 0)))}><Plus className="h-4 w-4" aria-hidden="true" /></Button>
                </div>
              ))}
              <span className="text-sm text-muted-foreground">{medidasDaSala(salaSel.larg, salaSel.prof)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Chão da sala">
              {CHAOS.map((ch) => (
                <button key={ch.id} type="button" aria-pressed={salaSel.chao === ch.id} className={cn(chip(salaSel.chao === ch.id), "inline-flex items-center gap-2")} onClick={() => mudarOPiso((p) => mudarSala(p, salaSel.id, { chao: ch.id }))}>
                  <span className="h-4 w-4 border border-foreground/40" style={{ background: ch.cor }} aria-hidden="true" />{ch.nome}
                </button>
              ))}
              <Button variant="outline" className="ml-auto min-h-11 gap-2 rounded-none text-destructive" onClick={apagarSel}><Trash2 className="h-4 w-4" aria-hidden="true" />Apagar a sala</Button>
            </div>
          </div>
        ) : objSel ? (
          <div className="flex flex-wrap items-center gap-2 p-3 sm:px-4">
            {modeloPorId(objSel.modelo) ? <MiniaturaModelo modelo={modeloPorId(objSel.modelo)!} tamanho={44} /> : null}
            <span className="mr-auto text-sm font-semibold">{modeloPorId(objSel.modelo)?.nome ?? "Objeto"}</span>
            <Button variant="outline" className="min-h-11 gap-2 rounded-none" onClick={rodarSel}><RotateCw className="h-4 w-4" aria-hidden="true" />Rodar</Button>
            <Button variant="outline" className="min-h-11 gap-2 rounded-none" onClick={() => { const r = duplicarObjeto(piso, objSel.id); if (r) { mudarOPiso(() => r.p); setSel({ tipo: "objeto", id: r.id }); } }}><Copy className="h-4 w-4" aria-hidden="true" />Duplicar</Button>
            <Button variant="outline" className="min-h-11 gap-2 rounded-none text-destructive" onClick={apagarSel}><Trash2 className="h-4 w-4" aria-hidden="true" />Apagar</Button>
          </div>
        ) : ativoSel ? (
          <div className="flex flex-wrap items-center gap-2 p-3 text-sm sm:px-4">
            <span className="font-semibold">{ativoSel.nome}</span>
            <span className="text-muted-foreground">Ativo do edifício. Arraste-o para o sítio certo.</span>
            {mov[ativoSel.id] ? <span className="text-muted-foreground">· sítio novo por guardar</span> : null}
          </div>
        ) : outroSel ? (
          <div className="flex flex-wrap items-center gap-2 p-3 sm:px-4">
            <span className="mr-auto text-sm font-semibold">{outroSel.tipo === "parede" ? "Parede" : piso.aberturas.find((a) => a.id === outroSel.id)?.tipo === "janela" ? "Janela" : "Porta"}</span>
            <Button variant="outline" className="min-h-11 gap-2 rounded-none text-destructive" onClick={apagarSel}><Trash2 className="h-4 w-4" aria-hidden="true" />Apagar</Button>
          </div>
        ) : null}
          </div>
        ) : ferramenta === "objeto" ? (
          <div className="absolute inset-x-0 bottom-0 z-30 border-t border-border bg-card">
          <div className="space-y-2 p-2 sm:px-4">
            <div className="flex items-center gap-2">
              <div className={cn("flex min-w-0 flex-1 items-center gap-2", filaQueRola)} role="group" aria-label="Categoria de objetos">
                {CATEGORIAS.map((cat) => <button key={cat.id} type="button" aria-pressed={categoria === cat.id} className={chip(categoria === cat.id)} onClick={() => { setCategoria(cat.id); const primeiro = MODELOS.find((m) => m.categoria === cat.id); if (primeiro) setModelo(primeiro.id); }}>{cat.nome}</button>)}
              </div>
              <Button variant="outline" className="min-h-11 shrink-0 gap-2 rounded-none px-3" aria-label={`Rodar o objeto (está a ${rot} graus)`} onClick={() => setRot((r) => rodar(r))}><RotateCw className="h-4 w-4" aria-hidden="true" />{rot}°</Button>
            </div>
            <div className={cn("flex gap-2 pb-1", filaQueRola)} role="group" aria-label="Objeto a pousar">
              {modelosDaCategoria.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={modelo === m.id}
                  onClick={() => setModelo(m.id)}
                  className={cn(
                    "flex w-28 shrink-0 flex-col items-center gap-1 border bg-background p-2 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    modelo === m.id ? "border-primary ring-1 ring-primary" : "border-border hover:border-foreground",
                  )}
                >
                  <MiniaturaModelo modelo={m} />
                  <span className="text-xs font-semibold leading-tight">{m.nome}</span>
                  <span className="text-[10px] text-muted-foreground">{m.larg.toLocaleString("pt-PT")} × {m.prof.toLocaleString("pt-PT")} m</span>
                </button>
              ))}
            </div>
          </div>
          </div>
        ) : null}
      </div>

      {/* ferramentas */}
      <nav aria-label="Ferramentas" className="grid grid-cols-7 border-t border-border bg-background">
        {FERRAMENTAS.map((f) => {
          const Icone = f.icone;
          const ativa = ferramenta === f.id;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={ativa}
              onClick={() => escolherFerramenta(f.id)}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center gap-1 border-r border-border px-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] last:border-r-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:text-xs sm:tracking-[0.12em]",
                ativa ? "bg-primary text-primary-foreground" : "bg-background text-foreground hover:bg-muted",
              )}
            >
              <Icone className="h-5 w-5" aria-hidden="true" />
              {f.nome}
            </button>
          );
        })}
      </nav>

      {aSair ? (
        <div role="alertdialog" aria-label="Sair sem guardar" className="absolute inset-0 z-10 grid place-items-center bg-foreground/40 p-4">
          <div className="w-full max-w-sm space-y-4 border border-border bg-background p-5">
            <p className="text-base font-semibold">{semGuardar ? "O que construiu não fica guardado." : "Tem alterações por guardar."}</p>
            <div className="flex flex-col gap-2">
              {semGuardar ? null : (
                <Button className="min-h-11 rounded-none" disabled={aGravar} onClick={() => void guardar().then((ok) => { if (ok) aoSair(); else setASair(false); })}>{aGravar ? "A guardar…" : "Guardar e sair"}</Button>
              )}
              <Button variant="outline" className="min-h-11 rounded-none text-destructive" onClick={aoSair}>Sair sem guardar</Button>
              <Button variant="ghost" className="min-h-11 rounded-none" onClick={() => setASair(false)}>Continuar a construir</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
