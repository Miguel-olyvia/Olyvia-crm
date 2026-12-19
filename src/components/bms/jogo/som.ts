// Sons curtos do jogo, sintetizados com a Web Audio API (sem ficheiros de áudio).
// Todos os sons são originais e suaves. Nada toca antes do primeiro gesto do utilizador.
import { useCallback, useSyncExternalStore } from "react";

export type Som =
  | "pousar"
  | "rodar"
  | "apagar"
  | "erro"
  | "escolher"
  | "guardar"
  | "conquista"
  | "piso"
  | "desenhar"
  | "tarefa";

export interface NotaSom {
  freq: number;
  inicio: number;
  duracao: number;
  onda: OscillatorType;
  volume: number;
}

const CHAVE = "bmg-jogo-som";
const VOLUME_GERAL = 0.18;
const INTERVALO_MIN_MS = 125; // no máximo ~8 sons por segundo
const ATAQUE = 0.008;

const n = (freq: number, inicio: number, duracao: number, onda: OscillatorType, volume: number): NotaSom => ({
  freq,
  inicio,
  duracao,
  onda,
  volume,
});

const NOTAS: Record<Som, NotaSom[]> = {
  // um «toc» redondo que cai
  pousar: [n(320, 0, 0.12, "sine", 0.9), n(190, 0.03, 0.14, "triangle", 0.5)],
  // dois toques curtos e agudos
  rodar: [n(660, 0, 0.06, "triangle", 0.6), n(880, 0.06, 0.07, "triangle", 0.6)],
  // varrimento descendente
  apagar: [n(520, 0, 0.09, "triangle", 0.7), n(340, 0.07, 0.09, "triangle", 0.6), n(210, 0.14, 0.12, "sine", 0.6)],
  // duas notas graves e próximas, sem aspereza
  erro: [n(180, 0, 0.14, "square", 0.35), n(150, 0.13, 0.2, "square", 0.35)],
  // «clique» leve
  escolher: [n(740, 0, 0.05, "sine", 0.6), n(1110, 0.02, 0.05, "sine", 0.35)],
  // acorde de duas notas a fechar
  guardar: [n(523, 0, 0.12, "sine", 0.7), n(784, 0.1, 0.22, "sine", 0.7), n(1047, 0.1, 0.22, "sine", 0.3)],
  // arpejo a subir, 4 notas
  conquista: [
    n(523, 0, 0.2, "triangle", 0.7),
    n(659, 0.14, 0.2, "triangle", 0.7),
    n(784, 0.28, 0.22, "triangle", 0.7),
    n(1047, 0.44, 0.7, "sine", 0.8),
  ],
  // passos curtos a subir (escada)
  piso: [n(392, 0, 0.09, "sine", 0.6), n(494, 0.08, 0.09, "sine", 0.6), n(587, 0.16, 0.14, "sine", 0.6)],
  // risco suave, muito curto
  desenhar: [n(980, 0, 0.04, "sine", 0.4), n(1240, 0.02, 0.05, "sine", 0.25)],
  // «ding» de tarefa concluída
  tarefa: [n(880, 0, 0.14, "sine", 0.7), n(1319, 0.09, 0.26, "sine", 0.6)],
};

/** Pura e testável: as notas de cada som. */
export function notasDoSom(som: Som): NotaSom[] {
  return (NOTAS[som] ?? []).map((x) => ({ ...x }));
}

// ---------- estado ----------
const temJanela = typeof window !== "undefined";
let ligado: boolean | null = null;
let gestoFeito = false;
let ctx: AudioContext | null = null;
let ultimoMs = 0;
const ouvintes = new Set<() => void>();

function lerGuardado(): boolean {
  try {
    if (temJanela) return window.localStorage.getItem(CHAVE) !== "0";
  } catch {
    /* localStorage indisponível: fica ligado */
  }
  return true;
}

export function somLigado(): boolean {
  if (ligado === null) ligado = lerGuardado();
  return ligado;
}

export function ligarSom(valor: boolean): void {
  ligado = valor;
  try {
    if (temJanela) window.localStorage.setItem(CHAVE, valor ? "1" : "0");
  } catch {
    /* sem persistência */
  }
  ouvintes.forEach((f) => f());
}

function subscrever(f: () => void): () => void {
  ouvintes.add(f);
  // outro separador a mudar a preferência
  const aoMudar = (e: StorageEvent) => {
    if (e.key === CHAVE) {
      ligado = e.newValue !== "0";
      f();
    }
  };
  if (temJanela) window.addEventListener("storage", aoMudar);
  return () => {
    ouvintes.delete(f);
    if (temJanela) window.removeEventListener("storage", aoMudar);
  };
}

/** Hook React: [ligado, mudar]. */
export function useSom(): [boolean, (ligado: boolean) => void] {
  const valor = useSyncExternalStore(subscrever, somLigado, () => true);
  const mudar = useCallback((v: boolean) => ligarSom(v), []);
  return [valor, mudar];
}

// ---------- gesto do utilizador ----------
function marcarGesto() {
  gestoFeito = true;
}
if (temJanela) {
  for (const ev of ["pointerdown", "keydown", "touchstart"]) {
    window.addEventListener(ev, marcarGesto, { capture: true, passive: true });
  }
}

function obterContexto(): AudioContext | null {
  if (ctx && ctx.state !== "closed") return ctx;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

/** Toca um som. Nunca lança. */
export function tocar(som: Som): void {
  try {
    if (!temJanela || !gestoFeito || !somLigado()) return;
    const agora = Date.now();
    if (agora - ultimoMs < INTERVALO_MIN_MS) return;
    const c = obterContexto();
    if (!c) return;
    ultimoMs = agora;
    if (c.state === "suspended") void c.resume().catch(() => undefined);

    const base = c.currentTime + 0.01;
    for (const nota of notasDoSom(som)) {
      const osc = c.createOscillator();
      const ganho = c.createGain();
      const t0 = base + nota.inicio;
      const t1 = t0 + nota.duracao;
      const pico = Math.max(0.0002, nota.volume * VOLUME_GERAL);
      osc.type = nota.onda;
      osc.frequency.setValueAtTime(nota.freq, t0);
      ganho.gain.setValueAtTime(0.0001, t0);
      ganho.gain.linearRampToValueAtTime(pico, t0 + Math.min(ATAQUE, nota.duracao / 2));
      ganho.gain.exponentialRampToValueAtTime(0.0001, t1);
      osc.connect(ganho);
      ganho.connect(c.destination);
      osc.start(t0);
      osc.stop(t1 + 0.02);
      osc.onended = () => {
        try {
          osc.disconnect();
          ganho.disconnect();
        } catch {
          /* já desligado */
        }
      };
    }
  } catch {
    /* o som nunca pode partir o jogo */
  }
}
