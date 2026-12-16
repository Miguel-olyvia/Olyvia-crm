// BMG-Services (16/12; F2d): os ajustes do comercial aos textos gerados da proposta e o campo editável dos diapositivos.
// Os ajustes ficam NA BASE, por lead (bmg_ler_proposta_textos / bmg_guardar_proposta_textos), com gravação automática: cada campo
// alterado entra numa fila que se envia ~0,6 s depois (só as chaves mudadas; null apaga), junto com os textos gerados nesse momento
// (p_gerados: o conteúdo congelado na R2 guarda exatamente o que foi apresentado). Um ajuste igual ao texto gerado apaga-se (volta a
// seguir os dados da ficha). Depois da R2 a base bloqueia os textos (bloqueado / BMG055).
// Migração única e silenciosa do localStorage antigo («bmg-proposta:<lead>»): se a base estiver vazia para a lead e se puder editar,
// os ajustes deste computador vão para a base e o localStorage limpa-se.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { guardarTextosProposta, useTextosProposta } from "@/hooks/bmg/usePropostaPortal";
import type { PropostaGerada } from "./gerarProposta";

export const chaveAjustes = (leadId: string) => `bmg-proposta:${leadId}`;
export const ATRASO_GRAVAR_MS = 600;

/** Os ajustes antigos deste computador (antes da F2d), ou null. */
export function lerAjustesLocais(leadId: string): Record<string, string> | null {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(chaveAjustes(leadId));
    const j = raw ? (JSON.parse(raw) as { textos?: unknown }) : null;
    if (j && j.textos && typeof j.textos === "object") {
      const textos = Object.fromEntries(Object.entries(j.textos as Record<string, unknown>)
        .filter(([k, v]) => typeof v === "string" && /^s(0[1-9]|1[0-3])\.[A-Za-z0-9_]+$/.test(k))) as Record<string, string>;
      return Object.keys(textos).length ? textos : null;
    }
  } catch { /* sem localStorage ou JSON estragado */ }
  return null;
}

const limparLocal = (leadId: string) => { try { localStorage.removeItem(chaveAjustes(leadId)); } catch { /* sem localStorage */ } };

export function useAjustesProposta(leadId: string, gerados: Record<string, string | null>) {
  const q = useTextosProposta(leadId);
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [carregado, setCarregado] = useState(false);
  const [guardado, setGuardado] = useState<{ em: string | null; por: string | null }>({ em: null, por: null });
  const [aGravar, setAGravar] = useState(false);
  const [erro, setErro] = useState(false);
  const fila = useRef<Record<string, string | null>>({});
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const geradosRef = useRef(gerados);
  geradosRef.current = gerados;
  const textosRef = useRef(textos);
  textosRef.current = textos;

  const enviar = useCallback(async () => {
    if (temporizador.current) { clearTimeout(temporizador.current); temporizador.current = null; }
    const lote = fila.current;
    if (!Object.keys(lote).length) return;
    fila.current = {};
    setAGravar(true);
    try {
      const r = await guardarTextosProposta(leadId, lote, { gerados: geradosRef.current });
      setGuardado({ em: r?.guardado_em ?? new Date().toISOString(), por: null });
      setErro(false);
    } catch {
      // volta para a fila (a próxima alteração volta a tentar), sem perder o que entretanto mudou
      fila.current = { ...lote, ...fila.current };
      setErro(true);
    } finally {
      setAGravar(false);
    }
  }, [leadId]);

  // 1.ª leitura: o que está na base; migração única do localStorage antigo
  useEffect(() => {
    if (carregado || !q.data) return;
    const base = q.data.textos ?? {};
    setGuardado({ em: q.data.guardado_em, por: q.data.guardado_por_nome });
    const locais = lerAjustesLocais(leadId);
    if (locais && !Object.keys(base).length && q.data.pode_editar) {
      setTextos(locais);
      guardarTextosProposta(leadId, locais, { substituir: true, gerados: geradosRef.current })
        .then((r) => { limparLocal(leadId); setGuardado({ em: r?.guardado_em ?? null, por: null }); })
        .catch(() => { /* silenciosa: fica no localStorage e tenta na próxima abertura */ });
    } else {
      setTextos(base);
    }
    setCarregado(true);
  }, [q.data, carregado, leadId]);

  // ao sair da página: envia o que ficou na fila
  useEffect(() => () => { if (Object.keys(fila.current).length) void enviar(); }, [enviar]);

  const agendar = useCallback((mudou: Record<string, string | null>) => {
    if (!Object.keys(mudou).length) return;
    fila.current = { ...fila.current, ...mudou };
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => { void enviar(); }, ATRASO_GRAVAR_MS);
  }, [enviar]);

  const definir = useCallback((k: string, v: string) => {
    const ant = textosRef.current;
    const limpo = v.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").trim();
    const igualGerado = limpo === (geradosRef.current[k] ?? "").trim();
    const novo = { ...ant };
    if (igualGerado) delete novo[k]; else novo[k] = limpo;
    if (ant[k] === novo[k]) return;
    setTextos(novo);
    agendar({ [k]: igualGerado ? null : limpo });
  }, [agendar]);

  /** Repõe os textos gerados (todos, ou os de um diapositivo: prefixo «s04.»). */
  const repor = useCallback((prefixo?: string) => {
    const ant = textosRef.current;
    const sair = Object.keys(ant).filter((k) => !prefixo || k.startsWith(prefixo));
    if (!sair.length) return;
    setTextos(Object.fromEntries(Object.entries(ant).filter(([k]) => !sair.includes(k))));
    agendar(Object.fromEntries(sair.map((k) => [k, null])));
  }, [agendar]);

  return {
    ajustes: textos,
    guardadoEm: guardado.em,
    guardadoPor: guardado.por,
    aGravar,
    erro,
    carregando: !carregado && !q.isError,
    erroLeitura: q.isError ? q.error : null,
    bloqueado: q.data?.bloqueado ?? false,
    podeEditar: carregado && !!q.data?.pode_editar,
    definir,
    repor,
  };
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
