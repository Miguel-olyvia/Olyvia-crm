// O separador «Serviço» do edifício (28/12/2026): o que lá se faz, em que dias, a que horas e por quem, o que há para cuidar e os papéis.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, CalendarClock, ChevronDown, ListChecks, UserRound } from "lucide-react";
import { useDocumentosDoCliente } from "@/hooks/bms/useArquivoBms";
import { useEdificios } from "@/hooks/bms/useBms";
import { useContratos } from "@/hooks/bms/useContratosBms";
import { usePassosDasRotinas } from "@/hooks/bms/usePassosBms";
import { useRotinasDoEdificio } from "@/hooks/bms/useServicoEdificioBms";
import { SERVICOS, TIPOS_ATIVO, type Ativo, type Edificio, type TipoAtivo } from "@/lib/bms/tipos";
import { DIAS_SEMANA, type Contrato } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { LinhaDocumento } from "../clientes/LinhaDocumento";
import { dataPorExtenso, descreverAvenca, descreverPeriodo, hoje } from "../contratos/regrasContratos";
import { ListaPassos } from "../passos/ListaPassos";
import { JanelaPassos } from "../passos/PassosDaRotina";
import { ASPETO_SERVICO, BotaoSecundario, CARTAO, Carregando, Chip, ErroLeitura, TOM, Vazio, ordem } from "../pecas";
import { documentosDoEdificio, notaDosPapeis, porConfirmar, trabalhoDoEdificio, type TrabalhoDoServico, type Turno } from "./regrasServicoEdificio";

const LIGACAO = "bms-mola inline-flex min-h-11 items-center gap-1 rounded-full text-[15px] font-bold text-primary hover:underline";
const PLURAL: Record<TipoAtivo, [string, string]> = { equipamento: ["equipamento", "equipamentos"], espaco: ["espaço", "espaços"], posto: ["posto", "postos"] };

export function ServicoDoEdificio({ edificio, cliente, ativos, nomeEmpresa, ehMae, acao, aoVerAtivos }: {
  edificio: Edificio; cliente: string; ativos: readonly Ativo[]; nomeEmpresa: ReadonlyMap<string, string>; /** Só a BMG Services vê contratos, valores e documentos. */ ehMae: boolean; acao?: ReactNode; aoVerAtivos: () => void;
}) {
  const dono = ehMae ? edificio.cliente_id : undefined, rotinas = useRotinasDoEdificio(edificio.id), contratos = useContratos(dono), irmaos = useEdificios(edificio.cliente_id), docs = useDocumentosDoCliente(dono);
  const passos = usePassosDasRotinas(rotinas.data ?? []), [aEscrever, setAEscrever] = useState<Turno | null>(null);
  const unico = (irmaos.data?.length ?? 2) === 1, aLer = rotinas.isLoading || (ehMae && (contratos.isLoading || irmaos.isLoading));
  const t = useMemo(() => trabalhoDoEdificio({ rotinas: rotinas.data ?? [], contratos: contratos.data ?? [], unico, hoje: hoje() }), [rotinas.data, contratos.data, unico]);
  const papeis = useMemo(() => documentosDoEdificio(docs.data ?? [], edificio, cliente, unico), [docs.data, edificio, cliente, unico]);
  const erro = rotinas.error ?? contratos.error ?? irmaos.error, haTrabalho = t.servicos.length > 0 || t.outros.length > 0, avenca = `/bmg/clientes/${edificio.cliente_id}?sep=contratos`;
  const conta = TIPOS_ATIVO.map((x) => ({ ...x, n: ativos.filter((a) => a.tipo === x.id).length })).filter((x) => x.n);
  const duvidas = ativos.filter(porConfirmar).length;
  if (erro) return <ErroLeitura erro={erro} />;
  if (aLer) return <Carregando />;
  return (
    <div className="space-y-8">
      {haTrabalho ? (
        <section aria-label="O que se faz aqui" className="space-y-3">
          <h2 className="pl-1 text-lg font-semibold">O que se faz aqui</h2>
          <div className={cn("grid items-start gap-4", t.servicos.length > 1 && "xl:grid-cols-2")}>
            {t.servicos.map((s, i) => <CartaoServico key={s.servico} s={s} i={i} empresa={s.empresaId ? nomeEmpresa.get(s.empresaId) : undefined} avenca={ehMae ? avenca : null} passos={passos} aoEscrever={ehMae && passos.ligado ? setAEscrever : undefined} />)}
          </div>
          {t.outros.map((c) => <div key={c.id} className={cn(CARTAO, "p-5")}><LinhaContrato c={c} avenca={avenca} /></div>)}
        </section>
      ) : (
        <Vazio titulo="Ainda não há serviço marcado aqui" texto={ehMae ? "Quando o cliente tiver uma avença com rotinas neste edifício, os dias e as horas aparecem aqui." : "Quando houver trabalho entregue à empresa neste edifício, aparece aqui."} acao={acao} />
      )}
      {ehMae && t.semEdificio ? <p className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.aviso)}>{t.semEdificio === 1 ? "Este cliente tem mais um contrato ativo" : `Este cliente tem mais ${t.semEdificio} contratos ativos`} sem edifício escolhido. <Link to={avenca} className="inline-flex min-h-11 items-center font-bold underline">Ver a avença</Link></p> : null}

      {conta.length ? (
        <section aria-label="O que há aqui" className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h2 className="pl-1 text-lg font-semibold">O que há aqui</h2><button type="button" onClick={aoVerAtivos} className={LIGACAO}>Ver tudo<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></button></div>
          <ul className="grid gap-3 sm:grid-cols-3">
            {conta.map((x, i) => {
              const { Icone, tom } = ASPETO_SERVICO[x.servico], nomes = ativos.filter((a) => a.tipo === x.id).map((a) => a.nome);
              return (
                <li key={x.id} style={ordem(i)} className={cn(CARTAO, "bms-entra flex items-start gap-3 p-4")}>
                  <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /></span>
                  <span className="min-w-0"><span className="block font-bold">{x.n} {PLURAL[x.id][x.n === 1 ? 0 : 1]}</span><span className="line-clamp-2 block text-sm text-muted-foreground">{nomes.slice(0, 5).join(", ")}{nomes.length > 5 ? "…" : ""}</span></span>
                </li>
              );
            })}
          </ul>
          {duvidas ? <p className="pl-1 text-[15px] text-muted-foreground">{duvidas === 1 ? "1 veio de uma proposta: falta confirmar no local." : `${duvidas} vieram de propostas: falta confirmar no local.`}</p> : null}
        </section>
      ) : null}

      {ehMae ? <Papeis erro={docs.error} papeis={papeis} unico={unico} historico={`/bmg/clientes/${edificio.cliente_id}?sep=historico`} /> : null}
      {aEscrever ? <JanelaPassos rotinas={aEscrever.rotinas} passos={passos.de(aEscrever.rotinas[0]!)} fechar={() => setAEscrever(null)} /> : null}
    </div>
  );
}

type Passos = ReturnType<typeof usePassosDasRotinas>;
function CartaoServico({ s, i, empresa, avenca, passos, aoEscrever }: { s: TrabalhoDoServico; i: number; empresa?: string; avenca: string | null; passos: Passos; aoEscrever?: (t: Turno) => void }) {
  const { Icone, tom } = ASPETO_SERVICO[s.servico], nome = SERVICOS.find((x) => x.id === s.servico)?.nome ?? s.servico;
  return (
    <article aria-label={nome} style={ordem(i)} className={cn(CARTAO, "bms-entra space-y-4 p-4 sm:p-5")}>
      <div className="flex items-center gap-3">
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl", TOM[tom])}><Icone className="h-6 w-6" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1"><h3 className="text-lg font-bold leading-tight">{nome}</h3>{empresa ? <p className="text-sm text-muted-foreground">{empresa}</p> : null}</div>
      </div>
      {s.dias.length ? (
        <ol aria-label="Dias com trabalho" className="flex justify-between gap-1 sm:justify-start sm:gap-2">
          {DIAS_SEMANA.map((d) => { const sim = s.dias.includes(d.id); return <li key={d.id} className={cn("grid h-10 w-10 place-items-center rounded-full text-[13px] font-bold", sim ? TOM[tom] : "text-muted-foreground")}><span aria-hidden="true">{d.curto}</span><span className="sr-only">{d.nome}: {sim ? "com trabalho" : "sem trabalho"}</span></li>; })}
        </ol>
      ) : null}
      {s.turnos.length ? <ul className="space-y-2">{s.turnos.map((x) => <LinhaTurno key={x.chave} t={x} passos={passos} aoEscrever={aoEscrever} />)}</ul> : <FaltaMarcar contratos={s.contratos} />}
      {avenca && s.contratos.length ? <div className="space-y-1">{s.contratos.map((c) => <LinhaContrato key={c.id} c={c} avenca={avenca} />)}</div> : null}
    </article>
  );
}

function FaltaMarcar({ contratos }: { contratos: readonly Contrato[] }) {
  const notas = contratos.flatMap((c) => notaDosPapeis(c) ?? []);
  return (
    <div className={cn("flex items-start gap-3 rounded-2xl px-4 py-3 text-[15px]", TOM.aviso)}>
      <CalendarClock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0"><p className="font-bold">Falta marcar os dias e as horas</p>{notas.map((n) => <p key={n} className="break-words">Nos documentos: {n.charAt(0).toLowerCase() + n.slice(1)}</p>)}</div>
    </div>
  );
}

function LinhaTurno({ t, passos: p, aoEscrever }: { t: Turno; passos: Passos; aoEscrever?: (t: Turno) => void }) {
  const tarefas = (t.descricao ?? "").split("\n").map((x) => x.trim()).filter(Boolean), passos = p.de(t.rotinas[0]!);
  const cabeca = (
    <span className="min-w-0 flex-1 space-y-0.5">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-bold">{t.nome}</span>{t.pessoas > 1 ? <Chip><UserRound className="h-3 w-3" aria-hidden="true" />{t.pessoas} pessoas</Chip> : null}{passos.length ? <Chip tom="azul"><ListChecks className="h-3 w-3" aria-hidden="true" />{passos.length === 1 ? "1 passo" : `${passos.length} passos`}</Chip> : null}</span>
      <span className="block text-[15px]">{t.quando}</span>
      {t.quem.length || t.comeca ? <span className="block text-sm text-muted-foreground">{[t.quem.join(", ") || null, t.comeca ? `Começa a ${dataPorExtenso(t.comeca)}` : null].filter(Boolean).join(" · ")}</span> : null}
    </span>
  );
  if (!tarefas.length && !passos.length && !aoEscrever) return <li className="flex rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3">{cabeca}</li>;
  return (
    <li>
      <details className="group rounded-2xl bg-[hsl(var(--cartao-dentro))]">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
          {cabeca}<span className="sr-only">Ver o que se faz</span><ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <div className="space-y-4 px-4 pb-4">
          {p.erro ? <ErroLeitura erro={p.erro} /> : passos.length ? <ListaPassos passos={passos} /> : null}
          {tarefas.length ? <ul className="space-y-1 text-[15px]">{tarefas.map((x, i) => <li key={i} className={cn("break-words", x.endsWith(":") ? "pt-2 font-bold" : "text-muted-foreground")}>{x}</li>)}</ul> : null}
          {aoEscrever ? <BotaoSecundario type="button" disabled={p.aLer || !!p.erro} onClick={() => aoEscrever(t)}><ListChecks className="h-5 w-5" aria-hidden="true" />{passos.length ? "Mudar os passos" : "Escrever os passos"}</BotaoSecundario> : null}
        </div>
      </details>
    </li>
  );
}

function LinhaContrato({ c, avenca }: { c: Contrato; avenca: string }) {
  return (
    <Link to={avenca} className="bms-mola flex min-h-14 items-center gap-3 rounded-2xl px-3 py-2 hover:bg-muted/60">
      <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{c.titulo}</span><span className="block text-sm text-muted-foreground">{descreverPeriodo(c)}{c.tem_avenca ? ` · ${descreverAvenca(c)}` : ""}</span></span>
      <ArrowUpRight className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
    </Link>
  );
}

const PRIMEIROS = 6;
function Papeis({ papeis, erro, unico, historico }: { papeis: ReturnType<typeof documentosDoEdificio>; erro: unknown; unico: boolean; historico: string }) {
  const [tudo, setTudo] = useState(false), vistos = tudo ? papeis.daqui : papeis.daqui.slice(0, PRIMEIROS);
  if (erro) return <ErroLeitura erro={erro} />;
  if (!papeis.deTodos) return null;
  return (
    <section aria-label="Documentos" className="space-y-3">
      <div className="flex items-center justify-between gap-3"><h2 className="pl-1 text-lg font-semibold">Documentos</h2><Link to={historico} className={LIGACAO}>{unico ? "Por anos" : "Todos os do cliente"}<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></Link></div>
      {vistos.length ? (
        <div className={cn(CARTAO, "p-2")}>
          <ul>{vistos.map((d) => <LinhaDocumento key={d.id} d={d} />)}</ul>
          {papeis.daqui.length > vistos.length ? <button type="button" onClick={() => setTudo(true)} className="min-h-11 w-full rounded-2xl text-[15px] font-bold text-primary hover:bg-muted">Ver mais {papeis.daqui.length - vistos.length}</button> : null}
        </div>
      ) : <p className={cn(CARTAO, "p-5 text-muted-foreground")}>{papeis.deTodos === 1 ? "Há 1 documento deste cliente" : `Há ${papeis.deTodos} documentos deste cliente`}, mas nenhum diz o nome deste edifício.</p>}
    </section>
  );
}
