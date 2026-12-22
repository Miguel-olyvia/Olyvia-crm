/**
 * A semana do edifício (fase D do plano 2.0): três objetivos reais desta semana, o que mudou desde segunda, a sequência de
 * semanas cumpridas e os prazos das inspeções e das garantias. A fotografia do início da semana fica neste aparelho
 * (como as conquistas já vistas): não se grava nada na base de dados.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, CheckCircle2, ChevronRight, Circle, Flame, ShieldAlert, ShieldCheck, Target } from "lucide-react";
import { useSaudeDoEdificio } from "@/hooks/bms/useSaudeBms";
import { diaLisboa } from "@/components/bms/tarefas/regrasTarefas";
import { cn } from "@/lib/utils";
import { Etiqueta } from "../pecas";
import { Festa, useFesta } from "./Festa";
import type { AtivoSaude, SaudeEdificio } from "./regrasSaude";
import {
  estadoDaSemana, fotoDaSemana, lerGuardadoSemana, objetivosDaSemana, prazoPorTratar, prazosDosAtivos, resumoDaSemana,
  sequenciaDeObjetivos, type AtivoPrazo, type FotoSemana, type Objetivo, type Prazo,
} from "./regrasSemana";
import { tocar } from "./som";

const TITULO_DE_PARTE = "text-[13px] font-semibold text-muted-foreground";
const chave = (edificioId: string) => `bmg-semana:${edificioId}`;

function lerLocal(k: string): string | null {
  try { return window.localStorage.getItem(k); } catch { return null; }
}
function guardarLocal(k: string, v: unknown) {
  try { window.localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem localStorage: fica só esta visita */ }
}

/** A fotografia da semana e as semanas já cumpridas, neste aparelho. Com dados parciais não se tira fotografia. */
function useSemanaGuardada(edificioId: string, hoje: string, agora: ReturnType<typeof estadoDaSemana> | null) {
  const [estado, setEstado] = useState<{ foto: FotoSemana | null; feitas: string[] }>({ foto: null, feitas: [] });
  const tirada = useRef<string | null>(null);
  useEffect(() => {
    if (!agora) return;
    const marca = `${edificioId}|${hoje}`;
    if (tirada.current === marca) return;
    tirada.current = marca;
    const g = lerGuardadoSemana(lerLocal(chave(edificioId)));
    const r = fotoDaSemana(g.foto, hoje, agora);
    if (r.guardar) guardarLocal(chave(edificioId), { foto: r.foto, feitas: g.feitas });
    setEstado({ foto: r.foto, feitas: g.feitas });
  }, [edificioId, hoje, agora]);
  const marcarFeita = useCallback((semana: string) => {
    setEstado((e) => {
      if (e.feitas.includes(semana)) return e;
      const feitas = [...e.feitas, semana].slice(-60);
      guardarLocal(chave(edificioId), { foto: e.foto, feitas });
      return { ...e, feitas };
    });
  }, [edificioId]);
  return { ...estado, marcarFeita };
}

type PropsSemana = {
  edificioId: string;
  vista: "equipa" | "cliente";
  ativos: readonly (AtivoPrazo & Partial<AtivoSaude>)[];
  /** Mostrar o ativo no 3D (problemas, rotinas; no cliente, tudo). */
  aoVerNo3d?: (ativoId: string) => void;
  /** Só na equipa: abrir a ficha do ativo para completar os dados ou a data da inspeção. */
  aoTratar?: (ativoId: string) => void;
  className?: string;
};

export function SemanaDoEdificio(props: PropsSemana) {
  const { saude, isLoading, parcial } = useSaudeDoEdificio(props.edificioId);
  if (isLoading || !saude) return null;
  return <SemanaDoEdificioVista {...props} saude={saude} parcial={parcial} />;
}

/** O cartão sem ler nada (a saúde vem de fora): para a ficha, o portal e a bancada. */
export function SemanaDoEdificioVista({ edificioId, vista, ativos, aoVerNo3d, aoTratar, className, saude, parcial }: PropsSemana & {
  saude: SaudeEdificio;
  parcial?: string | null;
}) {
  const equipa = vista === "equipa";
  const [hoje, setHoje] = useState(() => diaLisboa(new Date()));
  // a página pode ficar aberta de um dia para o outro (ou de domingo para segunda)
  useEffect(() => {
    const t = setInterval(() => setHoje(diaLisboa(new Date())), 10 * 60_000);
    return () => clearInterval(t);
  }, []);
  const prazos = useMemo(() => prazosDosAtivos(ativos, hoje), [ativos, hoje]);
  const agora = useMemo(() => (saude && !parcial ? estadoDaSemana(saude, ativos, prazos, equipa) : null), [saude, parcial, ativos, prazos, equipa]);
  // a equipa e o cliente contam coisas diferentes (os dados só a equipa): cada vista tem a sua fotografia
  const { foto, feitas, marcarFeita } = useSemanaGuardada(`${vista}:${edificioId}`, hoje, agora);
  const objetivos = useMemo(() => (equipa && foto && agora ? objetivosDaSemana(foto, agora) : []), [equipa, foto, agora]);
  const resumo = useMemo(() => (foto && agora ? resumoDaSemana(foto, agora) : null), [foto, agora]);
  const cumprida = objetivos.length > 0 && objetivos.every((o) => o.feito);
  const sequencia = foto ? sequenciaDeObjetivos(feitas, foto.semana, cumprida) : 0;
  const { quando, festejar } = useFesta();

  // a festa só uma vez por semana e por aparelho: quando os objetivos ficam todos cumpridos
  useEffect(() => {
    if (!foto || !cumprida || feitas.includes(foto.semana)) return;
    marcarFeita(foto.semana);
    tocar("conquista");
    festejar();
  }, [foto, cumprida, feitas, marcarFeita, festejar]);

  if (saude.contagens.ativos === 0) return null;
  const porTratar = prazos.filter(prazoPorTratar);
  const emDia = prazos.length - porTratar.length;
  const tituloId = `semana-${edificioId}`;
  const feitosN = objetivos.filter((o) => o.feito).length;

  return (
    <section aria-labelledby={tituloId} className={cn("min-w-0 rounded-3xl bg-card shadow-cartao", className)}>
      <Festa quando={quando} />
      <div>
        {/* o topo: a semana, o que mudou e a sequência */}
        <div className="flex flex-col gap-4 p-4 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2">
            <Etiqueta>{equipa ? "Esta semana" : "Esta semana no seu edifício"}</Etiqueta>
            <h2 id={tituloId} className="text-xl font-semibold leading-tight sm:text-2xl">
              {equipa ? (cumprida ? "Semana cumprida" : "Objetivos da semana") : "A semana do seu edifício"}
            </h2>
            {resumo ? (
              <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                {`Desde ${resumo.desde}: saúde ${resumo.antes}`}
                <span aria-hidden="true">{" → "}</span>
                <span className="sr-only">{" para "}</span>
                <span className="font-semibold text-foreground">{resumo.agora}</span>
                {resumo.diferenca ? (
                  <span className={cn("font-semibold", resumo.diferenca > 0 ? "text-emerald-700" : "text-destructive")}>{` (${resumo.diferenca > 0 ? "+" : ""}${resumo.diferenca})`}</span>
                ) : null}
                {resumo.texto ? `. ${resumo.texto[0]!.toUpperCase()}${resumo.texto.slice(1)}.` : "."}
              </p>
            ) : parcial ? <p className="text-sm text-muted-foreground">{parcial}</p> : null}
          </div>
          {equipa && foto ? (
            <div className="flex shrink-0 items-center gap-3 rounded-2xl bg-[hsl(var(--bms-sol))] px-4 py-3" role="group" aria-label="Progresso da semana">
              <Flame className={cn("h-6 w-6 shrink-0", sequencia ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
              <div className="text-sm leading-tight">
                <p className="font-semibold">{sequencia ? `${sequencia} ${sequencia === 1 ? "semana cumprida" : "semanas seguidas"}` : "Sem sequência ainda"}</p>
                <p className="text-xs text-muted-foreground">
                  {cumprida
                    ? "Os objetivos desta semana estão todos cumpridos"
                    : `${feitosN} de ${objetivos.length} esta semana${sequencia ? `: cumpra-os para chegar a ${sequencia + 1}` : ""}`}
                </p>
              </div>
            </div>
          ) : null}
        </div>

        {/* os objetivos (só a equipa: é ela que os faz) */}
        {equipa && objetivos.length ? (
          <div className="space-y-3 p-4 sm:p-6">
            <h3 className={TITULO_DE_PARTE}>Os três desta semana</h3>
            <ul className="space-y-2">
              {objetivos.map((o) => <LinhaObjetivo key={o.id} o={o} aoVerNo3d={aoVerNo3d} aoTratar={aoTratar} nomes={ativos} />)}
            </ul>
          </div>
        ) : null}

        {/* os prazos */}
        <div className="space-y-3 p-4 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className={TITULO_DE_PARTE}>Inspeções e garantias</h3>
            {emDia ? <span className="text-xs text-muted-foreground">{emDia === 1 ? "1 prazo em dia" : `${emDia} prazos em dia`}</span> : null}
          </div>
          {porTratar.length ? (
            <ul className="space-y-2">
              {porTratar.slice(0, 8).map((p) => (
                <LinhaPrazo key={p.id} p={p} agir={equipa ? aoTratar : aoVerNo3d} acao={equipa ? "Abrir a ficha" : "Ver no 3D"} />
              ))}
            </ul>
          ) : (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              {prazos.length
                ? "Nenhuma inspeção vencida nem garantia a acabar."
                : equipa ? "Ainda não há inspeções nem garantias registadas. Registe-as na ficha de cada equipamento." : "Não há inspeções nem garantias por tratar."}
            </p>
          )}
          {porTratar.length > 8 ? <p className="text-xs text-muted-foreground">{`E mais ${porTratar.length - 8}.`}</p> : null}
        </div>
      </div>
    </section>
  );
}

function LinhaObjetivo({ o, aoVerNo3d, aoTratar, nomes }: {
  o: Objetivo; aoVerNo3d?: (id: string) => void; aoTratar?: (id: string) => void; nomes: readonly AtivoPrazo[];
}) {
  const alvo = o.porFazer[0];
  const ficha = o.id === "dados" || o.id === "inspecoes";
  const agir = alvo ? (ficha ? aoTratar : aoVerNo3d) : undefined;
  const nome = alvo ? nomes.find((a) => a.id === alvo)?.nome : undefined;
  const pct = Math.round((o.feitos / Math.max(1, o.alvo)) * 100);
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {o.feito
          ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
          : o.id === "saude90" ? <Target className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className={cn("text-sm font-medium leading-snug", o.feito && "text-muted-foreground line-through decoration-emerald-600/60")}>
            {o.texto}
            <span className="sr-only">{o.feito ? ". Cumprido." : `. ${o.feitos} de ${o.alvo}.`}</span>
          </p>
          <div className="flex items-center gap-2" aria-hidden="true">
            <span className="h-2 w-full max-w-48 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full transition-[width] duration-700", o.feito ? "bg-emerald-500" : "bg-primary")} style={{ width: `${pct}%` }} /></span>
            <span className="text-xs tabular-nums text-muted-foreground">{`${o.feitos} de ${o.alvo}`}</span>
          </div>
        </div>
      </div>
      {agir && alvo && !o.feito ? (
        <button
          type="button"
          onClick={() => agir(alvo)}
          className="ml-8 inline-flex min-h-11 items-center gap-1 self-start bms-mola rounded-full bg-secondary text-secondary-foreground px-4 text-left text-[13px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:ml-0 sm:self-center"
          aria-label={`${ficha ? "Tratar" : "Ver no 3D"}: ${nome ?? "o próximo"}`}
        >
          <span className="max-w-[14rem] truncate">{nome ? `${ficha ? "Tratar" : "Ver"} ${nome}` : ficha ? "Tratar" : "Ver no 3D"}</span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
}

function LinhaPrazo({ p, agir, acao }: { p: Prazo; agir?: (id: string) => void; acao: string }) {
  const grave = p.estado === "vencido";
  const Icone = p.tipo === "garantia" ? CalendarClock : grave ? ShieldAlert : ShieldCheck;
  const corpo = (
    <>
      <Icone className={cn("mt-0.5 h-4 w-4 shrink-0", grave ? "text-destructive" : "text-warning-text")} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium leading-snug">{p.nome}</span>
        <span className={cn("block break-words text-xs leading-snug", grave ? "font-semibold text-destructive" : "text-muted-foreground")}>{p.texto}</span>
      </span>
      {agir ? <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
    </>
  );
  return (
    <li className="rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4">
      {agir ? (
        <button
          type="button" onClick={() => agir(p.ativoId)} aria-label={`${p.nome}: ${p.texto}. ${acao}.`}
          className="flex min-h-11 w-full items-start gap-3 px-1 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
        >
          {corpo}
        </button>
      ) : <div className="flex min-h-11 items-start gap-3 px-1 py-2.5 sm:px-2">{corpo}</div>}
    </li>
  );
}
