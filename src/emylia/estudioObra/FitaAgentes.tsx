// 25/11 (plano «Obra Viva», etapa 1): a fita dos agentes no Estúdio da obra. A Olyvia com seis papéis: cada cartão diz o que um agente
// viu, o que quer fazer e quando; o pulso mostra que está a vigiar; o degrau 2 tem a barra do prazo (aplica-se sozinho ao fim do dia útil
// se ninguém recusar); o que os agentes fizeram aparece em «Desde a última visita», com desfazer. As regras estão em agentes.ts.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SinalAoVivo } from "../SinalAoVivo";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, Check, ChevronDown, Euro, GraduationCap, HardHat, MessageCircle, Package, Settings2, Undo2, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { useReduzir } from "../movimento";
import { podeNeg } from "../permissoes";
import type { AcaoAlerta } from "./alertasObra";
import { AGENTES, DEGRAUS, aAplicarAgora, agente, degrauDe, modoDa, pausaDe, prazoDoDegrau2, type AgenteId, type Degrau, type FeitoAgente, type Proposta } from "./agentes";
import { agentesVivos, eValidacao, haQuanto, proximaVoltaServidor, type AgenteVivo } from "./agentesVivos";

/* ------------------------------------------------------------------ o rasto do antes (o Gantt mostra-o uns segundos) */
let rasto: { antes: Map<number, number>; ate: number } | null = null;
const quemOuveRasto = new Set<() => void>();
function deixarRasto(f: FeitoAgente) {
  rasto = { antes: new Map(f.antes.map((a) => [a.ti, a.dia])), ate: Date.now() + 6000 };
  quemOuveRasto.forEach((x) => x());
  window.setTimeout(() => { if (rasto && rasto.ate <= Date.now()) { rasto = null; quemOuveRasto.forEach((x) => x()); } }, 6100);
}
/** O dia de onde cada tarefa saiu na última mudança de um agente (só durante uns segundos), para o Gantt desenhar o rasto. */
export function useRastoAgente(): Map<number, number> | null {
  return useSyncExternalStore((f) => { quemOuveRasto.add(f); return () => { quemOuveRasto.delete(f); }; }, () => rasto?.antes ?? null, () => null);
}

const hora = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const quandoPrazo = (d: Date, agora: Date) => (d.toDateString() === agora.toDateString() ? `hoje às ${hora(d)}` : `${SEM[d.getDay()]} às ${hora(d)}`);
const quandoFeito = (iso: string) => { const d = new Date(iso); return `${d.getDate()}/${d.getMonth() + 1} ${hora(d)}`; };
const CHAVE_VISTO = (id: number) => `olyvia.agentes.visto.${id}`;
const lerVisto = (id: number): string | null => { try { return window.localStorage.getItem(CHAVE_VISTO(id)); } catch { return null; } };
const guardarVisto = (id: number, iso: string) => { try { window.localStorage.setItem(CHAVE_VISTO(id), iso); } catch { /* sem armazenamento */ } };

// 27/11 (Rúben: «meter ícones de robôs diferentes para cada tipo, para parecerem mesmo agentes»): cada agente é um robô com o seu
// acessório (o Plano com o calendário, a Equipa com o capacete, os Materiais com a caixa, o Cliente com o balão, a Margem com o euro e a
// Aprendizagem com o capelo). Quem pede decisão pulsa só no contorno (o anel grande de antes tapava o cartão).
const ACESSORIO: Record<AgenteId, LucideIcon> = { plano: CalendarDays, equipa: HardHat, materiais: Package, cliente: MessageCircle, margem: Euro, aprendizagem: GraduationCap };

/** A cara de um robô (antena, cabeça, olhos e boca), em branco, sobre a cor do agente. Os olhos piscam devagar quando está vivo. */
function CaraRobo({ vivo, reduzir }: { vivo: boolean; reduzir: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[62%] w-[62%]" fill="none" aria-hidden="true">
      <line x1="12" y1="2.5" x2="12" y2="5.5" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="12" cy="2.3" r="1.3" fill="white" />
      <rect x="4" y="6" width="16" height="13" rx="4" fill="white" fillOpacity="0.95" />
      <rect x="2" y="10.5" width="2" height="4" rx="1" fill="white" />
      <rect x="20" y="10.5" width="2" height="4" rx="1" fill="white" />
      <motion.g style={{ transformOrigin: "12px 11.5px" }} animate={vivo && !reduzir ? { scaleY: [1, 1, 0.1, 1] } : undefined}
        transition={vivo && !reduzir ? { duration: 3.2, repeat: Infinity, times: [0, 0.9, 0.95, 1] } : undefined}>
        <circle cx="9" cy="11.5" r="1.6" fill="currentColor" />
        <circle cx="15" cy="11.5" r="1.6" fill="currentColor" />
      </motion.g>
      <rect x="9" y="15" width="6" height="1.6" rx="0.8" fill="currentColor" />
    </svg>
  );
}

export function Avatar({ id, tam = "h-9 w-9", vivo = false }: { id: AgenteId; tam?: string; vivo?: boolean }) {
  const a = agente(id), reduzir = !!useReduzir(), Ac = ACESSORIO[id];
  return (
    <span aria-hidden="true" title={`Agente ${a.nome}`} className={cn("relative grid shrink-0 place-items-center rounded-xl shadow-sm", tam)} style={{ background: a.cor, color: a.cor }}>
      {vivo && !reduzir && (
        <motion.span className="pointer-events-none absolute -inset-[3px] rounded-[14px] border-2" style={{ borderColor: a.cor }}
          animate={{ opacity: [0.7, 0, 0.7], scale: [1, 1.08, 1] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }} />
      )}
      <CaraRobo vivo={vivo} reduzir={reduzir} />
      <span className="absolute -bottom-1 -right-1 grid h-[46%] w-[46%] place-items-center rounded-full bg-card shadow ring-1 ring-border">
        <Ac className="h-[70%] w-[70%]" style={{ color: a.cor }} />
      </span>
    </span>
  );
}

const COR_ESTADO: Record<AgenteVivo["estado"], string> = {
  pede: "bg-primary/10 text-primary", prazo: "bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200",
  encontrou: "bg-muted text-foreground", vigia: "bg-success/10 text-success", pausa: "bg-muted text-muted-foreground", observa: "bg-muted text-muted-foreground",
};

/** 14/12 (Rúben: «não parecem agentes»): um agente a trabalhar. A cara do robô com o seu acessório, o estado ao vivo (a vigiar com o ponto a
 *  respirar, a analisar, encontrou, pede decisão), o que encontrou numa frase, o que fez por último e o botão do que espera do gestor.
 *  Tocar no cartão filtra a lista por baixo. Sem movimento para quem pede menos movimento. */
function CartaoAgente({ a, analisar, filtrado, filtrar, acao, agora, reduzir, ordem }: {
  a: AgenteVivo; analisar: boolean; filtrado: boolean; filtrar: () => void; agora: Date; reduzir: boolean; ordem: number;
  acao: { rot: string; fn: () => void; rotulo: string } | null;
}) {
  const ativo = a.estado === "pede" || a.estado === "prazo";
  const chave = a.propostas.map((x) => x.id).join("|");
  return (
    <motion.li layout={!reduzir} initial={reduzir ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: reduzir ? 0 : ordem * 0.05 }}
      className={cn("relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl border bg-background/70 p-2.5 sm:p-3", filtrado ? "ring-2" : "border-border")}
      style={filtrado ? { borderColor: a.cor, ["--tw-ring-color" as string]: `${a.cor}55` } : undefined}>
      {/* o clarão quando chega o resultado (no fim da análise, ou quando muda o que o agente encontrou) */}
      {!reduzir && !analisar && <motion.span key={chave} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-2xl" style={{ background: a.cor }}
        initial={{ opacity: 0.18 }} animate={{ opacity: 0 }} transition={{ duration: 1.2, ease: "easeOut" }} />}
      <button type="button" aria-pressed={filtrado} onClick={filtrar}
        aria-label={`Agente ${a.nome}: ${analisar ? "a analisar" : a.rotulo}. ${a.frase}`}
        className="relative grid min-h-11 w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <Avatar id={a.id} vivo={ativo && !analisar} />
        <span className="block truncate text-sm font-semibold" style={{ color: a.cor }}>{a.nome}</span>
        <span className="col-span-2 min-w-0">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={analisar ? "analisar" : a.rotulo} initial={reduzir ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduzir ? undefined : { opacity: 0, y: -4 }} transition={{ duration: 0.25 }}
              className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", analisar ? "bg-muted text-muted-foreground" : COR_ESTADO[a.estado])}>
              {analisar ? (
                <>A analisar{!reduzir && <span aria-hidden="true" className="inline-flex gap-0.5">{[0, 1, 2].map((k) => <motion.span key={k} className="h-1 w-1 rounded-full bg-current"
                  animate={{ opacity: [0.2, 1, 0.2] }} transition={{ duration: 1, repeat: Infinity, delay: k * 0.15 }} />)}</span>}</>
              ) : (
                <>
                  {(a.estado === "vigia" || a.estado === "observa") && <span aria-hidden="true" className="relative flex h-2 w-2 shrink-0">
                    {!reduzir && <motion.span className="absolute inset-0 rounded-full bg-current" animate={{ scale: [1, 2.2], opacity: [0.5, 0] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeOut" }} />}
                    <span className="relative h-2 w-2 rounded-full bg-current" />
                  </span>}
                  <span className="truncate">{a.rotulo}</span>
                </>
              )}
            </motion.span>
          </AnimatePresence>
        </span>
      </button>
      <p className={cn("relative line-clamp-3 text-sm", a.propostas.length ? "text-foreground" : "text-muted-foreground")} title={a.frase}>{analisar ? `A ver ${a.vigia}…` : a.frase}</p>
      {a.fez && !analisar && (
        <p className="relative line-clamp-2 text-xs text-muted-foreground" title={a.fez.texto}>
          <Check className="mr-1 inline h-3 w-3 text-success" aria-hidden="true" />{a.fez.auto ? "Fez sozinho" : `Aceite por ${a.fez.quem || "si"}`}: {a.fez.texto} · {haQuanto(a.fez.q, agora)}
        </p>
      )}
      {acao && !analisar && (
        <Button type="button" size="sm" className="relative mt-auto h-auto min-h-11 w-full whitespace-normal rounded-full py-2 leading-tight" aria-label={acao.rotulo} onClick={acao.fn}>{acao.rot}</Button>
      )}
    </motion.li>
  );
}

export function FitaAgentes({ ctx, d, propostas, agir }: { ctx: Ctx; d: Negocio; propostas: Proposta[]; agir: (a: AcaoAlerta) => void }) {
  const { A, run, S } = ctx;
  const reduzir = useReduzir();
  const e = d.obra.agentes;
  const planeia = podeNeg(S.role, "obra.planear");
  const [agora, setAgora] = useState(() => new Date());
  const [filtro, setFiltro] = useState<AgenteId | null>(null);
  const [todas, setTodas] = useState(false);
  const [autonomia, setAutonomia] = useState(false);
  const [ultimaVisita] = useState(() => lerVisto(d.id));
  const aplicados = useRef(new Set<string>());
  // 14/12 (agentes vivos): quando a página viu a obra pela última vez (as regras dos agentes correm aqui, sobre os dados já carregados)
  // e quem está «a analisar» (ao abrir, à vez; e quando o que um agente encontrou muda). Para quem pede menos movimento, ninguém analisa.
  const [vistaEm, setVistaEm] = useState(() => new Date());
  const [analisar, setAnalisar] = useState<Set<AgenteId>>(() => (reduzir ? new Set() : new Set(AGENTES.map((a) => a.id))));
  const chavesAntes = useRef<Map<AgenteId, string> | null>(null);
  const temporizadores = useRef<number[]>([]);

  // o relógio da fita (o prazo do degrau 2 e as barras que encolhem)
  useEffect(() => { const t = window.setInterval(() => setAgora(new Date()), 30000); return () => window.clearInterval(t); }, []);
  // a visita: o que os agentes fizeram desde a última fica à vista; ao sair, esta passa a ser a última
  useEffect(() => () => guardarVisto(d.id, new Date().toISOString()), [d.id]);

  // quando cada proposta apareceu (o prazo do degrau 2 conta daí)
  const ids = propostas.map((x) => x.id).join("|");
  useEffect(() => {
    if (!planeia) return;
    const v = e?.vistos ?? {}, L = propostas.map((x) => x.id);
    if (!(L.some((x) => !v[x]) || Object.keys(v).some((x) => !L.includes(x)))) return;
    // um instante depois de abrir (não a meio da montagem do Estúdio)
    const t = window.setTimeout(() => run(() => { A.agentesObra(d.id, { k: "vistos", ids: L }); }), 0);
    return () => window.clearTimeout(t);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const aplicar = (x: Proposta, auto: boolean) => {
    if (!x.auto) return;
    let ok = false;
    run(() => { ok = A.agentesObra(d.id, { k: "aplicar", pid: x.id, agente: x.agente, nomeAgente: agente(x.agente).nome, texto: x.auto!.texto, acao: x.auto!.acao, auto }); });
    const f = d.obra.agentes?.feitos?.[0];
    if (ok && f) deixarRasto(f);
  };
  // o que se aplica sozinho agora (degrau 3, ou degrau 2 com o prazo passado), uma vez por proposta
  useEffect(() => {
    if (!planeia) return;
    const L = aAplicarAgora(propostas, e, agora).filter((x) => !aplicados.current.has(x.id));
    if (!L.length) return;
    const t = window.setTimeout(() => { for (const x of L) { if (aplicados.current.has(x.id)) continue; aplicados.current.add(x.id); aplicar(x, true); } }, 0);
    return () => window.clearTimeout(t);
  }, [ids, agora]); // eslint-disable-line react-hooks/exhaustive-deps

  // ao abrir: cada agente acaba a sua análise à vez
  useEffect(() => {
    if (reduzir) { setAnalisar(new Set()); return; }
    const T = AGENTES.map((a, i) => window.setTimeout(() => setAnalisar((S0) => { const S1 = new Set(S0); S1.delete(a.id); return S1; }), 500 + i * 220));
    return () => T.forEach((t) => window.clearTimeout(t));
  }, [d.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // depois: o agente cujo resultado mudou volta a analisar um instante e mostra o novo resultado
  useEffect(() => {
    const m = new Map(AGENTES.map((a) => [a.id, propostas.filter((x) => x.agente === a.id).map((x) => x.id).join("|")]));
    const antes = chavesAntes.current;
    chavesAntes.current = m;
    if (!antes) return;
    const mudaram = AGENTES.filter((a) => antes.get(a.id) !== m.get(a.id)).map((a) => a.id);
    if (!mudaram.length) return;
    setVistaEm(new Date());
    if (reduzir) return;
    setAnalisar((S0) => new Set([...S0, ...mudaram]));
    temporizadores.current.push(window.setTimeout(() => setAnalisar((S0) => { const S1 = new Set(S0); mudaram.forEach((x) => S1.delete(x)); return S1; }), 900));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => temporizadores.current.forEach((t) => window.clearTimeout(t)), []);

  const recusar = (x: Proposta) => run(() => { A.agentesObra(d.id, { k: "recusar", pid: x.id, texto: x.titulo }); });
  const desfazer = (f: FeitoAgente) => { run(() => { A.agentesObra(d.id, { k: "desfazer", fid: f.id }); }); deixarRasto({ ...f, antes: f.antes.map((a) => ({ ...a, dia: d.obra.plano?.tasks[a.ti]?.dia ?? a.dia })) }); };
  const mudarDegrau = (id: AgenteId, n: Degrau) => run(() => { A.agentesObra(d.id, { k: "degrau", agente: id, n, texto: `${agente(id).nome} passou a «${DEGRAUS[n].nome}»` }); });

  // 27/11 (agentes): primeiro o que pede decisão, depois o que se aplica sozinho, no fim o que é só para saber (a ordem dos alertas mantém-se dentro)
  const ORDEM_MODO = { pede: 0, prazo: 1, ja: 2, ver: 3 } as const;
  const visiveis = propostas.filter((x) => !filtro || x.agente === filtro).sort((a, b) => ORDEM_MODO[modoDa(a, e, agora)] - ORDEM_MODO[modoDa(b, e, agora)]);
  // 27/11 (Rúben: «encurta» a fita, que ocupava ecrã e meio): à vista só as 3 primeiras que pedem ou aplicam (as «para saberes» ficam
  // recolhidas); o resto, os filtros por agente e o histórico todo abrem com um clique
  const VISTA_CURTA = 3;
  // 14/12: as validações já estão juntas no cartão do Plano e no «Precisa de ti» («Validar N tarefas»): na lista curta não se repetem
  const principais = filtro ? visiveis : visiveis.filter((x) => modoDa(x, e, agora) !== "ver" && !eValidacao(x));
  // 14/12 (agentes vivos): os cartões já dizem o que cada agente encontrou, com o botão; a lista abre ao tocar num agente ou em «Ver todas»
  const mostradas = todas ? visiveis : filtro ? principais : [];
  const escondidas = visiveis.length - mostradas.length;
  const feitos = (e?.feitos ?? []).filter((f) => !f.desfeito);
  const novos = feitos.filter((f) => !ultimaVisita || f.q > ultimaVisita);
  const recentes = (novos.length ? novos : feitos).slice(0, todas ? 5 : 2);
  const conta = useMemo(() => {
    const c = { pede: 0, prazo: 0, ver: 0 };
    for (const x of propostas) { const m = modoDa(x, e, agora); if (m === "prazo") c.prazo++; else if (m === "ver") c.ver++; else c.pede++; }
    return c;
  }, [propostas, e]);

  const vivos = useMemo(() => agentesVivos(propostas, e, agora), [propostas, e, agora]);
  const aVigiar = vivos.filter((a) => a.estado === "vigia" || a.estado === "observa").length;
  const resumo = propostas.length ? [conta.pede && `${conta.pede} ${conta.pede === 1 ? "pede" : "pedem"} decisão`, conta.prazo && `${conta.prazo} ${conta.prazo === 1 ? "aplica-se" : "aplicam-se"} sozinho${conta.prazo === 1 ? "" : "s"} se ninguém recusar`, conta.ver && `${conta.ver} para saberes`].filter(Boolean).join(" · ") : "nada à espera de ti";
  /** O que o agente espera do gestor, com o botão ali mesmo: validar todas as tarefas feitas, aplicar a proposta ou a ação dela. */
  const acaoDe = (a: AgenteVivo): { rot: string; fn: () => void; rotulo: string } | null => {
    if (!planeia || !a.aTratar.length) return null;
    const val = a.aTratar.filter(eValidacao);
    if (val.length > 1 && eValidacao(a.aTratar[0])) {
      const tis = val.map((x) => x.ti).filter((x): x is number => x != null);
      return { rot: `Validar ${tis.length}`, rotulo: `Validar as ${tis.length} tarefas feitas`, fn: () => run(() => { A.validarVarias(d.id, tis); }) };
    }
    const x = a.aTratar[0];
    if (x.auto) return { rot: modoDa(x, e, agora) === "prazo" ? "Aplicar já" : "Aplicar", rotulo: `${a.nome}: aplicar «${x.auto.texto}»`, fn: () => aplicar(x, false) };
    const p0 = x.acoes[0];
    return p0 ? { rot: p0.rot, rotulo: `${a.nome}: ${p0.rot} · ${x.titulo}`, fn: () => agir(p0.a) } : null;
  };

  return (
    <section aria-label="Os agentes da obra" className="relative overflow-hidden rounded-3xl cartao">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />
      {/* o cabeçalho: o sinal ao vivo, quando viram a obra, a próxima volta do robô e a autonomia */}
      <div className="relative flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
        {/* 26/11 (Rúben: «animações assim, para mostrar mesmo que está live»): o sinal ao vivo dos agentes */}
        <SinalAoVivo rotulo="Os agentes estão a vigiar a obra" tamanho={18} intenso={analisar.size > 0} />
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-[15px] font-semibold">Os agentes da obra</h2>
          <p className="text-sm text-muted-foreground">
            {analisar.size > 0 ? `${analisar.size === AGENTES.length ? "Os seis agentes estão" : `${analisar.size} ${analisar.size === 1 ? "agente está" : "agentes estão"}`} a analisar a obra…`
              : [aVigiar && `${aVigiar} a vigiar`, resumo].filter(Boolean).join(" · ")}
          </p>
          <p className="text-xs text-muted-foreground">Viram a obra às {hora(vistaEm)} · próxima volta do robô às {hora(proximaVoltaServidor(agora))}</p>
        </div>
        <Button type="button" variant="outline" size="sm" className="min-h-11 rounded-full" aria-expanded={autonomia} onClick={() => setAutonomia((x) => !x)}>
          <Settings2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Autonomia
        </Button>
      </div>

      {/* a autonomia: o degrau de cada agente nesta obra */}
      <AnimatePresence initial={false}>
        {autonomia && (
          <motion.div key="autonomia" initial={reduzir ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-b border-border bg-muted/30">
            <div className="grid gap-2 p-4 sm:px-5 lg:grid-cols-2">
              {AGENTES.map((a) => {
                const g = degrauDe(e, a.id);
                return (
                  <div key={a.id} className="flex min-w-0 flex-wrap items-center gap-3 rounded-2xl bg-card p-3 ring-1 ring-border">
                    <Avatar id={a.id} />
                    <div className="min-w-0 flex-1 basis-40"><p className="text-sm font-semibold">{a.nome}</p><p className="truncate text-xs text-muted-foreground">Vigia {a.vigia}</p></div>
                    <div role="group" aria-label={`Autonomia do agente ${a.nome}`} className="inline-flex rounded-full border border-input p-0.5">
                      {DEGRAUS.map((x) => (
                        <button key={x.n} type="button" aria-pressed={g === x.n} title={x.sub} disabled={!planeia} onClick={() => mudarDegrau(a.id, x.n)}
                          className={cn("min-h-11 rounded-full px-2.5 text-xs font-medium transition-colors", g === x.n ? "text-white" : "text-muted-foreground hover:text-foreground")}
                          style={g === x.n ? { background: a.cor } : undefined}>{x.nome}</button>
                      ))}
                    </div>
                  </div>
                );
              })}
              <p className="text-xs text-muted-foreground lg:col-span-2">Sozinhos, os agentes só fazem mudanças que não empurram o fim da obra, até 2 dias úteis, sem pôr ninguém em duas obras. Nunca mexem em preços, no contrato nem em trabalho validado, e nada vai para o cliente sem carregar em enviar. Tudo fica no histórico e desfaz-se.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative grid gap-3 p-4 sm:p-5">
        {/* 14/12: os seis agentes, cada um a trabalhar (tocar filtra a lista por baixo) */}
        <ul aria-label="Os seis agentes" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-6">
          {vivos.map((a, i) => (
            <CartaoAgente key={a.id} a={a} ordem={i} agora={agora} reduzir={!!reduzir} analisar={analisar.has(a.id)} filtrado={filtro === a.id}
              filtrar={() => setFiltro((f) => (f === a.id ? null : a.id))} acao={acaoDe(a)} />
          ))}
        </ul>
        {filtro && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">A ver o que o agente <b className="font-semibold" style={{ color: agente(filtro).cor }}>{agente(filtro).nome}</b> encontrou</span>
            <button type="button" onClick={() => setFiltro(null)} className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/10"><X className="h-4 w-4" aria-hidden="true" />Ver todos</button>
          </p>
        )}

        {/* o que os agentes fizeram */}
        {recentes.length > 0 && (
          <div className="rounded-2xl bg-success/[0.06] p-3 ring-1 ring-success/20">
            <p className="mb-2 text-sm font-semibold">{novos.length ? "Desde a última visita" : "O que os agentes fizeram"}</p>
            <ul className="space-y-1.5">
              {recentes.map((f) => (
                <motion.li key={f.id} layout={!reduzir} className="flex flex-wrap items-center gap-2 text-sm">
                  <Avatar id={f.agente} tam="h-6 w-6" />
                  <span className="min-w-0 flex-1">{f.texto} <span className="text-xs text-muted-foreground">· {f.auto ? "sozinho" : `aceite por ${f.quem || "si"}`} · {quandoFeito(f.q)}</span></span>
                  {planeia && f.antes.length > 0 && <Button type="button" size="sm" variant="ghost" className="min-h-11 rounded-full" onClick={() => desfazer(f)}><Undo2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Desfazer</Button>}
                </motion.li>
              ))}
            </ul>
          </div>
        )}

        {/* a fita */}
        {filtro && !todas && !mostradas.length && visiveis.length > 0 && <p className="rounded-2xl bg-muted/40 px-4 py-3 text-sm text-muted-foreground">Nada pede decisão agora.</p>}
        {!(filtro || todas) ? null : !visiveis.length ? <p className="rounded-2xl bg-muted/40 px-4 py-3 text-sm text-muted-foreground">{filtro ? `O agente ${agente(filtro).nome} não tem nada a dizer agora.` : "Os agentes não encontraram nada para fazer."}</p> : (
          <ul className="grid gap-2">
            <AnimatePresence initial={false}>
              {mostradas.map((x) => {
                const m = modoDa(x, e, agora), a = agente(x.agente), pausa = m === "pede" && x.auto ? pausaDe(e, x.agente, agora) : null;
                const visto = e?.vistos?.[x.id], prazo = m === "prazo" && visto ? prazoDoDegrau2(visto) : null;
                const falta = prazo && visto ? Math.max(0, Math.min(1, (prazo.getTime() - agora.getTime()) / Math.max(1, prazo.getTime() - new Date(visto).getTime()))) : null;
                const principal = x.acoes[0];
                return (
                  <motion.li key={x.id} layout={!reduzir} initial={reduzir ? false : { opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduzir ? undefined : { opacity: 0, x: 40 }}
                    whileHover={reduzir ? undefined : { y: -2 }} transition={{ duration: 0.35, delay: reduzir ? 0 : Math.min(mostradas.indexOf(x), 6) * 0.06 }} className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-2xl border bg-background/60 p-3", x.nivel === "critico" ? "border-destructive/30" : "border-border", m === "ver" && "opacity-80")}>
                    <Avatar id={x.agente} vivo={m === "pede" || m === "prazo"} />
                    <div className="min-w-0 space-y-1.5">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] leading-snug">
                        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: a.cor }}>{a.nome}</span>
                        <span className="font-medium">{x.titulo}</span>
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium",
                          m === "prazo" ? "bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200" : m === "ver" ? "bg-muted text-muted-foreground" : m === "ja" ? "bg-success/15 text-success" : "bg-primary/10 text-primary")}>
                          {m === "prazo" && prazo ? `aplica-se sozinho ${quandoPrazo(prazo, agora)}` : m === "ver" ? (x.info ? "para saberes" : "a observar") : m === "ja" ? "a aplicar" : pausa ? `em pausa até ${quandoPrazo(pausa, agora)}: desfez uma mudança` : "pede decisão"}
                        </span>
                      </p>
                      {x.sub && <p className={cn("text-sm text-muted-foreground", !todas && "line-clamp-2")} title={!todas ? x.sub : undefined}>{x.sub}</p>}
                      {x.auto && m !== "ver" && <p className="text-sm"><span className="text-muted-foreground">Proposta:</span> {x.auto.texto}</p>}
                      {falta != null && <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-amber-500 transition-[width] duration-1000 ease-linear" style={{ width: `${Math.round(falta * 100)}%` }} /></div>}
                      {planeia && (m !== "ver" || x.info) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {x.auto ? <Button type="button" size="sm" className="min-h-11 rounded-full" onClick={() => aplicar(x, false)}><Check className="mr-1.5 h-4 w-4" aria-hidden="true" />{m === "prazo" ? "Aplicar já" : "Aplicar"}</Button>
                            : principal && <Button type="button" size="sm" className="min-h-11 rounded-full" onClick={() => agir(principal.a)}>{principal.rot}</Button>}
                          {x.acoes.filter((b, i) => (x.auto ? b.a.k !== "passar" && b.a.k !== "fecharBuraco" : i > 0)).slice(0, 2).map((b) => (
                            <Button key={b.rot} type="button" size="sm" variant="ghost" className="min-h-11 rounded-full" onClick={() => agir(b.a)}>{b.rot}</Button>
                          ))}
                          <Button type="button" size="sm" variant="ghost" className="min-h-11 rounded-full text-muted-foreground" onClick={() => recusar(x)} aria-label={`${x.info ? "Dispensar" : "Recusar"}: ${x.titulo}`}><X className="mr-1 h-4 w-4" aria-hidden="true" />{x.info ? "Dispensar" : "Recusar"}</Button>
                        </div>
                      )}
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
        {(escondidas > 0 || todas) && (
          <button type="button" aria-expanded={todas} onClick={() => setTodas((x) => !x)} className="inline-flex min-h-11 items-center gap-1 justify-self-start rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/10">
            {todas ? "Mostrar menos" : filtro ? `Ver todas (${visiveis.length})` : `Ver tudo o que encontraram (${visiveis.length})`}<ChevronDown className={cn("h-4 w-4 transition-transform", todas && "rotate-180")} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
