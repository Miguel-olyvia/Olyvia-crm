// Tudo o que está a correr num cliente em serviço: quem lá está agora, o dia de hoje, o que vem a seguir, as rotinas do contrato, os pedidos
// e o dinheiro. É por aqui que se acompanha; cada coisa abre-se no sítio.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Box, CalendarClock, ChevronRight, HandCoins, MessageSquare, Repeat, Star, UserRound } from "lucide-react";
import { useEdificios } from "@/hooks/bms/useBms";
import { useCobrancas } from "@/hooks/bms/useCobrancasBms";
import { useContratos, useRotinas } from "@/hooks/bms/useContratosBms";
import { useTarefasEmServico } from "@/hooks/bms/useEmServicoBms";
import { useAvaliacoesRecentes } from "@/hooks/bms/useHojeBms";
import { usePedidos } from "@/hooks/bms/usePedidosBms";
import { useRotinasAtivas } from "@/hooks/bms/usePlanoServicoBms";
import { SERVICOS, type Negocio } from "@/lib/bms/tipos";
import type { Rotina } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { diaMes, situacaoDaCobranca } from "../cobrancas/regrasCobrancas";
import { JanelaForm } from "../contratos/JanelaForm";
import { PlanoDeServico } from "../contratos/PlanoDeServico";
import { dataPorExtenso, descreverAvenca, descreverFrequencia } from "../contratos/regrasContratos";
import { media } from "../hoje/regrasHoje";
import { ASPETO_SERVICO, BotaoLigeiro, CARTAO, Carregando, Chip, ErroLeitura, TOM, type Tom } from "../pecas";
import { dinheiro, eUnica } from "../percurso/regrasPercurso";
import { PainelTarefa } from "../tarefas/PainelTarefa";
import { diaLisboa, duracaoTexto, textoIntervalo } from "../tarefas/regrasTarefas";
import { aCorrer, andamento, quandoCurto, tarefasDoNegocio, type TarefaViva } from "./regrasServico";

const FECHADOS = ["recusado", "tarefa_criada", "incluido"];
export function JanelaServico({ negocio: n, podeEditar, fechar, ficha }: { negocio: Negocio; podeEditar: boolean; fechar: () => void; /** A ficha do negócio, com o histórico da venda. */ ficha: () => void }) {
  const cliente = n.cliente_id ?? undefined;
  const tarefas = useTarefasEmServico(true), contratos = useContratos(cliente), edificios = useEdificios(cliente), pedidos = usePedidos({ clienteId: cliente, abertos: true }), contas = useCobrancas({ clienteId: cliente }), estrelas = useAvaliacoesRecentes();
  const contrato = contratos.data?.find((c) => c.negocio_id === n.id && c.estado === "ativo") ?? contratos.data?.find((c) => c.estado === "ativo" && !eUnica(c.periodicidade_pagamento)) ?? null, uma = eUnica(contrato?.periodicidade_pagamento);
  const rotinas = useRotinas(contrato?.id), comPlano = useRotinasAtivas(contrato && !uma ? [contrato.id] : []);
  const [agora, setAgora] = useState(() => new Date()), [tarefa, setTarefa] = useState<string | null>(null);
  useEffect(() => { const t = window.setInterval(() => setAgora(new Date()), 30_000); return () => window.clearInterval(t); }, []);
  const minhas = useMemo(() => tarefasDoNegocio(n, tarefas.data ?? []), [n, tarefas.data]), r = useMemo(() => aCorrer(minhas, agora), [minhas, agora]), dia = diaLisboa(agora);
  const doSitio = (e: string | null) => !n.edificio_id || !e || e === n.edificio_id;
  const abertos = (pedidos.data ?? []).filter((p) => !FECHADOS.includes(p.estado) && doSitio(p.edificio_id)), dele = estrelas.lista.filter((a) => a.edificio_id === n.edificio_id), nota = media(dele);
  const porPagar = (contas.data?.cobrancas ?? []).filter((c) => ["avisada", "atraso", "a_receber"].includes(situacaoDaCobranca(c, dia))).sort((a, b) => a.vencimento.localeCompare(b.vencimento)), emAtraso = porPagar.some((c) => situacaoDaCobranca(c, dia) === "atraso");
  const ativas = (rotinas.data ?? []).filter((x) => x.ativa), erro = tarefas.error ?? contratos.error ?? edificios.error ?? rotinas.error ?? comPlano.error;
  const meus = n.edificio_id ? (edificios.data ?? []).filter((e) => e.id === n.edificio_id) : edificios.data ?? [];
  const aBrir = tarefas.isLoading || contratos.isLoading || edificios.isLoading;
  return (
    <>
      <JanelaForm
        semGravar larga titulo={n.titulo} etiqueta="Em serviço" figura={<Predio semente={n.id} humor={r.atrasadas.length ? "assim" : "feliz"} className="h-14" />}
        descricao={contrato ? `${descreverAvenca(contrato)}${contrato.data_fim ? `, até ${dataPorExtenso(contrato.data_fim)}` : ""}` : "O que está a correr neste cliente."}
        erro={null} aGravar={false} aoSubmeter={fechar} fechar={fechar} acaoExtra={<BotaoLigeiro type="button" onClick={ficha}>Ficha do negócio</BotaoLigeiro>}
      >
        {erro ? <ErroLeitura erro={erro} /> : null}
        {aBrir ? <Carregando texto="A ver o que está a correr…" /> : (
          <div className="space-y-4">
            {r.agora.map((t) => <LaAgora key={t.id} t={t} agora={agora} abrir={() => setTarefa(t.id)} />)}
            {contrato && !uma && podeEditar && comPlano.data === false && meus.length ? <PlanoDeServico contrato={contrato} edificios={meus} /> : null}
            {r.porFechar.length ? <Lista titulo="Sem saída marcada" tom="aviso" itens={r.porFechar} dia={dia} abrir={setTarefa} mostrar={3} /> : null}
            {r.atrasadas.length ? <Lista titulo="Em atraso" tom="alerta" itens={r.atrasadas} dia={dia} abrir={setTarefa} mostrar={3} /> : null}
            {r.hoje.length ? <Lista titulo="Hoje" lado={`${r.feitasHoje} de ${r.hoje.length} ${r.hoje.length === 1 ? "feito" : "feitos"}`} parte={r.feitasHoje / r.hoje.length} itens={r.hoje.filter((t) => t.estado !== "em_curso" && !r.atrasadas.includes(t))} dia={dia} abrir={setTarefa} soHora mostrar={5} /> : null}
            <Lista titulo="A seguir" itens={r.aSeguir.filter((t) => diaLisboa(t.inicio_previsto) !== dia)} dia={dia} abrir={setTarefa} mostrar={4} vazio={r.temTrabalho || comPlano.data === false || !tarefas.data ? undefined : contrato && contrato.data_inicio > dia ? `${uma ? "O trabalho é" : "O serviço começa"} a ${dataPorExtenso(contrato.data_inicio)}.` : "Nada marcado para os próximos dias."} />
            {ativas.length ? <Rotinas l={ativas} tarefas={r.aSeguir} dia={dia} /> : null}
            {contrato && !uma && podeEditar && comPlano.data && meus.length ? <PlanoDeServico contrato={contrato} edificios={meus} /> : null}
            <div className="grid gap-3 sm:grid-cols-3">
              <Numero Icone={MessageSquare} tom="lilas" valor={pedidos.data ? String(abertos.length) : pedidos.error ? "?" : "…"} texto={!pedidos.data ? (pedidos.error ? "Os pedidos não se leram" : "A ver os pedidos") : abertos.length === 1 ? "pedido em aberto" : "pedidos em aberto"} para="/bmg/pedidos" />
              {contas.data?.semSql ? null : <Numero Icone={HandCoins} tom={emAtraso ? "alerta" : "menta"} valor={!contas.data ? (contas.error ? "?" : "…") : porPagar.length ? dinheiro(porPagar.reduce((s, c) => s + Number(c.total), 0)) : "Em dia"} texto={!contas.data ? (contas.error ? "As contas não se leram" : "A ver as contas") : porPagar.length ? (emAtraso ? `em atraso desde ${diaMes(porPagar[0]!.vencimento)}` : `por pagar até ${diaMes(porPagar[0]!.vencimento)}`) : "nada por pagar"} para="/bmg/cobrancas" />}
              <Numero Icone={Star} tom="pessego" valor={estrelas.error ? "?" : !estrelas.lidas ? "…" : nota == null ? "Sem notas" : nota.toLocaleString("pt-PT")} texto={estrelas.error ? "As avaliações não se leram" : !estrelas.lidas ? "A ver as avaliações" : nota == null ? "nos últimos 90 dias" : `${dele.length === 1 ? "1 avaliação" : `${dele.length} avaliações`} em 90 dias`} />
            </div>
            <div className="flex flex-wrap gap-2">
              {n.cliente_id ? <Atalho para={`/bmg/clientes/${n.cliente_id}`} Icone={UserRound}>Cliente</Atalho> : null}
              {n.edificio_id ? <Atalho para={`/bmg/edificios/${n.edificio_id}?ver=3d`} Icone={Box}>Ver em 3D</Atalho> : null}
              <Atalho para="/bmg/agenda" Icone={CalendarClock}>Agenda</Atalho>
            </div>
          </div>
        )}
      </JanelaForm>
      {tarefa ? <PainelTarefa id={tarefa} fechar={() => setTarefa(null)} irPara={setTarefa} /> : null}
    </>
  );
}

function LaAgora({ t, agora, abrir }: { t: TarefaViva; agora: Date; abrir: () => void }) {
  const a = andamento(t, agora);
  return (
    <button type="button" onClick={abrir} className={cn("bms-entra bms-levanta block w-full space-y-3 rounded-[1.75rem] p-4 text-left sm:p-5", TOM.ok)}>
      <span className="flex items-center gap-3">
        <span className="bms-pulsa grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[hsl(var(--bms-menta-t))] text-[hsl(var(--bms-menta))]"><UserRound className="h-5 w-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1"><span className="block break-words text-lg font-bold leading-tight">{t.tecnico_nome ?? "Um técnico"} está lá agora</span><span className="block break-words text-sm">{t.titulo}{a.aMais >= 10 ? `. Já passou ${duracaoTexto(a.aMais)} do previsto` : ""}</span></span>
        <span className="shrink-0 text-right text-sm font-bold tabular-nums">{a.min < 1 ? "chegou agora" : `há ${duracaoTexto(a.min)}`}</span>
      </span>
      <span className="block h-2.5 overflow-hidden rounded-full bg-card" aria-hidden="true"><span className="block h-full rounded-full bg-[hsl(var(--bms-menta-t))] transition-[width] duration-700" style={{ width: `${Math.max(4, a.parte * 100)}%` }} /></span>
    </button>
  );
}

function Lista({ titulo, lado, parte, itens, dia, abrir, soHora, mostrar, vazio, tom }: { titulo: string; lado?: string; parte?: number; itens: TarefaViva[]; dia: string; abrir: (id: string) => void; soHora?: boolean; mostrar: number; vazio?: string; tom?: Tom }) {
  const [tudo, setTudo] = useState(false);
  if (!itens.length && !vazio && parte == null) return null;
  return (
    <section aria-label={titulo} className={cn(CARTAO, "space-y-1 p-3 sm:p-4")}>
      <div className="flex items-center justify-between gap-3 px-2 pt-1"><h3 className="text-lg font-bold">{titulo}</h3>{lado ? <span className="text-sm font-semibold text-muted-foreground">{lado}</span> : tom ? <Chip tom={tom}>{itens.length}</Chip> : null}</div>
      {parte != null ? <span className="mx-2 my-2 block h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${parte * 100}%` }} /></span> : null}
      {itens.length ? (
        <ul>
          {(tudo ? itens : itens.slice(0, mostrar)).map((t) => {
            const { Icone, tom: cor } = ASPETO_SERVICO[t.servico], feita = t.estado === "concluida";
            return (
              <li key={t.id}>
                <button type="button" onClick={() => abrir(t.id)} className="bms-mola flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-muted">
                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[cor], feita && "opacity-60")}><Icone className="h-5 w-5" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1"><span className={cn("block break-words text-[15px] font-bold leading-snug", feita && "text-muted-foreground")}>{t.titulo}</span><span className="block text-sm text-muted-foreground">{soHora ? textoIntervalo(t) : quandoCurto(t.inicio_previsto, dia).replace(/^./, (x) => x.toUpperCase())}{t.tecnico_nome ? ` · ${t.tecnico_nome}` : ""}</span></span>
                  {feita ? <Chip tom="ok">Feito</Chip> : t.tecnico_pessoa_id ? <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <Chip tom="aviso">Sem técnico</Chip>}
                </button>
              </li>
            );
          })}
        </ul>
      ) : vazio ? <p className="px-2 pb-2 text-sm text-muted-foreground">{vazio}</p> : null}
      {itens.length > mostrar ? <BotaoLigeiro type="button" aria-expanded={tudo} onClick={() => setTudo((v) => !v)}>{tudo ? "Mostrar menos" : `Ver mais ${itens.length - mostrar}`}</BotaoLigeiro> : null}
    </section>
  );
}

function Rotinas({ l, tarefas, dia }: { l: Rotina[]; tarefas: TarefaViva[]; dia: string }) {
  const proxima = (id: string) => tarefas.find((t) => t.rotina_id === id);
  return (
    <details className={cn(CARTAO, "group")}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-[1.75rem] px-5 py-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><Repeat className="h-5 w-5 text-primary" aria-hidden="true" /><span className="flex-1">{l.length === 1 ? "1 rotina" : `${l.length} rotinas`}</span><span className="text-sm text-primary group-open:hidden">Ver</span><span className="hidden text-sm text-primary group-open:inline">Fechar</span></summary>
      <div className="space-y-3 px-3 pb-4 sm:px-4">
        {SERVICOS.filter((s) => l.some((r) => r.servico === s.id)).map((s) => (
          <div key={s.id}>
            <h4 className="px-2 text-sm font-bold text-muted-foreground">{s.nome}</h4>
            <ul className="divide-y divide-border/60">
              {l.filter((r) => r.servico === s.id).map((r) => { const p = proxima(r.id), quem = p?.tecnico_nome ?? r.tecnico_nome; return <li key={r.id} className="px-2 py-2.5"><span className="block break-words text-[15px] font-bold leading-snug">{r.nome}</span><span className="block text-sm text-muted-foreground">{descreverFrequencia(r)}{quem ? ` · ${quem}` : ""}{p ? ` · ${quandoCurto(p.inicio_previsto, dia)}` : ""}</span></li>; })}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}

function Numero({ Icone, tom, valor, texto, para }: { Icone: typeof Star; tom: Tom; valor: string; texto: string; para?: string }) {
  const dentro = <><span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /></span><span className="min-w-0"><span className="block break-words text-lg font-bold leading-tight tabular-nums">{valor}</span><span className="block text-sm leading-snug text-muted-foreground">{texto}</span></span></>;
  const cl = cn(CARTAO, "flex min-h-16 items-center gap-3 p-4 text-left");
  return para ? <Link to={para} className={cn(cl, "bms-levanta")}>{dentro}</Link> : <div className={cl}>{dentro}</div>;
}
const Atalho = ({ para, Icone, children }: { para: string; Icone: typeof Star; children: string }) => <Link to={para} className="bms-mola inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-secondary px-4 text-sm font-bold text-secondary-foreground"><Icone className="h-4 w-4" aria-hidden="true" />{children}</Link>;
