// 9/11 (Rúben: «temos de ter técnicos isolados e técnicos associados a equipas (ou vem toda a equipa, ou não vem nenhum membro), e ter
// uma área onde podemos gerir isto»). As equipas de obra da organização: um nome e as pessoas do RH que vão sempre juntas. Quem não está em
// nenhuma equipa ativa é um técnico isolado. Vêm da base (neg_equipas_ler / neg_equipas_guardar, migration 20270112200000); sem a função
// na base (ainda por aplicar), ficam neste browser, para se poder mostrar já. O plano da obra lê-as aqui (preparacaoObra.ts).
import { useSyncExternalStore } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

// 30/11 (Rúben: «na parte das equipas ter a empresa, lá dentro a equipa, e lá dentro o Rafael; criar dentro do Rafael outros membros da
// sua equipa»): dentro de uma equipa (a empresa), um membro pode ter técnicos dele (`chefias`: o responsável → os técnicos que lhe estão
// alocados). Todos continuam membros da equipa (vêm juntos); a hierarquia serve para os mostrar por baixo do responsável (o Gantt por
// técnico) e para escolher quem faz cada microtarefa das tarefas dele. Grava-se com a equipa (migration 20270132400000); numa base sem
// essa migration, a hierarquia fica neste browser (CHAVE_CHEFIAS) e o resto da equipa grava-se na base como antes.
export interface EquipaObra { id: string; nome: string; membros: string[]; ativa: boolean;
  /** o responsável (membro) → os técnicos dele (membros desta equipa); cada técnico só tem um responsável e um responsável não tem responsável */
  chefias?: Record<string, string[]> }

/** As chefias limpas: só membros da equipa, cada técnico com um só responsável, sem cadeias (quem tem técnicos não é técnico de outro). */
export function limparChefias(membros: readonly string[], chefias?: Record<string, string[]> | null): Record<string, string[]> | undefined {
  if (!chefias || typeof chefias !== "object") return undefined;
  const dentro = new Set(membros), out: Record<string, string[]> = {}, postos = new Set<string>();
  const chefes = Object.keys(chefias).filter((c) => dentro.has(c) && Array.isArray(chefias[c]));
  for (const c of chefes) {
    if (postos.has(c)) continue; // já é técnico de outro: não tem técnicos
    const L = [...new Set(chefias[c])].filter((x) => x !== c && dentro.has(x) && !postos.has(x) && !out[x]);
    if (!L.length) continue;
    out[c] = L;
    L.forEach((x) => postos.add(x));
  }
  return Object.keys(out).length ? out : undefined;
}
const comChefias = (e: EquipaObra, chefias?: Record<string, string[]> | null): EquipaObra => {
  const { chefias: _c, ...resto } = e;
  const membros = [...new Set(resto.membros)], c = limparChefias(membros, chefias);
  return { ...resto, membros, ...(c ? { chefias: c } : {}) };
};

let equipas: EquipaObra[] = [];
let origem: "base" | "local" | null = null;
const ouvintes = new Set<() => void>();
const CHAVE = "olyvia.equipasObra.v1";
const avisar = () => ouvintes.forEach((o) => o());

export const lerEquipasObra = (): EquipaObra[] => equipas;
export const equipasAtivas = (): EquipaObra[] => equipas.filter((e) => e.ativa && e.membros.length);
export const origemEquipas = () => origem;
export const useEquipasObra = (): EquipaObra[] =>
  useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, lerEquipasObra, lerEquipasObra);

/** A equipa ativa de um técnico (null: isolado). */
export const equipaDe = (tec: string): EquipaObra | null => equipasAtivas().find((e) => e.membros.includes(tec)) ?? null;

/** 30/11: os técnicos de um responsável (os que lhe estão alocados dentro da equipa); [] sem nenhum. */
export const tecnicosDe = (chefe: string | null | undefined): string[] => (chefe ? equipaDe(chefe)?.chefias?.[chefe] ?? [] : []);
/** 30/11: o responsável de um técnico dentro da equipa (null: não responde a ninguém). */
export function chefeDe(tec: string | null | undefined): string | null {
  if (!tec) return null;
  const c = equipaDe(tec)?.chefias;
  return c ? Object.keys(c).find((k) => c[k].includes(tec)) ?? null : null;
}
/** 30/11: quem pode fazer as microtarefas de uma tarefa de `tec`: o responsável e os técnicos dele (o grupo de `tec`); sem hierarquia
 *  na equipa, os membros da equipa; um técnico isolado, só ele. O técnico da tarefa vem primeiro. */
export function grupoDe(tec: string | null | undefined): string[] {
  if (!tec) return [];
  const chefe = chefeDe(tec) ?? tec, meus = tecnicosDe(chefe);
  const L = meus.length ? [chefe, ...meus] : equipaDe(tec)?.membros ?? [tec];
  return [tec, ...L.filter((x) => x !== tec)];
}
/** Os membros de uma equipa pela hierarquia: os de cima (responsáveis e quem não responde a ninguém) e, em cada um, os técnicos dele. */
export function arvoreDaEquipa(e: Pick<EquipaObra, "membros" | "chefias">): { id: string; tecnicos: string[] }[] {
  const c = limparChefias(e.membros, e.chefias) ?? {}, sub = new Set(Object.values(c).flat());
  return e.membros.filter((m) => !sub.has(m)).map((id) => ({ id, tecnicos: c[id] ?? [] }));
}
/** Põe (ou tira, com `chefe` null) um técnico por baixo de um responsável, na equipa `e`. Devolve a equipa nova. */
export function porNaChefia(e: EquipaObra, tec: string, chefe: string | null): EquipaObra {
  const c: Record<string, string[]> = {};
  for (const [k, L] of Object.entries(e.chefias ?? {})) c[k] = L.filter((x) => x !== tec);
  // quem passa a técnico de outro deixa de ter técnicos: os dele passam para o novo responsável
  if (chefe && chefe !== tec) { const dele = c[tec] ?? []; delete c[tec]; c[chefe] = [...(c[chefe] ?? []), tec, ...dele]; }
  return comChefias(e, c);
}

export function definirEquipasObra(L: EquipaObra[], de: "base" | "local" = "base"): void {
  equipas = L.map((e) => comChefias(e, e.chefias));
  origem = de;
  avisar();
}

const doLocal = (): EquipaObra[] => { try { return JSON.parse(localStorage.getItem(CHAVE) ?? "[]"); } catch { return []; } };
const paraLocal = (L: EquipaObra[]) => { try { localStorage.setItem(CHAVE, JSON.stringify(L)); } catch { /* fica só em memória */ } };

// 30/11: a hierarquia numa base ainda sem a migration 20270132400000 (a função não devolve `chefias`): fica neste browser, pela equipa
// (o id e, para as equipas acabadas de criar, cujo id muda ao gravar, o nome).
const CHAVE_CHEFIAS = "olyvia.equipasObra.chefias.v1";
type ChefiasLocais = Record<string, Record<string, string[]>>;
const chefiasLocais = (): ChefiasLocais => { try { return JSON.parse(localStorage.getItem(CHAVE_CHEFIAS) ?? "{}") ?? {}; } catch { return {}; } };
const guardarChefiasLocais = (L: readonly EquipaObra[]) => {
  const m: ChefiasLocais = {};
  for (const e of L) if (e.chefias) { m[e.id] = e.chefias; m["nome:" + e.nome.trim()] = e.chefias; }
  try { localStorage.setItem(CHAVE_CHEFIAS, JSON.stringify(m)); } catch { /* fica só em memória */ }
};
type DaBase = { id: string; nome: string; membros?: string[] | null; ativa?: boolean; chefias?: Record<string, string[]> | null };
/** As equipas como a base as devolve; sem `chefias` na resposta (migration por aplicar), as deste browser (ou as de `pedidas`, ao gravar). */
function daBase(data: unknown, pedidas?: readonly EquipaObra[]): EquipaObra[] {
  const L = (data as DaBase[] | null) ?? [];
  const semColuna = L.some((e) => !("chefias" in e));
  const locais = semColuna ? chefiasLocais() : {};
  const out = L.map((e) => {
    const pedida = pedidas?.find((x) => x.id === e.id) ?? pedidas?.find((x) => x.nome.trim() === e.nome);
    const chefias = "chefias" in e ? e.chefias : pedidas ? pedida?.chefias : locais[e.id] ?? locais["nome:" + e.nome];
    return comChefias({ id: e.id, nome: e.nome, membros: e.membros ?? [], ativa: e.ativa !== false }, chefias);
  });
  if (semColuna && pedidas) guardarChefiasLocais(out);
  return out;
}

/** Lê da base; sem a função (migration por aplicar), as deste browser. */
export async function carregarEquipasObra(sb: SupabaseClient, org: string): Promise<void> {
  const { data, error } = await sb.rpc("neg_equipas_ler" as never, { p_org: org } as never);
  if (error) { definirEquipasObra(doLocal(), "local"); return; }
  definirEquipasObra(daBase(data), "base");
}

/** Grava a lista inteira. Uma pessoa só pode estar numa equipa ativa. Devolve o erro, se houver. */
export async function guardarEquipasObra(sb: SupabaseClient | null, org: string | null, L: EquipaObra[]): Promise<string | null> {
  const ativas = L.filter((e) => e.ativa);
  const repetidos = ativas.flatMap((e) => e.membros).filter((m, i, a) => a.indexOf(m) !== i);
  if (repetidos.length) return "Uma pessoa só pode estar numa equipa.";
  if (L.some((e) => !e.nome.trim())) return "Cada equipa precisa de nome.";
  if (sb && org && origem === "base") {
    const { data, error } = await sb.rpc("neg_equipas_guardar" as never, { p_org: org, p_equipas: L } as never);
    if (error) return error.message || "Não foi possível gravar as equipas.";
    definirEquipasObra(daBase(data, L), "base");
    return null;
  }
  paraLocal(L);
  definirEquipasObra(L, "local");
  return null;
}
