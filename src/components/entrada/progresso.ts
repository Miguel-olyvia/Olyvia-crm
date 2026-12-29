/** O scroll da entrada, de 0 a 1. `topos`: onde começa cada paragem. O planeta descansa em cada uma (a passagem faz-se a meio caminho). */
export function progressoDoScroll(y: number, topos: readonly number[]): number {
  const n = topos.length - 1; if (n < 1) return 0;
  if (y <= topos[0]) return 0;
  for (let i = 0; i < n; i++) {
    if (y >= topos[i + 1]) continue;
    const k = Math.min(1, Math.max(0, ((y - topos[i]) / Math.max(1, topos[i + 1] - topos[i]) - 0.12) / 0.76));
    return (i + k * k * (3 - 2 * k)) / n;
  }
  return 1;
}
