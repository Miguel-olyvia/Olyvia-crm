/**
 * Controlo de Gestão (painel do CEO) · só para administradores (`controlo_gestao.view` + âmbito total; o servidor recusa o resto).
 *
 * O ecrã é a maquete aprovada (vault/gestao-geral/v2), gerada para a app por scripts/controlo-gestao/preparar-maquete.cjs.
 * Os números vêm em direto das RPCs `cg_*` (leitura das tabelas de cada módulo); nada é copiado nem guardado.
 * Ao vivo como as Operações (ver useDadosCG), sem interromper quem está a trabalhar (10/12, ver emylia/controloGestao/aoVivo.ts):
 * - só se redesenha quando os dados mudam mesmo (`dados.impressao`);
 * - dados novos esperam que o utilizador esteja parado há 30 s e sem nada a meio (gaveta, campo com foco, texto selecionado,
 *   simulação, Modo reunião, ⌘K, Analista); com o separador do browser escondido não é preciso esperar os 30 s;
 * - o painel troca-se de uma só vez (a raiz nunca fica vazia nem perde a altura), sem animação de entrada, no mesmo separador,
 *   com a mesma gaveta (estão no endereço), os mesmos <details> abertos e no mesmo sítio do scroll.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDadosCG, type DadosCG } from "@/hooks/controloGestao/useDadosCG";
import { MARKUP, arrancarMaquete } from "@/emylia/controloGestao/maquete/maquete.js";
import { criarMotorApp } from "@/emylia/controloGestao/analista/motorApp";
import { criarApiComissoes, type CustoRh } from "@/emylia/controloGestao/comissoes/apiComissoes";
import CustoRhComerciais from "@/emylia/controloGestao/comissoes/CustoRhComerciais";
import { usePermissions } from "@/contexts/PermissionsContext";
import { CG_EVENTOS_ATIVIDADE, CG_PARADO_MS, CG_VERIFICAR_MS, capturarEstado, ocupado, reporEstado } from "@/emylia/controloGestao/aoVivo";
import "@fontsource-variable/bricolage-grotesque";
import "@/emylia/controloGestao/maquete/maquete.css";
import "@/emylia/controloGestao/maquete/cartoes.css";

function Aviso({ titulo, texto, acao }: { titulo: string; texto: string; acao?: { rotulo: string; fazer: () => void } }) {
  return (
    <div className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">{titulo}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{texto}</p>
      {acao && <Button type="button" variant="outline" className="mt-4" onClick={acao.fazer}>{acao.rotulo}</Button>}
    </div>
  );
}

export default function ControloGestao() {
  const { estado, dados, org, refazer, falhouAtualizar, aAtualizar, tentativasFalhadas, tentativasMax } = useDadosCG();
  const raizRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  navRef.current = navigate;
  const [mostrados, setMostrados] = useState<DadosCG | null>(null);
  const mostradosRef = useRef(mostrados);
  mostradosRef.current = mostrados;
  const montadoRef = useRef(false);
  const privRef = useRef(false);
  // o painel montado agora: a raiz onde está e a função que o desliga (ouvintes no documento, ciclos de animação)
  const painelRef = useRef<{ raiz: HTMLElement; parar: (() => void) | null } | null>(null);
  // última interação na página; «interagiu» = mexeu desde a primeira montagem; o scroll que nós próprios repomos não conta
  const atividade = useRef({ ultima: 0, interagiu: false, ignorarScrollAte: 0 });
  // Analista de Gestão (Gemini pela Edge Function controlo-gestao-ai): um motor por empresa; o registo do CEO dura a sessão
  const motor = useMemo(() => (org ? criarMotorApp({ org }) : null), [org]);
  // 14/12 · comissões comerciais (S3 regras, S4 mês a mês): as RPCs cg_comissao*/cg_ler_comissoes; o servidor é quem decide (pode_gerir)
  const { hasPermission } = usePermissions();
  const podeComissoesRef = useRef(false);
  podeComissoesRef.current = hasPermission("controlo_gestao.comissoes.gerir");
  // o custo do RH dos comerciais (RH › Custos, só leitura): a maquete pede um mês e a página monta a ponte só para esses meses
  const [mesesRh, setMesesRh] = useState<string[]>([]);
  const ouvintesRh = useRef(new Map<string, Set<(c: CustoRh) => void>>());
  const ultimoRh = useRef(new Map<string, CustoRh>());
  const custoRh = useCallback((mes: string, aoChegar: (c: CustoRh) => void) => {
    const set = ouvintesRh.current.get(mes) ?? new Set<(c: CustoRh) => void>();
    set.add(aoChegar);
    ouvintesRh.current.set(mes, set);
    const ja = ultimoRh.current.get(mes);
    if (ja) queueMicrotask(() => { if (ouvintesRh.current.get(mes)?.has(aoChegar)) aoChegar(ja); });
    setMesesRh((m) => (m.includes(mes) ? m : [...m, mes]));
    return () => {
      const s = ouvintesRh.current.get(mes);
      s?.delete(aoChegar);
      if (s && s.size === 0) {
        ouvintesRh.current.delete(mes);
        setMesesRh((m) => (ouvintesRh.current.has(mes) ? m : m.filter((x) => x !== mes)));
      }
    };
  }, []);
  const aoChegarRh = useCallback((c: CustoRh) => {
    ultimoRh.current.set(c.mes, c);
    ouvintesRh.current.get(c.mes)?.forEach((f) => f(c));
  }, []);
  const comissoes = useMemo(() => {
    ultimoRh.current.clear();
    if (!org) return null;
    const api = criarApiComissoes({ org, podeGerir: () => podeComissoesRef.current });
    api.custoRh = custoRh;
    return api;
  }, [org, custoRh]);
  const idsComerciais = useMemo(
    () => ((mostrados?.D as { comerciais?: { id?: unknown }[] } | undefined)?.comerciais ?? []).map((c) => String(c.id ?? "")).filter(Boolean),
    [mostrados],
  );

  // o utilizador está a mexer na página?
  useEffect(() => {
    const marca = (e: Event) => {
      if (e.type === "scroll" && performance.now() < atividade.current.ignorarScrollAte) return;
      atividade.current.ultima = Date.now();
      atividade.current.interagiu = true;
    };
    for (const ev of CG_EVENTOS_ATIVIDADE) document.addEventListener(ev, marca, { capture: true, passive: true });
    return () => { for (const ev of CG_EVENTOS_ATIVIDADE) document.removeEventListener(ev, marca, { capture: true }); };
  }, []);

  // dados novos: só se forem diferentes do que está no ecrã, e só quando o utilizador não está a meio de nada
  useEffect(() => {
    if (!dados) { setMostrados(null); return; }
    const agora = mostradosRef.current;
    // a mesma leitura (ou uma releitura com os mesmos números): não se redesenha
    if (agora && agora.org === dados.org && agora.impressao === dados.impressao) return;
    const pode = () => {
      const m = mostradosRef.current;
      const raiz = raizRef.current;
      // primeira montagem, ou outra empresa: já
      if (!m || m.org !== dados.org || !montadoRef.current || !raiz || !raiz.isConnected) return true;
      if (ocupado(raiz)) return false;
      const a = atividade.current;
      // ainda não mexeu desde que o painel abriu (ex.: a 2.ª fase a chegar logo a seguir), ou o separador está escondido: já
      if (!a.interagiu || document.hidden) return true;
      return Date.now() - a.ultima >= CG_PARADO_MS;
    };
    if (pode()) { setMostrados(dados); return; }
    const t = window.setInterval(() => { if (pode()) { window.clearInterval(t); setMostrados(dados); } }, CG_VERIFICAR_MS);
    return () => window.clearInterval(t);
  }, [dados]);

  useEffect(() => {
    const raiz = raizRef.current;
    const d = mostrados;
    // 07/12 · na troca de empresa há um render com os dados da anterior e o motor da nova: não montar até chegarem os certos
    if (!raiz || !d || d.org !== org) return;
    const antigo = painelRef.current && painelRef.current.raiz === raiz && montadoRef.current && raiz.childElementCount > 0;
    // 1. ANTES de mexer no DOM: scroll do contentor real, <details> abertos, gaveta e foco; e a altura fica presa durante a troca
    //    (com a raiz mais baixa o browser cortava o scroll e o painel voltava ao topo)
    const est = antigo ? capturarEstado(raiz) : null;
    if (est) raiz.style.minHeight = `${est.altura}px`;
    // 2. desliga o painel antigo (os ouvintes dele ficavam no documento) e troca tudo de uma só vez: sem frame com a raiz vazia
    painelRef.current?.parar?.();
    painelRef.current = null;
    // o tema é o da app (classe «dark» no <html>)
    raiz.dataset.theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    const tpl = document.createElement("template");
    tpl.innerHTML = MARKUP;
    raiz.replaceChildren(tpl.content);
    let parar: (() => void) | null = null;
    try {
      parar = arrancarMaquete(structuredClone(d.D), raiz, {
        ir: (rota) => navRef.current(rota),
        // redesenho ao vivo: sem entrada animada nem números a contar, e a 1.ª rota não faz scroll para o topo
        semAnimacao: !!antigo,
        manterScroll: !!antigo,
        // «Ocultar nomes» mantém-se nas atualizações ao vivo (cada uma volta a montar o painel)
        priv: privRef.current,
        onPriv: (v: boolean) => { privRef.current = v; },
        claude: motor ?? undefined,
        comissoes: comissoes ?? undefined,
        // o pptxgenjs só se carrega quando se pede um PPTX (a CSP não deixa o CDN da maquete)
        pptx: () => import("pptxgenjs").then((m) => m.default),
      });
    } catch (e) {
      raiz.replaceChildren();
      raiz.style.minHeight = "";
      throw e;
    }
    painelRef.current = { raiz, parar };
    if (!antigo) { atividade.current.interagiu = false; atividade.current.ultima = 0; }
    montadoRef.current = true;
    // 3. repõe o que o utilizador tinha e o scroll: já (layout síncrono) e de novo nos dois frames seguintes (se a altura ainda
    //    não tinha chegado); só depois solta a altura presa
    if (est) {
      reporEstado(raiz, est);
      const repor = () => { atividade.current.ignorarScrollAte = performance.now() + 200; if (est.sc.scrollTop !== est.topo) est.sc.scrollTop = est.topo; };
      repor();
      requestAnimationFrame(() => {
        repor();
        requestAnimationFrame(() => { raiz.style.minHeight = ""; repor(); });
      });
    }
  }, [mostrados, org, motor, comissoes]);

  // ao sair ou ao trocar de organização: desliga e limpa o painel (a nova empresa começa do zero, sem o scroll da anterior)
  useEffect(() => () => {
    const p = painelRef.current;
    painelRef.current = null;
    montadoRef.current = false;
    if (p) { p.parar?.(); p.raiz.replaceChildren(); p.raiz.style.minHeight = ""; }
  }, [org]);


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
      {org && mesesRh.map((m) => <CustoRhComerciais key={`${org}:${m}`} mes={m} pessoaIds={idsComerciais} aoChegar={aoChegarRh} />)}
    </>
  );
}
