// Controlo de Gestão da BMG (24/12/2026): as quatro empresas num ecrã. Quanto entra, quanto custa o trabalho e o que sobra, mês a mês; o que pede
// uma decisão; e a margem de cada empresa, cliente e pessoa. Cada número leva ao sítio onde se resolve.
import { useMemo, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, CircleAlert, Clock3, PartyPopper, Star } from "lucide-react";
import { useClientes } from "@/hooks/bms/useBms";
import { MESES, useGestao } from "@/hooks/bms/useGestaoBms";
import { usePrecosDeCasa } from "@/hooks/bms/useOrcamentoBms";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { CARTAO, Cabecalho, Carregando, Chip, ErroLeitura, Pastilhas, TOM, Vazio, ordem, type Tom } from "../pecas";
import { dinheiro } from "../percurso/regrasPercurso";
import { GraficoMeses } from "./GraficoMeses";
import { contasDoMes, custoTexto, decisoes, dinheiroDoMes, margemTexto, mesDe, nomeDoMes, somarAoMes, type Conta, type DadosGestao, type Mes } from "./contasGestao";

type Vista = "todas" | Servico;
const inteiro = (n: number): string => dinheiro(Math.round(n)), pct = (n: number): string => `${Math.round(n)} %`;
const horas = (min: number): string => `${(min / 60).toLocaleString("pt-PT", { maximumFractionDigits: min < 600 ? 1 : 0 })} h`;
const tomDaMargem = (c: Conta, alvo: number | null): Tom => (c.percentagem === null ? "neutro" : c.margem < 0 ? "alerta" : alvo !== null && c.percentagem < alvo ? "aviso" : "ok");

export function PaginaGestao() {
  const { dados, dia, primeiro, ehMae, pronto, semCobrancas, negocios, erro } = useGestao(), clientes = useClientes(), casa = usePrecosDeCasa();
  const [params, setParams] = useSearchParams(), atual = mesDe(dia);
  const pedido = params.get("mes") ?? "", mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(pedido) && pedido >= primeiro && pedido <= atual ? pedido : atual;
  const vista = (SERVICOS.some((s) => s.id === params.get("empresa")) ? params.get("empresa") : "todas") as Vista, so = vista === "todas" ? undefined : vista;
  const mudar = (chave: "mes" | "empresa", v: string | null) => setParams((p) => { const x = new URLSearchParams(p); if (v) x.set(chave, v); else x.delete(chave); return x; }, { replace: true });
  const meses = useMemo(() => (dados ? Array.from({ length: MESES }, (_, i) => contasDoMes(dados, somarAoMes(primeiro, i), so)) : []), [dados, primeiro, so]);
  const nome = useMemo(() => new Map((clientes.data ?? []).map((c) => [c.id, c.nome])), [clientes.data]);
  const m = meses.find((x) => x.mes === mes), alvo = casa.erro ? null : casa.precos.margem;
  if (!pronto) return <Carregando />;
  if (!ehMae) return <Vazio titulo="O controlo de gestão é da BMG Services." />;
  const falha = erro ?? clientes.error ?? casa.erro;

  return (
    <div className="space-y-6">
      <Cabecalho titulo="Controlo de gestão" descricao="Quanto entra, quanto custa o trabalho e o que sobra, nas quatro empresas." acoes={(
        <div role="group" aria-label="Mês" className="flex items-center rounded-full bg-card p-1 shadow-cartao">
          <button type="button" aria-label="Mês anterior" disabled={mes <= primeiro} onClick={() => mudar("mes", somarAoMes(mes, -1))} className={SETA}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
          <span aria-live="polite" className="min-w-36 text-center font-bold first-letter:uppercase">{nomeDoMes(mes)} {mes.slice(0, 4)}</span>
          <button type="button" aria-label="Mês seguinte" disabled={mes >= atual} onClick={() => mudar("mes", somarAoMes(mes, 1) === atual ? null : somarAoMes(mes, 1))} className={SETA}><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
        </div>
      )} />
      <Pastilhas rotulo="Empresa" valor={vista} aoMudar={(v) => mudar("empresa", v === "todas" ? null : v)} opcoes={[{ id: "todas" as Vista, nome: "Todas" }, ...SERVICOS.map((s) => ({ id: s.id as Vista, nome: s.empresa }))]} />
      {falha ? <ErroLeitura erro={falha} /> : null}
      {!m || !dados || casa.aLer ? (falha ? null : <Carregando texto="A fazer as contas…" />) : (
        <>
          {dados.veCustos === false ? <p role="note" className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.aviso)}>Não tens permissão para ver o custo de todos os técnicos. Onde ele falta, o custo e a margem ficam por saber.</p> : null}
          <Numeros m={m} alvo={alvo} atual={mes === atual} so={!!so} conta={dinheiroDoMes(dados.faturas, mes, dia)} semCobrancas={semCobrancas} />
          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <GraficoMeses meses={meses} escolhido={mes} escolher={(x) => mudar("mes", x === atual ? null : x)} atual={atual} />
            <Decidir l={decisoes({ d: so ? daEmpresa(dados, m) : dados, m, alvo, cliente: (id) => nome.get(id) ?? "Um cliente", dinheiro: inteiro, emRenovacao: negocios && new Set(negocios.flatMap((n) => (n.renova_contrato_id && n.fase !== "perdido" ? [n.renova_contrato_id] : []))) })} />
          </div>
          {so ? null : <Empresas m={m} alvo={alvo} abrir={(s) => mudar("empresa", s)} />}
          <Caminho l={(negocios ?? []).filter((n) => (n.fase === "proposta" || n.fase === "contrato") && (!so || n.servicos.includes(so)))} />
          <Clientes m={m} alvo={alvo} nome={nome} />
          <Pessoas m={m} />
          <p className="max-w-3xl text-sm text-muted-foreground">
            A receita é a parte do mês de cada avença em vigor, mais o que se cobrou à parte, sem IVA. O custo são as horas entre o check-in e o check-out vezes o custo por hora de cada pessoa; o que ainda não se fez conta pela duração prevista. Materiais, viagens e custos de escritório não estão incluídos.
          </p>
        </>
      )}
    </div>
  );
}
/** Numa só empresa: os contratos dos clientes dela. As dívidas são do cliente inteiro e veem-se em «Todas». */
const daEmpresa = (d: DadosGestao, m: Mes): DadosGestao => ({ ...d, faturas: [], contratos: d.contratos.filter((c) => m.porCliente.has(c.cliente_id)), tarefas: d.tarefas.filter((t) => m.porServico.has(t.servico)) });
const SETA = "bms-mola grid h-11 w-11 place-items-center rounded-full disabled:opacity-30";

function Numeros({ m, alvo, atual, so, conta, semCobrancas }: { m: Mes; alvo: number | null; atual: boolean; so: boolean; conta: ReturnType<typeof dinheiroDoMes>; semCobrancas: boolean }) {
  const t = m.total, l: { nome: string; valor: string; nota: string; tom: Tom }[] = [
    { nome: "Receita", valor: inteiro(t.receita), nota: semCobrancas ? "Só avenças: as cobranças não foram lidas" : t.extras ? `${inteiro(t.avencas)} de avenças e ${inteiro(t.extras)} à parte` : "Tudo de avenças", tom: "azul" },
    { nome: "Custo do trabalho", valor: custoTexto(t, inteiro), nota: t.semCusto ? `Falta o custo de ${t.semCusto === 1 ? "um serviço" : `${t.semCusto} serviços`}` : atual && t.custoPorFazer ? `${inteiro(t.custoFeito)} já feito, o resto previsto` : `${horas(t.minutosFeitos)} de trabalho`, tom: "pessego" },
    { nome: atual ? "Margem prevista" : "Margem", valor: margemTexto(t, inteiro), nota: t.semCusto ? "Só se sabe com todos os custos" : t.percentagem === null ? "Sem receita neste mês" : `${pct(t.percentagem)} da receita${alvo === null ? "" : `. Objetivo: ${pct(alvo)}`}`, tom: tomDaMargem(t, alvo) },
    // o dinheiro que se deve não se sabe de que serviço é: por empresa mostram-se os serviços
    so || semCobrancas ? { nome: "Serviços feitos", valor: String(t.feitas), nota: t.porFazer ? `${t.porFazer} por fazer este mês` : "Nenhum por fazer", tom: "lilas" }
      : { nome: "Por receber hoje", valor: inteiro(conta.porReceber), nota: conta.nAtraso ? `${inteiro(conta.emAtraso)} em atraso, com IVA` : "Nada em atraso, com IVA", tom: conta.nAtraso ? "alerta" : "lilas" },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {l.map((c, i) => (
        <div key={c.nome} style={ordem(i)} className={cn("bms-entra min-w-0 rounded-[1.75rem] px-4 py-4 sm:px-5", TOM[c.tom])}>
          <dt className="text-[13px] font-semibold">{c.nome}</dt>
          <dd className="break-words text-xl font-bold leading-tight tabular-nums sm:text-3xl">{c.valor}</dd>
          <dd className="mt-1 text-xs font-medium sm:text-[13px]">{c.nota}</dd>
        </div>
      ))}
    </dl>
  );
}

const Bloco = ({ titulo, nota, children }: { titulo: string; nota?: string; children: ReactNode }) => (
  <section aria-label={titulo} className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-1"><h2 className="text-2xl font-semibold">{titulo}</h2>{nota ? <p className="text-sm text-muted-foreground">{nota}</p> : null}</div>
    {children}
  </section>
);

function Decidir({ l }: { l: ReturnType<typeof decisoes> }) {
  return (
    <section aria-label="Precisa de decisão" className={cn(CARTAO, "p-5 sm:p-6")}>
      <h2 className="text-xl font-semibold">Precisa de decisão</h2>
      {l.length ? (
        <ul className="mt-3 space-y-1">
          {l.slice(0, 6).map((d) => (
            <li key={d.id}>
              <Link to={d.para} className="bms-mola -mx-2 flex min-h-11 items-center gap-3 rounded-3xl p-2 hover:bg-muted/60">
                <span aria-hidden="true" className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[d.tom])}><CircleAlert className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1"><span className="block break-words font-bold leading-snug">{d.titulo}</span><span className="block text-sm text-muted-foreground">{d.detalhe}</span></span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
          {l.length > 6 ? <li className="px-1 pt-1 text-sm text-muted-foreground">E mais {l.length - 6}, que se veem nas listas abaixo.</li> : null}
        </ul>
      ) : <p className="mt-4 flex items-center gap-3 text-[15px]"><PartyPopper className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />Está tudo no bom caminho este mês.</p>}
    </section>
  );
}

/** Quanto da receita vai para o trabalho; o resto é margem. */
function Barra({ c }: { c: Conta }) {
  const p = c.receita > 0 ? Math.min(100, (c.custo / c.receita) * 100) : c.custo > 0 ? 100 : 0;
  return <span aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"><span className="rounded-l-full bg-[#E8743B]" style={{ width: `${p}%` }} /><span className="flex-1 rounded-r-full bg-[#4462FF]" /></span>;
}

function Empresas({ m, alvo, abrir }: { m: Mes; alvo: number | null; abrir: (s: Servico) => void }) {
  const outro = m.porServico.get("outro");
  return (
    <Bloco titulo="Por empresa">
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {SERVICOS.map((s, i) => {
          const c = m.porServico.get(s.id);
          return (
            <li key={s.id} style={ordem(i)} className="bms-entra">
              <button type="button" onClick={() => abrir(s.id)} className={cn(CARTAO, "bms-mola bms-levanta h-full w-full space-y-3 p-5 text-left")}>
                <span className="flex items-start justify-between gap-2"><span className="min-w-0"><span className="block text-lg font-bold">{s.empresa}</span><span className="block text-sm text-muted-foreground">{s.nome}</span></span>
                  {c ? <Chip tom={tomDaMargem(c, alvo)}>{c.percentagem === null ? "Margem por saber" : `${pct(c.percentagem)} de margem`}</Chip> : null}</span>
                {c ? (
                  <>
                    {c.semCusto ? null : <Barra c={c} />}
                    <span className="grid grid-cols-3 gap-2 text-sm"><Par n="Receita" v={inteiro(c.receita)} /><Par n="Custo" v={custoTexto(c, inteiro)} /><Par n="Margem" v={margemTexto(c, inteiro)} /></span>
                    <span className="block text-sm text-muted-foreground">{c.feitas === 1 ? "1 serviço feito" : `${c.feitas} serviços feitos`}{c.porFazer ? `, ${c.porFazer} por fazer` : ""}</span>
                  </>
                ) : <span className="block text-sm text-muted-foreground">Ainda sem contratos nem serviços neste mês.</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {m.repartidas ? <p className="px-1 text-sm text-muted-foreground">Nos contratos em papel, que não dizem o valor de cada serviço, a avença divide-se pelas horas de cada um.</p> : null}
      {outro && outro.receita > 0 ? <p className="px-1 text-sm text-muted-foreground">Há mais {inteiro(outro.receita)} de receita que não se sabe de que empresa é: contratos ainda sem serviços marcados ou cobranças sem serviço indicado. Conta no total.</p> : null}
    </Bloco>
  );
}
const Par = ({ n, v }: { n: string; v: string }) => <span className="min-w-0"><span className="block text-xs text-muted-foreground">{n}</span><span className="block break-words font-bold tabular-nums">{v}</span></span>;

function Caminho({ l }: { l: readonly { id: string; fase: string; valor_mensal: number | null }[] }) {
  const v = l.reduce((s, n) => s + Number(n.valor_mensal ?? 0), 0);
  if (!v) return null;
  return (
    <Link to="/bmg/pipeline" className={cn(CARTAO, "bms-mola bms-levanta flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 p-5")}>
      <span className="min-w-0 flex-1 basis-60"><span className="block text-lg font-bold">Podem entrar mais {inteiro(v)} por mês</span><span className="block text-sm text-muted-foreground">{l.length === 1 ? "Um negócio com proposta ou contrato por assinar" : `${l.length} negócios com proposta ou contrato por assinar`}</span></span>
      <span className="inline-flex items-center gap-2 font-semibold text-primary">Ver no Pipeline<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
    </Link>
  );
}

function Clientes({ m, alvo, nome }: { m: Mes; alvo: number | null; nome: ReadonlyMap<string, string> }) {
  const l = [...m.porCliente].sort(([, a], [, b]) => b.receita - a.receita || b.custo - a.custo);
  if (!l.length) return null;
  return (
    <Bloco titulo="Por cliente" nota={l.length === 1 ? "1 cliente" : `${l.length} clientes, do que paga mais ao que paga menos`}>
      <ul className={cn(CARTAO, "max-h-[36rem] divide-y divide-border/50 overflow-y-auto px-2 py-1")}>
        {l.map(([id, c]) => (
          <li key={id}>
            <Link to={`/bmg/clientes/${id}?sep=contratos`} className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-2xl p-3 hover:bg-muted/60 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_9rem]">
              <span className="min-w-0 break-words font-bold">{nome.get(id) ?? "Cliente"}</span>
              <span className="hidden text-sm md:block"><Par n="Receita" v={inteiro(c.receita)} /></span><span className="hidden text-sm md:block"><Par n="Custo" v={custoTexto(c, inteiro)} /></span><span className="hidden text-sm md:block"><Par n="Margem" v={margemTexto(c, inteiro)} /></span>
              <span className="justify-self-end"><Chip tom={tomDaMargem(c, alvo)}>{c.semCusto ? "Falta o custo" : c.percentagem === null ? "Sem receita" : pct(c.percentagem)}</Chip></span>
              <span className="col-span-2 text-sm text-muted-foreground md:hidden">{inteiro(c.receita)} de receita, {c.semCusto ? "custo por saber" : `${inteiro(c.custo)} de custo`}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Bloco>
  );
}

function Pessoas({ m }: { m: Mes }) {
  const l = [...m.porPessoa.values()].sort((a, b) => b.minutos - a.minutos);
  if (!l.length) return null;
  return (
    <Bloco titulo="Quem fez o trabalho" nota="Só os serviços já feitos">
      <ul className={cn(CARTAO, "max-h-[36rem] divide-y divide-border/50 overflow-y-auto px-2 py-1")}>
        {l.map((p) => (
          <li key={p.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 p-3">
            <span className="min-w-0 flex-1 basis-44"><span className="block break-words font-bold">{p.nome}</span><span className="block text-sm text-muted-foreground">{p.feitas === 1 ? "1 serviço" : `${p.feitas} serviços`} em {horas(p.minutos)}{p.custo === null ? ", sem custo por hora" : `, ${inteiro(p.custo)} de custo`}</span></span>
            <span className="flex flex-wrap gap-1.5">
              {p.comHora ? <Chip tom={p.aHoras / p.comHora >= 0.9 ? "ok" : "aviso"}><Clock3 className="h-3 w-3" aria-hidden="true" />{pct((p.aHoras / p.comHora) * 100)} a horas</Chip> : null}
              {p.estrelas !== null ? <Chip tom="aviso"><Star className="h-3 w-3 fill-current" aria-hidden="true" />{p.estrelas.toLocaleString("pt-PT", { maximumFractionDigits: 1 })}<span className="sr-only"> de 5 estrelas</span></Chip> : null}
            </span>
          </li>
        ))}
      </ul>
    </Bloco>
  );
}
