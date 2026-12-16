// BMG-Services (fase 1): a fachada do edifício em SVG, portada de `fachadaSVG` do protótipo aprovado (vault/olyvia-edificios):
// estilo (azulejo com padrão, pombalino com ferros, moderno com varandas em banda, torre de vidro), janelas acesas/apagadas
// (sempre as mesmas para o mesmo edifício), cobertura (plana com cornija e casa das máquinas, telhado, mansarda), a cor da
// fachada, os prédios vizinhos, a calçada e a sombra. As cores vêm das classes `bf-*` de styles/tema-bmg.css (claro e escuro).
// Sem three.js: leve, serve para os cartões da Carteira, o herói e a ficha.
import { useId, type CSSProperties, type ReactElement } from "react";
import { corOk, hash, rng } from "@/components/bmg/maquete/geometria";
import type { Maquete } from "@/hooks/bmg/tipos";
import { cn } from "@/lib/utils";

const limitar = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const inteiro = (v: unknown) => { const n = parseInt(String(v ?? ""), 10); return Number.isFinite(n) ? n : 0; };
const f1 = (n: number) => n.toFixed(1);

export type DadosFachada = Pick<Maquete, "pisos" | "fracoes_por_piso" | "estilo" | "cobertura" | "cor">;

export interface FachadaEdificioProps {
  /** A maquete do edifício (pisos, frações por piso, estilo, cobertura, cor). Sem maquete: 4 pisos, pombalino, plana. */
  m: Partial<DadosFachada> | null | undefined;
  /** A semente das janelas (o id do edifício): o mesmo edifício tem sempre as mesmas janelas acesas. */
  semente: string;
  /** Para o rótulo acessível («Fachada de …, N pisos»). */
  nome?: string;
  /** Com o fundo de céu tingido pela cor da fachada (o cartão da Carteira). */
  ceu?: boolean;
  /** Sem calçada nem prédios vizinhos (as fachadas do herói). */
  semRua?: boolean;
  /** Decorativa (o herói): aria-hidden, sem rótulo. */
  decorativa?: boolean;
  className?: string;
}

export function FachadaEdificio({ m, semente, nome, ceu, semRua, decorativa, className }: FachadaEdificioProps) {
  const pid = `fz${useId().replace(/[^\w-]/g, "")}`;
  const W = 260, HH = 200, D = 14;
  const pisos = limitar(inteiro(m?.pisos ?? 4), 0, 40);
  const fpp = limitar(inteiro(m?.fracoes_por_piso ?? 2), 1, 8);
  const c = corOk(m?.cor);
  const est = m?.estilo ?? "pombalino";
  const cob = m?.cobertura ?? "plana";
  const fl = pisos + 1;
  const gy = HH - 24;
  const fh = Math.min(20, (gy - 36) / (fl + 0.6));
  const bw = est === "vidro" ? 120 : est === "azulejo" ? 118 : 146;
  const x = Math.round((W - bw) / 2 - 8);
  const top = gy - fl * fh;
  const r = rng(hash(semente));
  const cols = est === "vidro" ? 7 : limitar(fpp * 2, 3, 6);
  const cw = (bw - 16) / cols;

  const janelas: ReactElement[] = [];
  for (let i = 1; i <= pisos; i++) {
    const y = gy - (i + 1) * fh;
    for (let k = 0; k < cols; k++) {
      const wx = x + 8 + k * cw;
      const cls = r() < 0.6 ? "bf-w" : "bf-wo";
      if (est === "vidro") {
        janelas.push(<rect key={`${i}-${k}`} className={cls} x={f1(wx + 0.6)} y={f1(y + 2)} width={f1(cw - 1.2)} height={f1(fh - 4)} opacity={0.85} />);
      } else {
        const ww = cw * 0.56, wh = fh * (est === "moderno" ? 0.5 : 0.66), ox = wx + (cw - ww) / 2, oy = y + fh * 0.2;
        janelas.push(<rect key={`${i}-${k}`} className={cls} x={f1(ox)} y={f1(oy)} width={f1(ww)} height={f1(wh)} rx={0.8} />);
        if (est !== "moderno") janelas.push(<rect key={`${i}-${k}-f`} className="bf-ferro" x={f1(ox - 1.5)} y={f1(oy + wh - 0.5)} width={f1(ww + 3)} height={1.6} />);
      }
    }
    if (est === "moderno") janelas.push(<rect key={`${i}-v`} className="bf-varanda" x={x + 3} y={f1(y + fh - 2.5)} width={bw - 6} height={2} />);
  }

  const rotulo = `Fachada de ${nome ?? "edifício"}, ${pisos} ${pisos === 1 ? "piso" : "pisos"}`;
  const svg = (
    <svg viewBox={`0 0 ${W} ${HH}`} className={cn("bmg-fach", !ceu && className)} style={{ "--c": c } as CSSProperties}
      {...(decorativa ? { "aria-hidden": true, focusable: false } : { role: "img", "aria-label": rotulo })}>
      {est === "azulejo" ? (
        <defs>
          <pattern id={pid} width="8" height="8" patternUnits="userSpaceOnUse">
            <rect width="8" height="8" className="bf-az-f" />
            <path d="M4 1L7 4L4 7L1 4Z" className="bf-az-d" />
          </pattern>
        </defs>
      ) : null}
      {semRua ? null : (
        <>
          <rect className="bf-viz" x={8} y={gy - 64} width={x - 16} height={64} rx={2} />
          <rect className="bf-viz" x={x + bw + D + 8} y={gy - 84} width={W - x - bw - D - 14} height={84} rx={2} />
        </>
      )}
      <ellipse className="bf-sombra" cx={x + bw / 2 + D} cy={gy + 3} rx={bw * 0.7} ry={6} />
      {semRua ? null : <rect className="bf-calcada" x={0} y={gy} width={W} height={HH - gy} />}
      <polygon className="bf-lado" points={`${x + bw},${top} ${x + bw + D},${top - D * 0.6} ${x + bw + D},${gy - D * 0.6} ${x + bw},${gy}`} />
      <polygon className="bf-topo" points={`${x},${top} ${x + D},${top - D * 0.6} ${x + bw + D},${top - D * 0.6} ${x + bw},${top}`} />
      <rect className={est === "vidro" ? "bf-vidro-frente" : "bf-tom"} x={x} y={top} width={bw} height={gy - top} />
      {est === "azulejo" ? <rect fill={`url(#${pid})`} opacity={0.55} x={x} y={top} width={bw} height={Math.max(0, gy - top - fh)} /> : null}
      {janelas}
      <rect className="bf-porta" x={f1(x + bw / 2 - fh * 0.45)} y={f1(gy - fh * 0.82)} width={f1(fh * 0.9)} height={f1(fh * 0.82)} />
      {cob === "telhado" ? (
        <polygon className="bf-telha" points={`${x - 3},${top} ${x + bw + 3},${top} ${x + bw - 10},${top - fh * 0.8} ${x + 10},${top - fh * 0.8}`} />
      ) : cob === "mansarda" ? (
        <polygon className="bf-mansarda" points={`${x},${top} ${x + bw},${top} ${x + bw - 8},${top - fh * 0.9} ${x + 8},${top - fh * 0.9}`} />
      ) : (
        <>
          <rect className="bf-cornija" x={x - 2} y={top - 3} width={bw + 4} height={4} />
          <rect className="bf-tom" x={f1(x + bw * 0.55)} y={f1(top - fh * 0.7)} width={f1(bw * 0.2)} height={f1(fh * 0.7)} />
        </>
      )}
      <rect className="bf-aresta" x={x} y={top} width={2.5} height={gy - top} />
    </svg>
  );
  if (!ceu) return svg;
  return <span className={cn("bmg-ceu", className)} style={{ "--c": c } as CSSProperties}>{svg}</span>;
}
