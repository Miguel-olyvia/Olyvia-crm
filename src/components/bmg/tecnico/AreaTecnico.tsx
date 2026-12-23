// BMG-Services (18/12): a «Área do técnico» (/edificios/hoje): o ecrã «Hoje» dos técnicos e auxiliares da BMClean, BM24 e BMConcierge,
// igual em espírito e aspeto ao Hoje do técnico de obra da Mudelar (emylia/HojeTecnico): no computador, a app dentro de um telemóvel;
// no telemóvel, a app inteira. Em cima a data, o avatar, «Bom dia, X» e o resumo; depois os atrasos (âmbar), os cartões do dia (turnos
// pela hora, depois o resto), a barra «Agora» fixa em baixo, «Terminadas hoje» (com anular), «A seguir» e a mini-semana. Navega-se
// entre dias (ontem/amanhã): marca-se hoje e até 30 dias atrás; o futuro é só leitura. Tudo vem de bmg_ler_meu_dia; o servidor decide.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, Eye, HardHat, Loader2, RotateCcw, Sparkles, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useComecarTarefa, useEstadoOcorrenciaTecnico, useMeuDia, usePausarTarefa } from "@/hooks/bmg/useAreaTecnico";
import { ehSemConta, type MeuDia, type TarefaTecnico } from "@/hooks/bmg/tiposAreaTecnico";
import { Avatar, EmPreparacao, ErroLeitura } from "../pecas";
import { FormEncomenda, FormVisita } from "../edificio/SeparadorConcierge";
import { CartaoTarefa, ICONE_TIPO, idCartao } from "./CartaoTarefa";
import { FolhaAnular, FolhaConcluirOcorrencia, FolhaFeita } from "./FolhasTarefa";
import { PontoDoDia, usePonto } from "./PontoDoTurno";
import { textoDuracao } from "../duracao";
import { SeloValidacao } from "../validacao/SeloValidacao";
import {
  COR_TIPO_TAREFA, ROTULO_TIPO_TAREFA, acoesDaTarefa, agruparTarefas, diaCurto, diasEntre, navegacaoDia, podeMarcarNoDia, resumoDoDia,
  rotuloDia, saudacao, tarefaAgora, type AcaoPrincipal,
} from "./regrasAreaTecnico";

const CARTAO = "rounded-2xl cartao";

/** Sem conta ligada a uma pessoa do RH (o SemTecnicoLigado do técnico de obra). */
export function SemContaLigada() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-8 sm:px-8">
      <div className={cn(CARTAO, "p-6")} role="note">
        <HardHat className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">A sua conta não está ligada a uma pessoa do RH</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">
          Sem essa ligação, a Olyvia não sabe que turnos, limpezas e ocorrências são seus. Peça a quem gere os utilizadores para ligar a sua
          conta à sua ficha do RH (Utilizadores e perfis › o seu utilizador › campo «Pessoa do RH»).
        </p>
      </div>
    </div>
  );
}

/** A moldura: no computador, um telemóvel; no telemóvel, a app inteira. */
function Moldura({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full pb-28 sm:px-8 sm:pt-6">
      <div className="mx-auto w-full sm:mt-2 sm:max-w-[440px] sm:overflow-hidden sm:rounded-[2.75rem] sm:border-[10px] sm:border-neutral-900 sm:bg-background sm:shadow-2xl"
        data-testid="area-tecnico">
        <div className="hidden justify-center pt-2 sm:flex" aria-hidden="true"><span className="h-6 w-28 rounded-full bg-neutral-900" /></div>
        <div className="px-4 pb-10 pt-4">{children}</div>
      </div>
    </div>
  );
}

type Folha =
  | { tipo: "feita"; t: TarefaTecnico }
  | { tipo: "concluir"; t: TarefaTecnico }
  | { tipo: "anular"; t: TarefaTecnico }
  | { tipo: "encomenda" | "visita"; edificio: string };

export function AreaTecnico() {
  const [dia, setDia] = useState<string | null>(null);
  const { dados, carregando, aAtualizar, emPreparacao, erro, recarregar } = useMeuDia(dia);

  if (emPreparacao) return <div className="mx-auto max-w-2xl p-4 sm:p-8"><EmPreparacao texto="A área do técnico ainda não está ligada à base de dados desta empresa. Assim que estiver, as suas tarefas do dia aparecem aqui." /></div>;
  if (erro) return <div className="mx-auto max-w-2xl p-4 sm:p-8"><ErroLeitura erro={erro} aoTentar={() => void recarregar()} /></div>;
  if (carregando || !dados) {
    return <Moldura><p role="status" className="flex items-center gap-2 py-10 text-[15px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A carregar o seu dia…</p></Moldura>;
  }
  if (ehSemConta(dados)) return <SemContaLigada />;
  return <ODia d={dados} aAtualizar={aAtualizar} irPara={(x) => setDia(x === dados.hoje ? null : x)} />;
}

function ODia({ d, aAtualizar, irPara }: { d: MeuDia; aAtualizar: boolean; irPara: (dia: string) => void }) {
  const [folha, setFolha] = useState<Folha | null>(null);
  const [pontoAberto, setPontoAberto] = useState(false);
  const ehHoje = d.dia === d.hoje;
  const temTurnoHoje = ehHoje && d.tarefas.some((t) => t.tipo === "turno");
  const corpo = (
    <Corpo d={d} aAtualizar={aAtualizar} irPara={irPara} setFolha={setFolha} />
  );
  return (
    <Moldura>
      {temTurnoHoje ? <PontoDoDia pessoaId={d.pessoa.pessoa_id} aberto={pontoAberto} aoMudarAberto={setPontoAberto}>{corpo}</PontoDoDia> : corpo}
      {folha?.tipo === "feita" ? <FolhaFeita t={folha.t} dia={d.dia} pessoa={d.pessoa} aoFechar={() => setFolha(null)} /> : null}
      {folha?.tipo === "concluir" ? <FolhaConcluirOcorrencia t={folha.t} aoFechar={() => setFolha(null)} /> : null}
      {folha?.tipo === "anular" ? <FolhaAnular t={folha.t} aoFechar={() => setFolha(null)} /> : null}
      {folha?.tipo === "encomenda" ? <FormEncomenda edificioId={folha.edificio} aoFechar={() => setFolha(null)} /> : null}
      {folha?.tipo === "visita" ? <FormVisita edificioId={folha.edificio} aoFechar={() => setFolha(null)} /> : null}
    </Moldura>
  );
}

function Corpo({ d, aAtualizar, irPara, setFolha }: { d: MeuDia; aAtualizar: boolean; irPara: (dia: string) => void; setFolha: (f: Folha | null) => void }) {
  const ponto = usePonto();
  const iniciar = useEstadoOcorrenciaTecnico();
  const comecar = useComecarTarefa();
  const pausar = usePausarTarefa();
  const ehHoje = d.dia === d.hoje;
  const porta = podeMarcarNoDia(d.dia, d.hoje);
  const g = useMemo(() => agruparTarefas(d.tarefas), [d.tarefas]);
  const agora = new Date();
  const nav = navegacaoDia(d.dia, d.hoje);
  const nome = d.pessoa.primeiro_nome || d.pessoa.nome.split(" ")[0];
  const proximo = d.semana.find((x) => diasEntre(d.dia, x.dia) > 0 && x.n > 0) ?? null;

  const aoAcao = (a: AcaoPrincipal, t: TarefaTecnico) => {
    if (a === "ponto") ponto?.abrir();
    else if (a === "iniciar") iniciar.mutate({ tarefa: t, estado: "em_curso" });
    else if (a === "comecar" || a === "retomar") comecar.mutate({ tarefa: t });
    else if (a === "pausar") pausar.mutate({ tarefa: t });
    else if (a === "concluir") setFolha({ tipo: "concluir", t });
    else setFolha({ tipo: "feita", t });
  };
  const cartao = (t: TarefaTecnico) => (
    <li key={t.chave}>
      <CartaoTarefa t={t} acoes={acoesDaTarefa(t, d.permissoes, porta, ehHoje)} ponto={t.tipo === "turno" ? ponto : null} aoAcao={aoAcao}
        ocupado={[iniciar, comecar, pausar].some((m) => m.isPending && m.variables?.tarefa.chave === t.chave)}
        aoPortaria={(tipo, x) => { if (x.edificio_id) setFolha({ tipo, edificio: x.edificio_id }); }} />
    </li>
  );

  return (
    <>
      {/* o topo: a data, quem é e o resumo */}
      <p className="text-[15px] text-muted-foreground first-letter:uppercase">
        {agora.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" })}
      </p>
      <div className="mt-1 flex items-center gap-3">
        <Avatar nome={d.pessoa.nome} empresa={d.pessoa.empresa} tamanho={48} />
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight">{saudacao(agora.getHours())}, {nome}</h1>
          <p className="truncate text-[15px] text-muted-foreground">{[d.pessoa.cargo, d.pessoa.empresa].filter(Boolean).join(" · ") || "Área do técnico"}</p>
        </div>
      </div>

      {/* o dia que se vê: ontem / hoje / amanhã */}
      <nav aria-label="Dia" className="mt-4 flex items-center justify-between gap-2 rounded-2xl bg-botao-suave p-1">
        <button type="button" aria-label="Dia anterior" disabled={!nav.anterior} onClick={() => nav.anterior && irPara(nav.anterior)}
          className="grid h-11 w-11 place-items-center rounded-xl hover:bg-background/70 disabled:opacity-30"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
        <div className="min-w-0 text-center">
          <p className="truncate text-[15px] font-semibold first-letter:uppercase" aria-live="polite">{rotuloDia(d.dia, d.hoje)}{aAtualizar ? <Loader2 className="ml-1.5 inline h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="A atualizar" /> : null}</p>
          {!ehHoje ? <button type="button" onClick={() => irPara(d.hoje)} className="min-h-6 text-sm font-medium text-primary underline-offset-4 hover:underline">Voltar a hoje</button> : null}
        </div>
        <button type="button" aria-label="Dia seguinte" disabled={!nav.seguinte} onClick={() => nav.seguinte && irPara(nav.seguinte)}
          className="grid h-11 w-11 place-items-center rounded-xl hover:bg-background/70 disabled:opacity-30"><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
      </nav>

      <p className="mt-3 text-lg text-muted-foreground">{resumoDoDia(d.tarefas, ehHoje)}</p>
      {!porta.marcar ? (
        <p role="note" className="mt-3 flex items-start gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2.5 text-[15px]">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />{porta.porque}
        </p>
      ) : null}

      {/* 18/12: as devolvidas por quem valida, à cabeça (vermelho, com o motivo em cada cartão) */}
      {g.corrigir.length > 0 && (
        <section aria-labelledby="at-corrigir" className="mt-6 rounded-3xl border border-[#c4224a]/40 bg-[#c4224a]/[0.05] p-3 dark:border-[#c4224a]/50 dark:bg-[#c4224a]/10">
          <h2 id="at-corrigir" className="flex items-center gap-1.5 px-1 text-[15px] font-semibold text-[#a51c3e] dark:text-[hsl(346_78%_72%)]">
            <RotateCcw className="h-4 w-4" aria-hidden="true" />A corrigir <span className="font-normal">· {g.corrigir.length}</span>
          </h2>
          <ul className="mt-2 space-y-4">{g.corrigir.map(cartao)}</ul>
        </section>
      )}

      {/* os atrasos, em cima */}
      {g.atrasadas.length > 0 && (
        <section aria-labelledby="at-atraso" className="mt-6 rounded-3xl border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-500/40 dark:bg-amber-500/10">
          <h2 id="at-atraso" className="px-1 text-[15px] font-semibold text-amber-900 dark:text-amber-200">Em atraso <span className="font-normal">· {g.atrasadas.length}</span></h2>
          <ul className="mt-2 space-y-4">{g.atrasadas.map(cartao)}</ul>
        </section>
      )}

      {g.doDia.length > 0 && (
        <section aria-label="Tarefas do dia" className="mt-6">
          <ul className="space-y-5">{g.doDia.map(cartao)}</ul>
        </section>
      )}

      {!g.corrigir.length && !g.atrasadas.length && !g.doDia.length && !g.feitas.length && (
        <div className={cn(CARTAO, "mt-6 p-6 text-center")}>
          <Sparkles className="mx-auto h-8 w-8 text-primary" aria-hidden="true" />
          <p className="mt-2 text-[15px]">Sem tarefas para si {ehHoje ? "hoje" : "neste dia"}.</p>
        </div>
      )}

      <BarraAgora g={g} />

      {/* terminadas */}
      {g.feitas.length > 0 && (
        <section aria-labelledby="at-feitas" className="mt-6">
          <h2 id="at-feitas" className="text-[15px] font-semibold">{ehHoje ? "Terminadas hoje" : "Terminadas"} <span className="font-normal text-muted-foreground">· {g.feitas.length}</span></h2>
          <ul className="mt-2 divide-y divide-border rounded-2xl border border-success/30 bg-success/[0.05]">
            {g.feitas.map((t) => {
              const ac = acoesDaTarefa(t, d.permissoes, porta, ehHoje);
              return (
                <li key={t.chave} className="flex items-start gap-3 px-4 py-3">
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium">{t.titulo}</span>
                    <span className="block text-sm text-muted-foreground">
                      {[ROTULO_TIPO_TAREFA[t.tipo], t.edificio_nome, t.feita_em ? `às ${new Date(t.feita_em).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}` : null, t.real_min ? `demorou ${textoDuracao(t.real_min)}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <SeloValidacao v={t.validacao} curto className="mt-0.5 shrink-0" />
                  {ac.anular ? (
                    <button type="button" onClick={() => setFolha({ tipo: "anular", t })} aria-label={`Anular ${t.titulo}`}
                      className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2 text-sm font-medium text-muted-foreground hover:text-foreground">
                      <Undo2 className="h-4 w-4" aria-hidden="true" />Anular
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* a seguir: o próximo dia com tarefas */}
      {proximo ? (
        <section aria-labelledby="at-seguir" className="mt-10">
          <h2 id="at-seguir" className="text-xl font-semibold tracking-tight">A seguir</h2>
          <button type="button" onClick={() => irPara(proximo.dia)}
            className={cn(CARTAO, "mt-3 flex min-h-16 w-full items-center gap-3 p-4 text-left transition-shadow hover:shadow-[var(--shadow-md)]")}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><CalendarDays className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold first-letter:uppercase">{rotuloDia(proximo.dia, d.hoje)}</span>
              <span className="block text-sm text-muted-foreground">{proximo.n} {proximo.n === 1 ? "tarefa" : "tarefas"} · ver o dia</span>
            </span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </button>
        </section>
      ) : null}

      {/* a minha semana */}
      {d.semana.length > 0 && (
        <section aria-labelledby="at-semana" className="mt-10">
          <h2 id="at-semana" className="text-xl font-semibold tracking-tight">A minha semana</h2>
          <ul className="mt-3 grid grid-cols-7 gap-1.5">
            {d.semana.map((x) => {
              const { letra, n } = diaCurto(x.dia);
              const ativo = x.dia === d.dia, hoje = x.dia === d.hoje;
              const pode = diasEntre(d.hoje, x.dia) >= -30 && diasEntre(d.hoje, x.dia) <= 30;
              return (
                <li key={x.dia}>
                  <button type="button" aria-pressed={ativo} disabled={!pode} onClick={() => irPara(x.dia)}
                    aria-label={`${rotuloDia(x.dia, d.hoje)}: ${x.n} ${x.n === 1 ? "tarefa" : "tarefas"}`}
                    className={cn("flex min-h-16 w-full flex-col items-center justify-center gap-0.5 rounded-2xl border text-center transition-colors disabled:opacity-40",
                      ativo ? "border-primary bg-primary text-primary-foreground shadow-[var(--shadow-sm)]" : "border-transparent bg-botao-suave hover:bg-botao-suave-hover")}>
                    <span className={cn("text-xs font-semibold uppercase", !ativo && "text-muted-foreground")}>{letra}</span>
                    <span className={cn("text-base font-semibold tabular-nums", hoje && !ativo && "text-primary")}>{n}</span>
                    <span className={cn("h-1.5 w-1.5 rounded-full", x.n ? (ativo ? "bg-primary-foreground" : "bg-primary") : "bg-transparent")} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

/** A barra «Agora»: a próxima tarefa ao alcance do polegar. Some quando o cartão dela já está à vista; tocar leva até ele. */
function BarraAgora({ g }: { g: ReturnType<typeof agruparTarefas> }) {
  const ag = tarefaAgora(g);
  const alvo = ag ? idCartao(ag.t.chave) : null;
  const [aVista, setAVista] = useState(false);
  useEffect(() => {
    setAVista(false);
    if (!alvo || typeof IntersectionObserver === "undefined") return;
    const el = document.getElementById(alvo);
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setAVista(!!e?.isIntersecting), { rootMargin: "0px 0px -96px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [alvo]);
  if (!ag || aVista) return null;
  const { t, depois } = ag;
  const Icone = ICONE_TIPO[t.tipo];
  const ir = () => {
    const el = document.getElementById(idCartao(t.chave));
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    el?.querySelector<HTMLElement>("[data-acao]")?.focus({ preventScroll: true });
  };
  return (
    <div role="region" aria-label="Agora" className="sticky bottom-[4.75rem] z-20 mt-4 sm:bottom-4">
      <div className="flex items-center gap-3 rounded-2xl cartao py-2 pl-3 pr-2 shadow-[var(--shadow-lg)] backdrop-blur supports-[backdrop-filter]:bg-card/85">
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", COR_TIPO_TAREFA[t.tipo].suave, COR_TIPO_TAREFA[t.tipo].texto)}><Icone className="h-5 w-5" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className={cn("text-xs font-semibold uppercase tracking-[0.1em]", t.estado === "corrigir" ? "text-[#c4224a]" : t.atraso ? "text-amber-700 dark:text-amber-300" : "text-primary")}>
            {t.estado === "corrigir" ? "A corrigir" : t.atraso ? "Em atraso" : "Agora"}{depois > 0 ? ` · depois mais ${depois}` : ""}
          </p>
          <p className="truncate text-[15px] font-medium leading-snug">{t.titulo}</p>
          <p className="truncate text-sm leading-snug text-muted-foreground">{[t.edificio_nome, t.espaco].filter(Boolean).join(" · ")}</p>
        </div>
        <Button type="button" className="min-h-12 shrink-0 px-4" onClick={ir}>Ir<ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" /></Button>
      </div>
    </div>
  );
}

export default AreaTecnico;
