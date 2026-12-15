/**
 * O «Assistente do RH»: o botão redondo com rosto e o painel de conversa (plano RH «wow», ponto 7; maquete `index.html`
 * `#anFab`/`.an`, desenho do Analista do CG).
 *
 * - Ao abrir pela 1.ª vez na sessão pede o resumo do dia (4 blocos) e mostra as fontes lidas («Leu: …»).
 * - Perguntas sugeridas; «Nova conversa» e «Fechar»; Esc fecha e devolve o foco ao botão.
 * - Lateral à direita no desktop (420 px), ecrã inteiro no telemóvel; claro/escuro pelas variáveis da app.
 * - SÓ LÊ: a nota fixa diz que não aprova, não pede nem grava nada. As ligações das respostas abrem com o router.
 *
 * Este componente não fala com a base: recebe `perguntar` (o motor com as ferramentas) de quem o monta.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowRight, Info, Plus, Square, X } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { ErroAssistenteRh, escolherTier, type CodigoErroRh, type RespostaPergunta, type Tier, type Troca } from "./motor";
import { MarkdownAssistente } from "./MarkdownAssistente";
import { RostoAssistente } from "./RostoAssistente";
import { gravarConversa, lerConversa, type ConversaGuardada, type MensagemConversa } from "./conversaSessao";
import { PERGUNTA_RESUMO } from "./instrucoes";

export interface PerguntaAoAssistente {
  pergunta: string;
  historico: Troca[];
  tier: Tier;
  voltas?: number;
  signal: AbortSignal;
  aoUsarFerramenta: (e: { nome: string; fonte: string; estado: "a_ler" | "lida" | "erro" }) => void;
}

export interface AssistenteRhProps {
  /** Chave da conversa na sessão (organização + conta). */
  chaveSessao: string;
  nome: string | null;
  /** Mostra a pergunta sugerida dos custos (só com a permissão dos Custos). */
  podeCustos: boolean;
  perguntar: (p: PerguntaAoAssistente) => Promise<RespostaPergunta>;
  aoNavegar: (href: string) => void;
}

type Passo = { fonte: string; estado: "a_ler" | "lida" | "erro" };

const novoId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const MEDIA_TELEMOVEL = "(max-width: 639px)";
const ehTelemovel = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(MEDIA_TELEMOVEL).matches;

/** No telemóvel o painel ocupa o ecrã inteiro: aí é modal (aria-modal e foco preso). Acompanha a rotação/redimensionar. */
function useEcraInteiro(): boolean {
  const [inteiro, setInteiro] = useState(ehTelemovel);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(MEDIA_TELEMOVEL);
    const mudou = () => setInteiro(m.matches);
    mudou();
    m.addEventListener?.("change", mudou);
    return () => m.removeEventListener?.("change", mudou);
  }, []);
  return inteiro;
}

const FOCAVEIS = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AssistenteRh({ chaveSessao, nome, podeCustos, perguntar, aoNavegar }: AssistenteRhProps) {
  const { t } = useTranslation();
  const idTitulo = useId();
  const idPainel = useId();
  const [aberto, setAberto] = useState(false);
  const [conversa, setConversa] = useState<ConversaGuardada>(() => lerConversa(chaveSessao));
  const [ocupado, setOcupado] = useState(false);
  const [passos, setPassos] = useState<Passo[]>([]);
  const [texto, setTexto] = useState("");
  const [anuncio, setAnuncio] = useState("");
  const ecraInteiro = useEcraInteiro();
  const painelRef = useRef<HTMLElement>(null);
  const controlador = useRef<AbortController | null>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const entradaRef = useRef<HTMLTextAreaElement>(null);
  const corpoRef = useRef<HTMLDivElement>(null);
  const conversaRef = useRef(conversa);
  conversaRef.current = conversa;
  // Muda a cada conversa nova (ou outra organização/conta): uma resposta que chega depois já não pertence aqui.
  const geracao = useRef(0);

  // Outra organização ou conta: outra conversa.
  useEffect(() => {
    geracao.current += 1;
    controlador.current?.abort();
    setConversa(lerConversa(chaveSessao));
  }, [chaveSessao]);

  const atualizar = useCallback(
    (f: (c: ConversaGuardada) => ConversaGuardada) => {
      setConversa((c) => {
        const nova = f(c);
        gravarConversa(chaveSessao, nova);
        return nova;
      });
    },
    [chaveSessao],
  );

  useEffect(() => () => controlador.current?.abort(), []);

  // Rola para o fim quando chega uma mensagem ou um passo.
  useEffect(() => {
    const c = corpoRef.current;
    if (c && typeof c.scrollTo === "function") c.scrollTo({ top: c.scrollHeight });
  }, [conversa.mensagens.length, passos.length, ocupado]);

  const enviar = useCallback(
    async (pergunta: string, rotulo?: string, opcoes: { tier?: Tier; voltas?: number } = {}) => {
      const q = pergunta.trim().slice(0, 2000);
      if (!q || controlador.current) return;
      const historico: Troca[] = conversaRef.current.mensagens
        .filter((m) => !m.erro && m.texto.trim())
        .map((m) => ({ role: m.papel === "eu" ? "user" : "assistant", content: m.texto }));
      const idResposta = novoId();
      const minha = geracao.current;
      atualizar((c) => ({ ...c, mensagens: [...c.mensagens, { id: novoId(), papel: "eu", texto: q, ...(rotulo ? { rotulo } : {}) }] }));
      const ctl = new AbortController();
      controlador.current = ctl;
      setOcupado(true);
      setPassos([]);
      setAnuncio(t("rhAssist.aPensar"));
      let resposta: MensagemConversa;
      try {
        const r = await perguntar({
          pergunta: q,
          historico,
          tier: opcoes.tier ?? escolherTier(q),
          ...(opcoes.voltas ? { voltas: opcoes.voltas } : {}),
          signal: ctl.signal,
          aoUsarFerramenta: (e) =>
            setPassos((lista) => {
              const resto = lista.filter((p) => p.fonte !== e.fonte);
              return [...resto, { fonte: e.fonte, estado: e.estado }];
            }),
        });
        resposta = { id: idResposta, papel: "ia", texto: r.texto, fontes: r.fontes, ...(r.truncado ? { truncado: true } : {}) };
        // A resposta lê-se pelo registo da conversa (role=log); o estado só limpa o «A pensar…» (sem anunciar duas vezes).
        setAnuncio("");
      } catch (e) {
        const codigo: CodigoErroRh = e instanceof ErroAssistenteRh ? e.code : "falha";
        resposta = { id: idResposta, papel: "ia", texto: e instanceof ErroAssistenteRh ? (e.textoParcial ?? "") : "", erro: codigo };
        setAnuncio("");
      } finally {
        if (controlador.current === ctl) controlador.current = null;
        setOcupado(false);
        setPassos([]);
      }
      // Uma conversa nova entretanto (ou outra organização): a resposta antiga já não pertence aqui.
      if (minha !== geracao.current) return;
      atualizar((c) => ({ ...c, mensagens: [...c.mensagens, resposta] }));
    },
    [atualizar, perguntar, t],
  );

  const pedirResumo = useCallback(() => {
    atualizar((c) => ({ ...c, resumoPedido: true }));
    void enviar(PERGUNTA_RESUMO, t("rhAssist.resumoDoDia"), { tier: "default", voltas: 4 });
  }, [atualizar, enviar, t]);

  const abrir = useCallback(() => {
    setAberto(true);
    if (!conversaRef.current.resumoPedido && !controlador.current) pedirResumo();
  }, [pedirResumo]);

  const fechar = useCallback(() => {
    setAberto(false);
    window.setTimeout(() => botaoRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    if (aberto) entradaRef.current?.focus();
  }, [aberto]);

  const novaConversa = useCallback(() => {
    geracao.current += 1;
    controlador.current?.abort();
    controlador.current = null;
    atualizar((c) => ({ ...c, mensagens: [] }));
    setAnuncio(t("rhAssist.conversaNova"));
    entradaRef.current?.focus();
  }, [atualizar, t]);

  const parar = () => controlador.current?.abort();

  const submeter = (e: FormEvent) => {
    e.preventDefault();
    const q = texto.trim();
    if (!q || ocupado) return;
    setTexto("");
    void enviar(q);
  };

  const teclaNoPainel = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      fechar();
      return;
    }
    // Ecrã inteiro (telemóvel): o foco fica dentro do painel (Tab no último volta ao primeiro, e vice-versa).
    if (e.key === "Tab" && ecraInteiro && painelRef.current) {
      const focaveis = [...painelRef.current.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((el) => !el.hasAttribute("hidden"));
      if (focaveis.length === 0) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      const ativo = document.activeElement;
      if (e.shiftKey && (ativo === primeiro || !painelRef.current.contains(ativo))) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && ativo === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    }
  };

  const teclaNaEntrada = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit?.();
    }
  };

  const navegar = (href: string) => {
    aoNavegar(href);
    if (ehTelemovel()) setAberto(false);
  };

  const sugestoes: { texto: string; enviar: boolean }[] = [
    { texto: t("rhAssist.sug.ferias"), enviar: true },
    { texto: t("rhAssist.sug.contratos"), enviar: true },
    { texto: t("rhAssist.sug.porMarcar"), enviar: true },
    ...(podeCustos ? [{ texto: t("rhAssist.sug.custo"), enviar: false }] : []),
  ];
  const usarSugestao = (s: { texto: string; enviar: boolean }) => {
    if (s.enviar) void enviar(s.texto);
    else {
      // «Quanto custa a equipa de …»: escreve-se o centro.
      setTexto(s.texto.replace(/[…?]+$/, "").trimEnd() + " ");
      entradaRef.current?.focus();
    }
  };

  const mensagens = conversa.mensagens;
  const ultima = mensagens[mensagens.length - 1];

  return (
    <>
      {/* O botão: à esquerda do da Olyvia (right-[4.75rem]/[5.75rem]) e do chat (right-4/6), sem se sobreporem. */}
      <div className="group fixed bottom-4 right-[8.25rem] z-[604] print:hidden sm:bottom-6 sm:right-[10.25rem]" data-assistente-rh="">
        <button
          ref={botaoRef}
          type="button"
          onClick={() => (aberto ? fechar() : abrir())}
          aria-label={t("rhAssist.botao")}
          aria-expanded={aberto}
          aria-controls={idPainel}
          className="relative block h-12 w-12 rounded-full shadow-[0_10px_26px_-8px_hsl(340_82%_52%/0.6),0_4px_12px_-4px_hsl(262_83%_58%/0.55)] transition-transform duration-200 hover:-translate-y-0.5 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:h-14 sm:w-14"
        >
          <RostoAssistente estado={ocupado ? "pensa" : "sorri"} className="h-full w-full" />
          {aberto && (
            <span aria-hidden="true" className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-foreground text-background">
              <X className="h-3 w-3" />
            </span>
          )}
        </button>
        {!aberto && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1/2 right-[calc(100%+12px)] hidden w-max max-w-[260px] translate-x-1.5 translate-y-1/2 rounded-2xl bg-foreground px-3 py-2 text-[13px] text-background opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100 sm:block"
          >
            <b className="block">{t("rhAssist.bolhaTitulo")}</b>
            <small className="block text-[11px] opacity-75">{t("rhAssist.bolhaSub")}</small>
          </span>
        )}
      </div>

      {aberto && (
        <aside
          id={idPainel}
          ref={painelRef}
          role="dialog"
          aria-modal={ecraInteiro ? "true" : "false"}
          aria-labelledby={idTitulo}
          onKeyDown={teclaNoPainel}
          className="fixed inset-0 z-[610] flex flex-col bg-background text-foreground shadow-2xl print:hidden sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[420px] sm:max-w-full sm:border-l sm:border-border"
          data-testid="assistente-rh-painel"
        >
          <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-3">
            <RostoAssistente estado={ocupado ? "pensa" : "sorri"} className="h-10 w-10 shrink-0" />
            <div className="min-w-0">
              <h2 id={idTitulo} className="text-base font-bold leading-tight">
                {t("rhAssist.titulo")}
              </h2>
              <p className="text-xs text-muted-foreground">{t("rhAssist.subtitulo")}</p>
            </div>
            <button type="button" onClick={novaConversa} aria-label={t("rhAssist.novaConversa")} title={t("rhAssist.novaConversa")} className="ml-auto grid h-10 w-10 place-items-center rounded-lg hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={fechar} aria-label={t("rhAssist.fechar")} title={t("rhAssist.fechar")} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="mx-3.5 mt-2.5 flex items-start gap-2 rounded-xl bg-primary/5 px-2.5 py-2 text-xs text-muted-foreground dark:bg-primary/10">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t("rhAssist.nota")}</span>
          </p>

          <div ref={corpoRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5" role="log" aria-labelledby={idTitulo} aria-busy={ocupado} data-testid="assistente-rh-conversa">
            {mensagens.length === 0 && !ocupado && (
              <div className="rounded-2xl border border-border bg-card p-3.5 text-sm">
                <p>{nome ? t("rhAssist.ola", { nome }) : t("rhAssist.olaSemNome")}</p>
                {conversa.resumoPedido && (
                  <button type="button" onClick={pedirResumo} className="mt-2 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">
                    {t("rhAssist.pedirResumo")}
                  </button>
                )}
              </div>
            )}

            {mensagens.map((m) =>
              m.papel === "eu" ? (
                <div key={m.id} className="max-w-[85%] self-end rounded-2xl bg-[image:var(--gradient-primary)] px-3.5 py-2.5 text-sm text-white">
                  {m.rotulo ?? m.texto}
                </div>
              ) : (
                <div key={m.id} className="rounded-2xl border border-border bg-card px-3.5 py-3" data-testid="assistente-rh-resposta">
                  {m.texto && <MarkdownAssistente texto={m.texto} aoNavegar={navegar} />}
                  {m.erro && (
                    // Sem role=alert: a mensagem fica guardada na sessão e reabrir o painel não a volta a anunciar; nova, lê-a o registo.
                    <p data-erro-assistente={m.erro} className={cn("text-sm", m.texto && "mt-2", m.erro === "cancelado" ? "text-muted-foreground" : "text-destructive")}>
                      {t(`rhAssist.erro.${m.erro}`)}
                    </p>
                  )}
                  {m.truncado && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{t("rhAssist.truncado")}</p>}
                  {m.fontes && m.fontes.length > 0 && (
                    <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label={t("rhAssist.fontes")}>
                      {m.fontes.map((f) => (
                        <li key={f} className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                          {t("rhAssist.leu", { fonte: f })}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ),
            )}

            {ocupado && (
              <div className="rounded-2xl border border-border bg-card px-3.5 py-3 text-sm" data-testid="assistente-rh-a-pensar">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <span aria-hidden="true" className="inline-flex gap-1">
                    <i className="h-1.5 w-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
                    <i className="h-1.5 w-1.5 rounded-full bg-primary motion-safe:animate-pulse [animation-delay:150ms]" />
                    <i className="h-1.5 w-1.5 rounded-full bg-primary motion-safe:animate-pulse [animation-delay:300ms]" />
                  </span>
                  {t("rhAssist.aPensar")}
                </span>
                {passos.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                    {passos.map((p) => (
                      <li key={p.fonte} className={cn(p.estado === "erro" && "text-destructive")}>
                        {p.estado === "a_ler" ? t("rhAssist.aLer", { fonte: p.fonte }) : p.estado === "lida" ? t("rhAssist.leu", { fonte: p.fonte }) : t("rhAssist.naoLeu", { fonte: p.fonte })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {!ocupado && (mensagens.length === 0 || ultima?.papel === "ia") && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("rhAssist.sugestoes")}>
                {sugestoes.map((s) => (
                  <button
                    key={s.texto}
                    type="button"
                    onClick={() => usarSugestao(s)}
                    className="min-h-8 rounded-full border border-primary/30 bg-card px-3 py-1.5 text-left text-[13px] font-semibold text-violet-700 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-violet-300"
                  >
                    {s.texto}
                  </button>
                ))}
              </div>
            )}
          </div>

          <p className="sr-only" role="status">
            {anuncio}
          </p>

          <form onSubmit={submeter} className="flex items-end gap-2 border-t border-border p-3" autoComplete="off">
            <label htmlFor={`${idPainel}-q`} className="sr-only">
              {t("rhAssist.placeholder")}
            </label>
            <textarea
              id={`${idPainel}-q`}
              ref={entradaRef}
              rows={1}
              maxLength={2000}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={teclaNaEntrada}
              placeholder={t("rhAssist.placeholder")}
              className="min-h-11 flex-1 resize-none rounded-md border border-input bg-card px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {ocupado ? (
              <button type="button" onClick={parar} aria-label={t("rhAssist.parar")} className="grid h-11 w-11 place-items-center rounded-md border border-border hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Square className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button type="submit" aria-label={t("rhAssist.enviar")} disabled={!texto.trim()} className="grid h-11 w-11 place-items-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </form>
        </aside>
      )}
    </>
  );
}
