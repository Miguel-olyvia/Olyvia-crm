// 14/12: liga o registo da navegação (registo.ts) à app: a rota, a empresa ativa, a visibilidade do separador e o uso.
// Um só registador por página (os separadores partilham a entrada pelo localStorage, cada um manda as suas visitas).
// O envio é um fetch com keepalive ao RPC mon_registar (sobrevive ao fechar a página, ao contrário do supabase.rpc), com o token
// da sessão guardado de antemão: ao fechar já não há tempo para o pedir.
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useCompanyOpcional } from "@/contexts/CompanyContext";
import { CHAVE_LOGIN, ENVIO_MS, Registador, dispositivoDoEcra, lerEstadoRegisto, paginaDaRota, type Armazem, type Enviar, type EstadoRegisto } from "./registo";

const armazem: Armazem = {
  ler: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  gravar: (k, v) => { try { localStorage.setItem(k, v); } catch { /* cheio ou bloqueado */ } },
  apagar: (k) => { try { localStorage.removeItem(k); } catch { /* bloqueado */ } },
};

let token: string | null = null;
let registador: Registador | null = null;
let ligadoAoBrowser = false;

const enviar: Enviar = async (lote, aoSair) => {
  if (!token) return { erro: "sem sessão (falta o token de acesso)" };
  const url = `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/mon_registar`;
  const r = await fetch(url, {
    method: "POST",
    keepalive: aoSair,
    headers: {
      "Content-Type": "application/json",
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ p_lote: lote }),
  });
  if (!r.ok) {
    // a função ainda não existe nesta base (código publicado antes do SQL): é como estar desligado; não se insiste
    if (r.status === 404) { console.warn("[monitorizacao] a base não tem a função mon_registar: registo desligado"); return { ligado: false }; }
    const texto = await r.text().catch(() => "");
    let motivo = texto;
    try { const j = JSON.parse(texto) as { message?: string; code?: string }; motivo = [j.code, j.message].filter(Boolean).join(" ") || texto; } catch { /* texto simples */ }
    return { erro: `HTTP ${r.status}${motivo ? `: ${motivo.slice(0, 160)}` : ""}` };
  }
  const j = (await r.json().catch(() => null)) as { ligado?: boolean } | null;
  return { ligado: j?.ligado !== false };
};

/** Marca que a próxima página é a primeira depois de entrar com a palavra-passe (Auth.tsx). */
export function marcarLogin(): void {
  armazem.gravar(CHAVE_LOGIN, String(Date.now()));
}

/** Como correu o último envio deste browser (a área mostra «registo a falhar» quando é o caso). */
export function estadoDoRegisto(): EstadoRegisto {
  return lerEstadoRegisto(armazem);
}

/** Ligou-se o registo numa empresa: o browser volta a contar já (sem esperar a hora). */
export function registoLigado(org: string): void {
  registador?.ligar(org);
}

function obterRegistador(): Registador {
  if (!registador) registador = new Registador(() => Date.now(), armazem, enviar);
  if (!ligadoAoBrowser && typeof window !== "undefined") {
    ligadoAoBrowser = true;
    const reg = registador;
    void supabase.auth.getSession().then(({ data }) => { token = data.session?.access_token ?? null; });
    supabase.auth.onAuthStateChange((_e, s) => { token = s?.access_token ?? null; });

    // o uso: no máximo uma marca a cada 5 s
    let ultimo = 0;
    const uso = () => { const t = Date.now(); if (t - ultimo < 5000) return; ultimo = t; reg.interacao(); };
    for (const e of ["pointerdown", "keydown", "wheel", "touchstart", "scroll", "mousemove"]) window.addEventListener(e, uso, { passive: true, capture: true });

    document.addEventListener("visibilitychange", () => {
      const visivel = document.visibilityState === "visible";
      reg.visibilidade(visivel);
      if (!visivel) void reg.enviarAgora(true);
    });
    window.addEventListener("pagehide", () => { reg.visibilidade(false); void reg.enviarAgora(true); });
    // de minuto a minuto, só com o separador à vista (escondido não há tempo novo; o que havia foi ao esconder)
    window.setInterval(() => { if (document.visibilityState === "visible") void reg.enviarAgora(false); }, ENVIO_MS);
    reg.visibilidade(document.visibilityState === "visible");
  }
  return registador;
}

/** No Layout da app (só quem tem sessão): regista cada página aberta na empresa ativa. */
export function useRegistoNavegacao(): void {
  const { pathname, search } = useLocation();
  const org = useCompanyOpcional()?.activeCompany?.id ?? null;
  useEffect(() => {
    if (typeof window === "undefined" || import.meta.env.MODE === "test") return;
    obterRegistador().pagina(paginaDaRota(pathname, search), org, dispositivoDoEcra(window.innerWidth));
  }, [pathname, search, org]);
}
