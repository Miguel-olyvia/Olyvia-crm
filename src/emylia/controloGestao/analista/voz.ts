/**
 * Controlo de Gestão · voz do Analista (07/12, ponto 6): ditar a pergunta e ouvir a resposta, com a voz do próprio browser.
 * Têm a forma que a maquete espera (`dictation` e `tts` de window.claude.use):
 *   dictation: start(), stop(), active(), onFinal(cb), onPartial(cb), onState(cb)
 *   tts:       speak(texto, { language }), stop(), active(), onState(cb)
 * Erros com `code`: "unavailable" (o browser não tem), "not_granted" (microfone recusado), "stopped" (parado a meio).
 * Sem suporte no browser (ex.: Firefox no ditado), devolvem null e a maquete esconde os botões.
 * Nota: no Chrome e no Edge o reconhecimento de voz é feito pelo serviço do browser (Google), não localmente.
 */

type Ouvinte<T> = (e: T) => void;
export type EstadoVoz = { state: "idle" | "listening" | "speaking"; reason?: string };
export type Ditado = {
  start(): Promise<void>; stop(): Promise<void>; active(): boolean;
  onFinal(cb: Ouvinte<{ text: string }>): void; onPartial(cb: Ouvinte<{ text: string }>): void; onState(cb: Ouvinte<EstadoVoz>): void;
};
export type Leitura = { speak(texto: string, o?: { language?: string }): Promise<void>; stop(): Promise<void>; active(): boolean; onState(cb: Ouvinte<EstadoVoz>): void };

const erro = (code: string) => Object.assign(new Error(code), { code });

/* eslint-disable @typescript-eslint/no-explicit-any */
export function criarDitado(w: any = typeof window !== "undefined" ? window : undefined, lingua = "pt-PT"): Ditado | null {
  const SR = w && (w.SpeechRecognition || w.webkitSpeechRecognition);
  if (typeof SR !== "function") return null;
  const fin: Ouvinte<{ text: string }>[] = [], par: Ouvinte<{ text: string }>[] = [], est: Ouvinte<EstadoVoz>[] = [];
  let r: any = null, ativo = false, motivo: string | undefined;
  const estado = (state: EstadoVoz["state"], reason?: string) => est.forEach((f) => f(reason ? { state, reason } : { state }));
  return {
    active: () => ativo,
    onFinal: (cb) => void fin.push(cb), onPartial: (cb) => void par.push(cb), onState: (cb) => void est.push(cb),
    start: () => new Promise<void>((ok, nao) => {
      if (ativo) return ok();
      try { r = new SR(); } catch { return nao(erro("unavailable")); }
      r.lang = lingua; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
      motivo = undefined;
      let arrancou = false;
      r.onstart = () => { arrancou = true; ativo = true; estado("listening"); ok(); };
      r.onresult = (ev: any) => {
        let parcial = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = String(ev.results[i][0]?.transcript ?? "");
          if (ev.results[i].isFinal) { if (t.trim()) fin.forEach((f) => f({ text: t })); } else parcial += t;
        }
        par.forEach((f) => f({ text: parcial }));
      };
      r.onerror = (ev: any) => {
        const c = ev?.error === "not-allowed" || ev?.error === "service-not-allowed" ? "not_granted" : ev?.error === "aborted" ? "stopped" : ev?.error === "no-speech" ? "no_speech" : "unavailable";
        motivo = c === "unavailable" ? "unavailable" : undefined;
        if (!arrancou) nao(erro(c));
      };
      r.onend = () => { ativo = false; r = null; par.forEach((f) => f({ text: "" })); estado("idle", motivo); };
      try { r.start(); } catch { r = null; nao(erro("unavailable")); }
    }),
    stop: async () => { if (r) { try { r.stop(); } catch { /* já parado */ } } },
  };
}

/** Lê o texto em pedaços (frases), porque alguns browsers cortam leituras longas. */
export function criarLeitura(w: any = typeof window !== "undefined" ? window : undefined, lingua = "pt-PT"): Leitura | null {
  const ss = w && w.speechSynthesis, U = w && w.SpeechSynthesisUtterance;
  if (!ss || typeof U !== "function") return null;
  const est: Ouvinte<EstadoVoz>[] = [];
  let ativo = false, vez = 0;
  const estado = (state: EstadoVoz["state"]) => est.forEach((f) => f({ state }));
  const voz = (l: string) => {
    const vs: any[] = (typeof ss.getVoices === "function" ? ss.getVoices() : []) || [];
    return vs.find((v) => v.lang === l) || vs.find((v) => String(v.lang).toLowerCase().startsWith(l.slice(0, 2).toLowerCase())) || null;
  };
  const pedacos = (t: string) => (String(t).replace(/\s+/g, " ").match(/[^.!?;:]+[.!?;:]*/g) || []).map((s) => s.trim()).filter(Boolean)
    .reduce((acc: string[], s) => { const u = acc[acc.length - 1]; if (u && u.length + s.length < 220) acc[acc.length - 1] = u + " " + s; else acc.push(s); return acc; }, []);
  const parar = () => { vez++; try { ss.cancel(); } catch { /* nada */ } if (ativo) { ativo = false; estado("idle"); } };
  return {
    active: () => ativo,
    onState: (cb) => void est.push(cb),
    stop: async () => parar(),
    speak: (texto, o) => new Promise<void>((ok, nao) => {
      parar();
      const ps = pedacos(texto); if (!ps.length) return ok();
      const minha = ++vez, l = (o && o.language) || lingua, v = voz(l);
      ativo = true; estado("speaking");
      let i = 0;
      const seguinte = () => {
        if (minha !== vez) return ok(); // parado ou substituído
        if (i >= ps.length) { ativo = false; estado("idle"); return ok(); }
        const u = new U(ps[i++]); u.lang = l; if (v) u.voice = v;
        u.onend = seguinte;
        u.onerror = (ev: any) => {
          if (minha !== vez) return ok();
          ativo = false; estado("idle");
          const c = ev?.error === "not-allowed" ? "not_granted" : ev?.error === "interrupted" || ev?.error === "canceled" ? "stopped" : "unavailable";
          if (c === "stopped") ok(); else nao(erro(c));
        };
        ss.speak(u);
      };
      seguinte();
    }),
  };
}
