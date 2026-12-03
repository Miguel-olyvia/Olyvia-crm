// 3/12 (Rúben: «a demolição vai até dia 4, mas a remoção começa a 14 e vai a 16, e é a mesma linha»; «o mesmo para as divisões»): uma
// barra do Gantt com fases. Os dias sem trabalho entre as fases ficam vazios (a barra é recortada por uma máscara: vê-se o fundo do Gantt,
// os fins de semana e o «hoje»), com um fio da cor da barra a ligar as fases. O nome de cada fase vai no início dela.
import type { CSSProperties } from "react";
import { intervalosDe, type ParteBarra } from "../partesBarra";

/** A máscara que recorta os intervalos de uma barra que começa 2 px depois do dia 0 (como as do Gantt). `fio`: a linha que liga as fases. */
export function mascaraDasFases(P: readonly ParteBarra[] | null | undefined, col: number, fio = true): CSSProperties {
  const G = intervalosDe(P);
  if (!G.length) return {};
  const paradas: string[] = ["#000 0px"];
  for (const g of G) {
    const a = Math.max(0, g.de * col - 4), b = (g.de + g.dias) * col;
    paradas.push(`#000 ${a}px`, `transparent ${a}px`, `transparent ${b}px`, `#000 ${b}px`);
  }
  paradas.push("#000 100%");
  const cortes = `linear-gradient(to right, ${paradas.join(", ")})`;
  const linha = "linear-gradient(to bottom, transparent calc(50% - 1px), #000 calc(50% - 1px), #000 calc(50% + 1px), transparent calc(50% + 1px))";
  const m = fio ? `${cortes}, ${linha}` : cortes;
  return { maskImage: m, WebkitMaskImage: m };
}

/** A largura da primeira fase (para o nome da barra não passar para o intervalo). */
export const larguraDaPrimeira = (P: readonly ParteBarra[] | null | undefined, col: number): number | undefined =>
  P && P.length > 1 ? Math.max(0, P[0].dias * col - 20) : undefined;

/** Os nomes das fases a partir da segunda (a primeira fica com o nome da barra). */
export function NomesDasFases({ partes: P, col, className }: { partes: readonly ParteBarra[] | null | undefined; col: number; className?: string }) {
  if (!P || P.length < 2) return null;
  return (
    <>
      {P.slice(1).map((x, i) => x.nome && x.dias * col >= 28 ? (
        <span key={i} aria-hidden="true" className={className ?? "pointer-events-none absolute inset-y-0 flex items-center truncate text-[11px] font-semibold drop-shadow-sm"}
          style={{ left: x.de * col + 6, maxWidth: x.dias * col - 12 }}>{x.nome}</span>
      ) : null)}
    </>
  );
}

/** O texto das fases para os leitores de ecrã e as dicas: «Demolição, dias 1 a 4; Remoção, dias 14 a 16». */
export function fasesEmTexto(P: readonly ParteBarra[] | null | undefined, dia: (k: number) => string): string {
  if (!P || P.length < 2) return "";
  return P.map((x, i) => `${x.nome || `Fase ${i + 1}`}, ${x.dias === 1 ? dia(x.de) : `${dia(x.de)} a ${dia(x.de + x.dias - 1)}`}`).join("; ");
}
