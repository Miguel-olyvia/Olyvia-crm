// 11/12 (desempenho; Rúben: «mais de 10 s a carregar as Operações, e ao entrar no Hoje mais 5 s. Não pode.»): as obras que a página dos
// negócios lê ao abrir (obra_ler_negocios_desde sem «desde», cerca de 10 MB na Mudelar) ficam guardadas neste browser, por utilizador e
// organização. Ao abrir outra vez, e em cada releitura dos negócios, só se pedem as obras mudadas desde a última leitura, menos uma margem
// (a mesma ideia da releitura de 20 em 20 s, releituraObras.ts). A base garante atualizada_em em qualquer mudança ao estado ou ao negócio
// da obra (20270138300000).
// Só no browser (IndexedDB): o robô no servidor (agentes-obra) não tem IndexedDB e lê tudo, como antes. Ao fim de VALIDADE_MS desde a
// última leitura completa, ou quando se sai da conta, lê-se tudo outra vez.
import type { SupabaseClient } from "@supabase/supabase-js";

/** Uma obra como a base a devolve (obra_ler_negocios): só o negocio_id interessa para juntar. */
export interface ObraLidaBase { negocio_id: string; [k: string]: unknown }
export interface ObrasGuardadas {
  /** A hora do servidor da última leitura (completa ou só do que mudou). */
  agora: string;
  obras: ObraLidaBase[];
  /** Quando se fez a última leitura COMPLETA (Date.now()): a validade conta daqui. */
  completaEm: number;
  v: number;
}

const BD = "olyvia-cache", LOJA = "obras", V = 1;
/** Ao fim deste tempo desde a última leitura completa, lê-se tudo outra vez (cobre o que não passa por atualizada_em: permissões). */
export const VALIDADE_MS = 6 * 3600_000;
/** A margem que se volta a ler para trás da última leitura (uma gravação que começou antes e acabou depois dela). */
export const MARGEM_MS = 2 * 60_000;

const memoria = new Map<string, ObrasGuardadas>();
let ativoForcado: boolean | null = null;
/** Para os testes: ligar (true) ou desligar (false) a memória sem IndexedDB; null volta ao normal. */
export function forcarCacheObras(v: boolean | null): void { ativoForcado = v; memoria.clear(); }
const temIdb = (): boolean => typeof indexedDB !== "undefined";
/** Há onde guardar: só no browser. */
export const cacheObrasAtivo = (): boolean => ativoForcado ?? temIdb();

let bd: Promise<IDBDatabase | null> | null = null;
function abrir(): Promise<IDBDatabase | null> {
  if (!temIdb() || ativoForcado != null) return Promise.resolve(null);
  // a loja pode faltar numa base que já existe (criada sem ela): reabre-se numa versão acima, que a cria
  const abrirEm = (versao?: number): Promise<IDBDatabase | null> => new Promise((ok) => {
    try {
      const r = versao ? indexedDB.open(BD, versao) : indexedDB.open(BD);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(LOJA)) r.result.createObjectStore(LOJA); };
      r.onsuccess = () => {
        const d = r.result;
        if (d.objectStoreNames.contains(LOJA)) { d.onversionchange = () => d.close(); ok(d); return; }
        const v = d.version + 1;
        d.close();
        void abrirEm(v).then(ok);
      };
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch { ok(null); }
  });
  bd ??= abrirEm();
  return bd;
}

const valida = (g: ObrasGuardadas | null | undefined): g is ObrasGuardadas =>
  !!g && g.v === V && typeof g.agora === "string" && Array.isArray(g.obras) && Date.now() - g.completaEm < VALIDADE_MS;

/** A chave: quem está na conta e a organização (null sem sessão: não se guarda). */
export async function chaveCacheObras(sb: SupabaseClient, org: string): Promise<string | null> {
  try {
    const { data } = await sb.auth.getSession();
    const u = data.session?.user?.id;
    // 11/12 (20270138500000): «leve»: as obras guardadas são as da leitura leve (as de antes não se misturam com estas)
    return u ? `${u}:${org}:leve` : null;
  } catch { return null; }
}

/** As obras guardadas (válidas) ou null. */
export async function lerObrasGuardadas(chave: string): Promise<ObrasGuardadas | null> {
  const m = memoria.get(chave);
  if (m) return valida(m) ? m : null;
  const d = await abrir();
  if (!d) return null;
  const g = await new Promise<ObrasGuardadas | null>((ok) => {
    try {
      const r = d.transaction(LOJA, "readonly").objectStore(LOJA).get(chave);
      r.onsuccess = () => ok((r.result as ObrasGuardadas | undefined) ?? null);
      r.onerror = () => ok(null);
    } catch { ok(null); }
  });
  if (!valida(g)) return null;
  memoria.set(chave, g);
  return g;
}

/** Guarda já em memória; no IndexedDB a seguir, sem atrasar quem lê (um erro aqui só faz a próxima abertura ler tudo). */
export function guardarObras(chave: string, g: Omit<ObrasGuardadas, "v">): void {
  const x: ObrasGuardadas = { ...g, v: V };
  memoria.set(chave, x);
  void abrir().then((d) => {
    if (!d) return;
    // quando o browser estiver parado (a cópia para o IndexedDB de ~10 MB não deve atrasar o primeiro desenho)
    const quando = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const gravar = () => {
      if (memoria.get(chave) !== x) return; // entretanto já há outra mais nova
      try { d.transaction(LOJA, "readwrite").objectStore(LOJA).put(x, chave); } catch { /* fica só em memória */ }
    };
    if (quando) quando(gravar, { timeout: 5000 }); else setTimeout(gravar, 0);
  });
}

/** Esquece tudo (ao sair da conta). */
export async function esquecerObras(): Promise<void> {
  memoria.clear();
  const d = await abrir();
  if (!d) return;
  try { d.transaction(LOJA, "readwrite").objectStore(LOJA).clear(); } catch { /* nada a fazer */ }
}

const ligados = new WeakSet<object>();
/** Ao sair da conta, as obras guardadas apagam-se (uma vez por cliente). */
export function limparAoSair(sb: SupabaseClient): void {
  if (!temIdb() || ligados.has(sb)) return;
  ligados.add(sb);
  try { sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") void esquecerObras(); }); } catch { /* sem eventos: vale a validade */ }
}

/** As guardadas com as que mudaram por cima (pelo negocio_id), pela ordem que já tinham; as novas no fim. */
export function juntarObras(antigas: readonly ObraLidaBase[], novas: readonly ObraLidaBase[]): ObraLidaBase[] {
  const porNegocio = new Map(novas.map((o) => [o.negocio_id, o]));
  const fora = new Set<string>();
  const r = antigas.map((o) => {
    const n = porNegocio.get(o.negocio_id);
    if (n) fora.add(o.negocio_id);
    return n ?? o;
  });
  for (const o of novas) if (!fora.has(o.negocio_id)) { r.push(o); fora.add(o.negocio_id); }
  return r;
}
