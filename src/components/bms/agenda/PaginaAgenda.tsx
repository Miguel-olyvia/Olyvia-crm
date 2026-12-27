// BMLar Beta (18/12/2026): a Agenda por técnico e por dia (especificação, secções 11.1, 4.2 e 4.3).
// Na BMG Services: os técnicos das três subempresas (filtro por empresa) e uma linha «Por atribuir» no topo; tocar numa tarefa abre o
// detalhe com a ligação para atribuir ou mudar o técnico. Numa subempresa: só os seus técnicos, só para ver (sem atribuir).
// Vista semana (linhas = técnicos, colunas = 7 dias) e vista dia (linha do tempo das 06:00 às 22:00). No telemóvel: lista do dia
// com seletor do dia, sem scroll horizontal da página.
// Endereço: ?vista=semana|dia&dia=YYYY-MM-DD&empresa=<id>&tarefa=<id>.
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useEscopoBms, useSubempresas } from "@/hooks/bms/useBms";
import { useProximaTarefa, useTarefas, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { useHojeLisboa, useNomesTarefas, useTarefa, type NomesTarefas } from "@/hooks/bms/useTarefasBms";
import { NOME_ESTADO_TAREFA, type EstadoTarefa, type Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoSecundario, CARTAO, Cabecalho, Campo, Carregando, ErroLeitura, Etiqueta, PAINEL, Pastilhas, Vazio } from "../pecas";
import { AvisoLeitura, CartaoTarefa, DadosTarefa } from "../tarefas/pecasTarefas";
import {
  diaLisboa, diaPorExtenso, duracaoTexto, ondeTexto, horaLisboa, instantesDosDias, nomeDiaSemana, podeMudarTecnico, somarDias, textoIntervalo, tituloDia,
} from "../tarefas/regrasTarefas";
import {
  CLASSES_ESTADO, HORA_FIM, HORA_INICIO, LINHA_POR_ATRIBUIR, cabecalhoCurto, colocarBloco, diasDaSemana, faixas, horasDaRegua, porLinhaEDia, tituloSemana,
} from "./regrasAgendaBms";

const ESTADOS_MAE: readonly EstadoTarefa[] = ["por_atribuir", "atribuida", "em_curso", "concluida"];
const ESTADOS_FILHA: readonly EstadoTarefa[] = ["atribuida", "em_curso", "concluida"];
const DIA_VALIDO = /^\d{4}-\d{2}-\d{2}$/;

interface Linha {
  id: string; // pessoa_id ou LINHA_POR_ATRIBUIR
  nome: string;
  detalhe: string;
}

export function PaginaAgenda() {
  const { pronto } = useEscopoBms();
  if (!pronto) return <Carregando />;
  return <Agenda />;
}

function Agenda() {
  const { ehMae } = useEscopoBms();
  const [params, setParams] = useSearchParams();
  const hoje = useHojeLisboa();
  const diaParam = params.get("dia");
  const dia = diaParam && DIA_VALIDO.test(diaParam) ? diaParam : hoje;
  const vista = params.get("vista") === "dia" ? "dia" : "semana";
  const empresa = ehMae ? params.get("empresa") ?? "" : "";
  const tarefaAberta = params.get("tarefa");
  const dias = useMemo(() => diasDaSemana(dia), [dia]);

  const mudar = (novos: Record<string, string | null>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(novos)) {
        if (v) n.set(k, v);
        else n.delete(k);
      }
      return n;
    });

  const janela = instantesDosDias(dias[0]!, somarDias(dias[6]!, 1));
  const { data: tarefas, isLoading, error } = useTarefas(
    { de: janela.de, ate: janela.ate, estados: ehMae ? ESTADOS_MAE : ESTADOS_FILHA },
    { refazerMs: 60_000 },
  );
  const { data: tecnicos, isLoading: aCarregarTecnicos, error: erroTecnicos } = useTecnicosBeta();
  const { data: empresas } = useSubempresas();
  const nomes = useNomesTarefas(tarefas ?? []);

  // As tarefas e as linhas visíveis (filtro por empresa na mãe). Uma subempresa nunca vê a linha «Por atribuir».
  const { visiveis, linhas } = useMemo(() => {
    const lista = (tarefas ?? []).filter((t) => {
      if (!ehMae && !t.tecnico_pessoa_id) return false;
      if (!empresa) return true;
      const tec = t.tecnico_pessoa_id ? (tecnicos ?? []).find((x) => x.pessoa_id === t.tecnico_pessoa_id) : null;
      return (tec?.empresa_id ?? t.empresa_responsavel_id) === empresa;
    });
    const ls: Linha[] = [];
    if (ehMae) ls.push({ id: LINHA_POR_ATRIBUIR, nome: "Por atribuir", detalhe: "Tarefas sem técnico" });
    for (const t of tecnicos ?? []) {
      if (empresa && t.empresa_id !== empresa) continue;
      ls.push({ id: t.pessoa_id, nome: t.nome, detalhe: [t.empresa_nome, t.subcontratado ? "Subcontratado" : null].filter(Boolean).join(" · ") });
    }
    // Tarefas de alguém que já não vem na lista de técnicos (por exemplo, saiu da empresa): fica com uma linha própria.
    const conhecidas = new Set(ls.map((l) => l.id));
    for (const t of lista) {
      if (t.tecnico_pessoa_id && !conhecidas.has(t.tecnico_pessoa_id)) {
        conhecidas.add(t.tecnico_pessoa_id);
        ls.push({ id: t.tecnico_pessoa_id, nome: t.tecnico_nome ?? "Técnico", detalhe: "Já não está na lista de técnicos" });
      }
    }
    return { visiveis: lista, linhas: ls };
  }, [tarefas, tecnicos, empresa, ehMae]);

  const grelha = useMemo(() => porLinhaEDia(visiveis, dias), [visiveis, dias]);
  const passo = vista === "dia" ? 1 : 7;
  const proxima = useProximaTarefa({ de: janela.ate, estados: ehMae ? ESTADOS_MAE : ESTADOS_FILHA, empresa: empresa || undefined, ativo: !!tarefas && !visiveis.length }).data;
  const diaProximo = !isLoading && !visiveis.length && proxima ? diaLisboa(proxima.inicio_previsto) : null;

  return (
    <div className="space-y-6">
      <Cabecalho
        titulo="Agenda"
        descricao={
          ehMae
            ? "Quem está onde. Toca numa tarefa para ver ou trocar o técnico."
            : "As tarefas dos técnicos desta empresa. Quem as atribui é a BMG Services."
        }
      />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="icon" className="bms-mola h-11 w-11 rounded-full bg-card shadow-cartao" aria-label={vista === "dia" ? "Dia anterior" : "Semana anterior"}
            onClick={() => mudar({ dia: somarDias(dia, -passo) })}>
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" className="bms-mola h-11 rounded-full bg-card px-5 text-sm font-bold shadow-cartao"
            onClick={() => mudar({ dia: null })} disabled={dia === hoje}>
            Hoje
          </Button>
          <Button type="button" variant="outline" size="icon" className="bms-mola h-11 w-11 rounded-full bg-card shadow-cartao" aria-label={vista === "dia" ? "Dia seguinte" : "Semana seguinte"}
            onClick={() => mudar({ dia: somarDias(dia, passo) })}>
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </Button>
          <h2 className="ml-1 text-lg font-semibold" aria-live="polite">
            <span className="lg:hidden">{tituloDia(dia, hoje)}</span>
            <span className="hidden lg:inline">{vista === "dia" ? tituloDia(dia, hoje) : tituloSemana(dias)}</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Pastilhas rotulo="Vista" valor={vista} aoMudar={(v) => mudar({ vista: v === "semana" ? null : v })} opcoes={[{ id: "semana", nome: "Semana" }, { id: "dia", nome: "Dia" }]} className="hidden lg:flex" />
          {ehMae ? (
            <Campo id="agenda-empresa" rotulo="Empresa" className="w-full sm:w-64">
              <NativeSelect id="agenda-empresa" value={empresa || "todas"} onValueChange={(v) => mudar({ empresa: v === "todas" ? null : v })}
                options={[{ value: "todas", label: "As três empresas" }, ...(empresas ?? []).map((e) => ({ value: e.id, label: e.nome }))]}
                className="h-11" />
            </Campo>
          ) : null}
        </div>
      </div>

      {isLoading || aCarregarTecnicos ? <Carregando texto="A carregar a agenda…" /> : error ? <ErroLeitura erro={error} /> : erroTecnicos ? <ErroLeitura erro={erroTecnicos} /> : linhas.length === 0 ? (
        <Vazio titulo="Ainda não há técnicos." texto="Os técnicos são as pessoas ativas com a função de técnico, no RH de cada empresa." />
      ) : (
        <>
          <AvisoLeitura erro={nomes.erro} texto="Não foi possível ler todos os nomes: algumas tarefas aparecem sem cliente, edifício ou ativo." />
          {diaProximo ? (
            <div className={cn(CARTAO, "bms-entra flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between")}>
              <p className="text-[15px]"><b className="block text-base">Nada marcado nesta semana</b>O trabalho seguinte é {nomeDiaSemana(diaProximo).toLowerCase()}, {diaPorExtenso(diaProximo)}.</p>
              <BotaoSecundario type="button" className="shrink-0" onClick={() => mudar({ dia: diaProximo })}>Ir para esse dia<ArrowRight className="h-4 w-4" aria-hidden="true" /></BotaoSecundario>
            </div>
          ) : null}
          <Legenda />
          {/* Telemóvel e ecrãs estreitos: um dia de cada vez */}
          <div className="lg:hidden">
            <ListaDoDia key={dia} dias={dias} dia={dia} hoje={hoje} linhas={linhas} grelha={grelha} nomes={nomes}
              escolherDia={(d) => mudar({ dia: d })} abrir={(id) => mudar({ tarefa: id })} />
          </div>
          <div className="hidden lg:block">
            {vista === "semana" ? (
              <GrelhaSemana dias={dias} hoje={hoje} linhas={linhas} grelha={grelha} nomes={nomes} abrir={(id) => mudar({ tarefa: id })}
                verDia={(d) => mudar({ dia: d, vista: "dia" })} />
            ) : (
              <LinhaDoTempo key={dia} dia={dia} linhas={linhas} grelha={grelha} nomes={nomes} abrir={(id) => mudar({ tarefa: id })} />
            )}
          </div>
        </>
      )}

      {tarefaAberta ? <DetalheAgenda id={tarefaAberta} ehMae={ehMae} fechar={() => mudar({ tarefa: null })} /> : null}
    </div>
  );
}

function Legenda() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs" aria-label="Legenda dos estados">
      {(["por_atribuir", "atribuida", "em_curso", "concluida"] as const).map((e) => (
        <li key={e} className="flex items-center gap-2">
          <span className={cn("inline-block h-3 w-5 rounded-full", CLASSES_ESTADO[e])} aria-hidden="true" />
          {NOME_ESTADO_TAREFA[e]}
        </li>
      ))}
    </ul>
  );
}

/** O texto acessível de um bloco: hora, título, estado. */
const rotuloBloco = (t: Tarefa) => `${horaLisboa(t.inicio_previsto)}, ${t.titulo}, ${NOME_ESTADO_TAREFA[t.estado]}. Abrir o detalhe.`;

/** Quantas se veem antes de pedir o resto: numa célula da semana, nas faixas do dia e na lista do telemóvel. */
const CABEM = { semana: 4, dia: 6, lista: 8 };
const MAIS = "bms-mola min-h-11 rounded-2xl bg-card px-3 text-left text-[13px] font-bold text-primary shadow-sm";

function GrelhaSemana({ dias, hoje, linhas, grelha, nomes, abrir, verDia }: {
  dias: string[]; hoje: string; linhas: Linha[]; grelha: Map<string, Tarefa[]>; nomes: NomesTarefas; abrir: (id: string) => void; verDia: (d: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-[1.75rem] bg-card shadow-cartao">
      <table className="w-full min-w-[960px] table-fixed border-collapse text-sm">
        <caption className="sr-only">Tarefas por técnico e por dia</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-52 bg-card p-3 text-left">
              <Etiqueta>Técnico</Etiqueta>
            </th>
            {dias.map((d) => (
              <th key={d} scope="col" className={cn("p-0 text-left", d === hoje && "bg-primary/5")}>
                <button type="button" onClick={() => verDia(d)} aria-label={`Ver o dia ${tituloDia(d, hoje)}`}
                  className="block min-h-11 w-full p-3 text-left hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <span className={cn("text-[13px] font-semibold", d === hoje ? "text-primary" : "text-muted-foreground")}>
                    {cabecalhoCurto(d)}{d === hoje ? " · Hoje" : ""}
                  </span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.id} className={cn(l.id === LINHA_POR_ATRIBUIR && "bg-warning/5")}>
              <th scope="row" className="sticky left-0 z-10 bg-card p-3 text-left align-top font-normal">
                <span className={cn("block break-words font-semibold", l.id === LINHA_POR_ATRIBUIR && "text-warning-text")}>{l.nome}</span>
                <span className="block text-xs text-muted-foreground">{l.detalhe}</span>
              </th>
              {dias.map((d) => {
                const lista = grelha.get(`${l.id}|${d}`) ?? [], vistas = lista.length > CABEM.semana + 1 ? lista.slice(0, CABEM.semana) : lista;
                return (
                  <td key={d} className={cn("border-t border-border/60 p-1.5 align-top", d === hoje && "bg-primary/5")}>
                    {lista.length === 0 ? <span className="sr-only">Sem tarefas</span> : (
                      <ul className="space-y-1">
                        {vistas.map((t) => (
                          <li key={t.id}>
                            <button type="button" onClick={() => abrir(t.id)} aria-label={rotuloBloco(t)}
                              className={cn("block min-h-11 w-full rounded-2xl px-3 py-1.5 text-left text-xs bms-mola", CLASSES_ESTADO[t.estado])}>
                              <span className="block font-semibold">{horaLisboa(t.inicio_previsto)}</span>
                              <span className="block truncate">{t.titulo}</span>
                              <span className="block truncate text-xs opacity-80">{nomes.edificio.get(t.edificio_id)?.nome ?? NOME_ESTADO_TAREFA[t.estado]}</span>
                            </button>
                          </li>
                        ))}
                        {vistas.length < lista.length ? <li><button type="button" onClick={() => verDia(d)} aria-label={`Ver mais ${lista.length - vistas.length} de ${tituloDia(d, hoje)}, ${l.nome}`} className={cn(MAIS, "w-full")}>Mais {lista.length - vistas.length}</button></li> : null}
                      </ul>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ALTURA_FAIXA = 48; // px: o bloco tem 44 px de altura e 4 px de folga

function LinhaDoTempo({ dia, linhas, grelha, nomes, abrir }: {
  dia: string; linhas: Linha[]; grelha: Map<string, Tarefa[]>; nomes: NomesTarefas; abrir: (id: string) => void;
}) {
  const horas = horasDaRegua(1);
  const total = HORA_FIM - HORA_INICIO, [abertas, setAbertas] = useState<ReadonlySet<string>>(new Set());
  return (
    <div className="overflow-x-auto rounded-[1.75rem] bg-card shadow-cartao">
      <div className="min-w-[960px]">
        <div className="grid grid-cols-[13rem_minmax(0,1fr)]">
          <div className="p-3"><Etiqueta>Técnico</Etiqueta></div>
          <div className="relative h-11" aria-hidden="true">
            {horas.map((h) => (
              <span key={h} className="absolute top-3 -translate-x-1/2 text-xs font-semibold text-muted-foreground first:translate-x-0 last:-translate-x-full"
                style={{ left: `${((h - HORA_INICIO) / total) * 100}%` }}>
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
          </div>
        </div>
        {linhas.map((l) => {
          const lista = grelha.get(`${l.id}|${dia}`) ?? [];
          const { faixa, total: todasFaixas } = faixas(lista), aberta = abertas.has(l.id) || todasFaixas <= CABEM.dia + 1, nFaixas = aberta ? todasFaixas : CABEM.dia;
          const escondidas = aberta ? 0 : lista.filter((t) => (faixa.get(t.id) ?? 0) >= nFaixas).length;
          const fora = lista.filter((t) => !colocarBloco(t, dia));
          return (
            <div key={l.id} className={cn("grid grid-cols-[13rem_minmax(0,1fr)] border-t border-border/60", l.id === LINHA_POR_ATRIBUIR && "bg-warning/5")}>
              <div className="p-3">
                <p className={cn("break-words font-semibold", l.id === LINHA_POR_ATRIBUIR && "text-warning-text")}>{l.nome}</p>
                <p className="text-xs text-muted-foreground">{l.detalhe}</p>
                {fora.length > 0 ? <p className="mt-1 text-xs text-muted-foreground">{fora.length === 1 ? "1 tarefa" : `${fora.length} tarefas`} fora das {String(HORA_INICIO).padStart(2, "0")}:00 às {HORA_FIM}:00</p> : null}
                {escondidas ? <button type="button" onClick={() => setAbertas((a) => new Set([...a, l.id]))} aria-label={`Ver mais ${escondidas}, ${l.nome}`} className={cn(MAIS, "mt-2")}>Mais {escondidas}</button> : null}
              </div>
              <div className="relative" style={{ height: `${nFaixas * ALTURA_FAIXA + 8}px` }}>
                {horas.map((h) => (
                  <span key={h} aria-hidden="true" className="absolute inset-y-0 w-px bg-border" style={{ left: `${((h - HORA_INICIO) / total) * 100}%` }} />
                ))}
                {lista.length === 0 ? <span className="sr-only">Sem tarefas neste dia</span> : null}
                {lista.map((t) => {
                  const c = colocarBloco(t, dia);
                  if (!c || (faixa.get(t.id) ?? 0) >= nFaixas) return null;
                  return (
                    <button key={t.id} type="button" onClick={() => abrir(t.id)}
                      aria-label={`${textoIntervalo(t)}, ${t.titulo}, ${ondeTexto(t, nomes)}, ${NOME_ESTADO_TAREFA[t.estado]}. Abrir o detalhe.`}
                      className={cn("absolute h-11 overflow-hidden rounded-2xl px-3 text-left text-xs focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        CLASSES_ESTADO[t.estado], c.cortadaAntes && "rounded-l-none", c.cortadaDepois && "rounded-r-none")}
                      style={{ left: `${c.esquerda}%`, width: `${c.largura}%`, top: `${4 + (faixa.get(t.id) ?? 0) * ALTURA_FAIXA}px` }}>
                      <span className="block truncate font-semibold">{horaLisboa(t.inicio_previsto)} · {t.titulo}</span>
                      <span className="block truncate opacity-80">{nomes.edificio.get(t.edificio_id)?.nome ?? NOME_ESTADO_TAREFA[t.estado]} · {duracaoTexto(t.duracao_min)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ListaDoDia({ dias, dia, hoje, linhas, grelha, nomes, escolherDia, abrir }: {
  dias: string[]; dia: string; hoje: string; linhas: Linha[]; grelha: Map<string, Tarefa[]>; nomes: NomesTarefas;
  escolherDia: (d: string) => void; abrir: (id: string) => void;
}) {
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(new Set());
  const cortar = (id: string, l: Tarefa[]) => (abertas.has(id) || l.length <= CABEM.lista + 1 ? l : l.slice(0, CABEM.lista));
  const comTarefas = linhas.filter((l) => (grelha.get(`${l.id}|${dia}`) ?? []).length > 0);
  const semTarefas = linhas.filter((l) => l.id !== LINHA_POR_ATRIBUIR && (grelha.get(`${l.id}|${dia}`) ?? []).length === 0);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-7 gap-1 rounded-3xl bg-card p-1.5 shadow-cartao" role="group" aria-label="Escolher o dia">
        {dias.map((d, i) => {
          const n = linhas.reduce((s, l) => s + (grelha.get(`${l.id}|${d}`)?.length ?? 0), 0);
          return (
            <button key={d} type="button" onClick={() => escolherDia(d)} aria-pressed={d === dia}
              aria-label={`${tituloDia(d, hoje)}, ${n === 1 ? "1 tarefa" : `${n} tarefas`}`}
              className={cn("flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 py-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                "rounded-2xl", d === dia ? "bg-primary text-primary-foreground" : d === hoje ? "bg-secondary" : "bg-transparent")}>
              <span className="text-[13px] font-semibold">{nomeDiaSemana(d).slice(0, 3)}</span>
              <span className="text-base font-semibold leading-none">{Number(d.slice(8, 10))}</span>
              <span className={cn("text-xs", d === dia ? "opacity-80" : "text-muted-foreground")}>{n}</span>
            </button>
          );
        })}
      </div>

      <p className="text-sm text-muted-foreground">{nomeDiaSemana(dia)}, {diaPorExtenso(dia)}</p>

      {comTarefas.length === 0 ? (
        <Vazio titulo="Não há tarefas neste dia." texto="Escolhe outro dia da semana ou muda de semana." />
      ) : (
        comTarefas.map((l) => (
          <section key={l.id} aria-labelledby={`linha-${l.id}`} className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
              <h3 id={`linha-${l.id}`} className={cn("flex items-center gap-2 text-lg font-semibold", l.id === LINHA_POR_ATRIBUIR && "text-warning-text")}>
                <UserRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{l.nome}</span>
              </h3>
              <Etiqueta>{l.detalhe}</Etiqueta>
            </div>
            <ul className="space-y-2">
              {cortar(l.id, grelha.get(`${l.id}|${dia}`) ?? []).map((t) => (
                <li key={t.id}><CartaoTarefa tarefa={t} nomes={nomes} abrir={() => abrir(t.id)} /></li>
              ))}
            </ul>
            {(() => { const l2 = grelha.get(`${l.id}|${dia}`) ?? [], n = l2.length - cortar(l.id, l2).length; return n ? <button type="button" onClick={() => setAbertas((a) => new Set([...a, l.id]))} className={cn(MAIS, "w-full text-center text-[15px]")}>Mais {n}</button> : null; })()}
          </section>
        ))
      )}

      {semTarefas.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">Sem tarefas neste dia:</span> {semTarefas.map((l) => l.nome).join(", ")}.
        </p>
      ) : null}
    </div>
  );
}

function DetalheAgenda({ id, ehMae, fechar }: { id: string; ehMae: boolean; fechar: () => void }) {
  const { data: tarefa, isLoading, error } = useTarefa(id);
  const nomes = useNomesTarefas(tarefa ? [tarefa] : []);
  return (
    <Sheet open onOpenChange={(o) => { if (!o) fechar(); }}>
      <SheetContent side="right" closeLabel="Fechar" className={PAINEL}>
        <SheetHeader className="space-y-2 pr-10 text-left">
          <Etiqueta>Tarefa</Etiqueta>
          <SheetTitle className="break-words text-2xl font-semibold leading-tight">{tarefa?.titulo ?? "Tarefa"}</SheetTitle>
          <SheetDescription className="sr-only">O detalhe da tarefa na agenda.</SheetDescription>
        </SheetHeader>
        <div className="mt-6 space-y-6">
          {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : !tarefa ? (
            <Vazio titulo="Esta tarefa não existe ou já não está disponível." />
          ) : (
            <>
              <AvisoLeitura erro={nomes.erro} texto="Faltam nomes de clientes, edifícios ou ativos." />
              <DadosTarefa tarefa={tarefa} nomes={nomes} />
              {ehMae && podeMudarTecnico(tarefa) ? (
                <Link to={`/bmg/tarefas?tarefa=${encodeURIComponent(tarefa.id)}`}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 bg-primary px-5 text-sm font-bold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:w-auto">
                  Atribuir ou mudar técnico
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              ) : null}
              {!ehMae ? <p className="text-sm text-muted-foreground">Só para ver. Para mudar o técnico, fala com a BMG Services.</p> : null}
            </>
          )}
          <div className="pt-2">
            <BotaoSecundario type="button" onClick={fechar} className="w-full sm:w-auto">Fechar</BotaoSecundario>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
