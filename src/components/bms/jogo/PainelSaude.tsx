// BMLar Beta (18/12/2026): o painel da saúde do edifício (especificação, secção 20.5, pontos B a F). Aparece à equipa (ficha do
// edifício) e ao cliente (portal). Mostra o número (0 a 100) num anel que enche, as estrelas, as três partes, a sequência de
// semanas, a linha dos últimos 30 dias, as sugestões «+X pontos» e as conquistas. Quando uma conquista passa a ganha (comparada
// com o que este aparelho já tinha visto), toca um som curto e caem confetes. Nunca abre janelas.
// Vista do cliente: na segunda pessoa formal, sem preços nem linguagem interna. Vista da equipa: mais densa, com as contagens e a
// saúde por piso.
import { useEffect, useRef, useState } from "react";
import {
  Building2, CalendarCheck, ChevronRight, ClipboardList, Eye, Flame, MapPin, ShieldCheck, Sparkles, Trophy, Wrench, Zap, type LucideIcon,
} from "lucide-react";
import { useSaudeDoEdificio } from "@/hooks/bms/useSaudeBms";
import { cn } from "@/lib/utils";
import { ErroLeitura, Etiqueta } from "../pecas";
import { Festa, useFesta } from "./Festa";
import { conquistasNovas, faixaSaude, lerGuardadas, NOME_FAIXA, textoSequencia } from "./regrasLiga";
import { PESOS_SAUDE, PISO_SEM_NOME, type Conquista, type SaudeEdificio, type Sugestao, type TipoSugestao } from "./regrasSaude";
import { AnelSaude, BarraParte, COR_FAIXA, EsqueletoSaude, EstrelasFixas, IconeFaixa, LinhaHistorico } from "./saudePecas";
import { tocar } from "./som";

export { MedalhaSaude } from "./saudePecas";

type Vista = "equipa" | "cliente";

/** As etiquetas que fazem de título de uma parte do painel: o aspeto da `Etiqueta`, mas num título a sério (h3). */
const TITULO_DE_PARTE = "text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground";

const ICONE_CONQUISTA: Record<string, LucideIcon> = {
  edificio_completo: Building2,
  olho_atento: Eye,
  tudo_em_dia: CalendarCheck,
  sem_avarias_criticas: ShieldCheck,
  resposta_rapida: Zap,
  casa_arrumada: Sparkles,
  primeira_semana_90: Flame,
};
const ICONE_SUGESTAO: Record<TipoSugestao, LucideIcon> = { rotina: CalendarCheck, problema: Wrench, lugar: MapPin, dados: ClipboardList };

const TEXTOS = {
  equipa: {
    titulo: "Saúde do edifício",
    partes: {
      emDia: "Rotinas feitas a tempo, pesadas pela criticidade.",
      problemas: "Avarias por resolver: pesam mais as antigas e as críticas. Reportar não tira pontos.",
      inventario: "Ativos com lugar no 3D e com os dados essenciais.",
    },
    sugestoes: "O que mais sobe a saúde",
    semSugestoes: "Nada a sugerir: está tudo em ordem.",
    conquistas: "Conquistas do cliente",
    vazio: "Este edifício ainda não tem ativos. Comece pelo levantamento: cada equipamento, espaço e posto registado entra na saúde.",
  },
  cliente: {
    titulo: "A saúde do seu edifício",
    partes: {
      emDia: "Os serviços feitos dentro do prazo.",
      problemas: "O que ainda está por resolver. Reportar um problema nunca lhe tira pontos.",
      inventario: "O seu edifício registado e com tudo no sítio.",
    },
    sugestoes: "Como subir a saúde",
    semSugestoes: "Está tudo em ordem. Obrigado por cuidar do seu edifício.",
    conquistas: "As suas conquistas",
    vazio: "Estamos a preparar o seu edifício. Quando a BMG Services registar os equipamentos e os espaços, a saúde aparece aqui.",
  },
} as const;

const chaveGuardadas = (edificioId: string) => `bmg-saude-conquistas:${edificioId}`;

function lerLocal(chave: string): string | null {
  try {
    return window.localStorage.getItem(chave);
  } catch {
    return null;
  }
}
function guardarLocal(chave: string, valor: string[]) {
  try {
    window.localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // sem localStorage (modo privado): fica só a memória desta sessão
  }
}

/**
 * Festeja as conquistas que passaram a ganhas desde a última vez que este aparelho viu o edifício. Na primeira visita só guarda.
 * Devolve as conquistas novas (para a faixa «Nova conquista»).
 */
function useConquistasNovas(edificioId: string, conquistas: readonly Conquista[] | undefined, festejar: () => void): Conquista[] {
  const memoria = useRef<Record<string, string[]>>({});
  const [novas, setNovas] = useState<Conquista[]>([]);
  useEffect(() => {
    setNovas([]);
  }, [edificioId]);
  useEffect(() => {
    if (!conquistas) return;
    const chave = chaveGuardadas(edificioId);
    const guardadas = memoria.current[chave] ?? lerGuardadas(lerLocal(chave));
    const r = conquistasNovas(guardadas, conquistas);
    memoria.current[chave] = r.guardar;
    guardarLocal(chave, r.guardar);
    if (r.novas.length) {
      setNovas(r.novas);
      tocar("conquista");
      festejar();
    }
  }, [edificioId, conquistas, festejar]);
  return novas;
}

export function PainelSaude({ edificioId, vista, aoEscolherAtivo, aoPedir, className }: {
  edificioId: string;
  vista: Vista;
  aoEscolherAtivo?: (ativoId: string) => void;
  /** Só na vista do cliente: o botão «Pedir» das sugestões de rotina (abre o pedido da secção 9.1, sem preço). */
  aoPedir?: (s: Sugestao) => void;
  className?: string;
}) {
  const { saude, isLoading, error, parcial, semPedidos } = useSaudeDoEdificio(edificioId);
  const { quando, festejar } = useFesta();
  // com dados parciais não se festeja nem se guarda nada: uma conquista «ganha» por faltarem dados não é verdadeira
  const novas = useConquistasNovas(edificioId, parcial ? undefined : saude?.conquistas, festejar);
  const notas = [parcial, vista === "equipa" && semPedidos ? "Os pedidos do cliente não entram nesta conta: só a BMG Services os vê. Os problemas contam pelo estado dos equipamentos." : null].filter((x): x is string => !!x);
  const t = TEXTOS[vista];
  const tituloId = `saude-${edificioId}`;

  if (isLoading) return <EsqueletoSaude linhas={vista === "equipa" ? 5 : 3} />;
  if (error) return <ErroLeitura erro={error} />;
  if (!saude) return <></>;

  return (
    <section aria-labelledby={tituloId} className={cn("min-w-0 border border-border bg-card", className)}>
      <Festa quando={quando} />
      {notas.length ? (
        <div role="status" className="space-y-1 border-b border-border bg-background px-4 py-2 text-xs leading-relaxed text-muted-foreground sm:px-6">
          {notas.map((n) => <p key={n}>{n}</p>)}
        </div>
      ) : null}
      {saude.contagens.ativos === 0 ? (
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-6">
          <AnelSaude valor={saude.valor} tamanho={96} legenda="à espera" animar={false} />
          <div className="min-w-0 space-y-1">
            <h2 id={tituloId} className="text-xl font-semibold">{t.titulo}</h2>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">{t.vazio}</p>
          </div>
        </div>
      ) : (
        <Conteudo saude={saude} vista={vista} tituloId={tituloId} novas={novas} aoEscolherAtivo={aoEscolherAtivo} aoPedir={aoPedir} />
      )}
    </section>
  );
}

function Conteudo({ saude, vista, tituloId, novas, aoEscolherAtivo, aoPedir }: {
  saude: SaudeEdificio; vista: Vista; tituloId: string; novas: Conquista[];
  aoEscolherAtivo?: (ativoId: string) => void; aoPedir?: (s: Sugestao) => void;
}) {
  const t = TEXTOS[vista];
  const cliente = vista === "cliente";
  const faixa = faixaSaude(saude.valor);
  const c = saude.contagens;
  const ganhas = saude.conquistas.filter((x) => x.ganha).length;
  const pisos = Object.entries(saude.porPiso).sort(([a], [b]) => (a === PISO_SEM_NOME ? 1 : b === PISO_SEM_NOME ? -1 : a.localeCompare(b, "pt-PT", { numeric: true })));

  return (
    <div className="divide-y divide-border">
      {/* topo: o número, a faixa, as estrelas e a sequência */}
      <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-8">
        <div className="flex items-center gap-4 sm:gap-5">
          <AnelSaude valor={saude.valor} tamanho={128} />
          <div className="min-w-0 space-y-2">
            <Etiqueta>{cliente ? "Saúde" : "Saúde · 0 a 100"}</Etiqueta>
            <h2 id={tituloId} className="text-xl font-semibold leading-tight sm:text-2xl">{t.titulo}</h2>
            <p className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", COR_FAIXA[faixa].texto)}>
              <IconeFaixa faixa={faixa} className="h-4 w-4" />
              {NOME_FAIXA[faixa]}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <EstrelasFixas n={saude.estrelas} tamanho="h-5 w-5" />
              <span className="text-xs text-muted-foreground">{cliente ? "pela média dos últimos 30 dias" : "média de 30 dias"}</span>
            </div>
          </div>
        </div>
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Flame className={cn("h-4 w-4 shrink-0", saude.sequenciaSemanas > 0 ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
            {textoSequencia(saude.sequenciaSemanas, cliente)}
          </p>
          <LinhaHistorico pontos={saude.historico ?? []} titulo="Saúde nos últimos 30 dias" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
          <BarraParte rotulo="Em dia" peso={cliente ? undefined : `${PESOS_SAUDE.emDia} %`} valor={saude.partes.emDia} legenda={t.partes.emDia} />
          <BarraParte rotulo="Problemas" peso={cliente ? undefined : `${PESOS_SAUDE.problemas} %`} valor={saude.partes.problemas} legenda={t.partes.problemas} />
          <BarraParte rotulo="Inventário" peso={cliente ? undefined : `${PESOS_SAUDE.inventario} %`} valor={saude.partes.inventario} legenda={t.partes.inventario} />
        </div>
      </div>

      {/* sempre montado (vazio não se vê): o leitor de ecrã só lê o que muda numa zona que já lá estava */}
      <p role="status" className={novas.length ? "flex items-center gap-2 bg-primary/10 px-4 py-3 text-sm font-semibold text-foreground sm:px-6" : "sr-only"}>
        {novas.length ? (
          <>
            <Trophy className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{novas.length === 1 ? `Nova conquista: ${novas[0]!.nome}!` : `Novas conquistas: ${novas.map((n) => n.nome).join(", ")}!`}</span>
          </>
        ) : null}
      </p>

      {/* equipa: as contagens e a saúde por piso */}
      {!cliente ? (
        <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-2">
          <dl className="grid grid-cols-3 border-l border-t border-border sm:grid-cols-6 lg:grid-cols-3">
            {[
              { r: "Ativos", v: c.ativos, tom: "" },
              { r: "Verdes", v: c.verdes, tom: COR_FAIXA.boa.texto },
              { r: "Amarelos", v: c.amarelos, tom: "text-warning-text" },
              { r: "Vermelhos", v: c.vermelhos, tom: "text-destructive" },
              { r: "Sem rotina", v: c.semRotina, tom: "text-muted-foreground" },
              { r: "Problemas abertos", v: c.problemasAbertos, tom: c.problemasAbertos ? "text-destructive" : "" },
            ].map((k) => (
              <div key={k.r} className="border-b border-r border-border p-2.5">
                <dt className="text-[10px] font-semibold uppercase leading-tight tracking-[0.14em] text-muted-foreground">{k.r}</dt>
                <dd className={cn("bms-titulo mt-1 text-xl font-semibold tabular-nums", k.tom)}>{k.v}</dd>
              </div>
            ))}
          </dl>
          {pisos.length ? (
            <div className="min-w-0 space-y-2">
              <h3 className={TITULO_DE_PARTE}>Saúde por piso</h3>
              <ul className="space-y-1.5">
                {pisos.map(([piso, v]) => {
                  const f = faixaSaude(v);
                  return (
                    <li key={piso || "sem-piso"} className="grid grid-cols-[4.5rem_minmax(0,1fr)_3.25rem] items-center gap-2 text-sm">
                      <span className="truncate font-medium">{piso || "Sem piso"}</span>
                      <span className="h-2 border border-foreground/40 bg-border" aria-hidden="true">
                        <span className={cn("block h-full", COR_FAIXA[f].fundo)} style={{ width: `${v}%` }} />
                      </span>
                      <span className={cn("inline-flex items-center justify-end gap-1 font-semibold tabular-nums", COR_FAIXA[f].texto)}>
                        <IconeFaixa faixa={f} className="h-3.5 w-3.5" />
                        {v}
                        <span className="sr-only">{`, ${NOME_FAIXA[f].toLowerCase()}`}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* sugestões «+X pontos» */}
      <div className="space-y-3 p-4 sm:p-6">
        <h3 className={TITULO_DE_PARTE}>{t.sugestoes}</h3>
        {saude.sugestoes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.semSugestoes}</p>
        ) : (
          <ul className="border-t border-border">
            {saude.sugestoes.map((s) => (
              <LinhaSugestao key={s.id} s={s} cliente={cliente} aoEscolherAtivo={aoEscolherAtivo} aoPedir={aoPedir} />
            ))}
          </ul>
        )}
      </div>

      {/* conquistas */}
      <div className="space-y-3 p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className={TITULO_DE_PARTE}>{t.conquistas}</h3>
          <span className="text-xs text-muted-foreground">{`${ganhas} de ${saude.conquistas.length}`}</span>
        </div>
        <ul className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:grid-cols-4">
          {saude.conquistas.map((q) => <Medalhao key={q.id} c={q} nova={novas.some((n) => n.id === q.id)} />)}
        </ul>
      </div>
    </div>
  );
}

function LinhaSugestao({ s, cliente, aoEscolherAtivo, aoPedir }: {
  s: Sugestao; cliente: boolean; aoEscolherAtivo?: (ativoId: string) => void; aoPedir?: (s: Sugestao) => void;
}) {
  const Icone = ICONE_SUGESTAO[s.tipo];
  const tocavel = !!(s.ativoId && aoEscolherAtivo);
  const podePedir = cliente && !!aoPedir && s.tipo === "rotina" && s.id.startsWith("rotina:");
  const corpo = (
    <>
      <Icone className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words text-sm leading-snug">{s.texto}</span>
      {s.pontos > 0 ? (
        <span className="shrink-0 border border-primary/40 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-foreground">
          <span aria-hidden="true">+{s.pontos}</span>
          <span className="sr-only">mais {s.pontos} pontos</span>
        </span>
      ) : null}
      {tocavel ? <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
    </>
  );
  return (
    <li className="flex flex-col border-b border-border sm:flex-row sm:items-stretch">
      {tocavel ? (
        <button
          type="button"
          onClick={() => aoEscolherAtivo!(s.ativoId!)}
          className="flex min-h-11 min-w-0 flex-1 items-start gap-3 px-1 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
          aria-label={`${s.texto}${s.pontos > 0 ? ` Mais ${s.pontos} pontos.` : ""} Ver no 3D.`}
        >
          {corpo}
        </button>
      ) : (
        <div className="flex min-h-11 min-w-0 flex-1 items-start gap-3 px-1 py-3 sm:px-2">{corpo}</div>
      )}
      {podePedir ? (
        <button
          type="button"
          onClick={() => aoPedir!(s)}
          aria-label={`Pedir: ${s.texto}`}
          className="mb-2 inline-flex min-h-11 items-center justify-center gap-1 self-start border border-primary px-4 text-xs font-semibold uppercase tracking-[0.16em] text-foreground transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:my-2 sm:ml-2 sm:self-center"
        >
          Pedir
        </button>
      ) : null}
    </li>
  );
}

function Medalhao({ c, nova }: { c: Conquista; nova: boolean }) {
  const Icone = ICONE_CONQUISTA[c.id] ?? Trophy;
  const pct = Math.round(c.progresso * 100);
  return (
    <li
      className={cn(
        "flex min-w-0 items-start gap-3 border p-3",
        c.ganha ? "border-primary/50 bg-primary/5" : "border-border",
        nova && "motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-500",
      )}
    >
      <span
        className={cn("flex h-10 w-10 shrink-0 items-center justify-center", c.ganha ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}
        aria-hidden="true"
      >
        <Icone className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1 space-y-1">
        <span className={cn("block break-words text-sm font-semibold leading-tight", !c.ganha && "text-muted-foreground")}>
          {c.nome}
          <span className="sr-only">{c.ganha ? " (ganha)" : ` (por ganhar, ${pct} %)`}</span>
        </span>
        <span className="block break-words text-xs leading-snug text-muted-foreground">{c.descricao}</span>
        {c.ganha ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-foreground" aria-hidden="true">
            <Trophy className="h-3 w-3 text-primary" />
            Ganha
          </span>
        ) : pct > 0 ? (
          <span className="flex items-center gap-2" aria-hidden="true">
            <span className="h-1.5 flex-1 bg-border">
              <span className="block h-full bg-muted-foreground/60" style={{ width: `${pct}%` }} />
            </span>
            <span className="text-[11px] tabular-nums text-muted-foreground">{pct} %</span>
          </span>
        ) : null}
      </span>
    </li>
  );
}
