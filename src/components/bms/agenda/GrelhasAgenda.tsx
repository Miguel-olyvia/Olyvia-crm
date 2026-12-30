// As duas grelhas da Agenda no computador: a semana (técnicos por dias) e o dia (linha do tempo). A linha «Por atribuir» fica sempre à vista,
// presa em cima, para se poder largar em qualquer técnico, mesmo no fundo da lista.
import { useState, type ReactNode } from "react";
import { UserRoundCog, UsersRound } from "lucide-react";
import type { NomesTarefas } from "@/hooks/bms/useTarefasBms";
import { NOME_ESTADO_TAREFA, type Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { Etiqueta } from "../pecas";
import { duracaoTexto, horaLisboa, ondeTexto, textoIntervalo, tituloDia } from "../tarefas/regrasTarefas";
import { useCartao, useCasa } from "./Arrastar";
import { CLASSES_ESTADO, HORA_FIM, HORA_INICIO, LINHA_POR_ATRIBUIR, cabecalhoCurto, colocarBloco, faixas, horasDaRegua } from "./regrasAgendaBms";
import { emCartoes, tituloSemNumero, type Cartao } from "./regrasTrabalhos";

export interface Linha { id: string; nome: string; detalhe: string }
export interface PropsGrelha {
  linhas: Linha[]; grelha: ReadonlyMap<string, Tarefa[]>; porEquipa: ReadonlyMap<string, readonly Tarefa[]>; ausencias: ReadonlyMap<string, "dia" | "parcial">; nomes: NomesTarefas; abrir: (id: string) => void;
  /** Trocar tudo o que este técnico tem por outro. */ substituir?: (pessoa: string) => void;
}

const FUNDO_POR_ATRIBUIR = "bg-[color-mix(in_srgb,hsl(var(--warning))_7%,hsl(var(--card)))]", FUNDO_HOJE = "bg-[color-mix(in_srgb,hsl(var(--primary))_5%,hsl(var(--card)))]";
/** Quantos cartões se veem antes de pedir o resto. */
const CABEM = { porAtribuir: 12, tecnico: 5, dia: 6 };
export const MAIS = "bms-mola min-h-11 rounded-2xl bg-card px-3 text-left text-[13px] font-bold text-primary shadow-sm";
const rotulo = (c: Cartao, onde: string) => {
  const t = c.tarefas[0]!;
  return [horaLisboa(t.inicio_previsto), tituloSemNumero(t.titulo), onde, c.lugares > 1 ? `${c.ocupados} de ${c.lugares} técnicos` : null, NOME_ESTADO_TAREFA[t.estado]].filter(Boolean).join(", ") + ". Abrir.";
};

/** «0 de 2» com o boneco, e com quem vai. */
export function Lugares({ cartao: c, className }: { cartao: Cartao; className?: string }) {
  if (c.lugares < 2) return null;
  return <span className={cn("flex items-center gap-1 font-bold", className)}><UsersRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{c.tarefas[0]!.tecnico_pessoa_id ? (c.outros.length ? `com ${c.outros.join(", ")}` : `${c.ocupados} de ${c.lugares}`) : `Vão ${c.ocupados} de ${c.lugares}`}</span></span>;
}

function CartaoSemana({ cartao: c, id, nomes, abrir }: { cartao: Cartao; id: string; nomes: NomesTarefas; abrir: (id: string) => void }) {
  const t = c.tarefas[0]!, { ref, ouvir, classe } = useCartao(id, c.tarefas), onde = nomes.edificio.get(t.edificio_id)?.nome ?? nomes.cliente.get(t.cliente_id) ?? "";
  return (
    <button ref={ref} type="button" {...ouvir} onClick={() => abrir(t.id)} aria-label={rotulo(c, onde)} title={ondeTexto(t, nomes)}
      className={cn("bms-mola block min-h-11 w-full select-none rounded-2xl px-3 py-1.5 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", CLASSES_ESTADO[t.estado], classe)}>
      <span className="block font-semibold">{horaLisboa(t.inicio_previsto)}</span>
      <span className="block truncate">{tituloSemNumero(t.titulo)}</span>
      <span className="block truncate opacity-80">{onde || NOME_ESTADO_TAREFA[t.estado]}</span>
      <Lugares cartao={c} className="mt-0.5" />
    </button>
  );
}

function CasaSemana({ linha, dia, hoje, lista, ausencia, porEquipa, nomes, abrir, className }: Pick<PropsGrelha, "porEquipa" | "nomes" | "abrir"> & { linha: Linha; dia: string; hoje: string; lista: Tarefa[]; ausencia?: "dia" | "parcial"; className?: string }) {
  const { setNodeRef, classe } = useCasa(linha.id, dia), [aberta, setAberta] = useState(false), sem = linha.id === LINHA_POR_ATRIBUIR;
  const todos = emCartoes(lista, porEquipa), cabem = sem ? CABEM.porAtribuir : CABEM.tecnico, vistos = aberta || todos.length <= cabem + 1 ? todos : todos.slice(0, cabem);
  return (
    <td ref={setNodeRef} className={cn("border-t border-border/60 p-1.5 align-top", dia === hoje && FUNDO_HOJE, className, classe)}>
      <div className={cn(sem && "max-h-60 overflow-y-auto overscroll-contain")}>
        {ausencia ? <span className="mb-1 block rounded-2xl bg-[hsl(var(--bms-rosa))] px-3 py-1.5 text-xs font-bold text-[hsl(var(--bms-rosa-t))]">{ausencia === "dia" ? "Ausente" : "Ausente parte do dia"}</span> : null}
        {todos.length === 0 ? <span className="sr-only">Sem tarefas</span> : (
          <ul className="space-y-1">
            {vistos.map((c) => <li key={c.chave}><CartaoSemana cartao={c} id={`${linha.id}|${c.chave}`} nomes={nomes} abrir={abrir} /></li>)}
            {vistos.length < todos.length ? <li><button type="button" onClick={() => setAberta(true)} aria-label={`Ver mais ${todos.length - vistos.length} de ${tituloDia(dia, hoje)}, ${linha.nome}`} className={cn(MAIS, "w-full")}>Mais {todos.length - vistos.length}</button></li> : null}
          </ul>
        )}
      </div>
    </td>
  );
}

function NomeDaLinha({ linha: l, tarefas, substituir }: { linha: Linha; tarefas: Tarefa[]; substituir?: (id: string) => void }) {
  const sem = l.id === LINHA_POR_ATRIBUIR, min = tarefas.reduce((s, t) => s + t.duracao_min, 0);
  return (
    <div className="flex items-start gap-1">
      <div className="min-w-0 flex-1">
        <span className={cn("block break-words font-semibold", sem && "text-warning-text")}>{l.nome}</span>
        <span className="block text-xs text-muted-foreground">{l.detalhe}</span>
        {tarefas.length ? <span className="mt-0.5 block text-xs font-semibold">{tarefas.length === 1 ? "1 tarefa" : `${tarefas.length} tarefas`} · {duracaoTexto(min)}</span> : sem ? null : <span className="mt-0.5 block text-xs text-muted-foreground">Livre</span>}
      </div>
      {substituir && !sem && tarefas.length ? <button type="button" onClick={() => substituir(l.id)} aria-label={`Substituir ${l.nome}`} title="Substituir por outro técnico" className="bms-mola -mr-1.5 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"><UserRoundCog className="h-4 w-4" aria-hidden="true" /></button> : null}
    </div>
  );
}

export function GrelhaSemana({ dias, hoje, linhas, grelha, porEquipa, ausencias, nomes, abrir, verDia, substituir }: PropsGrelha & { dias: string[]; hoje: string; verDia: (d: string) => void }) {
  return (
    <table className="w-full min-w-[960px] table-fixed border-separate border-spacing-0 text-sm">
      <caption className="sr-only">Tarefas por técnico e por dia</caption>
      <thead>
        <tr>
          <th scope="col" className="sticky left-0 top-0 z-40 h-11 w-52 bg-card px-3 text-left"><Etiqueta>Técnico</Etiqueta></th>
          {dias.map((d) => (
            <th key={d} scope="col" className={cn("sticky top-0 z-30 h-11 p-0 text-left", d === hoje ? FUNDO_HOJE : "bg-card")}>
              <button type="button" onClick={() => verDia(d)} aria-label={`Ver o dia ${tituloDia(d, hoje)}`} className="block h-11 w-full px-3 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <span className={cn("text-[13px] font-semibold", d === hoje ? "text-primary" : "text-muted-foreground")}>{cabecalhoCurto(d)}{d === hoje ? " · Hoje" : ""}</span>
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => {
          const sem = l.id === LINHA_POR_ATRIBUIR, presa = sem ? cn("sticky top-11 z-20 shadow-[0_6px_10px_-8px_rgb(0_0_0/0.35)]", FUNDO_POR_ATRIBUIR) : "";
          return (
            <tr key={l.id}>
              <th scope="row" className={cn("sticky left-0 border-t border-border/60 p-3 text-left align-top font-normal", sem ? cn("top-11 z-30 shadow-[0_6px_10px_-8px_rgb(0_0_0/0.35)]", FUNDO_POR_ATRIBUIR) : "z-10 bg-card")}>
                <NomeDaLinha linha={l} tarefas={dias.flatMap((d) => grelha.get(`${l.id}|${d}`) ?? [])} substituir={substituir} />
              </th>
              {dias.map((d) => <CasaSemana key={d} linha={l} dia={d} hoje={hoje} lista={grelha.get(`${l.id}|${d}`) ?? []} ausencia={ausencias.get(`${l.id}|${d}`)} porEquipa={porEquipa} nomes={nomes} abrir={abrir} className={presa} />)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const ALTURA_FAIXA = 48; // px: o bloco tem 44 px de altura e 4 px de folga
const TOTAL_HORAS = HORA_FIM - HORA_INICIO;

function BlocoDia({ cartao: c, id, estilo, cortes, nomes, abrir }: { cartao: Cartao; id: string; estilo: React.CSSProperties; cortes: string; nomes: NomesTarefas; abrir: (id: string) => void }) {
  const t = c.tarefas[0]!, { ref, ouvir, classe } = useCartao(id, c.tarefas);
  return (
    <button ref={ref} type="button" {...ouvir} onClick={() => abrir(t.id)} aria-label={`${textoIntervalo(t)}, ${rotulo(c, ondeTexto(t, nomes))}`} title={`${textoIntervalo(t)} · ${tituloSemNumero(t.titulo)} · ${ondeTexto(t, nomes)}`}
      className={cn("absolute h-11 select-none overflow-hidden rounded-2xl px-3 text-left text-xs focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", CLASSES_ESTADO[t.estado], cortes, classe)} style={estilo}>
      <span className="block truncate font-semibold">{horaLisboa(t.inicio_previsto)} · {tituloSemNumero(t.titulo)}</span>
      {c.lugares > 1 ? <Lugares cartao={c} /> : <span className="block truncate opacity-80">{nomes.edificio.get(t.edificio_id)?.nome ?? NOME_ESTADO_TAREFA[t.estado]} · {duracaoTexto(t.duracao_min)}</span>}
    </button>
  );
}

function LinhaDia({ linha: l, dia, lista, porEquipa, ausencia, nomes, abrir, substituir }: Pick<PropsGrelha, "porEquipa" | "nomes" | "abrir" | "substituir"> & { linha: Linha; dia: string; lista: Tarefa[]; ausencia?: "dia" | "parcial" }) {
  const { setNodeRef, classe } = useCasa(l.id, dia), [aberta, setAberta] = useState(false), sem = l.id === LINHA_POR_ATRIBUIR;
  const cartoes = emCartoes(lista, porEquipa), { faixa, total } = faixas(cartoes.map((c) => c.tarefas[0]!)), tudo = aberta || total <= CABEM.dia + 1, nFaixas = tudo ? total : CABEM.dia;
  const de = (c: Cartao) => faixa.get(c.tarefas[0]!.id) ?? 0, escondidas = tudo ? 0 : cartoes.filter((c) => de(c) >= nFaixas).length, fora = lista.filter((t) => !colocarBloco(t, dia)).length;
  return (
    <div className={cn("grid grid-cols-[13rem_minmax(0,1fr)] border-t border-border/60", sem && cn("sticky top-11 z-20 max-h-[22rem] overflow-y-auto shadow-[0_6px_10px_-8px_rgb(0_0_0/0.35)]", FUNDO_POR_ATRIBUIR))}>
      <div className="p-3">
        <NomeDaLinha linha={l} tarefas={lista} substituir={substituir} />
        {ausencia ? <p className="mt-1 text-xs font-bold text-destructive">{ausencia === "dia" ? "Ausente" : "Ausente parte do dia"}</p> : null}
        {fora ? <p className="mt-1 text-xs text-muted-foreground">{fora === 1 ? "1 tarefa" : `${fora} tarefas`} fora das {String(HORA_INICIO).padStart(2, "0")}:00 às {HORA_FIM}:00</p> : null}
        {escondidas ? <button type="button" onClick={() => setAberta(true)} aria-label={`Ver mais ${escondidas}, ${l.nome}`} className={cn(MAIS, "mt-2")}>Mais {escondidas}</button> : null}
      </div>
      <div ref={setNodeRef} className={cn("relative", classe)} style={{ minHeight: `${nFaixas * ALTURA_FAIXA + 8}px` }}>
        {horasDaRegua(1).map((h) => <span key={h} aria-hidden="true" className="absolute inset-y-0 w-px bg-border" style={{ left: `${((h - HORA_INICIO) / TOTAL_HORAS) * 100}%` }} />)}
        {lista.length === 0 ? <span className="sr-only">Sem tarefas neste dia</span> : null}
        {cartoes.map((c) => {
          const b = colocarBloco(c.tarefas[0]!, dia);
          if (!b || de(c) >= nFaixas) return null;
          return <BlocoDia key={c.chave} cartao={c} id={`${l.id}|${c.chave}`} nomes={nomes} abrir={abrir} cortes={cn(b.cortadaAntes && "rounded-l-none", b.cortadaDepois && "rounded-r-none")} estilo={{ left: `${b.esquerda}%`, width: `${b.largura}%`, top: `${4 + de(c) * ALTURA_FAIXA}px` }} />;
        })}
      </div>
    </div>
  );
}

export function LinhaDoTempo({ dia, linhas, grelha, porEquipa, ausencias, nomes, abrir, substituir }: PropsGrelha & { dia: string }): ReactNode {
  return (
    <div className="min-w-[960px]">
      <div className="sticky top-0 z-30 grid grid-cols-[13rem_minmax(0,1fr)] bg-card">
        <div className="flex h-11 items-center px-3"><Etiqueta>Técnico</Etiqueta></div>
        <div className="relative h-11" data-regua="" aria-hidden="true">
          {horasDaRegua(1).map((h) => <span key={h} className="absolute top-3 -translate-x-1/2 text-xs font-semibold text-muted-foreground first:translate-x-0 last:-translate-x-full" style={{ left: `${((h - HORA_INICIO) / TOTAL_HORAS) * 100}%` }}>{String(h).padStart(2, "0")}:00</span>)}
        </div>
      </div>
      {linhas.map((l) => <LinhaDia key={l.id} linha={l} dia={dia} lista={grelha.get(`${l.id}|${dia}`) ?? []} porEquipa={porEquipa} ausencia={ausencias.get(`${l.id}|${dia}`)} nomes={nomes} abrir={abrir} substituir={substituir} />)}
    </div>
  );
}
