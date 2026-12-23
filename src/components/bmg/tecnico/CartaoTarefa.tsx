// BMG-Services (18/12): o cartão de uma tarefa da área do técnico, no espírito do Hoje do técnico de obra: o cabeçalho na cor do tipo
// (ícone, horas, estado, atraso), o edifício e o espaço, as pílulas Mapa (Google Maps com a morada) e Ligar (os contactos), os
// detalhes (ocorrência: número, prioridade, SLA e descrição; equipamento) e um só botão principal (o que o tipo permite).
import {
  AlertTriangle, ArrowRight, Building2, Camera, Check, ClipboardCheck, DoorOpen, LogIn, LogOut, MapPin, Package, Pause, Phone, Play, RotateCcw, Sparkles,
  TriangleAlert, UserRound, Wrench, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ROTULO_PRIORIDADE, ROTULO_TIPO_OCORRENCIA } from "@/hooks/bmg/tipos";
import type { EstadoTarefaTecnico, TarefaTecnico, TipoTarefaTecnico } from "@/hooks/bmg/tiposAreaTecnico";
import { SeloEstadoOc } from "../ocorrencias/EstadoEmLinha";
import { EstadoDoPonto, type EstadoPonto } from "./PontoDoTurno";
import { TempoDoCartao } from "./TempoDaTarefa";
import { textoDuracao } from "../duracao";
import { SeloValidacao } from "../validacao/SeloValidacao";
import { COR_TIPO_TAREFA, ROTULO_TIPO_TAREFA, horasDaTarefa, tituloComNumero, textoSla, urlMapa, urlTelefone, type AcaoPrincipal, type AcoesTarefa } from "./regrasAreaTecnico";

export const ICONE_TIPO: Record<TipoTarefaTecnico, LucideIcon> = {
  turno: DoorOpen, limpeza: Sparkles, ocorrencia: TriangleAlert, revisao: Wrench, inspecao: ClipboardCheck,
};

const ROTULO_ESTADO: Record<EstadoTarefaTecnico, string> = { por_fazer: "Por fazer", em_curso: "Em curso", feita: "Feita", corrigir: "A corrigir" };
const TOM_ESTADO: Record<EstadoTarefaTecnico, string> = {
  por_fazer: "bg-white text-neutral-800", em_curso: "bg-white text-[#2f4be0]", feita: "bg-white text-success", corrigir: "bg-white text-[#c4224a]",
};
const TOM_SLA = { bom: "text-success", medio: "text-amber-700 dark:text-amber-300", mau: "text-destructive" } as const;
const PILULA = "inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/15 px-3 text-sm text-white hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

/** O id do cartão (a barra «Agora» leva até ele). */
export const idCartao = (chave: string) => `tarefa-${chave.replace(/[^\w-]/g, "_")}`;

export interface PropsCartao {
  t: TarefaTecnico;
  acoes: AcoesTarefa;
  /** O estado do ponto (só nos turnos de hoje). */
  ponto?: EstadoPonto | null;
  aoAcao: (a: AcaoPrincipal, t: TarefaTecnico) => void;
  aoPortaria?: (tipo: "encomenda" | "visita", t: TarefaTecnico) => void;
  /** A ação está a correr (botão ocupado). */
  ocupado?: boolean;
}

/** O texto e o ícone de cada ação. Com o tempo começado, «Feita» diz-se «Terminei». */
function botaoDe(a: AcaoPrincipal, t: Pick<TarefaTecnico, "tempo">): readonly [string, LucideIcon] {
  if (a === "iniciar") return ["Iniciar", Play];
  if (a === "comecar") return ["Comecei", Play];
  if (a === "retomar") return ["Retomar", Play];
  if (a === "pausar") return ["Pausar", Pause];
  if (a === "concluir") return ["Concluir", Check];
  return [t.tempo ? "Terminei" : "Feita", Check];
}

function BotaoPrincipal({ a, t, ponto, ocupado, aoAcao }: { a: AcaoPrincipal } & Pick<PropsCartao, "t" | "ponto" | "ocupado" | "aoAcao">) {
  if (a === "ponto") {
    const entrada = (ponto?.sentido ?? "entrada") === "entrada";
    const I = entrada ? LogIn : LogOut;
    return (
      <Button type="button" size="lg" data-acao="" className="min-h-12 w-full text-base" disabled={!ponto || ponto.carregando} onClick={() => aoAcao(a, t)}>
        <I className="mr-2 h-5 w-5" aria-hidden="true" />{entrada ? "Entrar ao serviço" : "Sair do serviço"}
      </Button>
    );
  }
  const [rot, I] = botaoDe(a, t);
  return (
    <Button type="button" size="lg" data-acao="" className="min-h-12 w-full text-base" disabled={ocupado} onClick={() => aoAcao(a, t)}>
      <I className="mr-2 h-5 w-5" aria-hidden="true" />{rot}{a === "iniciar" ? <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /> : null}
    </Button>
  );
}

function BotaoSegundo({ a, t, ocupado, aoAcao }: { a: AcaoPrincipal } & Pick<PropsCartao, "t" | "ocupado" | "aoAcao">) {
  const [rot, I] = botaoDe(a, t);
  return (
    <Button type="button" variant="outline" size="lg" className="min-h-12 w-full text-base" disabled={ocupado} onClick={() => aoAcao(a, t)}>
      <I className="mr-2 h-5 w-5" aria-hidden="true" />{rot}
    </Button>
  );
}

export function CartaoTarefa({ t, acoes, ponto, aoAcao, aoPortaria, ocupado }: PropsCartao) {
  const cor = COR_TIPO_TAREFA[t.tipo];
  const Icone = ICONE_TIPO[t.tipo];
  const horas = horasDaTarefa(t);
  const onde = [t.edificio_nome, t.espaco].filter(Boolean).join(" · ");
  const tels = t.contactos.filter((c) => c.telefone).slice(0, 3);
  const oc = t.ocorrencia;
  const sla = oc && oc.estado !== "resolvida" ? textoSla(oc.sla_limite) : null;
  const eq = t.equipamento;
  const tt = tituloComNumero(t);
  // na ocorrência o detalhe do servidor é a prioridade, que já vai no selo
  const detalhe = oc ? null : t.detalhe;
  return (
    <article id={idCartao(t.chave)} data-tarefa={t.chave} className={cn("scroll-mt-20 overflow-hidden rounded-2xl cartao", t.estado === "corrigir" && "ring-2 ring-[#c4224a]/60")}
      aria-label={`${ROTULO_TIPO_TAREFA[t.tipo]} · ${t.titulo}${onde ? ` · ${onde}` : ""}`}>
      <header className="relative p-4 pb-3.5 text-white" style={{ background: `linear-gradient(135deg, ${cor.faixa}, #1f1446)` }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-sm text-white/85">
            <Icone className="h-4 w-4" aria-hidden="true" />{ROTULO_TIPO_TAREFA[t.tipo]}{horas ? <> · <span className="tabular-nums">{horas}</span></> : null}
            {t.atraso && t.estado !== "feita" ? <b className="ml-1 rounded bg-white px-1.5 text-xs font-semibold text-amber-900">em atraso</b> : null}
          </p>
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold shadow-sm", TOM_ESTADO[t.estado])}>{t.estado === "em_curso" && t.tempo && !t.tempo.a_contar_desde ? "Em pausa" : ROTULO_ESTADO[t.estado]}</span>
        </div>
        <h3 className="mt-1 text-xl font-semibold leading-snug tracking-tight">{tt.numero ? <span className="font-medium text-white/80">{tt.numero} · </span> : null}{tt.titulo}</h3>
        {onde ? <p className="mt-0.5 flex items-center gap-1.5 text-[15px] text-white/90"><Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />{onde}</p> : null}
        {(t.morada || tels.length > 0) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {t.morada ? (
              <a href={urlMapa(t.morada)} target="_blank" rel="noreferrer" className={PILULA} aria-label={`Mapa: ${t.morada}`}>
                <MapPin className="h-4 w-4" aria-hidden="true" />Mapa
              </a>
            ) : null}
            {tels.map((c, k) => (
              <a key={k} href={urlTelefone(c.telefone!)} className={PILULA} aria-label={`Ligar a ${c.nome ?? c.papel ?? "contacto"}${c.papel && c.nome ? ` (${c.papel})` : ""}`}>
                <Phone className="h-4 w-4" aria-hidden="true" />{c.nome?.split(" ")[0] ?? c.papel ?? "Ligar"}{c.papel && c.nome ? <span className="text-white/75">({c.papel})</span> : null}
              </a>
            ))}
          </div>
        )}
      </header>

      <div className="space-y-3 p-4">
        {t.estado === "corrigir" ? (
          <div role="note" className="flex items-start gap-2.5 rounded-xl border border-[#c4224a]/35 bg-[#c4224a]/[0.07] px-3 py-2.5 text-[15px]" data-testid="motivo-correcao">
            <RotateCcw className="mt-0.5 h-5 w-5 shrink-0 text-[#c4224a]" aria-hidden="true" />
            <span><b className="block font-semibold text-[#a51c3e] dark:text-[hsl(346_78%_72%)]">Pedido de correção</b>{t.motivo_correcao || "Quem valida pediu para refazer esta tarefa."}</span>
          </div>
        ) : null}
        {detalhe ? <p className="whitespace-pre-line text-[15px]">{detalhe}</p> : null}

        {oc ? (
          <div className="space-y-1.5 rounded-xl bg-muted/50 p-3 text-[15px]" role="group" aria-label="Detalhes da ocorrência">
            <div className="flex flex-wrap items-center gap-1.5">
              <SeloEstadoOc e={oc.estado} />
              {oc.prioridade ? (
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold",
                  oc.prioridade === "alta" ? "bg-destructive/10 text-destructive" : oc.prioridade === "media" ? "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200" : "bg-muted text-muted-foreground")}>
                  Prioridade {ROTULO_PRIORIDADE[oc.prioridade].toLowerCase()}
                </span>
              ) : null}
              {oc.tipo ? <span className="rounded-full bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">{ROTULO_TIPO_OCORRENCIA[oc.tipo]}</span> : null}
            </div>
            {sla ? <p className={cn("flex items-center gap-1.5 text-sm font-medium", TOM_SLA[sla.tom])}><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{sla.texto}</p> : null}
            {oc.descricao ? <p className="whitespace-pre-line text-muted-foreground">{oc.descricao}</p> : null}
          </div>
        ) : null}

        {eq && (eq.nome || eq.tipo) ? (
          <p className="flex items-start gap-2 text-[15px]"><Package className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span><span className="text-muted-foreground">Equipamento: </span>{[eq.nome, eq.tipo, eq.marca].filter(Boolean).join(" · ")}</span></p>
        ) : null}

        {t.tipo === "turno" && ponto ? <EstadoDoPonto p={ponto} /> : null}

        <TempoDoCartao t={t} />

        {t.estado === "feita" ? (
          <p className="flex items-center gap-2 rounded-xl bg-success/[0.08] px-3 py-2.5 text-[15px] text-success">
            <Check className="h-5 w-5 shrink-0" aria-hidden="true" />Feita{t.feita_em ? ` às ${new Date(t.feita_em).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}` : ""}{t.real_min ? ` · demorou ${textoDuracao(t.real_min)}` : ""}
            {t.fotos.length ? <span className="ml-auto inline-flex items-center gap-1 text-sm text-muted-foreground"><Camera className="h-3.5 w-3.5" aria-hidden="true" />{t.fotos.length}</span> : null}
            <SeloValidacao v={t.validacao} className={t.fotos.length ? undefined : "ml-auto"} />
          </p>
        ) : null}

        {acoes.principal ? (
          <div className="space-y-2">
            <BotaoPrincipal a={acoes.principal} t={t} ponto={ponto} ocupado={ocupado} aoAcao={aoAcao} />
            {acoes.segunda ? <BotaoSegundo a={acoes.segunda} t={t} ocupado={ocupado} aoAcao={aoAcao} /> : null}
          </div>
        ) : acoes.porque && t.estado !== "feita" ? (
          <p className="text-sm text-muted-foreground">{acoes.porque}</p>
        ) : null}
        {acoes.principal === "ponto" && ponto && !ponto.podePicar && !ponto.carregando ? (
          <p className="text-sm text-muted-foreground">A sua conta não tem a permissão de picar o ponto.</p>
        ) : null}

        {acoes.portaria && aoPortaria && t.edificio_id ? (
          <div className="flex flex-wrap gap-2 border-t border-border pt-3" role="group" aria-label="Portaria">
            <button type="button" onClick={() => aoPortaria("encomenda", t)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-botao-suave px-3.5 text-[15px] font-medium hover:bg-botao-suave-hover">
              <Package className="h-4 w-4" aria-hidden="true" />Registar encomenda
            </button>
            <button type="button" onClick={() => aoPortaria("visita", t)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-botao-suave px-3.5 text-[15px] font-medium hover:bg-botao-suave-hover">
              <UserRound className="h-4 w-4" aria-hidden="true" />Registar visita
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}
