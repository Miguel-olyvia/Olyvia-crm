// BMG-Services (16/12): os ajustes do comercial aos textos gerados da proposta e o campo editável dos diapositivos.
// A base (bmg_guardar_proposta) só guarda {slides[13], r2_em}: não há onde gravar textos. Por isso os ajustes ficam NESTE
// computador (localStorage, por lead: «bmg-proposta:<lead>»), com gravação automática a cada campo. Um ajuste igual ao texto
// gerado apaga-se (volta a seguir os dados da ficha). Quando existir a coluna na base, só muda useAjustesProposta.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { PropostaGerada } from "./gerarProposta";

export const chaveAjustes = (leadId: string) => `bmg-proposta:${leadId}`;

interface Guardado { v: 1; textos: Record<string, string>; em: string | null }

function ler(leadId: string): Guardado {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(chaveAjustes(leadId));
    const j = raw ? (JSON.parse(raw) as Partial<Guardado>) : null;
    if (j && j.textos && typeof j.textos === "object") {
      const textos = Object.fromEntries(Object.entries(j.textos).filter(([, v]) => typeof v === "string")) as Record<string, string>;
      return { v: 1, textos, em: typeof j.em === "string" ? j.em : null };
    }
  } catch { /* sem localStorage ou JSON estragado: começa limpo */ }
  return { v: 1, textos: {}, em: null };
}

export function useAjustesProposta(leadId: string, gerados: Record<string, string | null>) {
  const [g, setG] = useState<Guardado>(() => ler(leadId));
  const [erro, setErro] = useState(false);
  // (a página monta-se com key = lead: outra lead = outro estado)
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) { primeira.current = false; return; }
    try {
      if (Object.keys(g.textos).length) localStorage.setItem(chaveAjustes(leadId), JSON.stringify(g));
      else localStorage.removeItem(chaveAjustes(leadId));
      setErro(false);
    } catch { setErro(true); }
  }, [g, leadId]);

  const definir = useCallback((k: string, v: string) => {
    setG((ant) => {
      const textos = { ...ant.textos };
      const limpo = v.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").trim();
      if (limpo === (gerados[k] ?? "").trim()) delete textos[k];
      else textos[k] = limpo;
      if (ant.textos[k] === textos[k]) return ant;
      return { v: 1, textos, em: new Date().toISOString() };
    });
  }, [gerados]);

  /** Repõe os textos gerados (todos, ou os de um diapositivo: prefixo «s04.»). */
  const repor = useCallback((prefixo?: string) => {
    setG((ant) => {
      const textos = prefixo ? Object.fromEntries(Object.entries(ant.textos).filter(([k]) => !k.startsWith(prefixo))) : {};
      return { v: 1, textos, em: new Date().toISOString() };
    });
  }, []);

  return { ajustes: g.textos, guardadoEm: g.em, erro, definir, repor };
}

/* ------------------------------------------------------------------ contexto dos diapositivos ------------------------------------------------------------------ */

interface Ctx {
  p: PropostaGerada;
  ajustes: Record<string, string>;
  editavel: boolean;
  definir: (k: string, v: string) => void;
}
const ContextoProposta = createContext<Ctx | null>(null);

export function ProvedorProposta({ p, ajustes, editavel, definir, children }: Ctx & { children: ReactNode }) {
  const v = useMemo(() => ({ p, ajustes, editavel, definir }), [p, ajustes, editavel, definir]);
  return <ContextoProposta.Provider value={v}>{children}</ContextoProposta.Provider>;
}

export function useProposta(): Ctx {
  const c = useContext(ContextoProposta);
  if (!c) throw new Error("useProposta fora de ProvedorProposta");
  return c;
}

/** O texto em vigor de uma chave: o ajuste do comercial, senão o gerado (vazio = a preencher). */
export function useTexto(k: string): string {
  const { p, ajustes } = useProposta();
  return (k in ajustes ? ajustes[k] : p.textos[k]) ?? "";
}

/** O marcador de um dado que falta: aparece no ecrã, na apresentação e no PDF, para não sair esquecido. */
export const Falta = ({ rotulo, className }: { rotulo: string; className?: string }) => (
  <span className={cn("bmg-prop-falta", className)}>A preencher · {rotulo}</span>
);

type Etiqueta = "p" | "h1" | "h2" | "h3" | "span" | "div" | "blockquote";

/**
 * Um texto da proposta. Fora da edição mostra o texto (ou o marcador «A preencher»); em edição, um clique (ou Enter) abre o campo
 * no próprio diapositivo e grava ao sair (Esc cancela). `lista`: uma linha por item.
 */
export function T({ k, rotulo, as: Tag = "p", lista, className }: { k: string; rotulo: string; as?: Etiqueta; lista?: boolean; className?: string }) {
  const { ajustes, editavel, definir } = useProposta();
  const v = useTexto(k);
  const [ed, setEd] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const cancelar = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!ed || !el) return;
    el.innerText = v;
    el.focus();
    const sel = window.getSelection();
    if (sel) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
    // só ao abrir o campo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ed]);

  const linhas = lista ? v.split(/\n+/).map((x) => x.trim()).filter(Boolean) : [];
  const conteudo = !v.trim() ? <Falta rotulo={rotulo} />
    : lista ? <ul className="bmg-prop-ul">{linhas.map((x, i) => <li key={i}>{x}</li>)}</ul> : v;
  const Bloco = (lista ? "div" : Tag) as Etiqueta;

  if (!editavel) return <Bloco className={cn(className, "bmg-prop-txt")}>{conteudo}</Bloco>;

  if (ed) {
    const sair = () => {
      const el = ref.current;
      if (!cancelar.current && el) definir(k, el.innerText);
      cancelar.current = false;
      setEd(false);
    };
    const tecla = (e: KeyboardEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); cancelar.current = true; ref.current?.blur(); }
      else if (e.key === "Enter" && !lista && !e.shiftKey) { e.preventDefault(); ref.current?.blur(); }
    };
    const colar = (e: ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
    };
    return (
      <div ref={ref} role="textbox" aria-multiline={lista ? true : undefined} aria-label={rotulo} contentEditable="plaintext-only"
        suppressContentEditableWarning spellCheck lang="pt-PT"
        className={cn(className, "bmg-prop-txt bmg-prop-ed a-editar", lista && "bmg-prop-ed-lista")}
        onBlur={sair} onKeyDown={tecla} onPaste={colar} />
    );
  }

  return (
    <Bloco className={cn(className, "bmg-prop-txt bmg-prop-ed", k in ajustes && "ajustado")} role="button" tabIndex={0}
      title={`Editar: ${rotulo}`} aria-roledescription="texto editável" data-chave={k}
      onClick={() => setEd(true)}
      onKeyDown={(e: KeyboardEvent<HTMLElement>) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setEd(true); } }}>
      {conteudo}
    </Bloco>
  );
}
