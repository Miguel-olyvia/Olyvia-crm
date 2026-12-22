// BMG-Services (CRM → Pessoas, redesenho 22/12): «Como correu?». Ao carregar em Ligar / WhatsApp / Email no ecrã guarda-se a ação
// (sessionStorage); ao voltar ao separador depois de mais de 10 s fora, aparece uma barra NÃO modal (role=status) a perguntar como
// correu, com «Registar» (abre o «Registar contacto» já com o canal e a hora) e «Agora não». Esc só esconde a barra (a ficha continua
// a oferecer «Registar … de há N min» enquanto a ação estiver pendente) e fica marcada «já perguntada», para a barra não voltar a
// aparecer para essa ação; «Agora não» e o registo feito esquecem a ação. A região aria-live está sempre montada: só o texto muda.
import { useCallback, useEffect, useRef, useState } from "react";
import { MessageSquarePlus, X } from "lucide-react";
import { armazem, guardarAcao, lerAcao, limparAcao, type AcaoPendente, type CanalRapido } from "./aContactar";

/** Fora do separador mais do que isto conta como «foi fazer a chamada». */
export const FORA_MIN_MS = 10_000;

export function useAcaoPendente() {
  const [acao, setAcao] = useState<AcaoPendente | null>(() => lerAcao(armazem("session"), Date.now()));
  const [perguntar, setPerguntar] = useState(false);
  const escondidoEm = useRef<number | null>(null);

  useEffect(() => {
    const mudou = () => {
      if (document.visibilityState === "hidden") { escondidoEm.current = Date.now(); return; }
      const desde = escondidoEm.current;
      escondidoEm.current = null;
      const a = lerAcao(armazem("session"), Date.now());
      setAcao(a);
      if (a && !a.perguntada && desde != null && a.hora <= desde && Date.now() - desde > FORA_MIN_MS) setPerguntar(true);
    };
    document.addEventListener("visibilitychange", mudou);
    return () => document.removeEventListener("visibilitychange", mudou);
  }, []);

  const marcar = useCallback((pessoaId: string, canal: CanalRapido) => {
    const a = { pessoaId, canal, hora: Date.now() };
    guardarAcao(armazem("session"), a);
    setAcao(a);
    setPerguntar(false);
  }, []);
  /** «Agora não» ou registado: esquece a ação. */
  const esquecer = useCallback(() => { limparAcao(armazem("session")); setAcao(null); setPerguntar(false); }, []);
  /** Esc / abriu o registo: esconde a barra e não volta a perguntar por esta ação (continua pendente no cartão). */
  const esconder = useCallback(() => {
    setPerguntar(false);
    setAcao((a) => {
      if (!a) return a;
      const n = { ...a, perguntada: true };
      guardarAcao(armazem("session"), n);
      return n;
    });
  }, []);
  return { acao, perguntar, marcar, esquecer, esconder };
}

const O_QUE: Record<CanalRapido, (nome: string) => string> = {
  telefone: (n) => `a chamada com ${n}`,
  whatsapp: (n) => `a conversa por WhatsApp com ${n}`,
  email: (n) => `o email para ${n}`,
};
/** «Registar a chamada de há 5 min» (o texto do cartão do próximo passo). */
export function textoRegistarPendente(a: AcaoPendente, agora: number): string {
  const min = Math.max(1, Math.round((agora - a.hora) / 60_000));
  const quando = min < 60 ? `há ${min} min` : `há ${Math.round(min / 60)} h`;
  const oQue = a.canal === "telefone" ? "a chamada" : a.canal === "whatsapp" ? "a mensagem de WhatsApp" : "o email";
  return `Registar ${oQue} de ${quando}`;
}

/**
 * «Como correu?»: a região aria-live (sempre montada; só o texto muda) e, com `pergunta`, a barra visual NÃO modal com
 * «Registar», «Agora não» e fechar (Esc).
 */
export function BarraComoCorreu({ pergunta, aoRegistar, aoAgoraNao, aoFechar }: {
  pergunta: { nome: string; canal: CanalRapido } | null; aoRegistar: () => void; aoAgoraNao: () => void; aoFechar: () => void;
}) {
  const texto = pergunta ? `Como correu ${O_QUE[pergunta.canal](pergunta.nome)}?` : "";
  useEffect(() => {
    if (!pergunta) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=dialog],[role=alertdialog]")) aoFechar(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [pergunta, aoFechar]);
  return (
    <>
      <p role="status" aria-live="polite" className="sr-only" data-testid="bmg-como-correu-aviso">{texto}</p>
      {pergunta ? (
        <div role="group" aria-label="Como correu?" data-testid="bmg-como-correu"
          className="bmg-entra fixed inset-x-3 bottom-3 z-[60] mx-auto flex max-w-[640px] flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--bmg-line2,hsl(var(--border)))] bg-popover px-4 py-3 text-popover-foreground shadow-xl max-lg:bottom-[84px]">
          <p aria-hidden="true" className="min-w-0 flex-1 text-sm font-semibold">{texto}</p>
          <button type="button" onClick={aoRegistar} className="bmg-btn-pri inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold">
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />Registar
          </button>
          <button type="button" onClick={aoAgoraNao} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted-foreground hover:text-foreground">
            Agora não
          </button>
          <button type="button" onClick={aoFechar} aria-label="Fechar (Esc)" className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </>
  );
}
