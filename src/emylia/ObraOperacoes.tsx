// As Operações no V1 (15/10/2026, refeitas): a lista de obras.
// · Lista: por estado (por arrancar, em curso, concluídas), com a fase, o progresso, a equipa, o próximo marco e os alertas.
// · A conversa com o cliente e os problemas dele, para o separador «Cliente» do Estúdio da obra (ConversaDoClienteNaObra).
// 20/11 (auditoria 19/11): a página antiga da obra (PaginaObra) saiu. Desde 19/11 as Operações abrem o Estúdio da obra
// (OperacoesSimples.tsx, estudioObra/); a conversa com o cliente ficou aqui porque o Estúdio a usa.
import { AtualizarMicrotarefas } from "./estudioObra/AtualizarMicrotarefas";
import { SinalAoVivo } from "./SinalAoVivo";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronRight, FileWarning, MapPin, Search, Truck, UserCog, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { TECS, aberto, conflitos, lerPessoaLigada, medidasEPlanoAbertos, type Negocio } from "./motor";
import { COR_FASE } from "./planoObra";
import { FASES_OBRA } from "./fasesObra";
import { cargasSemCadaObra, faltaParaArrancar, ocupacaoDosTecnicos, rotuloDia, type CargaTecnicos } from "./preparacaoObra";
import { modoDa, propostasDosAgentes } from "./estudioObra/agentes";
import { equipaDaObra, iniciais } from "./obraOps";
import type { Ctx } from "./pecas";
import { semEnvioNaConversa } from "./permissoes";
import { souSupervisorDe } from "./supervisorObra";
import { souGestorDe } from "./gestorObra";
import { lerParamUrl, useParamUrl } from "./usarParamUrl";
import { useInventario } from "./inventario/loja";
import { resumoEcNegocio } from "./inventario/ponteNegocios";
import { Conversa } from "./ConversaObra";
import { orgDoModoReal } from "./acessosPortal";
import { fotoDaEquipa, useConversaReal } from "./real/conversaReal";
import { AcaoMensagemCliente, ProblemasDoCliente, type ConversaDaObra } from "./ProblemasObra";
import { contasDaObra } from "./estudioObra/contasDaObra";
import { resumoDaObra, type ResumoObra } from "./operacoes/torreObras";
import { TorreObras } from "./operacoes/TorreDeControlo";

const ESTADO_PLANO: Record<string, string> = {
  "por aprovar": "plano por aprovar", aprovado: "pronta a arrancar", "em curso": "em curso", "concluída": "concluída",
};
const CARTAO = "rounded-2xl border border-border bg-card shadow-[var(--shadow-sm)]";
const H2 = "text-xl font-semibold tracking-tight"; // 27/10: um degrau acima, para o título se destacar da secção
const NOTA = "text-[15px] text-muted-foreground";
const COR_TEC = ["#7c5ce0", "#0e7490", "#b45309", "#be185d", "#15803d", "#4338ca"];
const corTec = (id: string | null) => COR_TEC[Math.max(0, TECS.findIndex((x) => x.id === id)) % COR_TEC.length];

function Avatar({ id, n, tam = "h-8 w-8" }: { id: string | null; n: string; tam?: string }) {
  return <span className={cn("grid shrink-0 place-items-center rounded-full text-[11px] font-semibold text-white ring-2 ring-card", tam)} style={{ background: corTec(id) }} title={n} aria-hidden="true">{iniciais(n)}</span>;
}

/** 27/11 (Rúben: «meter barra de pesquisa aqui»): a obra pelo cliente, o serviço, a morada, o n.º do negócio ou o código da obra; sem
 *  acentos nem maiúsculas, todas as palavras têm de estar. */
const semAcentos = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function obraBate(o: Negocio, q: string): boolean {
  const ps = semAcentos(q).split(/\s+/).filter(Boolean);
  if (!ps.length) return true;
  const txt = semAcentos([o.nome, o.servico, o.f?.morada, o.local, String(o.id), (o.obra as { codigo?: string }).codigo].filter(Boolean).join(" "));
  return ps.every((p) => txt.includes(p));
}

/* ================================================================== a lista de obras */
/** 11/12 (desempenho): no computador vê-se a torre e no telemóvel os cartões. Antes desenhavam-se as duas e o CSS escondia uma (com ~500
 *  obras, mais de 20 000 elementos). Agora desenha-se só a que se vê; muda sozinha quando a janela passa a fronteira (lg, 1024 px). */
const LARGO = "(min-width: 1024px)";
const ouvirLargura = (f: () => void) => {
  const m = typeof window !== "undefined" ? window.matchMedia?.(LARGO) : undefined;
  m?.addEventListener?.("change", f);
  return () => m?.removeEventListener?.("change", f);
};
const ecraLargo = () => typeof window !== "undefined" && !!window.matchMedia?.(LARGO)?.matches;
const useEcraLargo = () => useSyncExternalStore(ouvirLargura, ecraLargo, () => false);

/** Tudo o que a lista e a torre mostram de uma obra, contado uma vez por desenho. */
interface InfoObra { o: Negocio; r: ResumoObra; eq: ReturnType<typeof equipaDaObra>; fimTxt: string }

export function ListaObras(ctx: Ctx) {
  const { S, A, go } = ctx;
  const largo = useEcraLargo();
  // 11/12 (desempenho): os cartões das concluídas só se desenham com o grupo aberto
  const [verConcluidas, setVerConcluidas] = useState(false);
  // os materiais vivem no Inventário: a lista redesenha quando lá muda alguma coisa
  const db = useInventario();
  // 16/10: a obra aparece com o contrato assinado (o plano, por aprovar depois do pagamento)
  const todas = aberto(S).filter((x) => x.obra.plano && x.fase >= 4);
  const [q, setQ] = useState("");
  // 14/12 (Rúben: a Adriana as obras do norte, o Mário as de Lisboa): «As minhas obras», as que têm a pessoa da conta como gestor. Quem
  // gere alguma abre já nelas (uma vez, se o endereço não disser outra coisa); tocar outra vez mostra todas.
  const eu = lerPessoaLigada();
  const minhas = eu ? todas.filter((o) => souGestorDe(o, eu)) : [];
  const [vista, setVista] = useParamUrl<"todas" | "minhas">("gestor", "todas", ["todas", "minhas"]);
  const abriuMinhas = useRef(false);
  useEffect(() => {
    if (abriuMinhas.current || !minhas.length) return;
    abriuMinhas.current = true;
    if (lerParamUrl("gestor") == null && lerParamUrl("gestor", "pesquisa") == null) setVista("minhas", { substituir: true });
  }, [minhas.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const soMinhas = vista === "minhas" && minhas.length > 0;
  const base = soMinhas ? minhas : todas;
  const obras = q.trim() ? base.filter((o) => obraBate(o, q)) : base;
  // 11/12 (desempenho): a carga dos técnicos de todas as obras faz-se uma vez por desenho, e só se alguma obra não tem as contas guardadas
  let cargas: ((id: number) => CargaTecnicos) | undefined;
  const semObra = (id: number) => (cargas ??= cargasSemCadaObra(S))(id);
  const info: InfoObra[] = obras.map((o) => {
    const p = o.obra.plano!;
    const r0 = o.obra.ec?.ref ? resumoEcNegocio(db, o.obra.ec.ref) : null;
    // a data mais tarde das encomendas a fornecedor ainda por receber
    const prevMat = r0?.pos.filter((x) => x.fase !== "recebida" && x.fase !== "cancelada").map((x) => x.prevista).filter(Boolean).sort().at(-1) ?? null;
    // 25/11 (agentes, etapa 2): o que os agentes desta obra pedem, sem abrir o Estúdio
    let pedem = 0, comPrazo = 0;
    try {
      // 27/11 (desempenho): as contas de cada obra guardam-se enquanto a obra e os dados da página não mudam (contasDaObra.ts)
      for (const x of contasDaObra(ctx, o, S, r0, semObra).propostas) { const m = modoDa(x, o.obra.agentes); if (m === "pede") pedem++; else if (m === "prazo") comPrazo++; }
    } catch { /* sem agentes nesta obra */ }
    const r = resumoDaObra(p, {
      pedem, comPrazo, conflitos: conflitos(p).length, faltaMat: !!r0 && !r0.pronta, prevMat, pago: medidasEPlanoAbertos(o),
      faltaArrancar: p.estado === "aprovado" ? faltaParaArrancar(o, db, S) : [],
      auto: o.obra.auto ? (o.obra.auto.estado === "assinado" ? "assinado" : "por assinar") : null,
    });
    return { o, r, eq: equipaDaObra(p), fimTxt: rotuloDia(p, r.fimPlano - 1) };
  });
  const grupos: [string, InfoObra[]][] = [
    ["Em curso", info.filter((x) => x.r.grupo === "curso")],
    ["Por arrancar", info.filter((x) => x.r.grupo === "arrancar")],
    ["Concluídas", info.filter((x) => x.r.grupo === "concluida")],
  ];
  const avatares = (eq: InfoObra["eq"]) => eq.length > 0 && (
    <span className="flex -space-x-2" aria-label={`Equipa: ${eq.map((m) => m.n).join(", ")}`}>{eq.slice(0, 5).map((m) => <Avatar key={m.id} id={m.id} n={m.n} />)}</span>
  );
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-8 sm:px-8 sm:pt-12 lg:max-w-[2000px] lg:pt-8 xl:px-10">
      {/* 9/12 (Rúben: «aproveitar a tela grande»): no computador, o título, o «ao vivo» e a procura na mesma linha */}
      <div className="lg:flex lg:items-center lg:gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3 lg:shrink-0 lg:justify-start lg:gap-5">
          <h1 className="text-3xl font-semibold tracking-tight">Operações</h1>
          {/* 26/11 (Rúben: «animações assim, para mostrar mesmo que está live»): os agentes vigiam as obras */}
          {todas.length > 0 && <p className="flex items-center gap-2 pb-1 text-sm text-muted-foreground"><SinalAoVivo rotulo="Ao vivo: os agentes vigiam as obras" tamanho={16} />Ao vivo · os agentes vigiam as obras</p>}
        </div>
        {todas.length > 0 && (
          <div className="relative mt-5 lg:mt-0 lg:ml-auto lg:w-[440px]">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar obra: cliente, morada, serviço ou n.º"
              aria-label="Procurar obra" className="h-11 w-full rounded-xl border border-input bg-card pl-10 pr-10 text-[15px] shadow-[var(--shadow-sm)] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden" />
            {q && <button type="button" onClick={() => setQ("")} aria-label="Limpar a pesquisa" className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X className="h-4 w-4" aria-hidden="true" /></button>}
          </div>
        )}
      </div>
      {minhas.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Que obras ver">
          {([["minhas", `As minhas obras · ${minhas.length}`], ["todas", `Todas · ${todas.length}`]] as const).map(([v, t]) => (
            <button key={v} type="button" aria-pressed={(v === "minhas") === soMinhas} onClick={() => setVista(v)}
              className={cn("inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                (v === "minhas") === soMinhas ? "border-primary bg-primary/[0.08] text-primary" : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground")}>
              {v === "minhas" && <UserCog className="h-4 w-4" aria-hidden="true" />}{t}
            </button>
          ))}
        </div>
      )}
      {q.trim() && <p className={cn(NOTA, "mt-2 lg:hidden")} role="status">{obras.length ? `${obras.length} ${obras.length === 1 ? "obra" : "obras"} com «${q.trim()}»` : `Nenhuma obra com «${q.trim()}».`}</p>}
      {/* 25/11: as microtarefas das obras passam às do Catálogo (só nomes e as novas); 9/12: numa linha */}
      <AtualizarMicrotarefas ctx={ctx} obras={todas} compacto />
      {!todas.length && <p className={cn(NOTA, "mt-8")}>Ainda não há obras. Aparecem quando o cliente assina o contrato.</p>}
      {/* 9/12: no computador, a torre de controlo */}
      {todas.length > 0 && largo && (
        <div className="hidden lg:block">
          <TorreObras procura={q} abrir={(id) => go(() => A.abrirPlano(id))}
            linhas={info.map((x) => ({ o: x.o, nome: x.o.nome, r: x.r, equipa: avatares(x.eq) }))} />
        </div>
      )}
      {/* no telemóvel e no tablet, os cartões */}
      {!largo && <div className="lg:hidden">
      {grupos.filter(([, L]) => L.length).map(([titulo, L]) => {
        // 27/10: as concluídas num grupo fechado, para a lista ficar no que ainda está a andar
        const fechado = titulo === "Concluídas";
        const lista = (
          <ul className="mt-2 space-y-3">
            {L.map(({ o, r, eq, fimTxt }) => {
              const fase = r.fase;
              const marco = r.grupo === "curso" && !r.acao ? `${r.marco} · acaba a ${fimTxt}` : r.marco;
              const alertas: [ReactNode, string][] = [
                ...(r.pedem ? [[<span key="ag" aria-hidden="true" className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-50 motion-reduce:hidden" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary" /></span>, `os agentes pedem ${r.pedem} ${r.pedem === 1 ? "decisão" : "decisões"}`] as [ReactNode, string]] : []),
                ...(r.comPrazo ? [[<span key="ap" aria-hidden="true" className="inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" />, `${r.comPrazo} ${r.comPrazo === 1 ? "aplica-se sozinha" : "aplicam-se sozinhas"} se ninguém recusar`] as [ReactNode, string]] : []),
                ...(r.conflitos ? [[<AlertTriangle key="c" className="h-4 w-4 text-warning" aria-hidden="true" />, `${r.conflitos} conflito de férias`] as [ReactNode, string]] : []),
                ...(r.faltaMat ? [[<Truck key="m" className="h-4 w-4 text-warning" aria-hidden="true" />, r.prevMat ? `material previsto a ${r.prevMat.slice(8, 10)}/${r.prevMat.slice(5, 7)}` : "material por chegar"] as [ReactNode, string]] : []),
                ...(r.corrigir ? [[<FileWarning key="r" className="h-4 w-4 text-destructive" aria-hidden="true" />, `${r.corrigir} a corrigir`] as [ReactNode, string]] : []),
              ];
              return (
                <li key={o.id}>
                  <button type="button" onClick={go(() => A.abrirPlano(o.id))}
                    className={cn(CARTAO, "group block w-full p-4 text-left transition-[border-color,box-shadow] hover:border-foreground/30 sm:p-5")}>
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block text-base font-semibold">{o.nome} <span className="font-normal text-muted-foreground">· {o.servico}</span></span>
                        <span className="flex items-center gap-1 text-[15px] text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{o.f.morada || o.local}</span>
                      </span>
                      <ArrowRight className="mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                    <span className="mt-3 flex items-center gap-3">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.round(r.progresso * 100)}%` }} /></span>
                      <span className="text-sm tabular-nums text-muted-foreground">{Math.round(r.progresso * 100)}%</span>
                    </span>
                    <span className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <span className="text-[15px]">
                        {r.grupo === "concluida" ? <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />Concluída</span>
                          : fase ? <><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: COR_FASE[fase] }} aria-hidden="true" />{r.grupo === "curso" ? "Fase " : "Começa pela fase "}{fase} · {FASES_OBRA[fase - 1].curto}</> : ESTADO_PLANO[o.obra.plano!.estado]}
                        <span className={cn("block text-sm", r.acao ? "font-medium text-primary" : "text-muted-foreground")}>{marco}{r.acao && <ArrowRight className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" />}</span>
                      </span>
                      {avatares(eq)}
                    </span>
                    {alertas.length > 0 && (
                      <span className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-3 text-sm">
                        {alertas.map(([I, t]) => <span key={t} className="inline-flex items-center gap-1.5">{I}{t}</span>)}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        );
        return fechado ? (
          <details key={titulo} className="group/concl mt-8" onToggle={(e) => setVerConcluidas(e.currentTarget.open)}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-open/concl:rotate-90" aria-hidden="true" />{titulo} <span className="font-normal text-muted-foreground">· {L.length}</span>
            </summary>
            {verConcluidas && lista}
          </details>
        ) : (
          <section key={titulo} aria-label={titulo} className="mt-8">
            <h2 className="text-lg font-semibold tracking-tight">{titulo} <span className="font-normal text-muted-foreground">· {L.length}</span></h2>
            {lista}
          </section>
        );
      })}
      </div>}
    </div>
  );
}
/** A conversa da obra para a página: a da base (com a base ligada) ou a do estado local (o protótipo), com as fotografias e a escrita. */
function useConversaObra(ctx: Ctx, d: Negocio) {
  const { A, run } = ctx;
  // 30/10 (2.0): com a base ligada a conversa é a da base, a mesma do portal do cliente (o autor é o utilizador com sessão); no protótipo de
  // sempre continua a do estado local do negócio.
  // 09/11 (20270111100000): com a leitura reduzida (sem pessoas.view) não se lê a conversa (neg_mensagens_ler recusa) nem se mostra
  // 30/11: o supervisor da obra lê e escreve na conversa desta obra (o servidor deixa-o: 20270130500000)
  const reduzida = !!ctx.leituraReduzida && !souSupervisorDe(d);
  const org = reduzida ? null : orgDoModoReal();
  const real = useConversaReal(org, d.id);
  const fotoDe = useMemo(() => (org ? fotoDaEquipa(org) : undefined), [org]);
  const msgs = reduzida ? [] : org ? real.msgs : (d.obra.chat ?? []);
  const marcarLidas = () => (org ? void real.marcarComoLidas() : run(() => A.lerChat(d.id)));
  const enviar = (t: string): void | Promise<boolean> => (org ? real.enviar(t) : run(() => A.mensagemObra(d.id, "empresa", t)));
  // 3/11: a resposta a um problema do cliente: devolve se seguiu (no protótipo, segue sempre)
  const responder = async (t: string): Promise<boolean> => (org ? real.enviar(t) : (run(() => A.mensagemObra(d.id, "empresa", t)), true));
  const c: ConversaDaObra & { org: string | null; erro: string | null; marcarLidas: () => void; enviar: typeof enviar } = { msgs, fotoDe, responder, org, erro: real.erro, marcarLidas, enviar };
  return c;
}

/** 19/11 (Rúben: «as Operações da obra têm de ser o Estúdio da obra, não o outro antigo»): a conversa com o cliente e os problemas que
 *  ele reporta nela, no separador «Cliente» do Estúdio da obra (antes só na página antiga da obra). Com a leitura reduzida, nada. */
/** 23/11 (permissões): `soLer` (sem negocios.obra.planear, ex.: o técnico): lê a conversa e os problemas, sem escrever nem marcar como lidas. */
export function ConversaDoClienteNaObra({ ctx, d, soLer }: { ctx: Ctx; d: Negocio; soLer?: boolean }) {
  const conversa = useConversaObra(ctx, d);
  const [aberto, setAberto] = useState<string | null>(null);
  if (ctx.leituraReduzida) return null;
  const abrir = (k: string) => { setAberto(k); window.setTimeout(() => document.getElementById("obra-problemas")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); };
  return (
    <div className="lg:col-span-2 [&>section:first-child]:mt-0">
      <ProblemasDoCliente ctx={ctx} d={d} conversa={conversa} abrir={aberto} setAbrir={setAberto} soLer={soLer} />
      <ConversaNaObra ctx={ctx} d={d} conversa={conversa} abrirProblema={abrir} soLer={soLer} />
    </div>
  );
}

/** 21/10: a conversa com o cliente (o mesmo fio do portal do cliente). Ao abrir, as mensagens do cliente ficam lidas. */
function ConversaNaObra({ ctx, d, conversa, abrirProblema, soLer }: { ctx: Ctx; d: Negocio; conversa: ReturnType<typeof useConversaObra>; abrirProblema: (k: string) => void; soLer?: boolean }) {
  const { org, msgs, marcarLidas, enviar } = conversa, porLer = msgs.filter((m) => m.de === "cliente" && !m.lida).length;
  // 9/11 (Lote 1, I): com conta real, escrever ao cliente pede pessoas.edit (neg_mensagem_enviar); sem ela a caixa fica desligada.
  // Sem conta real, como sempre.
  const semEnvio = souSupervisorDe(d) ? undefined : semEnvioNaConversa();
  return (
    <section id="obra-chat" aria-labelledby="obra-chat-t" className={cn(CARTAO, "mt-4 scroll-mt-16 p-5", porLer > 0 && "border-warning/50")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="obra-chat-t" className={H2}>Conversa com o cliente <span className="font-normal text-muted-foreground">· {d.nome}</span>
          {porLer > 0 && <span className="ml-2 rounded-full bg-warning px-2 py-0.5 align-middle text-xs font-semibold text-white">{porLer} por ler</span>}</h2>
        {porLer > 0 && !soLer && <button type="button" onClick={marcarLidas} className="min-h-10 text-sm font-medium text-primary underline-offset-4 hover:underline">Marcar {porLer === 1 ? "1 mensagem" : `${porLer} mensagens`} como lida{porLer === 1 ? "" : "s"}</button>}
      </div>
      <div className="mt-3">
        <Conversa msgs={msgs} eu="empresa" enviar={enviar} semEnvio={semEnvio} soLer={soLer} vazio="Ainda sem mensagens. Escreva ao cliente: ele vê no portal." fotoDe={conversa.fotoDe}
          acao={(m, i) => <AcaoMensagemCliente ctx={ctx} d={d} m={m} chave={m.id ?? `local-${i}`} abrir={abrirProblema} />}
          rapidas={["Bom dia! A equipa já está na obra.", "Já pode ver as fotografias de hoje no portal.", "Vou confirmar e respondo ainda hoje."]} />
        {org && conversa.erro && <p role="alert" className="mt-2 text-[15px] text-destructive">{conversa.erro}</p>}
      </div>
    </section>
  );
}
