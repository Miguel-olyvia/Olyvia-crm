// 3/12 (Rúben: «deve ser possível criar fases para a tarefa: a demolição vai até dia 4, mas a remoção começa a 14 e vai a 16, e é a mesma
// linha»; «o mesmo para as divisões»). Uma barra do Gantt (uma tarefa, ou uma divisão dentro da tarefa) pode ter várias fases, com dias
// sem trabalho entre elas. Cada fase guarda o dia em que começa (0 = o primeiro dia da barra) e quantos dias leva. A barra vai do início
// da primeira ao fim da última: os dias do meio não ocupam a equipa nem contam como trabalho.

export interface ParteBarra { de: number; dias: number; nome?: string }

const inteiro = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : null;

/** As fases arrumadas: pela ordem, a primeira no dia 0, sem se sobreporem (a seguinte anda para depois da anterior), com nomes curtos.
 *  Com `dur`, a barra tem esse tamanho: as fases que começam depois saem, e a última acaba no fim. Menos de duas fases = sem fases (null). */
export function partesDe(dur: number | null, partes: readonly ParteBarra[] | null | undefined): ParteBarra[] | null {
  if (!partes?.length) return null;
  const L = partes
    .map((x) => ({ de: inteiro(x?.de, 0, 999), dias: inteiro(x?.dias, 1, 999), nome: String(x?.nome ?? "").replace(/\s+/g, " ").trim().slice(0, 40) }))
    .filter((x): x is { de: number; dias: number; nome: string } => x.de != null && x.dias != null)
    .sort((a, b) => a.de - b.de);
  if (!L.length) return null;
  const desvio = L[0].de;
  const R: ParteBarra[] = [];
  let fim = 0;
  for (const x of L) {
    const de = Math.max(x.de - desvio, fim);
    R.push({ de, dias: x.dias, ...(x.nome ? { nome: x.nome } : {}) });
    fim = de + x.dias;
  }
  if (dur != null) {
    const D = Math.max(1, Math.round(dur));
    while (R.length > 1 && R[R.length - 1].de >= D) R.pop();
    const u = R[R.length - 1];
    u.dias = Math.max(1, D - u.de);
  }
  // fases encostadas (sem intervalo entre elas) ficam como estão: o gestor pode querer só os nomes; com uma só, não há fases
  return R.length > 1 ? R : null;
}

/** Quantos dias a barra leva de uma ponta à outra (com os intervalos). */
export const extensaoDasPartes = (P: readonly ParteBarra[]): number => P.reduce((a, x) => Math.max(a, x.de + x.dias), 0);

/** Os intervalos (dias sem trabalho) entre as fases: o dia em que começa (dentro da barra) e quantos dias leva. */
export function intervalosDe(P: readonly ParteBarra[] | null | undefined): { de: number; dias: number }[] {
  const R: { de: number; dias: number }[] = [];
  if (!P) return R;
  for (let i = 1; i < P.length; i++) {
    const fim = P[i - 1].de + P[i - 1].dias;
    if (P[i].de > fim) R.push({ de: fim, dias: P[i].de - fim });
  }
  return R;
}

/** Os dias sem trabalho dentro de uma barra com `dur` dias. */
export const diasSemTrabalho = (dur: number, partes: readonly ParteBarra[] | null | undefined): number =>
  intervalosDe(partesDe(dur, partes)).reduce((a, x) => a + x.dias, 0);

/** Se a tarefa trabalha no dia `k` do plano (fora dos intervalos entre as fases dela). */
export function trabalhaNoDia(t: { dia: number; dur: number; partes?: readonly ParteBarra[] }, k: number): boolean {
  if (k < t.dia || k >= t.dia + t.dur) return false;
  if (!t.partes?.length) return true;
  const r = k - t.dia;
  return !intervalosDe(partesDe(t.dur, t.partes)).some((x) => r >= x.de && r < x.de + x.dias);
}

/** Os nomes das fases sugeridos pelo nome da tarefa: «Demolição e remoção» → «Demolição», «Remoção». */
export function nomesSugeridos(nome: string): [string, string] {
  // o nome curto: o que vem depois do último «·» (os serviços do Catálogo: «MO Modelo 1 … · demolição e remoção»), sem o que vai entre parênteses
  const limpo = (nome.split(" · ").pop() ?? nome).replace(/\s*\(.*$/, "").trim();
  const m = limpo.split(/\s+(?:e|\/|\+|&)\s+|,\s*/i).map((x) => x.trim()).filter(Boolean);
  const maiuscula = (s: string) => s.charAt(0).toLocaleUpperCase("pt-PT") + s.slice(1);
  if (m.length >= 2) return [maiuscula(m[0]), maiuscula(m.slice(1).join(" e "))];
  return ["Fase 1", "Fase 2"];
}

/** Divide uma barra em duas fases (para começar a editar): metade e metade, encostadas. */
export function dividirEmDuas(dur: number, nome: string): ParteBarra[] {
  const D = Math.max(2, Math.round(dur)), a = Math.ceil(D / 2), [n1, n2] = nomesSugeridos(nome);
  return [{ de: 0, dias: a, nome: n1 }, { de: a, dias: Math.max(1, D - a), nome: n2 }];
}

/** Muda uma fase (o início ou os dias): as seguintes andam o mesmo, e o intervalo entre elas fica. A primeira começa sempre no dia 0. */
export function mudarParte(P: readonly ParteBarra[], i: number, m: { de?: number; dias?: number; nome?: string }): ParteBarra[] {
  const R = P.map((x) => ({ ...x }));
  const x = R[i];
  if (!x) return R;
  if (m.nome != null) x.nome = m.nome;
  const fimAntes = x.de + x.dias;
  if (m.dias != null) x.dias = Math.max(1, Math.round(m.dias));
  if (m.de != null && i > 0) x.de = Math.max(R[i - 1].de + R[i - 1].dias, Math.round(m.de));
  const delta = x.de + x.dias - fimAntes;
  for (let j = i + 1; j < R.length; j++) R[j].de = Math.max(R[j - 1].de + R[j - 1].dias, R[j].de + delta);
  return R;
}
