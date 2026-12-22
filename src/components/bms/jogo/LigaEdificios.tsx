// BMLar Beta (18/12/2026): a liga dos edifícios e a pontuação das subempresas, no Overview (especificação, secção 20.5 I).
// Todos os edifícios que a empresa ativa vê, pela saúde, com os piores em cima (para agir). Por baixo, cada subempresa: tarefas a
// horas, avaliação média do cliente e quantas avaliações (últimos 30 dias). NUNCA por técnico.
// No computador e no tablet é uma tabela; a 375 px passa a cartões empilhados.
// 21/12 (fase E do plano 2.0): para agir de facto: o resumo por faixa (que filtra), o filtro por cliente e, em cada edifício,
// o que mais lhe sobe a saúde agora, com «Agir» (abre o edifício).
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus, TriangleAlert } from "lucide-react";
import { useLigaDaSaude } from "@/hooks/bms/useSaudeBms";
import { cn } from "@/lib/utils";
import { ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { NOME_FAIXA, textoTendencia, type FaixaSaude } from "./regrasLiga";
import { clientesDaLiga, filtrarLiga, resumoDaLiga } from "./regrasBairro";
import type { LinhaLiga } from "./regrasSaude";
import { COR_FAIXA, EstrelasFixas, IconeFaixa, MedalhaSaude } from "./saudePecas";

function Tendencia({ valor }: { valor: number | null }) {
  const t = textoTendencia(valor);
  const Icone = t.sentido === "sobe" ? ArrowUpRight : t.sentido === "desce" ? ArrowDownRight : Minus;
  const dito = t.sentido === "sobe" ? `subiu ${valor}` : t.sentido === "desce" ? `desceu ${Math.abs(valor ?? 0)}` : t.sentido === "igual" ? "igual" : "sem dados";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-sm font-semibold tabular-nums",
        // o texto leva o verde escuro (contraste); o ícone fica com o verde do tema
        t.sentido === "sobe" ? COR_FAIXA.boa.texto : t.sentido === "desce" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      <Icone className={cn("h-4 w-4", t.sentido === "sobe" && COR_FAIXA.boa.icone)} aria-hidden="true" />
      <span aria-hidden="true">{t.texto}</span>
      <span className="sr-only">{`Em 7 dias: ${dito}`}</span>
    </span>
  );
}

function Problemas({ n }: { n: number }) {
  if (n === 0) return <span className="text-sm text-muted-foreground">0</span>;
  return (
    <span className="inline-flex items-center gap-1 text-sm font-semibold text-destructive">
      <TriangleAlert className="h-4 w-4" aria-hidden="true" />
      {n}
    </span>
  );
}

function Esqueleto({ feitos, total }: { feitos: number; total: number }) {
  return (
    <div role="status" aria-label="A calcular a liga dos edifícios" className="space-y-2 rounded-3xl bg-card p-5 shadow-cartao">
      <p className="text-sm text-muted-foreground">
        {total > 0 ? `A calcular a saúde dos edifícios: ${feitos} de ${total}.` : "A ler os edifícios…"}
      </p>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-full bg-muted motion-safe:animate-pulse" />
          <div className="h-3 flex-1 bg-muted motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  );
}

const ligacao = (l: LinhaLiga) => `/bmg/edificios/${l.id}`;

/** O que mais sobe a saúde do edifício, com «Agir». */
function Agir({ l, compacto = false }: { l: LinhaLiga; compacto?: boolean }) {
  if (!l.sugestao) return <span className="text-sm text-muted-foreground">Nada a subir agora</span>;
  return (
    <span className={cn("flex min-w-0 items-center gap-2", compacto && "w-full")}>
      <span className="min-w-0 flex-1 text-sm">
        <span className="break-words">{l.sugestao.texto}</span>{" "}
        <span className={cn("whitespace-nowrap font-semibold", COR_FAIXA.boa.texto)}>+{l.sugestao.pontos}</span>
      </span>
      <Link
        to={ligacao(l)} aria-label={`Agir em ${l.nome}: ${l.sugestao.texto}`}
        className="inline-flex min-h-11 shrink-0 items-center gap-1 bms-mola rounded-full bg-secondary text-secondary-foreground px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Agir<ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </span>
  );
}

const FAIXAS: readonly FaixaSaude[] = ["fraca", "atencao", "boa"];

export function LigaEdificios(): JSX.Element {
  return <LigaEdificiosVista {...useLigaDaSaude()} />;
}

/** A liga com os dados já lidos (a bancada mostra-a com dados de exemplo). */
export function LigaEdificiosVista({ linhas: todas, empresas, isLoading, error, progresso, semCalculo, avisos }: ReturnType<typeof useLigaDaSaude>): JSX.Element {
  const [faixa, setFaixa] = useState<FaixaSaude | null>(null);
  const [cliente, setCliente] = useState<string | null>(null);
  const resumo = useMemo(() => resumoDaLiga(cliente ? todas.filter((l) => l.cliente === cliente) : todas), [todas, cliente]);
  const clientes = useMemo(() => clientesDaLiga(todas), [todas]);
  const linhas = useMemo(() => filtrarLiga(todas, faixa, cliente), [todas, faixa, cliente]);

  return (
    <section aria-labelledby="titulo-liga" className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h2 id="titulo-liga" className="text-2xl font-semibold">Liga dos edifícios</h2>
        <Etiqueta>Os piores em cima, para agir</Etiqueta>
      </div>

      {isLoading ? (
        <Esqueleto feitos={progresso.feitos} total={progresso.total} />
      ) : error ? (
        <ErroLeitura erro={error} />
      ) : todas.length === 0 && semCalculo.length > 0 ? null : todas.length === 0 ? (
        <Vazio titulo="Ainda não há edifícios." texto="Quando houver edifícios com ativos registados, a liga mostra a saúde de cada um." />
      ) : (
        <>
          {/* o resumo por faixa (cada um filtra a liga) e o filtro por cliente */}
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar pela saúde">
              {FAIXAS.map((f) => (
                <button
                  key={f} type="button" aria-pressed={faixa === f} onClick={() => setFaixa((x) => (x === f ? null : f))}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold bms-mola focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    faixa === f ? "bg-primary text-primary-foreground" : "bg-card shadow-cartao",
                  )}
                >
                  <IconeFaixa faixa={f} className={cn("h-4 w-4", faixa === f ? "" : COR_FAIXA[f].icone)} />
                  <span className="tabular-nums">{resumo[f]}</span>
                  <span className="font-normal">{NOME_FAIXA[f].toLowerCase()}</span>
                </button>
              ))}
            </div>
            {clientes.length > 1 ? (
              <label className="ml-auto flex min-w-0 flex-col gap-1 text-[13px] font-semibold text-muted-foreground">
                Cliente
                <select
                  value={cliente ?? ""} onChange={(e) => setCliente(e.target.value || null)}
                  className="min-h-11 max-w-full rounded-full bg-card px-4 text-sm shadow-cartao font-normal normal-case tracking-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Todos</option>
                  {clientes.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            ) : null}
          </div>
          {linhas.length === 0 ? (
            <p role="status" className="rounded-3xl bg-card p-5 shadow-cartao text-sm text-muted-foreground">
              Nenhum edifício com este filtro.{" "}
              <button type="button" className="min-h-11 font-semibold text-foreground underline underline-offset-4" onClick={() => { setFaixa(null); setCliente(null); }}>Ver todos</button>
            </p>
          ) : null}
          {/* tablet e computador: tabela */}
          <div className={cn("hidden overflow-hidden rounded-3xl bg-card shadow-cartao", linhas.length && "md:block")}>
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Edifícios pela saúde, do pior para o melhor</caption>
              <thead className="bg-[hsl(var(--cartao-dentro))]">
                <tr>
                  {["#", "Edifício", "Cliente", "Saúde", "7 dias", "Problemas abertos", "O que mais sobe"].map((h) => (
                    <th key={h} scope="col" className="px-3 py-3 text-[13px] font-semibold text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.id} className="border-t border-border/50 hover:bg-muted/50">
                    <td className="px-3 py-2 font-mono text-xs tabular-nums text-muted-foreground">{l.posicao}</td>
                    <td className="px-3 py-2">
                      <Link to={ligacao(l)} className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {l.nome}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{l.cliente}</td>
                    <td className="px-3 py-2"><MedalhaSaude valor={l.valor} estrelas={l.estrelas} tamanho="pequena" /></td>
                    <td className="px-3 py-2"><Tendencia valor={l.tendencia7d} /></td>
                    <td className="px-3 py-2"><Problemas n={l.problemasAbertos} /></td>
                    <td className="px-3 py-2"><Agir l={l} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* telemóvel: cartões empilhados */}
          <ol className="space-y-2 md:hidden">
            {linhas.map((l) => (
              <li key={l.id} className="rounded-3xl bg-card shadow-cartao">
                <Link to={ligacao(l)} className="flex min-h-11 flex-col gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="mr-2 font-mono text-xs text-muted-foreground">{l.posicao}.</span>
                      <span className="break-words font-semibold">{l.nome}</span>
                      <span className="block break-words text-sm text-muted-foreground">{l.cliente}</span>
                    </span>
                    <MedalhaSaude valor={l.valor} estrelas={l.estrelas} tamanho="pequena" />
                  </span>
                  <span className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-2">7 dias <Tendencia valor={l.tendencia7d} /></span>
                    <span className="inline-flex items-center gap-2">Problemas abertos <Problemas n={l.problemasAbertos} /></span>
                  </span>
                </Link>
                {l.sugestao ? <div className="px-4 pb-4"><Agir l={l} compacto /></div> : null}
              </li>
            ))}
          </ol>
        </>
      )}

      {!isLoading && !error && (avisos.length > 0 || semCalculo.length > 0) ? (
        <div role="status" className="space-y-1 rounded-3xl bg-card shadow-cartao p-3 text-sm leading-relaxed">
          {avisos.map((a) => <p key={a}>{a}</p>)}
          {semCalculo.length > 0 ? (
            <p>
              Não foi possível calcular a saúde de {semCalculo.length === 1 ? "um edifício" : `${semCalculo.length} edifícios`}:{" "}
              <span className="break-words font-semibold">{semCalculo.map((e) => e.nome).join(", ")}</span>. Não {semCalculo.length === 1 ? "entra" : "entram"} na liga.
            </p>
          ) : null}
        </div>
      ) : null}

      {!isLoading && !error ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg font-semibold">Subempresas</h3>
            <span className="text-xs text-muted-foreground">Últimos 30 dias. Sempre por empresa, nunca por técnico.</span>
          </div>
          {empresas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Ainda não há tarefas com dia passado para pontuar.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {empresas.map((e) => (
                <li key={e.empresaId} className="min-w-0 rounded-3xl bg-card p-5 shadow-cartao">
                  <p className="bms-titulo break-words text-lg font-semibold">{e.nome}</p>
                  <dl className="mt-3 grid grid-cols-3 gap-2">
                    <div className="min-w-0">
                      <dt className="text-xs leading-tight text-muted-foreground">A horas</dt>
                      <dd className="bms-titulo mt-1 text-xl font-semibold tabular-nums">
                        {e.percentagemAHoras == null ? "—" : `${e.percentagemAHoras} %`}
                      </dd>
                      <dd className="text-xs text-muted-foreground">{`${e.aHoras} de ${e.devidas}`}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs leading-tight text-muted-foreground">Avaliação</dt>
                      <dd className="bms-titulo mt-1 text-xl font-semibold tabular-nums">
                        {e.avaliacaoMedia == null ? "—" : e.avaliacaoMedia.toLocaleString("pt-PT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                      </dd>
                      {e.avaliacaoMedia != null ? <dd><EstrelasFixas n={e.avaliacaoMedia} tamanho="h-3 w-3" /></dd> : null}
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs leading-tight text-muted-foreground">Avaliações</dt>
                      <dd className="bms-titulo mt-1 text-xl font-semibold tabular-nums">{e.avaliacoes}</dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
