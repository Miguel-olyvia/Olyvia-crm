// BMLar Beta (18/12/2026): a liga dos edifícios e a pontuação das subempresas, no Overview (especificação, secção 20.5 I).
// Todos os edifícios que a empresa ativa vê, pela saúde, com os piores em cima (para agir). Por baixo, cada subempresa: tarefas a
// horas, avaliação média do cliente e quantas avaliações (últimos 30 dias). NUNCA por técnico.
// No computador e no tablet é uma tabela; a 375 px passa a cartões empilhados.
import { Link } from "react-router-dom";
import { ArrowDownRight, ArrowUpRight, Minus, TriangleAlert } from "lucide-react";
import { useLigaDaSaude } from "@/hooks/bms/useSaudeBms";
import { cn } from "@/lib/utils";
import { ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { textoTendencia } from "./regrasLiga";
import type { LinhaLiga } from "./regrasSaude";
import { COR_FAIXA, EstrelasFixas, MedalhaSaude } from "./saudePecas";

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
    <div role="status" aria-label="A calcular a liga dos edifícios" className="space-y-2 border border-border p-4">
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

export function LigaEdificios(): JSX.Element {
  const { linhas, empresas, isLoading, error, progresso, semCalculo, avisos } = useLigaDaSaude();

  return (
    <section aria-labelledby="titulo-liga" className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-foreground pb-2">
        <h2 id="titulo-liga" className="text-2xl font-semibold">Liga dos edifícios</h2>
        <Etiqueta>Os piores em cima, para agir</Etiqueta>
      </div>

      {isLoading ? (
        <Esqueleto feitos={progresso.feitos} total={progresso.total} />
      ) : error ? (
        <ErroLeitura erro={error} />
      ) : linhas.length === 0 && semCalculo.length > 0 ? null : linhas.length === 0 ? (
        <Vazio titulo="Ainda não há edifícios." texto="Quando houver edifícios com ativos registados, a liga mostra a saúde de cada um." />
      ) : (
        <>
          {/* tablet e computador: tabela */}
          <div className="hidden border border-border md:block">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Edifícios pela saúde, do pior para o melhor</caption>
              <thead className="border-b border-border bg-card">
                <tr>
                  {["#", "Edifício", "Cliente", "Saúde", "7 dias", "Problemas abertos"].map((h) => (
                    <th key={h} scope="col" className="px-3 py-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.id} className="border-b border-border last:border-b-0 hover:bg-card">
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* telemóvel: cartões empilhados */}
          <ol className="space-y-2 md:hidden">
            {linhas.map((l) => (
              <li key={l.id} className="border border-border bg-card">
                <Link to={ligacao(l)} className="flex min-h-11 flex-col gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="mr-2 font-mono text-xs text-muted-foreground">{l.posicao}.</span>
                      <span className="break-words font-semibold">{l.nome}</span>
                      <span className="block break-words text-sm text-muted-foreground">{l.cliente}</span>
                    </span>
                    <MedalhaSaude valor={l.valor} estrelas={l.estrelas} tamanho="pequena" />
                  </span>
                  <span className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-2">7 dias <Tendencia valor={l.tendencia7d} /></span>
                    <span className="inline-flex items-center gap-2">Problemas abertos <Problemas n={l.problemasAbertos} /></span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </>
      )}

      {!isLoading && !error && (avisos.length > 0 || semCalculo.length > 0) ? (
        <div role="status" className="space-y-1 border border-border bg-card p-3 text-sm leading-relaxed">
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
                <li key={e.empresaId} className="min-w-0 border border-border p-4">
                  <p className="bms-titulo break-words text-lg font-semibold">{e.nome}</p>
                  <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3">
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase leading-tight tracking-[0.14em] text-muted-foreground">A horas</dt>
                      <dd className="bms-titulo mt-1 text-xl font-semibold tabular-nums">
                        {e.percentagemAHoras == null ? "—" : `${e.percentagemAHoras} %`}
                      </dd>
                      <dd className="text-[11px] text-muted-foreground">{`${e.aHoras} de ${e.devidas}`}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase leading-tight tracking-[0.14em] text-muted-foreground">Avaliação</dt>
                      <dd className="bms-titulo mt-1 text-xl font-semibold tabular-nums">
                        {e.avaliacaoMedia == null ? "—" : e.avaliacaoMedia.toLocaleString("pt-PT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                      </dd>
                      {e.avaliacaoMedia != null ? <dd><EstrelasFixas n={e.avaliacaoMedia} tamanho="h-3 w-3" /></dd> : null}
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase leading-tight tracking-[0.14em] text-muted-foreground">Avaliações</dt>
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
