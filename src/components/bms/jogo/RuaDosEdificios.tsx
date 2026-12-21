// BMLar Beta (21/12/2026, fase E do plano 2.0): «a sua rua», para o cliente com mais de um edifício (especificação 20.5 J).
// Os edifícios dele lado a lado, desenhados com os seus andares, cada um com o anel da saúde por cima; o melhor e o que pede
// atenção marcados; por baixo, a comparação (quanto falta ao pior e o que mais lhe sobe a saúde) e as três partes de cada um.
// Nunca mostra edifícios de outros clientes: só os que recebe. A rua rola de lado dentro dela (a página não ganha scroll).
import { useEffect, useMemo, useRef } from "react";
import { ArrowRight, Trophy, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { NOME_FAIXA } from "./regrasLiga";
import { MAX_ANDARES_DESENHO, andaresDosEdificios, casasDaRua, compararCasas, textoDaRua, type CasaDaRua } from "./regrasBairro";
import type { SaudeEdificio } from "./regrasSaude";
import { AnelSaude, COR_FAIXA, EstrelasFixas } from "./saudePecas";

/** As cores das fachadas (sempre a mesma para o mesmo edifício). */
const FACHADAS = ["#E9DCC7", "#D9B8A0", "#C9D6E3", "#D7E3CF", "#EAD9A8", "#D8CFE3", "#E4C9C0"];
const ANDAR = 20, LARGURA = 96;

const semente = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Um prédio simples, original: corpo, cornija, janelas (acesas ou não, sempre as mesmas) e a porta no rés-do-chão. */
function Predio({ casa }: { casa: CasaDaRua }) {
  const n = Math.min(MAX_ANDARES_DESENHO, Math.max(1, casa.andares));
  const h = n * ANDAR + 10, s = semente(casa.id);
  const cor = FACHADAS[s % FACHADAS.length]!;
  const janelas: JSX.Element[] = [];
  for (let a = 0; a < n; a++) {
    const y = 8 + (n - 1 - a) * ANDAR + 3;
    for (let k = 0; k < 3; k++) {
      if (a === 0 && k === 1) continue; // a porta
      const acesa = ((s >>> ((a * 3 + k) % 24)) & 3) === 0;
      janelas.push(<rect key={`${a}-${k}`} x={12 + k * 28} y={y} width={16} height={ANDAR - 8} fill={acesa ? "#F5D77A" : "#5B6B7D"} opacity={acesa ? 1 : 0.85} />);
    }
  }
  return (
    <svg viewBox={`0 0 ${LARGURA} ${h}`} width={LARGURA} height={h} aria-hidden="true" className="block">
      <rect x={4} y={6} width={LARGURA - 8} height={h - 6} fill={cor} stroke="rgba(0,0,0,0.25)" />
      <rect x={1} y={2} width={LARGURA - 2} height={5} fill="rgba(0,0,0,0.28)" />
      {janelas}
      <rect x={39} y={h - ANDAR + 3} width={18} height={ANDAR - 3} fill="#7A5236" />
      {casa.andares > MAX_ANDARES_DESENHO ? <text x={LARGURA / 2} y={20} textAnchor="middle" fontSize={9} fontWeight={700} fill="#1E293B">{casa.andares} pisos</text> : null}
    </svg>
  );
}

function Casa({ casa, aoAbrir }: { casa: CasaDaRua; aoAbrir: (id: string) => void }) {
  const faixa = casa.faixa;
  const descricao = casa.valor == null
    ? `${casa.nome}: ainda sem saúde calculada. Abrir.`
    : `${casa.nome}: saúde ${casa.valor} de 100, ${NOME_FAIXA[faixa!].toLowerCase()}${casa.problemas ? `, ${casa.problemas} ${casa.problemas === 1 ? "problema aberto" : "problemas abertos"}` : ""}${casa.destaque === "melhor" ? ", o melhor dos seus edifícios" : casa.destaque === "atencao" ? ", o que pede mais atenção" : ""}. Abrir.`;
  return (
    <li className="flex shrink-0" data-destaque={casa.destaque ?? undefined}>
      <button
        type="button" aria-label={descricao} onClick={() => aoAbrir(casa.id)}
        className="group flex w-28 flex-col items-center gap-1.5 px-1 pb-0 pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* o destaque (sempre com texto, nunca só a cor) */}
        <span className={cn(
          "inline-flex h-6 items-center gap-1 px-1.5 text-[11px] font-semibold",
          casa.destaque === "melhor" ? "bg-success/15 text-[hsl(152_60%_26%)] dark:text-success" : casa.destaque === "atencao" ? "bg-destructive/10 text-destructive" : "invisible",
        )} aria-hidden="true">
          {casa.destaque === "melhor" ? <><Trophy className="h-3.5 w-3.5" />O melhor</> : <><TriangleAlert className="h-3.5 w-3.5" />Pede atenção</>}
        </span>
        <span className="relative" aria-hidden="true">
          {casa.valor == null
            ? <span className="grid h-14 w-14 place-items-center rounded-full border-4 border-dashed border-border text-sm text-muted-foreground">—</span>
            : <AnelSaude valor={casa.valor} tamanho={56} espessura={6} />}
          {casa.problemas ? (
            <span className="absolute -right-2 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">{casa.problemas}</span>
          ) : null}
        </span>
        <span className="w-full break-words text-center text-xs font-semibold leading-tight">{casa.nome}</span>
        {/* o fio do balão até ao telhado */}
        <span className="h-2 w-px bg-border" aria-hidden="true" />
        <span className="transition-transform group-hover:-translate-y-0.5 motion-reduce:transition-none"><Predio casa={casa} /></span>
      </button>
    </li>
  );
}

/** A barra pequena de uma parte da saúde (com o número escrito: nunca só a cor). */
function MiniParte({ rotulo, valor }: { rotulo: string; valor: number }) {
  const v = Math.round(Math.max(0, Math.min(100, valor)));
  const f = v >= 80 ? "boa" : v >= 60 ? "atencao" : "fraca";
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-1 text-[11px]">
        <span className="truncate text-muted-foreground">{rotulo}</span>
        <span className="font-semibold tabular-nums">{v}</span>
      </div>
      <div className="mt-0.5 h-1.5 bg-muted" role="img" aria-label={`${rotulo}: ${v} de 100`}>
        <div className={cn("h-full", COR_FAIXA[f].fundo)} style={{ width: `${v}%` }} />
      </div>
    </div>
  );
}

export function RuaDosEdificios({ edificios, ativos, saudes, aLer, aoAbrir, className }: {
  edificios: readonly { id: string; nome: string; longitude?: number | null }[];
  ativos: readonly { edificio_id: string; piso: string | null }[];
  saudes: ReadonlyMap<string, SaudeEdificio>;
  aLer: boolean;
  aoAbrir: (id: string) => void;
  className?: string;
}) {
  const andares = useMemo(() => andaresDosEdificios(ativos), [ativos]);
  const casas = useMemo(() => casasDaRua(edificios, saudes, andares), [edificios, saudes, andares]);
  const comp = useMemo(() => compararCasas(casas), [casas]);
  const comSaude = casas.filter((c) => c.valor != null);
  // num ecrã estreito a rua rola de lado: abre com o que pede atenção ao centro (senão ficava cortado na ponta)
  const rua = useRef<HTMLDivElement>(null);
  const alvo = comp?.pior.id ?? null;
  useEffect(() => {
    const r = rua.current, el = r?.querySelector<HTMLElement>('[data-destaque="atencao"]');
    if (!r || !el || r.scrollWidth <= r.clientWidth) return;
    r.scrollLeft = Math.max(0, el.offsetLeft - (r.clientWidth - el.offsetWidth) / 2);
  }, [alvo]);
  return (
    <section aria-labelledby="titulo-rua" className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-foreground pb-2">
        <h2 id="titulo-rua" className="text-xl font-semibold">A sua rua</h2>
        <span className="text-sm text-muted-foreground">{aLer ? "A calcular a saúde…" : textoDaRua(casas)}</span>
      </div>

      <div className="relative border border-border bg-[linear-gradient(180deg,hsl(var(--primary)/0.07),transparent_70%)]">
        <div ref={rua} className="relative overflow-x-auto overscroll-x-contain">
          <ul className="mx-auto flex w-max items-end gap-3 px-4 pt-3" aria-label="Os seus edifícios, com a saúde de cada um">
            {casas.map((c) => <Casa key={c.id} casa={c} aoAbrir={aoAbrir} />)}
          </ul>
          {/* o passeio e a estrada */}
          <div className="h-2 min-w-full bg-[#CFC8BC] dark:bg-[#4A4740]" aria-hidden="true" />
          <div className="flex h-6 min-w-full items-center bg-[#5E6470] px-2" aria-hidden="true">
            <div className="h-0.5 w-full bg-[repeating-linear-gradient(90deg,#F4F1EA_0_18px,transparent_18px_34px)]" />
          </div>
        </div>
      </div>

      {comp ? (
        <div className="flex flex-col gap-3 border border-border bg-card p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{comp.texto}</p>
            {comp.pior.sugestao ? (
              <p className="text-sm text-muted-foreground">
                O que mais sobe em {comp.pior.nome}: <span className="font-semibold text-foreground">{comp.pior.sugestao.texto}</span>{" "}
                <span className={cn("font-semibold", COR_FAIXA.boa.texto)}>+{comp.pior.sugestao.pontos}</span>
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Abra-o para ver o que lhe falta.</p>
            )}
          </div>
          <button
            type="button" onClick={() => aoAbrir(comp.pior.id)}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 border border-foreground bg-foreground px-4 text-sm font-semibold text-background hover:bg-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Ver {comp.pior.nome}<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {comSaude.length >= 2 ? (
        <div className="border border-border">
          <p className="border-b border-border px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Lado a lado</p>
          <ul className="divide-y divide-border">
            {[...comSaude].sort((a, b) => a.valor! - b.valor!).map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => aoAbrir(c.id)} className="grid min-h-11 w-full gap-2 px-4 py-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:items-center sm:gap-6">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cn("w-8 shrink-0 text-right text-lg font-semibold tabular-nums", COR_FAIXA[c.faixa!].texto)}>{c.valor}</span>
                    <span className="min-w-0">
                      <span className="block break-words font-semibold">{c.nome}</span>
                      <EstrelasFixas n={c.estrelas} tamanho="h-3 w-3" />
                    </span>
                  </span>
                  <span className="grid grid-cols-3 gap-3">
                    <MiniParte rotulo="Em dia" valor={c.partes!.emDia} />
                    <MiniParte rotulo="Sem problemas" valor={c.partes!.problemas} />
                    <MiniParte rotulo="Inventário" valor={c.partes!.inventario} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
