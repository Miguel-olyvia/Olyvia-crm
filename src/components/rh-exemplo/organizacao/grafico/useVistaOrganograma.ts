/**
 * A vista do organograma (deslocação e zoom), só UI: arrastar com o rato ou a caneta, Ctrl/⌘ + roda a aproximar à volta do
 * cursor (a pinça do trackpad chega como Ctrl + roda), dois dedos a mover e a aproximar (pinça), botões +/− e «Ajustar ao
 * ecrã». A roda sem Ctrl desloca a página, e em ecrã tátil um dedo também (o ecrã tem `touch-action: pan-y`). Um arrasto
 * não conta como clique no nó onde começou.
 *
 * A deslocação e o zoom NÃO passam pelo estado do React: escrevem o `transform` diretamente no elemento do desenho
 * (`desenhoRef`), para que arrastar não volte a desenhar os nós. Só a percentagem do zoom se atualiza, por subscrição
 * (`escala.subscrever`/`escala.ler`, para `useSyncExternalStore`).
 */
import {
  useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent as PointerEventReact, type MouseEvent as MouseEventReact,
} from "react";
import { ajustarAoEcra, centrarNo, noAVista, zoomEm, type NoPosicionado, type Vista } from "@/components/rh-exemplo/organizacao/grafico/layout";

/** Distância (px) a partir da qual o gesto é um arrasto e não um clique. */
const LIMIAR_ARRASTO = 4;
const PASSO_RODA = 1.12;
const PASSO_BOTAO = 1.2;

type Ponto = { x: number; y: number };

const distancia = (a: Ponto, b: Ponto): number => Math.hypot(a.x - b.x, a.y - b.y);
const meio = (a: Ponto, b: Ponto): Ponto => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** O `transform` CSS de uma vista. */
export const transformDaVista = (v: Vista): string => `translate(${v.x}px, ${v.y}px) scale(${v.escala})`;

/** A roda só aproxima com Ctrl ou ⌘ (a pinça do trackpad também chega assim); sem eles, a página desloca-se. */
export const rodaAproxima = (e: Pick<WheelEvent, "ctrlKey" | "metaKey">): boolean => e.ctrlKey || e.metaKey;

/** As medidas do ecrã do organograma (0 sem elemento). */
function medirEcra(el: HTMLDivElement | null): { largura: number; altura: number; esq: number; topo: number } {
  const r = el?.getBoundingClientRect();
  return { largura: el?.clientWidth ?? 0, altura: el?.clientHeight ?? 0, esq: r?.left ?? 0, topo: r?.top ?? 0 };
}

export function useVistaOrganograma(tamanho: { largura: number; altura: number }) {
  const ecraRef = useRef<HTMLDivElement>(null);
  const desenhoRef = useRef<HTMLDivElement>(null);
  const vistaRef = useRef<Vista>({ x: 0, y: 0, escala: 1 });
  const ouvintesEscala = useRef(new Set<() => void>());
  const ponteiros = useRef(new Map<number, Ponto>());
  const inicio = useRef<Ponto | null>(null);
  const arrastou = useRef(false);

  /** Muda a vista: escreve o `transform` no desenho e só avisa quem mostra a percentagem se a escala mudou. */
  const setVista = useCallback((f: (v: Vista) => Vista): void => {
    const antes = vistaRef.current;
    const nova = f(antes);
    if (nova === antes) return;
    vistaRef.current = nova;
    if (desenhoRef.current) desenhoRef.current.style.transform = transformDaVista(nova);
    if (nova.escala !== antes.escala) ouvintesEscala.current.forEach((ouvir) => ouvir());
  }, []);

  // A vista inicial no desenho (o `style` do React nunca leva o `transform`, para não o repor a cada desenho).
  useLayoutEffect(() => {
    if (desenhoRef.current) desenhoRef.current.style.transform = transformDaVista(vistaRef.current);
  }, []);

  const subscrever = useCallback((ouvir: () => void) => {
    ouvintesEscala.current.add(ouvir);
    return () => { ouvintesEscala.current.delete(ouvir); };
  }, []);
  const ler = useCallback(() => vistaRef.current.escala, []);

  const ecra = (): { largura: number; altura: number; esq: number; topo: number } => medirEcra(ecraRef.current);

  const ajustar = useCallback(() => {
    const el = ecraRef.current;
    const v = ajustarAoEcra(tamanho, (el?.clientWidth ?? 0) - 16, (el?.clientHeight ?? 0) - 16);
    if (v) setVista(() => ({ ...v, x: v.x + 8, y: 8 }));
  }, [tamanho, setVista]);

  // Ao abrir, o desenho inteiro à vista (só uma vez: depois quem manda é o utilizador).
  const ajustado = useRef(false);
  useEffect(() => {
    if (ajustado.current || tamanho.largura === 0) return;
    ajustado.current = true;
    ajustar();
  }, [ajustar, tamanho.largura]);

  const zoomNoCentro = (fator: number): void => {
    const { largura, altura } = ecra();
    setVista((v) => zoomEm(v, largura / 2, altura / 2, v.escala * fator));
  };

  // A roda do rato: ouvinte não passivo, para impedir o zoom da página só quando é o organograma a aproximar (Ctrl/⌘).
  useEffect(() => {
    const el = ecraRef.current;
    if (!el) return undefined;
    const aoRodar = (e: WheelEvent): void => {
      if (!rodaAproxima(e)) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const fator = e.deltaY < 0 ? PASSO_RODA : 1 / PASSO_RODA;
      setVista((v) => zoomEm(v, e.clientX - r.left, e.clientY - r.top, v.escala * fator));
    };
    el.addEventListener("wheel", aoRodar, { passive: false });
    return () => el.removeEventListener("wheel", aoRodar);
  }, [setVista]);

  const aoPremir = (e: PointerEventReact<HTMLDivElement>): void => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    ponteiros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ponteiros.current.size === 1) {
      inicio.current = { x: e.clientX, y: e.clientY };
      arrastou.current = false;
    }
  };

  const aoMover = (e: PointerEventReact<HTMLDivElement>): void => {
    const antes = ponteiros.current.get(e.pointerId);
    if (!antes) return;
    const agora = { x: e.clientX, y: e.clientY };
    if (ponteiros.current.size >= 2) {
      // Pinça: o meio dos dois dedos fica parado e a escala segue a distância entre eles.
      const outros = [...ponteiros.current.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
      const outro = outros[0];
      ponteiros.current.set(e.pointerId, agora);
      if (!outro) return;
      arrastou.current = true;
      const d0 = distancia(antes, outro);
      const d1 = distancia(agora, outro);
      const m0 = meio(antes, outro);
      const m1 = meio(agora, outro);
      const { esq, topo } = ecra();
      setVista((v) => {
        const z = d0 > 0 ? zoomEm(v, m1.x - esq, m1.y - topo, (v.escala * d1) / d0) : v;
        return { ...z, x: z.x + m1.x - m0.x, y: z.y + m1.y - m0.y };
      });
      return;
    }
    ponteiros.current.set(e.pointerId, agora);
    // Um dedo sozinho não arrasta o organograma: deixa a página deslocar-se (dois dedos movem e aproximam).
    if (e.pointerType === "touch") return;
    const origem = inicio.current;
    if (!arrastou.current && origem && distancia(origem, agora) < LIMIAR_ARRASTO) return;
    if (!arrastou.current) {
      arrastou.current = true;
      // Só agora se prende o ponteiro: um clique simples num nó continua a chegar ao nó.
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    setVista((v) => ({ ...v, x: v.x + agora.x - antes.x, y: v.y + agora.y - antes.y }));
  };

  const aoLargar = (e: PointerEventReact<HTMLDivElement>): void => {
    ponteiros.current.delete(e.pointerId);
    if (ponteiros.current.size === 0) inicio.current = null;
  };

  /** Depois de um arrasto, o clique que o browser dispara no fim não abre nada. */
  const aoClicarCaptura = (e: MouseEventReact<HTMLDivElement>): void => {
    if (!arrastou.current) return;
    arrastou.current = false;
    e.stopPropagation();
    e.preventDefault();
  };

  const centrar = useCallback((no: NoPosicionado): void => {
    const { largura, altura } = medirEcra(ecraRef.current);
    setVista((v) => centrarNo(v, no, largura, altura));
  }, [setVista]);

  /** Traz o nó à vista se estiver fora (o foco do teclado nunca fica escondido); não mexe no zoom. */
  const mostrar = (no: NoPosicionado): void => {
    const { largura, altura } = ecra();
    if (largura === 0) return;
    setVista((v) => (noAVista(v, no, largura, altura) ? v : centrarNo(v, no, largura, altura, 0)));
  };

  return {
    ecraRef, desenhoRef, ajustar, centrar, mostrar,
    /** A escala atual, para `useSyncExternalStore` (a percentagem do zoom é o único texto que muda com a vista). */
    escala: { subscrever, ler },
    aproximar: () => zoomNoCentro(PASSO_BOTAO),
    afastar: () => zoomNoCentro(1 / PASSO_BOTAO),
    gestos: { onPointerDown: aoPremir, onPointerMove: aoMover, onPointerUp: aoLargar, onPointerCancel: aoLargar, onClickCapture: aoClicarCaptura },
  };
}
