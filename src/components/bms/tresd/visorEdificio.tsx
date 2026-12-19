// BMLar Beta (18/12/2026, especificação 20.4 fase 4 «Edifício vivo»): o ecrã do visor 3D do edifício, só apresentação. Recebe tudo
// por props (os ativos, a construção, as tarefas, as barras da saúde, os pedidos) e guarda só o estado do ecrã (piso, seleção,
// «Mover ativos», «Ver estado»). Quem lê e grava na base é Edificio3D.tsx. Leve: não importa three (a cena carrega-se à parte).
//  - cada ativo com a cor do seu estado, com legenda (cor + ícone + texto + contagem) e um interruptor «Ver estado»;
//  - marcadores por cima: problema, técnico em serviço, à espera da BMG; uma tarefa acabada de concluir dá som e uma estrela;
//  - tocar num ativo abre o cartão (a barra «Em dia» e a ação): por cima do 3D, no canto contrário ao toque, quando há largura;
//    por baixo, colado ao 3D, num ecrã estreito. Fecha no X, com Esc ou a tocar no vazio;
//  - no portal, uma dica por cima do 3D até ao primeiro toque, e «Decorar e arrumar» (o editor em papel de cliente);
//  - «Mover ativos», a seleção nos dois sentidos, o piso de abertura pelos técnicos e as reservas (sem WebGL, contexto perdido,
//    ficheiro do 3D que não carregou) ficam como eram.
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Eye, EyeOff, Hammer, Hourglass, Move, Pointer, Sofa, TriangleAlert, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { forceReload } from "@/lib/recargaDeploy";
import { isModuleLoadError } from "@/lib/sentry/scrub";
import { NOME_ESTADO, NOME_TIPO, type EstadoAtivo } from "@/lib/bms/tipos";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { ativosAEsperaDeSair, equipamentosAEspera, type AlteracaoAtivo } from "../jogo/regrasAlteracoes";
import type { BarraAtivo } from "../jogo/regrasSaude";
import { tocar } from "../jogo/som";
import { BotaoPrincipal, Chip, Etiqueta } from "../pecas";
import { novaCena, temWebGL } from "./carregarCena";
import type { InfoAtivo3D } from "./Cena3D";
import type { Construcao } from "./regrasConstrucao";
import { bonecosDasTarefas, gerarPlanta, pisoInicialComTecnicos, type AtivoPlanta } from "./regrasPlanta";
import {
  ESPERA_CONCLUSAO_MS, MEMORIA_VAZIA, NOME_COR, ORDEM_CORES, contarCores, coresDoVisor, estadoEmPalavras, fantasmasDoVisor, haTarefasASair, ladoDoCartao,
  marcadoresDoVisor, seguirTarefas, type SitioTarefa,
} from "./regrasVisor";
import { CartaoAtivo, IconeEstado } from "./visorCartaoAtivo";

export type PapelEditor = "equipa" | "cliente";
export type TarefaVisor = Pick<Tarefa, "id" | "ativo_id" | "estado" | "tecnico_nome" | "checkin_em" | "inicio_previsto">;

export interface VisorEdificioProps {
  ativos: readonly AtivoPlanta[];
  /** O que foi construído à mão (com o modelo do levantamento à vista, manda o modelo e isto não se usa). */
  construcao: Construcao | null;
  /** O endereço do modelo .glb do levantamento, se houver e abrir. */
  modeloUrl: string | null;
  /** Só de leitura (portal): nada de «Mover ativos» nem de «Construir», e os textos não falam da «ficha». */
  leitura?: boolean;
  /** Quem edita (a equipa da BMG): «Mover ativos». */
  podeEditar?: boolean;
  /** Mostrar «Construir» (a equipa) e «Decorar e arrumar» (o cliente). Quem liga decide (a planta tem de estar lida). */
  podeConstruir?: boolean;
  podeDecorar?: boolean;
  /** O editor (carrega-se à parte): recebe o papel de quem o abriu e o que fazer ao sair. */
  editor?: (papel: PapelEditor, fechar: () => void) => ReactNode;

  /** Seleção controlada de fora (a lista de ativos); sem isto, o visor guarda-a. */
  ativoSelecionadoId?: string | null;
  aoSelecionarAtivo?: (id: string | null) => void;
  /** O botão grande do cartão do ativo. Sem rótulo: «Reportar problema». */
  acaoAtivo?: { rotulo?: string; aoClicar: (ativoId: string) => void };

  /** As tarefas em curso (os bonecos dos técnicos). */
  tarefasEmCurso?: readonly TarefaVisor[];
  /** As tarefas já se leram (ou falharam): só então se decide o piso de abertura. */
  tarefasLidas?: boolean;
  /** Os ids das tarefas concluídas há pouco: uma tarefa que sai das «em curso» e aparece aqui festeja-se. */
  tarefasConcluidas?: ReadonlySet<string>;
  /** Há tarefas que saíram e ainda não se sabe como acabaram: quem liga continua a ler as concluídas enquanto for true. */
  aoSeguirConclusoes?: (seguir: boolean) => void;

  /** As barras «Em dia» por ativo (a saúde do edifício); null se ainda não se leu ou se falhou. */
  barras?: Readonly<Record<string, BarraAtivo>> | null;
  aLerEstado?: boolean;
  /** A saúde não se conseguiu ler: não se pintam estados e diz-se junto da legenda. */
  erroEstado?: boolean;
  /** A saúde leu-se só em parte: o aviso a mostrar junto da legenda (as cores podem não estar todas certas). */
  avisoEstado?: string | null;
  /** Os pedidos do cliente para juntar ou tirar equipamentos. */
  alteracoes?: readonly AlteracaoAtivo[];
  /** Mostrar no 3D um pedido ou um ativo (a lista dos pedidos); `n` muda a cada toque. */
  foco?: { tipo: "pedido" | "ativo"; id: string; n: number } | null;

  /** «Mover ativos»: gravar a posição (null = repor a automática). `feito` chama-se quando ficou gravado. */
  aGravarPosicao?: boolean;
  aoGravarPosicao?: (id: string, pos: { x: number; y: number; z: number } | null, feito: () => void) => void;

  aoFalharModelo?: () => void;
  /** Avisos de quem liga: por cima do 3D (a planta não se leu) e no fim (tarefas, modelo do levantamento). */
  avisoTopo?: ReactNode;
  avisosFim?: ReactNode;
}

const arred = (n: number) => Math.round(n * 100) / 100;
const SEM_TAREFAS: readonly TarefaVisor[] = [];
const SEM_ALTERACOES: readonly AlteracaoAtivo[] = [];
const NENHUMA: ReadonlySet<string> = new Set<string>();
/** Quanto tempo fica a estrela de uma tarefa acabada de concluir. */
const DURA_ESTRELA_MS = 6500;
/** A partir desta largura da moldura do 3D, o cartão do ativo fica por cima, num canto; abaixo dela, por baixo, colado. */
const LARGURA_CARTAO_POR_CIMA = 620;

/** Se a cena falhar (o ficheiro do 3D não carregou, ou o WebGL rebentou), a ficha continua: aviso curto e o que fazer. */
class Falha3DBms extends Component<{ tentarDeNovo: () => void; children: ReactNode }, { erro: unknown; falhou: boolean }> {
  state = { erro: null as unknown, falhou: false };
  static getDerivedStateFromError(erro: unknown) { return { erro, falhou: true }; }
  componentDidCatch(e: unknown) { console.warn("[3D do edifício] a cena falhou:", e); }
  render() {
    if (!this.state.falhou) return this.props.children;
    const versao = isModuleLoadError(this.state.erro);
    return (
      <div role="status" className="flex h-full flex-col items-start justify-center gap-3 p-6 text-sm">
        <p>{versao ? "Há uma versão nova da aplicação. Recarregue a página para ver o 3D." : "O 3D não abriu neste momento. A lista de ativos continua a funcionar."}</p>
        {versao ? (
          <Button className="min-h-11 rounded-none" onClick={forceReload}>Recarregar a página</Button>
        ) : (
          <Button variant="outline" className="min-h-11 rounded-none" onClick={this.props.tentarDeNovo}>Tentar de novo</Button>
        )}
      </div>
    );
  }
}

/** A largura de um elemento, medida quando muda (0 antes da primeira medida ou enquanto não está montado). */
function useLargura(ref: RefObject<HTMLElement>, montado: boolean): number {
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !montado) return;
    setLargura(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(() => setLargura(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, [ref, montado]);
  return largura;
}

const menosMovimento = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** As cores dos anéis no 3D (as de pecas3d.tsx) e as dos marcadores (Marcador.tsx), para a legenda mostrar o mesmo que a cena. */
const COR_ANEL = { verde: "#34C77B", amarelo: "#F5B93A", vermelho: "#EF4B4B", cinza: "#A7ADB8" } as const;
const COR_MARCADOR = { problema: "#E5484D", tarefa: "#4462FF", espera: "#F5A524" } as const;

/** No âmbar, o sinal branco não se lê: vai a escuro (o mesmo do marcador no 3D). */
const SINAL_ESCURO = "#1B1D22";

function Bolinha({ cor, sinal = "#FFFFFF", children }: { cor: string; sinal?: string; children: ReactNode }) {
  return <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center rounded-full" style={{ backgroundColor: cor, color: sinal }}>{children}</span>;
}

export function VisorEdificio({
  ativos, construcao: construcaoGravada, modeloUrl, leitura = false, podeEditar: podeEditarPedido = false, podeConstruir = false, podeDecorar = false, editor,
  ativoSelecionadoId, aoSelecionarAtivo, acaoAtivo,
  tarefasEmCurso = SEM_TAREFAS, tarefasLidas = true, tarefasConcluidas = NENHUMA, aoSeguirConclusoes,
  barras = null, aLerEstado = false, erroEstado = false, avisoEstado = null, alteracoes = SEM_ALTERACOES, foco = null,
  aGravarPosicao = false, aoGravarPosicao, aoFalharModelo, avisoTopo, avisosFim,
}: VisorEdificioProps) {
  const podeEditar = podeEditarPedido && !leitura;
  const ondeLista = leitura ? "na lista de ativos" : "na lista da ficha";
  const [aConstruir, setAConstruir] = useState<PapelEditor | null>(null);
  const [cena, setCena] = useState(() => ({ Cena: novaCena(), n: 0 }));
  const [webgl] = useState(() => temWebGL());

  // seleção: controlada pela ficha (ativoSelecionadoId) ou interna, se a ficha não a passar
  const controlada = ativoSelecionadoId !== undefined;
  const [selInterna, setSelInterna] = useState<string | null>(null);
  const sel = controlada ? (ativoSelecionadoId ?? null) : selInterna;
  const tratada = useRef<string | null>(null); // a última seleção já tratada (a que veio do 3D não volta a mexer na câmara)
  /** Já se decidiu o piso de abertura (pelo técnico em serviço) ou a pessoa já escolheu piso ou ativo: não se muda mais sozinho. */
  const aberturaDecidida = useRef(false);

  const [piso, setPiso] = useState<string | null>(null); // null = todos
  const [enquadrar, setEnquadrar] = useState<{ n: number; alvo: "piso" | "ativo" }>({ n: 0, alvo: "piso" });
  const [mover, setMover] = useState(false);
  const [provisoria, setProvisoria] = useState<{ id: string; x: number; z: number; y: number } | null>(null);
  const [contextoPerdido, setContextoPerdido] = useState(false);
  const [verEstado, setVerEstado] = useState(true);
  /** Onde foi o último toque num ativo (0 a 1, da esquerda para a direita): o cartão vai para o lado contrário. */
  const [xToque, setXToque] = useState<number | null>(null);
  /** Já se tocou num ativo: a dica do portal não volta a aparecer. */
  const [jaTocou, setJaTocou] = useState(false);
  const [pedidoEmFoco, setPedidoEmFoco] = useState<string | null>(null);
  const [estrelas, setEstrelas] = useState<SitioTarefa[]>([]);
  const novaCenaLimpa = () => { setContextoPerdido(false); setCena((c) => ({ Cena: novaCena(), n: c.n + 1 })); };

  // o que foi construído à mão; com o modelo do levantamento à vista, manda o modelo
  const construcao = modeloUrl ? null : construcaoGravada;
  const planta = useMemo(
    () => gerarPlanta(ativos, { construcao, ...(provisoria ? { provisorias: { [provisoria.id]: { x: provisoria.x, z: provisoria.z, y: provisoria.y } } } : {}) }),
    [ativos, provisoria, construcao],
  );
  const construido = planta.pisos.some((p) => p.construido);
  const info = useMemo(() => {
    const m: Record<string, InfoAtivo3D> = {};
    for (const a of ativos) m[a.id] = { nome: a.nome, codigo: a.codigo, estado: a.estado };
    return m;
  }, [ativos]);
  const bonecos = useMemo(() => bonecosDasTarefas(tarefasEmCurso, planta), [tarefasEmCurso, planta]);
  const ativoSel = sel ? ativos.find((a) => a.id === sel) : undefined;
  const colSel = sel ? planta.porAtivo[sel] : undefined;

  // o estado de cada ativo (a cor), os marcadores e os pedidos à espera (regrasVisor.ts)
  const ids = useMemo(() => ativos.map((a) => a.id), [ativos]);
  const estadosDosAtivos = useMemo(() => {
    const m: Record<string, EstadoAtivo> = {};
    for (const a of ativos) m[a.id] = a.estado;
    return m;
  }, [ativos]);
  const barrasValidas = erroEstado ? null : barras;
  const cores = useMemo(() => coresDoVisor(ids, barrasValidas, estadosDosAtivos), [ids, barrasValidas, estadosDosAtivos]);
  const contagem = useMemo(() => contarCores(cores), [cores]);
  const temCores = Object.keys(cores).length > 0;
  const aEsperaDeSair = useMemo(() => ativosAEsperaDeSair(alteracoes), [alteracoes]);
  const todos = piso === null;
  const marcadores = useMemo(
    () => marcadoresDoVisor({ ids, barras: barrasValidas, estados: estadosDosAtivos, aEsperaDeSair, todos }),
    [ids, barrasValidas, estadosDosAtivos, aEsperaDeSair, todos],
  );
  const nAlertas = useMemo(
    () => Object.keys(marcadoresDoVisor({ ids, barras: barrasValidas, estados: estadosDosAtivos, aEsperaDeSair: NENHUMA, todos: true })).length,
    [ids, barrasValidas, estadosDosAtivos],
  );
  const fantasmas = useMemo(() => fantasmasDoVisor(equipamentosAEspera(alteracoes), planta), [alteracoes, planta]);

  function escolher(id: string | null) {
    if (id) aberturaDecidida.current = true;
    tratada.current = id;
    if (!controlada) setSelInterna(id);
    if (mover && provisoria && provisoria.id !== id) setProvisoria(null);
    aoSelecionarAtivo?.(id);
  }
  const escolherRef = useRef(escolher);
  escolherRef.current = escolher;

  // seleção vinda de fora (a lista da ficha): muda para o piso do ativo e enquadra-o
  useEffect(() => {
    if (sel === tratada.current) return;
    if (!sel) { tratada.current = null; return; }
    const c = planta.porAtivo[sel];
    if (!c) return; // os ativos ainda não chegaram: trata-se quando chegarem
    tratada.current = sel;
    aberturaDecidida.current = true;
    setPiso(c.piso);
    setEnquadrar((e) => ({ n: e.n + 1, alvo: "ativo" }));
    setXToque(null); // a câmara centra o ativo: o cartão fica no lado do costume
    setPedidoEmFoco(null);
    if (provisoria && provisoria.id !== sel) setProvisoria(null);
  }, [sel, planta, provisoria]);

  // ao abrir: com técnicos em serviço todos no mesmo piso, e sem piso nem ativo escolhidos, abre nesse piso (uma vez só: a
  // releitura de 30 em 30 segundos não volta a mudar a vista)
  useEffect(() => {
    if (aberturaDecidida.current || !tarefasLidas) return;
    aberturaDecidida.current = true;
    if (sel || piso !== null) return;
    const inicial = pisoInicialComTecnicos(bonecos, planta.pisos);
    if (inicial) {
      setPiso(inicial);
      setEnquadrar((e) => ({ n: e.n + 1, alvo: "piso" }));
    }
  }, [tarefasLidas, sel, piso, bonecos, planta]);

  // no modo «Mover ativos», mostra-se só o piso do ativo escolhido (o toque no chão é nesse piso)
  useEffect(() => {
    if (mover && colSel && piso !== colSel.piso) {
      setPiso(colSel.piso);
      setEnquadrar((e) => ({ n: e.n + 1, alvo: "piso" }));
    }
  }, [mover, colSel, piso]);

  // mostrar no 3D o que se escolheu na lista dos pedidos: o ativo a tirar (escolhe-se, como se viesse da lista) ou o sítio do
  // equipamento pedido (muda para o piso dele e realça-o)
  const moldura = useRef<HTMLDivElement>(null);
  const focoTratado = useRef(0);
  const fantasmasRef = useRef(fantasmas);
  fantasmasRef.current = fantasmas;
  useEffect(() => {
    if (!foco || foco.n === focoTratado.current) return;
    focoTratado.current = foco.n;
    aberturaDecidida.current = true;
    if (foco.tipo === "ativo") {
      // sem marcar como tratada: o efeito da seleção vinda de fora muda de piso e enquadra o ativo
      setPedidoEmFoco(null);
      if (!controlada) setSelInterna(foco.id);
      aoSelecionarAtivo?.(foco.id);
    } else {
      const f = fantasmasRef.current.find((x) => x.pedidoId === foco.id);
      if (!f) return; // o piso do pedido não existe na planta: não há sítio para mostrar
      escolherRef.current(null);
      setPedidoEmFoco(f.pedidoId);
      setPiso(f.piso);
      setEnquadrar((e) => ({ n: e.n + 1, alvo: "piso" }));
    }
    moldura.current?.scrollIntoView({ block: "nearest", behavior: menosMovimento() ? "auto" : "smooth" });
    // só reage a um toque novo na lista (foco.n)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco]);

  // a vida do edifício: uma tarefa que sai das «em curso» e aparece concluída dá um som e uma estrela no sítio do técnico
  const memoria = useRef(MEMORIA_VAZIA);
  const seguirRef = useRef(aoSeguirConclusoes);
  seguirRef.current = aoSeguirConclusoes;
  const [tique, setTique] = useState(0);
  useEffect(() => {
    if (!tarefasLidas) return;
    const r = seguirTarefas(memoria.current, bonecos, tarefasConcluidas, Date.now());
    memoria.current = r.mem;
    const aSair = haTarefasASair(r.mem);
    seguirRef.current?.(aSair);
    let espera = 0;
    // quem saiu e nunca aparece concluído esquece-se ao fim de um bocado, mesmo que não chegue leitura nova
    if (aSair) espera = window.setTimeout(() => setTique((t) => t + 1), ESPERA_CONCLUSAO_MS + 1000);
    if (r.festejar.length) {
      tocar("tarefa");
      setEstrelas((e) => [...e.filter((x) => !r.festejar.some((f) => f.tarefaId === x.tarefaId)), ...r.festejar]);
    }
    return () => window.clearTimeout(espera);
  }, [bonecos, tarefasConcluidas, tarefasLidas, tique]);
  useEffect(() => {
    if (estrelas.length === 0) return;
    const t = window.setTimeout(() => setEstrelas([]), DURA_ESTRELA_MS);
    return () => window.clearTimeout(t);
  }, [estrelas]);

  const semNada = ativos.length === 0 && !modeloUrl && !construido;
  const haCena = !semNada && webgl && !contextoPerdido;

  // o cartão do ativo: por cima do 3D quando a moldura é larga, por baixo quando é estreita; no «Mover ativos» não há cartão
  const larguraMoldura = useLargura(moldura, haCena);
  const cartaoPorCima = larguraMoldura >= LARGURA_CARTAO_POR_CIMA;
  const haCartao = !!ativoSel && !mover && aConstruir === null;
  const cartaoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!haCartao) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // uma janela aberta por cima (o pedido de avaria do portal) ou um campo de texto ficam com o Esc
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.tagName === "SELECT" || alvo.isContentEditable)) return;
      fecharCartaoRef.current();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [haCartao]);
  // num ecrã estreito o cartão fica por baixo do 3D: depois de um toque no 3D, garante-se que se vê
  const tocouNo3D = useRef(false);
  useEffect(() => {
    if (!haCartao || cartaoPorCima || !tocouNo3D.current) return;
    tocouNo3D.current = false;
    cartaoRef.current?.scrollIntoView({ block: "nearest", behavior: menosMovimento() ? "auto" : "smooth" });
  }, [haCartao, cartaoPorCima, sel]);

  /** Fecha o cartão do ativo. Se o foco estava lá dentro (o «X», o Esc), passa para a moldura do 3D, para não ficar perdido. */
  const fecharCartao = () => {
    const agora = document.activeElement;
    const dentro = agora instanceof HTMLElement && !!agora.closest("[data-cartao-ativo]");
    escolherRef.current(null);
    if (dentro) moldura.current?.focus({ preventScroll: true });
  };
  const fecharCartaoRef = useRef(fecharCartao);
  fecharCartaoRef.current = fecharCartao;

  const escolherPiso = (k: string | null) => {
    aberturaDecidida.current = true;
    setPiso(k);
    setEnquadrar((e) => ({ n: e.n + 1, alvo: "piso" }));
  };
  const nAEspera = aEsperaDeSair.size + fantasmas.length;
  const rotulo = [
    `3D do edifício com ${planta.pisos.length} ${planta.pisos.length === 1 ? "piso" : "pisos"} e ${ativos.length} ativos`,
    nAlertas ? `${nAlertas} com problema` : "",
    nAEspera ? `${nAEspera} à espera da BMG` : "",
    bonecos.length ? `${bonecos.length} ${bonecos.length === 1 ? "técnico" : "técnicos"} em serviço` : "",
  ].filter(Boolean).join(", ") + `. Os mesmos ativos estão ${ondeLista}.`;
  const aColocar = mover && !!colSel;
  const mostraConstruir = podeConstruir && podeEditar && webgl && !!editor;
  // o cliente decora e arruma o que está construído ou inventado; com o modelo do levantamento à vista não há o que decorar
  const mostraDecorar = podeDecorar && leitura && webgl && !modeloUrl && !!editor;
  const barraSel = sel && !erroEstado ? barras?.[sel] ?? null : null;
  const palavrasSel = ativoSel ? estadoEmPalavras(barraSel, ativoSel.estado) : null;
  const dica = leitura && !sel && !jaTocou && !mover
    ? (acaoAtivo ? "Toque num equipamento, ou escolha-o na lista, para ver o estado ou reportar um problema" : "Toque num equipamento, ou escolha-o na lista, para ver o estado")
    : null;

  const cartao = haCartao && ativoSel ? (
    <CartaoAtivo
      nome={ativoSel.nome}
      codigo={ativoSel.codigo}
      tipo={ativoSel.tipo}
      estado={ativoSel.estado}
      barra={barraSel}
      aLerEstado={aLerEstado}
      aEsperaDeSair={aEsperaDeSair.has(ativoSel.id)}
      nota={colSel && !colSel.automatica && !leitura ? "Posição gravada" : null}
      acao={acaoAtivo ? { rotulo: acaoAtivo.rotulo ?? "Reportar problema", aoClicar: () => acaoAtivo.aoClicar(ativoSel.id) } : null}
      aoFechar={fecharCartao}
    />
  ) : null;

  return (
    <section aria-label="3D do edifício" className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">
            {modeloUrl ? "Modelo do levantamento." : construido ? (leitura ? "O edifício em 3D." : "Construído à mão no modo Construir.") : "Feito a partir dos ativos, até haver o modelo do levantamento."} Toque num ativo para o ver.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {temCores && haCena ? (
            <Button
              variant="outline"
              aria-pressed={verEstado}
              className="min-h-11 gap-2 rounded-none text-xs font-semibold uppercase tracking-[0.14em]"
              onClick={() => setVerEstado((v) => !v)}
            >
              {verEstado ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
              Ver estado
            </Button>
          ) : null}
          {mostraDecorar ? (
            <Button
              className="min-h-11 gap-2 rounded-none text-xs font-semibold uppercase tracking-[0.14em]"
              onClick={() => { escolher(null); setAConstruir("cliente"); }}
            >
              <Sofa className="h-4 w-4" aria-hidden="true" />
              Decorar e arrumar
            </Button>
          ) : null}
          {mostraConstruir ? (
            <Button
              variant="outline"
              className="min-h-11 gap-2 rounded-none text-xs font-semibold uppercase tracking-[0.14em]"
              onClick={() => { setMover(false); setProvisoria(null); setAConstruir("equipa"); }}
            >
              <Hammer className="h-4 w-4" aria-hidden="true" />
              Construir
            </Button>
          ) : null}
          {podeEditar && webgl && !semNada ? (
            <Button
              variant={mover ? "default" : "outline"}
              aria-pressed={mover}
              className="min-h-11 gap-2 rounded-none text-xs font-semibold uppercase tracking-[0.14em]"
              onClick={() => { setMover((m) => !m); setProvisoria(null); }}
            >
              <Move className="h-4 w-4" aria-hidden="true" />
              Mover ativos
            </Button>
          ) : null}
        </div>
      </div>
      {aConstruir && editor ? (
        <Falha3DBms tentarDeNovo={() => setAConstruir(null)}>
          <Suspense fallback={null}>{editor(aConstruir, () => setAConstruir(null))}</Suspense>
        </Falha3DBms>
      ) : null}
      {avisoTopo}

      {planta.pisos.length > 1 ? (
        <div role="group" aria-label="Piso a mostrar" className="flex flex-wrap gap-2">
          {[{ chave: null as string | null, nome: "Todos" }, ...planta.pisos].map((p) => {
            const ativo = piso === p.chave;
            const bloqueado = mover && !!colSel && p.chave !== colSel.piso;
            return (
              <button
                key={p.chave ?? "todos"}
                type="button"
                aria-pressed={ativo}
                disabled={bloqueado}
                onClick={() => escolherPiso(p.chave)}
                className={cn(
                  "min-h-11 min-w-11 border px-4 text-xs font-semibold uppercase tracking-[0.14em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                  ativo ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground hover:border-foreground",
                )}
              >
                {p.nome}
              </button>
            );
          })}
        </div>
      ) : null}

      {semNada ? (
        <p className="border border-dashed border-border bg-card px-4 py-6 text-sm text-muted-foreground">
          Ainda não há ativos neste edifício. O 3D aparece quando houver espaços, equipamentos ou postos, ou quando chegar o modelo do levantamento.
          {mostraConstruir ? " Também o pode fazer à mão: carregue em «Construir»." : ""}
        </p>
      ) : !webgl ? (
        <p role="status" className="border border-border bg-card px-4 py-3 text-sm">
          Este navegador não consegue mostrar o 3D. {leitura ? "A lista de ativos continua a funcionar." : "A lista de ativos da ficha continua a funcionar."}
        </p>
      ) : contextoPerdido ? (
        <div role="status" className="flex h-[40vh] min-h-[240px] w-full flex-col items-start justify-center gap-3 border border-border p-6 text-sm">
          <p>O 3D parou (o navegador libertou a memória do 3D, por exemplo com o telemóvel em segundo plano).</p>
          <Button variant="outline" className="min-h-11 rounded-none" onClick={novaCenaLimpa}>Tentar de novo</Button>
        </div>
      ) : (
        <div>
          <div ref={moldura} tabIndex={-1} className="relative h-[60vh] min-h-[320px] max-h-[680px] w-full overflow-hidden border border-border focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <Falha3DBms key={cena.n} tentarDeNovo={novaCenaLimpa}>
              <Suspense fallback={<p role="status" className="grid h-full place-items-center text-sm text-muted-foreground">A abrir o 3D…</p>}>
                <cena.Cena
                  planta={planta}
                  info={info}
                  pisoVisivel={piso}
                  selecionadoId={sel}
                  bonecos={bonecos}
                  modeloUrl={modeloUrl}
                  enquadrar={enquadrar}
                  aColocar={aColocar}
                  estados={verEstado ? cores : null}
                  marcadores={marcadores}
                  fantasmas={fantasmas}
                  fantasmaSelId={pedidoEmFoco}
                  estrelas={estrelas}
                  rotuloSelecionado={!haCartao}
                  aoTocarAtivo={(id, onde) => {
                    tocar("escolher");
                    setJaTocou(true);
                    setXToque(onde?.x ?? null);
                    setPedidoEmFoco(null);
                    tocouNo3D.current = true;
                    escolher(id);
                  }}
                  aoTocarVazio={() => { if (!mover) { setPedidoEmFoco(null); escolher(null); } }}
                  aoTocarChao={(x, z) => {
                    if (!sel || !colSel) return;
                    const cx = Math.min(planta.largura, Math.max(0, x)), cz = Math.min(planta.profundidade, Math.max(0, z));
                    // a posição grava-se em metros absolutos (com construção, a laje não começa no zero)
                    setProvisoria({ id: sel, x: arred(cx + planta.origemX), z: arred(cz + planta.origemZ), y: ativoSel?.pos_y ?? 0 });
                  }}
                  aoFalharModelo={() => aoFalharModelo?.()}
                  aoPerderContexto={() => setContextoPerdido(true)}
                  rotulo={rotulo}
                />
              </Suspense>
            </Falha3DBms>
            {aColocar ? (
              <p className="pointer-events-none absolute inset-x-0 top-0 border-b border-border bg-background/95 px-3 py-2 text-xs">
                Toque no chão do piso para pôr <b>{ativoSel?.nome}</b> nesse sítio.
              </p>
            ) : null}
            {dica ? (
              <p className="pointer-events-none absolute inset-x-3 top-3 z-30 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 border border-foreground bg-background/95 px-3 py-2 text-xs font-semibold leading-snug">
                <Pointer className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                {dica}
              </p>
            ) : null}
            {cartao && cartaoPorCima ? (
              <div data-cartao-ativo="" className={cn("absolute top-3 z-30 max-h-[calc(100%-1.5rem)] w-[min(330px,46%)] overflow-y-auto", ladoDoCartao(xToque) === "esquerda" ? "left-3" : "right-3")}>
                {cartao}
              </div>
            ) : null}
          </div>
          {cartao && !cartaoPorCima ? <div ref={cartaoRef} data-cartao-ativo="" className="-mt-px scroll-mb-3">{cartao}</div> : null}
        </div>
      )}

      {/* a legenda: o que as cores e os marcadores querem dizer, sempre com ícone e texto, e quantos ativos há de cada */}
      {haCena ? (
        <div className="space-y-1.5 text-xs">
          {verEstado && temCores ? (
            <ul aria-label="Legenda do estado dos ativos" className="flex flex-wrap gap-x-4 gap-y-1.5">
              {(barras ? ORDEM_CORES : ORDEM_CORES.filter((c) => contagem[c] > 0)).map((c) => (
                <li key={c} className={cn("flex items-center gap-1.5", contagem[c] === 0 && "text-muted-foreground")}>
                  <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 rounded-full border-[3px]" style={{ borderColor: COR_ANEL[c] }} />
                  <IconeEstado cor={c} className="h-3.5 w-3.5" />
                  <span>{NOME_COR[c]}</span>
                  <span className="font-semibold tabular-nums">{contagem[c]}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {nAlertas || nAEspera || bonecos.length ? (
            <ul aria-label="Legenda dos marcadores" className="flex flex-wrap gap-x-4 gap-y-1.5">
              {nAlertas ? <li className="flex items-center gap-1.5"><Bolinha cor={COR_MARCADOR.problema}><TriangleAlert className="h-3 w-3" /></Bolinha>Problema por resolver</li> : null}
              {bonecos.length && piso !== null ? <li className="flex items-center gap-1.5"><Bolinha cor={COR_MARCADOR.tarefa}><Wrench className="h-3 w-3" /></Bolinha>Técnico em serviço</li> : null}
              {nAEspera && piso !== null ? <li className="flex items-center gap-1.5"><Bolinha cor={COR_MARCADOR.espera} sinal={SINAL_ESCURO}><Hourglass className="h-3 w-3" /></Bolinha>À espera da BMG</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}
      {erroEstado ? <p role="status" className="text-xs text-muted-foreground">Não foi possível ler o estado dos equipamentos.</p> : null}
      {avisoEstado && !erroEstado ? <p role="status" className="text-xs text-muted-foreground">{avisoEstado}</p> : null}

      {/* o mesmo que o 3D mostra, em texto (leitores de ecrã); no «Mover ativos», em que não há cartão, fica à vista */}
      <div aria-live="polite" className={cn("text-sm", mover ? "min-h-6" : "sr-only")}>
        {ativoSel ? (
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{ativoSel.nome}</span>
            {ativoSel.codigo ? <span className="text-muted-foreground">{ativoSel.codigo}</span> : null}
            <span className="text-muted-foreground">{NOME_TIPO[ativoSel.tipo]}</span>
            {ativoSel.estado !== "ok" ? (
              <Chip tom={ativoSel.estado === "avaria" ? "alerta" : "aviso"}>{NOME_ESTADO[ativoSel.estado]}</Chip>
            ) : palavrasSel ? <span>{palavrasSel.texto}</span> : null}
            {colSel && !colSel.automatica && !leitura ? <span className="text-muted-foreground">· posição gravada</span> : null}
          </p>
        ) : mover ? (
          <p className="text-muted-foreground">Escolha o ativo a mover: toque nele no 3D ou na lista.</p>
        ) : null}
      </div>

      {mover && ativoSel ? (
        <div className="flex flex-wrap gap-2 border-y border-border py-3">
          <BotaoPrincipal
            seta={false}
            disabled={!provisoria || provisoria.id !== ativoSel.id || aGravarPosicao || !aoGravarPosicao}
            onClick={() => {
              if (!provisoria) return;
              aoGravarPosicao?.(provisoria.id, { x: provisoria.x, y: provisoria.y, z: provisoria.z }, () => setProvisoria(null));
            }}
          >
            {aGravarPosicao ? "A gravar…" : "Guardar posição"}
          </BotaoPrincipal>
          <Button
            variant="outline"
            className="min-h-11 rounded-none"
            disabled={aGravarPosicao || !aoGravarPosicao || (ativoSel.pos_x == null && ativoSel.pos_z == null && !provisoria)}
            onClick={() => aoGravarPosicao?.(ativoSel.id, null, () => setProvisoria(null))}
          >
            Repor a posição automática
          </Button>
          {provisoria ? (
            <Button variant="ghost" className="min-h-11 rounded-none" onClick={() => setProvisoria(null)}>Desfazer</Button>
          ) : null}
          <Button variant="ghost" className="min-h-11 rounded-none" onClick={() => escolher(null)}>Escolher outro</Button>
        </div>
      ) : null}

      {bonecos.length ? (
        <div className="text-sm">
          <Etiqueta>Técnicos no edifício</Etiqueta>
          <ul className="mt-1 space-y-1">
            {bonecos.map((b) => {
              const t = tarefasEmCurso.find((x) => x.id === b.tarefaId);
              const onde = t?.ativo_id ? info[t.ativo_id]?.nome : null;
              return <li key={b.tarefaId}>{b.etiqueta}{onde ? `, em ${onde}` : ", à entrada"}</li>;
            })}
          </ul>
        </div>
      ) : null}

      {avisosFim}
    </section>
  );
}
