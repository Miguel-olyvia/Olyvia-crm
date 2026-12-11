// 11/12 (desempenho; Rúben: «mais de 10 s a carregar as Operações, e ao entrar no Hoje mais 5 s. Não pode. O que podemos fazer para ser
// direto e rápido?»): o último ecrã das Operações, do Hoje ou da lista dos Negócios fica guardado neste browser (o HTML que se estava a
// ver), por utilizador, organização, vista e tamanho (telemóvel ou não). Na entrada seguinte mostra-se logo esse retrato, só para ver
// (inert: nada se carrega, nada se grava, os agentes não correm), com «A atualizar…», enquanto a página lê os dados; quando eles chegam, a
// página verdadeira toma o lugar. Ao fim de VALIDADE_MS, ou quando se sai da conta, o retrato esquece-se.
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

const BD = "olyvia-retratos", LOJA = "retratos";
export const VALIDADE_RETRATO_MS = 24 * 3600_000;
/** Um retrato maior do que isto não se guarda (uma lista enorme não compensa). */
const MAX_CARATERES = 3_000_000;
interface Retrato { html: string; em: number }

let bd: Promise<IDBDatabase | null> | null = null;
function abrir(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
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

async function lerRetrato(chave: string): Promise<string | null> {
  const d = await abrir();
  if (!d) return null;
  return new Promise((ok) => {
    try {
      const r = d.transaction(LOJA, "readonly").objectStore(LOJA).get(chave);
      r.onsuccess = () => {
        const x = r.result as Retrato | undefined;
        ok(x && typeof x.html === "string" && Date.now() - x.em < VALIDADE_RETRATO_MS ? x.html : null);
      };
      r.onerror = () => ok(null);
    } catch { ok(null); }
  });
}

function guardarRetrato(chave: string, html: string): void {
  if (!html || html.length > MAX_CARATERES) return;
  void abrir().then((d) => {
    if (!d) return;
    try { d.transaction(LOJA, "readwrite").objectStore(LOJA).put({ html, em: Date.now() } satisfies Retrato, chave); } catch { /* sem retrato */ }
  });
}

/** Esquece todos os retratos (ao sair da conta). */
export async function esquecerRetratos(): Promise<void> {
  const d = await abrir();
  if (!d) return;
  try { d.transaction(LOJA, "readwrite").objectStore(LOJA).clear(); } catch { /* nada a fazer */ }
}

const larguraDe = (): "m" | "d" => (typeof window !== "undefined" && window.innerWidth < 768 ? "m" : "d");

/**
 * O retrato do ecrã: `retrato` (o HTML guardado, ou null) para mostrar enquanto `pronto` é falso; `ref` vai no contentor do conteúdo,
 * de onde se tira o retrato (3 s depois de abrir, de 20 em 20 s, ao esconder a página e ao sair dela) quando `guardar` é verdadeiro.
 * `vista`: só "hoje", "operacoes" e "negocios" (as listas); outra coisa (um negócio aberto, uma obra) não se guarda nem se mostra.
 */
export function useRetratoEcra(sb: SupabaseClient, org: string | null, vistaAbrir: string | null, vistaAgora: string | null, guardar: boolean) {
  const [retrato, setRetrato] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const utilizador = useRef<string | null>(null);
  const lista = (v: string | null) => v === "hoje" || v === "operacoes" || v === "negocios";

  // ao abrir: o retrato da vista pedida (e quem está na conta, para a chave)
  useEffect(() => {
    let vivo = true;
    setRetrato(null);
    // sem IndexedDB (testes, servidor) não há retratos
    if (!org || typeof indexedDB === "undefined" || !sb.auth) return;
    void sb.auth.getSession().then(({ data }) => {
      const u = data.session?.user?.id ?? null;
      utilizador.current = u;
      if (!u || !lista(vistaAbrir)) return;
      return lerRetrato(`${u}:${org}:${vistaAbrir}:${larguraDe()}`).then((h) => { if (vivo && h) setRetrato(h); });
    }).catch(() => undefined);
    const { data } = sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") void esquecerRetratos(); });
    return () => { vivo = false; data.subscription.unsubscribe(); };
  }, [sb, org]); // eslint-disable-line react-hooks/exhaustive-deps -- a vista do endereço só conta ao abrir

  // com a página pronta numa lista: guarda o que se vê (de 20 em 20 s, ao esconder a página, ao sair)
  useEffect(() => {
    if (!guardar || !org || !lista(vistaAgora)) return;
    const tirar = () => {
      const u = utilizador.current, el = ref.current;
      if (!u || !el) return;
      guardarRetrato(`${u}:${org}:${vistaAgora}:${larguraDe()}`, el.innerHTML);
    };
    const quando = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const depois = () => { if (quando) quando(tirar, { timeout: 3000 }); else setTimeout(tirar, 0); };
    const t0 = setTimeout(depois, 3000);
    const iv = setInterval(depois, 20_000);
    const aoEsconder = () => { if (document.visibilityState === "hidden") tirar(); };
    document.addEventListener("visibilitychange", aoEsconder);
    window.addEventListener("pagehide", tirar);
    return () => {
      clearTimeout(t0); clearInterval(iv);
      document.removeEventListener("visibilitychange", aoEsconder);
      window.removeEventListener("pagehide", tirar);
      // aqui não se tira: o ecrã já pode ser o da vista seguinte (fica o da última volta)
    };
  }, [guardar, org, vistaAgora]);

  return { retrato, ref };
}
