import { useCallback, useEffect, useRef, useState } from "react";

type Intensidade = "pequena" | "normal" | "grande";

const CORES = ["#4462FF", "#FFD503", "#F4EFE4", "#1B1D22", "#7BC9A0", "#F08A7B"];
const QUANTIDADE: Record<Intensidade, number> = { pequena: 40, normal: 90, grande: 160 };
const DURACAO_MS: Record<Intensidade, number> = { pequena: 1200, normal: 1600, grande: 2000 };

interface Confete {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tam: number;
  rot: number;
  vrot: number;
  cor: string;
  forma: 0 | 1;
}

/** Chuva curta de confetes por cima de tudo. Dispara quando `quando` muda para um valor diferente de 0. */
export function Festa({ quando, intensidade = "normal" }: { quando: number; intensidade?: Intensidade }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!quando) return;
    const canvas = ref.current;
    if (!canvas || typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const g = canvas.getContext("2d");
    if (!g) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const L = window.innerWidth;
    const A = window.innerHeight;
    canvas.width = Math.floor(L * dpr);
    canvas.height = Math.floor(A * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const total = QUANTIDADE[intensidade];
    const duracao = DURACAO_MS[intensidade];
    const pecas: Confete[] = Array.from({ length: total }, () => {
      const lado = Math.random();
      return {
        x: lado < 0.5 ? L * (0.15 + Math.random() * 0.7) : L * Math.random(),
        y: A * (0.25 + Math.random() * 0.1),
        vx: (Math.random() - 0.5) * 520,
        vy: -260 - Math.random() * 420,
        tam: 5 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        cor: CORES[Math.floor(Math.random() * CORES.length)],
        forma: Math.random() < 0.5 ? 0 : 1,
      };
    });

    let raf = 0;
    let anterior = performance.now();
    const inicio = anterior;

    const limpar = () => g.clearRect(0, 0, L, A);

    const passo = (agora: number) => {
      const dt = Math.min(0.05, (agora - anterior) / 1000);
      anterior = agora;
      const decorrido = agora - inicio;
      limpar();
      if (decorrido >= duracao) {
        raf = 0;
        return;
      }
      const desvanece = Math.max(0, Math.min(1, (duracao - decorrido) / 400));
      g.globalAlpha = desvanece;
      for (const p of pecas) {
        p.vy += 900 * dt;
        p.vx *= 1 - 0.8 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.fillStyle = p.cor;
        if (p.forma === 0) {
          g.fillRect(-p.tam / 2, -p.tam / 4, p.tam, p.tam / 2);
        } else {
          g.beginPath();
          g.arc(0, 0, p.tam / 3, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      }
      g.globalAlpha = 1;
      raf = requestAnimationFrame(passo);
    };
    raf = requestAnimationFrame(passo);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      limpar();
    };
  }, [quando, intensidade]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 h-full w-full"
      style={{ zIndex: 700 }}
    />
  );
}

/** Hook auxiliar: `festejar()` muda `quando` para um valor novo e diferente de 0. */
export function useFesta(): { quando: number; festejar: () => void } {
  const [quando, setQuando] = useState(0);
  const festejar = useCallback(() => setQuando((q) => q + 1), []);
  return { quando, festejar };
}
