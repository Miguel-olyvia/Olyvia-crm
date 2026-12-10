/**
 * Controlo de Gestão (painel do CEO) · só para administradores (`controlo_gestao.view` + âmbito total; o servidor recusa o resto).
 *
 * O ecrã é a maquete aprovada (vault/gestao-geral/v2), gerada para a app por scripts/controlo-gestao/preparar-maquete.cjs.
 * Os números vêm em direto das RPCs `cg_*` (leitura das tabelas de cada módulo); nada é copiado nem guardado.
 * Ao vivo como as Operações (ver useDadosCG): quando chegam dados novos o painel redesenha-se no mesmo separador, com a mesma gaveta
 * (estão no endereço) e no mesmo sítio do scroll. Com uma simulação, o Modo reunião ou o ⌘K abertos, espera que se fechem.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDadosCG } from "@/hooks/controloGestao/useDadosCG";
import { MARKUP, arrancarMaquete } from "@/emylia/controloGestao/maquete/maquete.js";
import { criarMotorApp } from "@/emylia/controloGestao/analista/motorApp";
import "@fontsource-variable/bricolage-grotesque";
import "@/emylia/controloGestao/maquete/maquete.css";

function Aviso({ titulo, texto, acao }: { titulo: string; texto: string; acao?: { rotulo: string; fazer: () => void } }) {
  return (
    <div className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">{titulo}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{texto}</p>
      {acao && <Button type="button" variant="outline" className="mt-4" onClick={acao.fazer}>{acao.rotulo}</Button>}
    </div>
  );
}

/** O utilizador está a meio de alguma coisa que um redesenho apagaria? */
function ocupado(raiz: HTMLElement) {
  const aberto = (sel: string) => { const el = raiz.querySelector<HTMLElement>(sel); return !!el && !el.hidden; };
  // o Analista aberto também conta: um redesenho apagava a conversa
  return !!raiz.querySelector("#simbar.on") || raiz.querySelector("#simBtn")?.getAttribute("aria-expanded") === "true" || aberto("#meet") || aberto("#ask") || aberto("#an");
}

/** O elemento que faz scroll à volta do painel (o conteúdo da app), ou o documento. */
function contentorScroll(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return (document.scrollingElement as HTMLElement) || document.documentElement;
}

export default function ControloGestao() {
  const { estado, dados, org, refazer, falhouAtualizar, aAtualizar, tentativasFalhadas, tentativasMax } = useDadosCG();
  const raizRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  navRef.current = navigate;
  const [mostrados, setMostrados] = useState<typeof dados>(null);
  const montadoRef = useRef(false);
  const privRef = useRef(false);
  // Analista de Gestão (Gemini pela Edge Function controlo-gestao-ai): um motor por empresa; o registo do CEO dura a sessão
  const motor = useMemo(() => (org ? criarMotorApp({ org }) : null), [org]);

  // dados novos: mostra já, ou espera que o utilizador acabe o que está a fazer
  useEffect(() => {
    if (!dados) { setMostrados(null); return; }
    const raiz = raizRef.current;
    if (!montadoRef.current || !raiz || !ocupado(raiz)) { setMostrados(dados); return; }
    const t = window.setInterval(() => { if (!ocupado(raiz)) { window.clearInterval(t); setMostrados(dados); } }, 1000);
    return () => window.clearInterval(t);
  }, [dados]);

  useEffect(() => {
    const raiz = raizRef.current;
    const dados = mostrados;
    // 07/12 · na troca de empresa há um render com os dados da anterior e o motor da nova: não montar até chegarem os certos
    if (!raiz || !dados || dados.org !== org) return;
    const sc = montadoRef.current ? contentorScroll(raiz) : null;
    const topo = sc ? sc.scrollTop : 0;
    // o tema é o da app (classe «dark» no <html>)
    raiz.dataset.theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    raiz.innerHTML = MARKUP;
    let parar: (() => void) | null = null;
    try {
      parar = arrancarMaquete(structuredClone(dados.D), raiz, {
        ir: (rota) => navRef.current(rota),
        semAnimacao: montadoRef.current,
        // «Ocultar nomes» mantém-se nas atualizações ao vivo (cada uma volta a montar o painel)
        priv: privRef.current,
        onPriv: (v: boolean) => { privRef.current = v; },
        claude: motor ?? undefined,
        // o pptxgenjs só se carrega quando se pede um PPTX (a CSP não deixa o CDN da maquete)
        pptx: () => import("pptxgenjs").then((m) => m.default),
      });
    } catch (e) {
      raiz.innerHTML = "";
      throw e;
    }
    if (sc) requestAnimationFrame(() => { sc.scrollTop = topo; });
    montadoRef.current = true;
    return () => {
      parar?.();
      raiz.innerHTML = "";
    };
  }, [mostrados, org, motor]);

  // ao trocar de organização começa do zero (sem guardar o scroll da anterior)
  useEffect(() => () => { montadoRef.current = false; }, [org]);

  if (estado === "recusado") return <Aviso titulo="Só para administradores" texto="O Controlo de Gestão mostra a empresa inteira, por isso só abre para quem tem acesso total." />;
  if (estado === "indisponivel") return <Aviso titulo="Controlo de Gestão ainda não está disponível" texto="As leituras deste painel ainda não foram instaladas nesta base de dados." />;
  if (estado === "erro") return <Aviso titulo="Não foi possível ler os dados" texto="A leitura falhou ou demorou demasiado." acao={{ rotulo: "Tentar de novo", fazer: () => void refazer() }} />;
  if (estado === "sem_organizacao") return <Aviso titulo="Escolhe uma empresa" texto="O painel mostra os dados da empresa aberta." />;

  return (
    <>
      {estado === "a_carregar" && (
        <div className="flex items-center justify-center gap-2 p-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {/* 09/12 · a primeira leitura falhou (base a reiniciar ou ainda fria): tenta de novo sozinha antes de mostrar o erro */}
          {tentativasFalhadas > 0
            ? <span role="status">A base de dados está a demorar a responder, a tentar de novo ({Math.min(tentativasFalhadas, tentativasMax)} de {tentativasMax})…</span>
            : "A ler os módulos…"}
        </div>
      )}
      {/* 09/12 · a atualização ao vivo falhou: os números ficam os anteriores; volta a tentar sozinho (com espera crescente) */}
      {estado === "ok" && falhouAtualizar && (
        <div role="status" className="mx-4 mt-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            A última atualização falhou. Estás a ver os dados lidos às {dados ? new Date(dados.geradoEm).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }) : "—"}; volto a tentar sozinho.
          </span>
          <Button type="button" variant="ghost" size="sm" className="h-6 min-h-6 px-2 text-xs" disabled={aAtualizar} onClick={() => void refazer()}>
            {aAtualizar ? "A tentar…" : "Tentar agora"}
          </Button>
        </div>
      )}
      <div ref={raizRef} className="cg-root" />
    </>
  );
}
