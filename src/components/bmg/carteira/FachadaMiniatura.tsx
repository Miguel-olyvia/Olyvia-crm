// BMG-Services (fase 1): a miniatura do edifício nos cartões da Carteira (fachadaSVG do protótipo, simplificada): uma fachada em
// SVG com os pisos, as janelas, o r/c com a porta e a cobertura, a partir dos dados da maquete. Sem three.js (leve, na lista).
import { corOk } from "@/components/bmg/maquete/geometria";
import type { Maquete } from "@/hooks/bmg/tipos";

const limitar = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function FachadaMiniatura({ m, className, titulo }: { m: Maquete | null; className?: string; titulo?: string }) {
  const pisos = limitar(Math.trunc(m?.pisos ?? 4), 0, 40);
  const estilo = m?.estilo ?? "pombalino";
  const cobertura = estilo === "vidro" ? "plana" : m?.cobertura ?? "plana";
  const cor = estilo === "vidro" ? "#33495f" : corOk(m?.cor);
  const largura = limitar(m?.largura ?? 18, 8, 80);
  const colunas = limitar(Math.round(largura / 3.2), 3, 9);
  // o desenho cabe num viewBox 200×160: pisos mais baixos quanto mais pisos houver
  const visiveis = Math.min(pisos, 14);
  const hRC = 22;
  const hp = visiveis ? Math.min(16, (112 - hRC) / visiveis) : 0;
  const W = 120;
  const x0 = (200 - W) / 2;
  const chao = 150;
  const topo = chao - hRC - visiveis * hp;
  const jw = (W / colunas) * 0.5;
  const telhado = cobertura === "telhado" ? `M${x0 - 4} ${topo} L${x0 + W / 2} ${topo - 18} L${x0 + W + 4} ${topo} Z`
    : cobertura === "mansarda" ? `M${x0 - 2} ${topo} L${x0 + 8} ${topo - 12} L${x0 + W - 8} ${topo - 12} L${x0 + W + 2} ${topo} Z` : null;
  return (
    <svg viewBox="0 0 200 160" className={className} role="img" aria-label={titulo ? `Fachada de ${titulo}` : "Fachada do edifício"}>
      <rect x="0" y={chao} width="200" height="10" fill="hsl(var(--muted-foreground) / 0.25)" />
      {telhado ? <path d={telhado} fill={cobertura === "telhado" ? "#a8492a" : "#4b5561"} /> : (
        <rect x={x0 - 2} y={topo - 4} width={W + 4} height="5" fill={estilo === "vidro" ? "#1b2733" : cor} stroke="rgba(0,0,0,.15)" />
      )}
      <rect x={x0} y={topo} width={W} height={chao - topo} fill={cor} stroke="rgba(0,0,0,.18)" />
      {Array.from({ length: visiveis }, (_, i) => {
        const y = chao - hRC - (i + 1) * hp;
        return Array.from({ length: colunas }, (__, j) => {
          const cx = x0 + (j + 0.5) * (W / colunas);
          return estilo === "vidro"
            ? <rect key={`${i}-${j}`} x={x0 + j * (W / colunas) + 0.6} y={y + 1} width={W / colunas - 1.2} height={hp - 2} fill="#7f9fbf" opacity={0.9} />
            : <rect key={`${i}-${j}`} x={cx - jw / 2} y={y + hp * 0.22} width={jw} height={hp * 0.6} rx="0.6" fill="#4c6684" stroke={estilo === "moderno" ? "#3a3f46" : "#f5f2ea"} strokeWidth="0.8" />;
        });
      })}
      <rect x={x0} y={chao - hRC} width={W} height={hRC} fill={estilo === "vidro" ? "#5f7f9f" : "#e3d8c2"} opacity={0.9} />
      <rect x={x0 + W / 2 - 6} y={chao - 16} width="12" height="16" fill="#4a2f1d" />
      {pisos > visiveis ? <text x={x0 + W + 6} y={topo + 8} fontSize="9" fill="currentColor" opacity={0.7}>+{pisos - visiveis}</text> : null}
    </svg>
  );
}
