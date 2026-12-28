// «Ao vivo» (28/12/2026): a vista à frente da lista de clientes, para mostrar a quem nos visita. O mapa com todos os edifícios que cuidamos,
// o dia a correr de manhã à noite e o que se passa em cada sítio. Em «Apresentar» fica em ecrã inteiro, com o nome
// dos clientes (28/12, o Rúben: «dizer mesmo o nome do cliente») mas sem moradas, técnicos nem o que lá se faz. O olho esconde também os nomes.
import { Component, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Eye, EyeOff, MapPinOff, Minus, Pause, Play, Plus, Presentation, Radio } from "lucide-react";
import { useClientes, useEdificios } from "@/hooks/bms/useBms";
import { useListaClientes } from "@/hooks/bms/useListaClientesBms";
import { useLugares } from "@/hooks/bms/useLugaresBms";
import { useAgora } from "@/hooks/bms/usePulseBms";
import type { Edificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { ehDemonstracao } from "../clientes/regrasLista";
import { Predio } from "../Predio";
import { ASPETO_SERVICO, BotaoPrincipal, BotaoSecundario, Carregando, Chip, ErroLeitura, TOM, Vazio } from "../pecas";
import { diaLisboa, diaPorExtenso, minutosLisboa, nomeDiaSemana } from "../tarefas/regrasTarefas";
import { coresDaHora } from "./estiloMapa";
import { LinhaDoDia } from "./LinhaDoDia";
import type { AspetoPonto, ComandosMapa } from "./MapaVivo";
import { COR_SERVICO, DIA, DITO_PRECISAO, NOME_CURTO, SERVICOS_VIVOS, comecoDoDia, concelhos, contasDoMinuto, cp7DaMorada, diaParaMostrar, diasComTrabalho, diasInteiros, ehPlano, edificiosCuidados, espalhar, estadoDosLugares, fraseDoMinuto, horaDoMinuto, momento, ondaDoDia, trabalhosDoDia, vizinhos, type Lugar, type Momento, type Trabalho } from "./regrasAoVivo";

const MapaVivo = lazy(() => import("./MapaVivo"));
/** O ritmo do dia a correr, em minutos do dia por segundo: do mais lento (8 minutos o dia todo) ao mais rápido (um minuto). */
const RITMOS = [{ v: 3, t: "¼×", dito: "Muito devagar" }, { v: 6, t: "½×", dito: "Devagar" }, { v: 12, t: "1×", dito: "Normal" }, { v: 24, t: "2×", dito: "Depressa" }] as const;
const CHAVE_RITMO = "bms-ritmo-do-dia";
const lerRitmo = (): number => { try { const v = Number(localStorage.getItem(CHAVE_RITMO)); return RITMOS.some((r) => r.v === v) ? v : 6; } catch { return 6; } };
const CINZA = "#9AA0C2", FEITO = "#5F7CF7";
const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const DITO: Record<Momento, string> = { agora: "A decorrer", marcado: "À espera do check-in", depois: "A seguir", feito: "Feito", porConfirmar: "Por confirmar" };
/** No plano nada está feito nem a decorrer: está previsto. O que já aconteceu mesmo diz-se na mesma. */
const ditoDe = (t: Trabalho, x: Momento, m: number, relogio: number | null) => (ehPlano(m, relogio) && t.entrou === null && !t.concluida && (x === "agora" || x === "feito") ? (x === "agora" ? "Previsto para esta hora" : "Previsto mais cedo") : DITO[x]);
const calmo = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const useLargo = () => { const q = "(min-width: 1024px)", [l, setL] = useState(() => typeof matchMedia === "function" && matchMedia(q).matches); useEffect(() => { if (typeof matchMedia !== "function") return; const m = matchMedia(q), f = () => setL(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []); return l; };
const VIDRO = "bg-card/95 text-card-foreground shadow-cartao backdrop-blur-md";
const REDONDO = cn("bms-mola grid h-12 w-12 shrink-0 place-items-center rounded-full", VIDRO);

export function AoVivo({ aoVerLista }: { aoVerLista: () => void }) {
  const clientes = useClientes(), edificios = useEdificios(), lista = useListaClientes(), agora = useAgora(15_000), largo = useLargo();
  const [sp, setSp] = useSearchParams(), hoje = diaLisboa(agora), deQuem = sp.get("de") ?? "";
  const mudar = useCallback((k: string, v: string) => setSp((a) => { const n = new URLSearchParams(a); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true }), [setSp]);
  const [apresenta, setApresenta] = useState(false), [esconde, setEsconde] = useState(false), [ritmo, setRitmo] = useState(lerRitmo), [escolhido, setEscolhido] = useState<string | null>(null), [sobre, setSobre] = useState<string | null>(null), [verFalta, setVerFalta] = useState(false), [falha, setFalha] = useState<"mapa" | "ruas" | null>(null), [aberto, setAberto] = useState(false);
  const mapa = useRef<ComandosMapa>(null), topo = useRef<HTMLElement>(null), comandos = useRef<HTMLDivElement>(null), voltar = useRef<HTMLButtonElement>(null);
  // a vista vive sempre no mesmo elemento: a apresentar muda-se para fora da aplicação (menu, avisos e conversas ficam de fora), sem refazer o mapa
  const [casa0] = useState(() => document.createElement("div")), lugar = useRef<HTMLDivElement>(null);

  // ---------------------------------------------------------------- os edifícios e onde ficam
  const nomeCliente = useMemo(() => new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), [clientes.data]);
  const demo = useMemo(() => new Set((clientes.data ?? []).filter((c) => ehDemonstracao(c) && c.id !== deQuem).map((c) => c.id)), [clientes.data, deQuem]);
  const cuidados = useMemo(() => (lista.data && edificios.data && clientes.data ? edificiosCuidados(edificios.data, lista.data, hoje, demo) : undefined), [lista.data, edificios.data, clientes.data, hoje, demo]);
  const { lugares, semLugar, aProcurar, falhou, repetir } = useLugares(cuidados);
  const casa = useMemo(() => new Map((cuidados ?? []).map((e) => [e.id, e])), [cuidados]);
  const doCliente = useMemo(() => new Set((cuidados ?? []).filter((e) => !deQuem || e.cliente_id === deQuem).map((e) => e.id)), [cuidados, deQuem]);
  const pontos = useMemo(() => espalhar([...lugares].filter(([id]) => !(apresenta && deQuem) || doCliente.has(id)).map(([id, l]) => ({ id, lat: l.lat, lng: l.lng }))), [lugares, apresenta, deQuem, doCliente]);
  const zonas = useMemo(() => concelhos([...lugares].filter(([id]) => doCliente.has(id)).map(([, l]) => l)), [lugares, doCliente]);
  const osClientes = useMemo(() => [...new Set((cuidados ?? []).map((e) => e.cliente_id))].map((id) => ({ id, nome: nomeCliente.get(id) ?? "" })).sort((a, b) => a.nome.localeCompare(b.nome, "pt")), [cuidados, nomeCliente]);

  // ---------------------------------------------------------------- o dia e a hora
  const dias = useMemo(() => diasInteiros(diasComTrabalho((lista.data?.tarefas ?? []).filter((t) => casa.has(t.edificio_id))), hoje), [lista.data, casa, hoje]);
  const pedido = sp.get("dia"), dia = pedido && dias.includes(pedido) ? pedido : diaParaMostrar(dias, hoje), lados = vizinhos(dias, dia);
  const relogio = dia === hoje ? minutosLisboa(agora) : dia < hoje ? DIA : null;
  const todos = useMemo(() => trabalhosDoDia((lista.data?.tarefas ?? []).filter((t) => casa.has(t.edificio_id)), dia), [lista.data, casa, dia]);
  const trabalhos = useMemo(() => (deQuem ? todos.filter((t) => doCliente.has(t.edificio)) : todos), [todos, deQuem, doCliente]);
  const [minuto, setMinuto] = useState<number | null>(null), [corre, setCorre] = useState(false), exato = useRef(0);
  const m = minuto ?? (relogio !== null && relogio < DIA ? relogio : comecoDoDia(todos)), aoVivo = minuto === null && dia === hoje, plano = ehPlano(m, relogio);
  const ir = useCallback((x: number) => { exato.current = x; setMinuto(x); }, []);
  useEffect(() => {
    if (!corre) return;
    let f = 0, antes = performance.now(), dito = -1;
    const passo = (t: number) => {
      exato.current += Math.min(0.25, (t - antes) / 1000) * ritmo; antes = t;
      if (exato.current >= DIA - 1) { if (!apresenta) { setMinuto(DIA - 1); setCorre(false); return; } exato.current = comecoDoDia(todos); }
      const salto = ritmo > 6 ? 2 : 1, q = Math.floor(exato.current / salto) * salto; if (q !== dito) { dito = q; setMinuto(q); }
      f = requestAnimationFrame(passo);
    };
    f = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(f);
  }, [corre, apresenta, todos, ritmo]);
  const mudarRitmo = (v: number) => { setRitmo(v); try { localStorage.setItem(CHAVE_RITMO, String(v)); } catch { /* sem permissão: fica só até sair */ } };
  const tocar = () => { if (corre) { setCorre(false); return; } if (m >= DIA - 2) ir(comecoDoDia(todos)); else exato.current = m; setCorre(true); };
  const mudarDia = (d: string) => { setCorre(false); setMinuto(null); mudar("dia", d === diaParaMostrar(dias, hoje) ? "" : d); };

  // ---------------------------------------------------------------- o que se passa neste minuto
  const contas = useMemo(() => contasDoMinuto(trabalhos, m, relogio), [trabalhos, m, relogio]), onda = useMemo(() => ondaDoDia(trabalhos), [trabalhos]);
  const estados = useMemo(() => estadoDosLugares(todos, m, relogio), [todos, m, relogio]);
  const assinatura = JSON.stringify([...estados]);
  const aspetos = useMemo(() => {
    const r = new Map<string, AspetoPonto>(), es = new Map(JSON.parse(assinatura) as [string, { momento: Momento; servico: keyof typeof COR_SERVICO | null; n: number }][]);
    for (const id of casa.keys()) {
      const e = es.get(id), cor = e?.servico ? COR_SERVICO[e.servico] : CINZA;
      if (!doCliente.has(id)) r.set(id, { altura: 5, cor: CINZA, vivo: false, brilho: 0 });
      else if (e?.momento === "agora") r.set(id, { altura: 58 + Math.min(4, e.n - 1) * 16, cor, vivo: true, brilho: 0.8 });
      else if (e?.momento === "marcado") r.set(id, { altura: 38, cor, vivo: false, brilho: 0.5 });
      else if (e?.momento === "feito") r.set(id, { altura: 20, cor: FEITO, vivo: false, brilho: 0.35 });
      else r.set(id, { altura: e?.momento === "depois" ? 12 : 8, cor: CINZA, vivo: false, brilho: 0.15 });
    }
    return r;
  }, [assinatura, casa, doCliente]);

  // ---------------------------------------------------------------- os nomes: o do cliente e, por baixo, o do edifício quando é outro
  /** A apresentar, do que é dos outros clientes não se mostra morada, técnico nem tarefa: só o nome (e nem esse, com o olho fechado). */
  const reservado = useCallback((e: Edificio) => apresenta && e.cliente_id !== deQuem, [apresenta, deQuem]);
  const tapado = useCallback((e: Edificio) => apresenta && esconde && e.cliente_id !== deQuem, [apresenta, esconde, deQuem]);
  const nome = useCallback((id: string) => { const e = casa.get(id); if (!e) return ""; return tapado(e) ? (lugares.get(id)?.concelho ? `Edifício em ${lugares.get(id)!.concelho}` : "Edifício de um cliente") : nomeCliente.get(e.cliente_id) || e.nome; }, [casa, tapado, lugares, nomeCliente]);
  const qual = useCallback((id: string) => { const e = casa.get(id); return e && !tapado(e) ? outroNome(nomeCliente.get(e.cliente_id), e.nome) : null; }, [casa, tapado, nomeCliente]);
  const noPainel = useMemo(() => {
    const l = trabalhos.map((t) => ({ t, x: momento(t, m, relogio) })), la = l.filter((y) => y.x === "agora").sort((a, b) => b.t.ini - a.t.ini);
    return { la, espera: l.filter((y) => y.x === "marcado"), depois: l.filter((y) => y.x === "depois").slice(0, 6) };
  }, [trabalhos, m, relogio]);

  // ---------------------------------------------------------------- a câmara
  const visiveis = useMemo(() => pontos.filter((p) => doCliente.has(p.id)).map((p) => p.id), [pontos, doCliente]);
  const naZona = useCallback((z: string | null) => visiveis.filter((id) => !z || lugares.get(id)?.concelho === z), [visiveis, lugares]);
  const principal = zonas[0] && !deQuem ? zonas[0].nome : null, entrou = useRef<string | null>(null), [impaciente, setImpaciente] = useState(false);
  // os códigos postais demoram: ao fim de três segundos mostra-se o que já há
  useEffect(() => { if (!aberto) return; const t = setTimeout(() => setImpaciente(true), 3000); return () => clearTimeout(t); }, [aberto]);
  useEffect(() => {
    if (!aberto || (aProcurar && !impaciente) || !visiveis.length || entrou.current === `${deQuem}`) return;
    const primeira = entrou.current === null; entrou.current = `${deQuem}`;
    mapa.current?.enquadrar(naZona(principal), primeira);
    // num dia que ainda não chegou, o dia começa a correr sozinho: é para isso que se abre esta vista
    if (primeira && relogio === null && todos.length && !calmo()) { ir(comecoDoDia(todos)); setCorre(true); }
  }, [aberto, aProcurar, impaciente, visiveis, deQuem, principal, naZona, relogio, todos, ir]);
  const escolher = useCallback((id: string | null) => { setVerFalta(false); setEscolhido(id); if (!id) return; mapa.current?.voar(id); if (!largo) topo.current?.scrollIntoView?.({ block: "start", behavior: calmo() ? "auto" : "smooth" }); }, [largo]);
  const tirar = () => { setEscolhido(null); mapa.current?.enquadrar(naZona(principal)); };

  // ---------------------------------------------------------------- apresentar
  const sair = () => setApresenta(false);
  const comecar = () => { setApresenta(true); setEsconde(false); setVerFalta(false); setEscolhido(null); if (todos.length && !aoVivo && !calmo()) { ir(comecoDoDia(todos)); setCorre(true); } };
  // o ecrã muda de tamanho ao entrar e ao sair: só depois disso é que a câmara se volta a pôr
  const camara = useRef(() => {}); camara.current = () => { if (!escolhido) mapa.current?.enquadrar(naZona(principal), apresenta); };
  const jaApresentou = useRef(false);
  useEffect(() => { if (!apresenta && !jaApresentou.current) return; jaApresentou.current = true; const t = setTimeout(() => camara.current(), 450); return () => clearTimeout(t); }, [apresenta]);
  // o Esc só tira o ecrã inteiro do browser. A apresentação acaba em «Voltar», para um toque sem querer não mostrar os nomes de toda a gente
  const temCasa = !!cuidados?.length;
  useLayoutEffect(() => {
    if (!temCasa) return;
    casa0.className = apresenta ? "fixed inset-0 z-[700]" : "";
    if (!apresenta) { lugar.current?.appendChild(casa0); if (jaApresentou.current) comandos.current?.querySelector("button")?.focus({ preventScroll: true }); return () => casa0.remove(); }
    const app = document.getElementById("root"), antes = document.body.style.overflow;
    document.body.appendChild(casa0); document.body.style.overflow = "hidden"; if (app) app.style.visibility = "hidden";
    voltar.current?.focus({ preventScroll: true });
    void casa0.requestFullscreen?.().catch(() => undefined);
    return () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); if (app) app.style.visibility = ""; document.body.style.overflow = antes; casa0.remove(); };
  }, [apresenta, casa0, temCasa]);

  const etiquetas = useMemo(() => {
    const l = new Set<string>(); if (escolhido) l.add(escolhido); if (sobre) l.add(sobre);
    if (deQuem && visiveis.length <= 12) for (const id of visiveis) l.add(id);
    return [...l].filter((id) => casa.has(id)).map((id) => ({ id, conteudo: <NoMapa nome={deQuem ? qual(id) ?? nome(id) : nome(id)} semente={id} grande={id === escolhido} vivo={aspetos.get(id)?.vivo ?? false} altura={aspetos.get(id)?.altura ?? 0} /> }));
  }, [escolhido, sobre, deQuem, visiveis, casa, nome, qual, aspetos]);

  const erro = lista.error ?? edificios.error ?? clientes.error;
  // uma leitura que falha a meio não deita o mapa abaixo: fica o que já se tinha, com o aviso
  if (erro && !cuidados) return <ErroLeitura erro={erro} />;
  if (!cuidados) return <div className={cn("grid h-[60dvh] place-items-center rounded-[2rem]", VIDRO)}><Carregando texto="A abrir o mapa…" /></div>;
  if (!cuidados.length) return <Vazio titulo="Ainda não há edifícios em serviço" texto="Quando houver um contrato com um edifício, ele acende aqui no mapa." acao={<BotaoSecundario type="button" onClick={aoVerLista}>Ver a lista de clientes</BotaoSecundario>} />;

  const oEscolhido = escolhido ? casa.get(escolhido) : undefined, dono = deQuem ? nomeCliente.get(deQuem) : null;
  const relogioCartao = (
    <div className={cn("rounded-[1.75rem] p-4 sm:p-5", VIDRO, "pointer-events-auto")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><p className="bms-titulo text-[2.75rem] font-semibold leading-none tabular-nums sm:text-6xl">{horaDoMinuto(m)}</p>{erro ? <Chip tom="aviso">Sem ligação</Chip> : aoVivo ? <Chip tom="ok"><span className="bms-bate h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />Ao vivo</Chip> : plano ? <Chip tom="azul">{relogio === null ? "Plano do dia" : "Previsto"}</Chip> : null}</div>
      {dono ? <p className="bms-titulo mt-2 break-words text-lg font-semibold leading-tight text-primary">{dono}</p> : null}
      <p className="mt-1.5 text-[15px] font-semibold">{nomeDiaSemana(dia)}, {diaPorExtenso(dia)}</p>
      <p className="mt-1 text-[15px] leading-snug text-muted-foreground">{fraseDoMinuto(m, contas, trabalhos.length, plano)}</p>
      <dl className="mt-2 flex gap-4 sm:mt-3 sm:gap-5">{([[contas.aDecorrer, plano ? (contas.aDecorrer === 1 ? "previsto" : "previstos") : "a decorrer"], [doCliente.size, doCliente.size === 1 ? "edifício" : "edifícios"], [Math.round(contas.minutos / 60), "horas"]] as const).map(([n, t]) => <div key={t} className="flex flex-col-reverse"><dt className="whitespace-nowrap text-sm text-muted-foreground">{t}</dt><dd className="bms-titulo text-2xl font-semibold leading-tight tabular-nums">{n}</dd></div>)}</dl>
      {erro ? <p role="status" className="mt-2 text-sm text-muted-foreground">O que se vê é da última leitura que chegou.</p> : null}
      {!aProcurar && doCliente.size > visiveis.length ? <p className="mt-2 text-sm text-muted-foreground">{contar(doCliente.size - visiveis.length, "ainda sem lugar no mapa", "ainda sem lugar no mapa")}</p> : null}
      {falha === "ruas" ? <p role="status" className="mt-2 text-sm text-muted-foreground">As ruas do mapa não chegaram.</p> : null}
    </div>
  );
  const painel = oEscolhido ? (
    <CartaoEdificio e={oEscolhido} nome={nome(oEscolhido.id)} qual={qual(oEscolhido.id)} reservado={reservado(oEscolhido)} lugar={lugares.get(oEscolhido.id)} trabalhos={todos.filter((t) => t.edificio === oEscolhido.id)} m={m} relogio={relogio} aoVoltar={tirar} />
  ) : verFalta ? (
    <div className="space-y-3"><button type="button" onClick={() => setVerFalta(false)} className="bms-mola inline-flex min-h-11 items-center gap-2 rounded-full pr-4 text-[15px] font-bold text-primary"><ArrowLeft className="h-5 w-5" aria-hidden="true" />Voltar</button><h2 className="text-xl font-semibold">Sem lugar no mapa</h2><p className="text-[15px] text-muted-foreground">Precisam da morada com o código postal completo e da mesma rua. Abre o edifício, corrige-a e ele aparece aqui.</p>
      <ul className="space-y-1">{semLugar.map((e) => <li key={e.id}><Link to={`/bmg/edificios/${e.id}`} className="flex min-h-11 items-center justify-between gap-3 rounded-2xl px-3 py-2 text-[15px] font-semibold hover:bg-muted"><span className="min-w-0 break-words">{e.nome}<span className="block text-sm font-normal text-muted-foreground">{!e.morada?.trim() ? "Falta a morada" : cp7DaMorada(e.morada) ? "O código postal não é desta rua" : "Falta o código postal"}</span></span><ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Link></li>)}</ul></div>
  ) : (
    <div className="space-y-5">
      <Lista titulo={plano ? "Previsto a esta hora" : "A decorrer"} n={noPainel.la.length} vazio={trabalhos.length ? plano ? "Nada previsto a esta hora." : "A esta hora ninguém está em serviço." : "Sem serviços marcados neste dia."}>{noPainel.la.slice(0, 40).map(({ t, x }) => <Item key={t.id} t={t} x={x} m={m} nome={nome(t.edificio)} qual={qual(t.edificio)} reservado={reservado(casa.get(t.edificio)!)} aoTocar={() => escolher(t.edificio)} />)}</Lista>
      {noPainel.espera.length ? <Lista titulo="À espera do check-in" n={noPainel.espera.length}>{noPainel.espera.slice(0, 20).map(({ t, x }) => <Item key={t.id} t={t} x={x} m={m} nome={nome(t.edificio)} qual={qual(t.edificio)} reservado={reservado(casa.get(t.edificio)!)} aoTocar={() => escolher(t.edificio)} />)}</Lista> : null}
      {noPainel.depois.length ? <Lista titulo="A seguir">{noPainel.depois.map(({ t, x }) => <Item key={t.id} t={t} x={x} m={m} nome={nome(t.edificio)} qual={qual(t.edificio)} reservado={reservado(casa.get(t.edificio)!)} aoTocar={() => escolher(t.edificio)} />)}</Lista> : null}
    </div>
  );
  const cartaoPainel = <div className={cn("rounded-[1.75rem] p-4 sm:p-5", VIDRO)}>{painel}</div>;
  const linha = (
    <div className={cn("rounded-[1.75rem] p-3 sm:p-4", VIDRO, "pointer-events-auto")}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" aria-label={corre ? "Parar o dia" : "Ver o dia a correr"} onClick={tocar} disabled={!trabalhos.length} className="bms-mola grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40">{corre ? <Pause className="h-5 w-5 fill-current" aria-hidden="true" /> : <Play className="h-5 w-5 translate-x-0.5 fill-current" aria-hidden="true" />}</button>
        <div className="flex items-center rounded-full bg-muted">
          <button type="button" aria-label="Dia anterior" disabled={!lados.antes} onClick={() => mudarDia(lados.antes!)} className="bms-mola grid h-11 w-11 place-items-center rounded-full disabled:opacity-30"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
          <span className="min-w-[5.5rem] text-center text-[15px] font-bold" aria-live="polite">{dia === hoje ? "Hoje" : `${nomeDiaSemana(dia).slice(0, 3)}, ${Number(dia.slice(8))}/${Number(dia.slice(5, 7))}`}</span>
          <button type="button" aria-label="Dia seguinte" disabled={!lados.depois} onClick={() => mudarDia(lados.depois!)} className="bms-mola grid h-11 w-11 place-items-center rounded-full disabled:opacity-30"><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        <div role="radiogroup" aria-label="Ritmo do dia" className="flex items-center rounded-full bg-muted">{RITMOS.map((r) => <button key={r.v} type="button" role="radio" aria-checked={r.v === ritmo} aria-label={r.dito} title={r.dito} onClick={() => mudarRitmo(r.v)} className={cn("bms-mola grid h-11 min-w-11 place-items-center rounded-full px-1.5 text-[15px] font-bold tabular-nums", r.v === ritmo ? "bg-card text-primary shadow-cartao" : "text-muted-foreground")}>{r.t}</button>)}</div>
        {dia === hoje && !aoVivo ? <button type="button" onClick={() => { setCorre(false); setMinuto(null); }} className="bms-mola inline-flex min-h-11 items-center gap-2 rounded-full bg-muted px-4 text-[15px] font-bold"><Radio className="h-4 w-4 text-emerald-700" aria-hidden="true" />Agora</button> : null}
        <ul aria-label="Cores" className="ml-auto hidden flex-wrap gap-x-4 gap-y-1 text-sm font-semibold sm:flex">{SERVICOS_VIVOS.filter((s) => trabalhos.some((t) => t.servico === s)).map((s) => <li key={s} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: COR_SERVICO[s] }} aria-hidden="true" />{NOME_CURTO[s]}</li>)}</ul>
      </div>
      <LinhaDoDia onda={onda} minuto={m} relogio={relogio} dito={`${contas.aDecorrer} ${plano ? "no plano" : "a decorrer"}`} aoMudar={(x) => { setCorre(false); ir(x); }} />
    </div>
  );

  const vista = (
    <section ref={topo} aria-label="Ao vivo" className={cn(apresenta ? "bms-pagina h-full overflow-y-auto bg-background lg:overflow-hidden" : "relative scroll-mt-4")}>
      <div className={cn("relative isolate overflow-hidden", apresenta ? "h-[68dvh] lg:h-dvh" : "h-[68dvh] min-h-[26rem] rounded-[2rem] shadow-cartao lg:h-[calc(100dvh-16.5rem)] lg:min-h-[36rem]")} style={{ backgroundColor: coresDaHora(m).terra }}>
        {falha === "mapa" ? <div className="grid h-full place-items-center p-8"><p role="status" className={cn("max-w-xs rounded-[1.75rem] p-5 text-center text-[15px] font-semibold", VIDRO)}>O mapa não abriu neste aparelho. O que se passa vê-se na lista.</p></div> : (
          <SeFalhar aoFalhar={() => setFalha("mapa")}><Suspense fallback={<div className="grid h-full place-items-center"><p role="status" className={cn("rounded-full px-5 py-3 text-[15px] font-semibold", VIDRO)}>A abrir o mapa…</p></div>}>
            <MapaVivo ref={mapa} discreto={apresenta && esconde && !deQuem} pontos={pontos} aspetos={aspetos} minutos={m} rodar={apresenta && !escolhido} doisDedos={!largo && !apresenta} etiquetas={etiquetas} aoTocar={escolher} aoPassar={setSobre} aoFalhar={setFalha} aoAbrir={() => setAberto(true)}
              margens={largo ? { top: 110, left: 70, right: 430, bottom: 230, cartao: 330 } : { top: 230, left: 30, right: 30, bottom: 40, cartao: 0 }} />
          </Suspense></SeFalhar>
        )}
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col p-3 sm:p-4">
          <div className="flex min-h-0 flex-1 items-stretch justify-between gap-3">
            <div className="flex min-w-0 flex-col justify-between gap-3">
              <div className="w-full max-w-[20.5rem] lg:w-[20.5rem]">{relogioCartao}</div>
              <div className="pointer-events-auto flex flex-col gap-2 self-start"><button type="button" aria-label="Aproximar" onClick={() => mapa.current?.aproximar(1)} className={REDONDO}><Plus className="h-5 w-5" aria-hidden="true" /></button><button type="button" aria-label="Afastar" onClick={() => mapa.current?.aproximar(-1)} className={REDONDO}><Minus className="h-5 w-5" aria-hidden="true" /></button><Creditos /></div>
            </div>
            <div className="flex min-h-0 shrink-0 flex-col items-end gap-3">
              <div ref={comandos} className="pointer-events-auto flex shrink-0 flex-col items-end gap-2 lg:flex-row">
                {apresenta && !deQuem ? <button type="button" onClick={() => setEsconde((v) => !v)} aria-pressed={!esconde} aria-label={esconde ? "Mostrar os nomes dos clientes" : "Esconder os nomes dos clientes"} title={esconde ? "Mostrar os nomes" : "Esconder os nomes"} className={REDONDO}>{esconde ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}</button> : null}
                {apresenta ? <button ref={voltar} type="button" onClick={sair} aria-label="Voltar" className={cn("bms-mola inline-flex h-12 items-center gap-2 rounded-full px-4 text-[15px] font-bold", VIDRO)}><ArrowLeft className="h-5 w-5" aria-hidden="true" /><span className="hidden sm:inline">Voltar</span></button>
                  : <BotaoPrincipal type="button" onClick={comecar} aria-label="Apresentar" className="h-12 px-4 shadow-cartao"><Presentation className="h-5 w-5" aria-hidden="true" /><span className="hidden sm:inline">Apresentar</span></BotaoPrincipal>}
              </div>
              {largo ? <div className={cn("pointer-events-auto min-h-0 w-[23rem] overflow-y-auto overscroll-contain rounded-[1.75rem] p-5 [scrollbar-width:none]", VIDRO)}>{painel}</div> : null}
            </div>
          </div>
          {largo ? <div className="mt-3">{linha}</div> : null}
        </div>
      </div>
      <div className={cn("space-y-4", apresenta ? "p-3 sm:p-4 lg:hidden" : "mt-4")}>
        {largo ? null : oEscolhido ? <>{cartaoPainel}{linha}</> : linha}
        {apresenta ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <label className={cn("relative inline-flex min-h-12 max-w-full items-center rounded-full pl-5 text-[15px]", VIDRO)}><span className="shrink-0 text-muted-foreground">Mostrar</span>
              <select value={deQuem} onChange={(e) => { setEscolhido(null); mudar("de", e.target.value); }} className="h-12 min-w-0 max-w-[15rem] cursor-pointer truncate rounded-full bg-transparent pl-2 pr-4 font-bold"><option value="">todos os clientes</option>{osClientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
            {!deQuem || zonas.length > 1 ? <>{zonas.map((z) => <button key={z.nome} type="button" onClick={() => { setEscolhido(null); mapa.current?.enquadrar(naZona(z.nome)); }} className={cn("bms-mola inline-flex min-h-12 items-center gap-2 rounded-full px-5 text-[15px] font-bold", VIDRO)}>{z.nome}<span className="tabular-nums text-muted-foreground">{z.n}</span></button>)}
              {zonas.length > 1 ? <button type="button" onClick={() => { setEscolhido(null); mapa.current?.enquadrar(naZona(null)); }} className={cn("bms-mola inline-flex min-h-12 items-center rounded-full px-5 text-[15px] font-bold", VIDRO)}>Ver tudo</button> : null}</> : null}
            {semLugar.length ? <button type="button" onClick={() => { setEscolhido(null); setVerFalta(true); }} className="bms-mola inline-flex min-h-12 items-center gap-2 rounded-full px-4 text-[15px] font-semibold text-muted-foreground"><MapPinOff className="h-4 w-4" aria-hidden="true" />{contar(semLugar.length, "sem lugar no mapa", "sem lugar no mapa")}</button> : null}
          </div>
        )}
        {aProcurar ? <p role="status" className="text-sm text-muted-foreground">A pôr {contar(aProcurar, "edifício", "edifícios")} no mapa…</p> : null}
        {falhou && !apresenta ? <p role="alert" className="flex flex-wrap items-center gap-3 text-[15px]">Não foi possível localizar {contar(falhou, "edifício", "edifícios")}.<BotaoSecundario type="button" onClick={repetir}>Tentar outra vez</BotaoSecundario></p> : null}
        {largo || oEscolhido ? null : cartaoPainel}
      </div>
    </section>
  );
  return <div ref={lugar}>{createPortal(vista, casa0)}</div>;
}

/** Se o mapa não carregar (sem rede, ou uma versão nova publicada com a página aberta), a lista de clientes não vai atrás. */
class SeFalhar extends Component<{ children: ReactNode; aoFalhar: () => void }, { mal: boolean }> {
  state = { mal: false };
  static getDerivedStateFromError() { return { mal: true }; }
  componentDidCatch(e: unknown) { console.error("Mapa ao vivo:", e); this.props.aoFalhar(); }
  render() { return this.state.mal ? null : this.props.children; }
}

/** Os créditos do mapa: a licença obriga a que se vejam sempre. */
function Creditos() {
  const L = ({ para, children }: { para: string; children: string }) => <a href={para} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{children}</a>;
  return <p className="w-fit rounded-full bg-card/80 px-2.5 py-1 text-[11px] font-semibold leading-tight text-muted-foreground"><L para="https://openfreemap.org">OpenFreeMap</L> © <L para="https://www.openmaptiles.org">OpenMapTiles</L>, dados do <L para="https://www.openstreetmap.org/copyright">OpenStreetMap</L></p>;
}

/** O edifício em pé no mapa, com a cara dele e o nome. */
function NoMapa({ nome, semente, grande, vivo, altura }: { nome: string; semente: string; grande: boolean; vivo: boolean; altura: number }) {
  return <div className="flex flex-col items-center transition-[padding] duration-500" style={{ paddingBottom: altura * 0.85 + 4 }}><Predio semente={semente} humor="feliz" className={cn("bms-salta drop-shadow-lg", grande ? "h-20" : "h-12")} /><span className="mt-1 inline-flex max-w-[14rem] items-center gap-1.5 rounded-full bg-card px-3 py-1 text-[13px] font-bold leading-tight text-card-foreground shadow-cartao">{vivo ? <span className="bms-bate h-2 w-2 shrink-0 rounded-full bg-emerald-600" /> : null}<span className="truncate">{nome}</span></span></div>;
}

function Lista({ titulo, n, vazio, children }: { titulo: string; n?: number; vazio?: string; children: React.ReactNode[] }) {
  return <section aria-label={titulo}><h2 className="mb-2 flex items-baseline gap-2 text-xl font-semibold">{titulo}{n ? <span className="text-base tabular-nums text-muted-foreground">{n}</span> : null}</h2>{children.length ? <ul className="-mx-2 space-y-1">{children}</ul> : <p className="text-[15px] text-muted-foreground">{vazio}</p>}</section>;
}
const feitoAte = (t: Trabalho, m: number) => { const a = t.entrou ?? t.ini, b = t.saiu ?? t.fim; return Math.min(1, Math.max(0.03, (m - a) / Math.max(1, b - a))); };
const horasDe = (t: Trabalho) => (t.fim - t.ini >= DIA ? "24 horas" : `das ${horaDoMinuto(t.entrou ?? t.ini)} às ${horaDoMinuto(t.saiu ?? t.fim)}`);
const outroNome = (cliente: string | undefined, edificio: string) => (cliente && cliente.trim().toLowerCase() !== edificio.trim().toLowerCase() ? edificio : null);
function Item({ t, x, m, nome, qual, reservado, aoTocar }: { t: Trabalho; x: Momento; m: number; nome: string; qual: string | null; reservado: boolean; aoTocar: () => void }) {
  const { Icone, tom } = ASPETO_SERVICO[t.servico];
  return (
    <li><button type="button" onClick={aoTocar} className="bms-mola flex min-h-11 w-full items-center gap-3 rounded-2xl p-2 text-left hover:bg-muted">
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[tom], x === "agora" && "bms-bate")}><Icone className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold leading-snug">{nome}</span>{qual ? <span className="block truncate text-sm font-semibold">{qual}</span> : null}<span className="flex text-sm text-muted-foreground"><span className="truncate">{reservado ? NOME_CURTO[t.servico] : t.titulo}</span><span className="ml-1 shrink-0">{horasDe(t)}</span></span>
        {x === "agora" ? <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full" style={{ width: `${feitoAte(t, m) * 100}%`, background: COR_SERVICO[t.servico] }} /></span> : null}</span>
    </button></li>
  );
}
function CartaoEdificio({ e, nome, qual, reservado, lugar, trabalhos, m, relogio, aoVoltar }: { e: Edificio; nome: string; qual: string | null; reservado: boolean; lugar: Lugar | undefined; trabalhos: readonly Trabalho[]; m: number; relogio: number | null; aoVoltar: () => void }) {
  const ondeEsta = lugar ? DITO_PRECISAO[lugar.precisao] : "Ainda sem lugar no mapa.";
  return (
    <div className="bms-entra space-y-4">
      <button type="button" onClick={aoVoltar} className="bms-mola inline-flex min-h-11 items-center gap-2 rounded-full pr-4 text-[15px] font-bold text-primary"><ArrowLeft className="h-5 w-5" aria-hidden="true" />Voltar</button>
      <div className="flex items-end gap-3"><Predio semente={e.id} humor="feliz" className="h-24" /><div className="min-w-0 pb-1"><h2 className="break-words text-xl font-semibold leading-tight">{nome}</h2>{qual ? <p className="break-words text-[15px] text-muted-foreground">{qual}</p> : null}</div></div>
      {reservado || !e.morada ? null : <p className="break-words text-[15px]">{e.morada}{ondeEsta ? <span className="block text-sm text-muted-foreground">{ondeEsta}</span> : null}</p>}
      <section aria-label="Serviços deste dia"><h3 className="mb-2 font-semibold">Neste dia</h3>
        {trabalhos.length ? <ol className="space-y-3">{trabalhos.map((t) => { const x = momento(t, m, relogio), { Icone, tom } = ASPETO_SERVICO[t.servico]; return <li key={t.id} className="flex gap-3"><span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[tom], x === "agora" && "bms-bate")}><Icone className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" /></span><span className="min-w-0 text-[15px] leading-snug"><b className="block break-words">{reservado ? NOME_CURTO[t.servico] : t.titulo}</b><span className="block text-sm text-muted-foreground">{horasDe(t)}{t.tecnico && !reservado ? `, ${t.tecnico}` : ""}</span><span className={cn("block text-sm font-bold", x === "agora" ? "text-[hsl(var(--bms-menta-t))]" : "text-muted-foreground")}>{ditoDe(t, x, m, relogio)}</span></span></li>; })}</ol> : <p className="text-[15px] text-muted-foreground">Sem serviços marcados neste dia.</p>}
      </section>
      {reservado ? null : <Link to={`/bmg/edificios/${e.id}`} className="bms-mola inline-flex min-h-12 items-center gap-2 rounded-full bg-primary px-5 text-[15px] font-bold text-primary-foreground">Entrar no edifício<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
    </div>
  );
}
