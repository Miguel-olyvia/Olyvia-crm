// BMG-Services (16/12): Agenda operacional (/edificios/agenda), com a estrutura do protótipo (vAgenda): cabeçalho, navegação por
// semana (anterior, seguinte, «Esta semana»), a legenda das empresas e a grelha pessoa × dia. Turnos, limpezas, revisões e
// inspeções chegam na fase 4; por agora a grelha tem só o que a fase 1 já tem: as ocorrências por resolver atribuídas (clique =
// abre a ocorrência). As linhas são as pessoas da empresa (bmg_pessoas_resumo) e os responsáveis dessas ocorrências.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import { cn } from "@/lib/utils";
import { Avatar, Cabecalho, Carregando, EmPreparacao, ErroLeitura, VazioIlustrado, tomEmpresa, type TomEmpresa } from "../pecas";
import { FASE, NotaApoio } from "../contratos/pecasSemDados";
import { MAXIMO_AGENDA, useOcorrenciasPorResolver } from "./useOcorrenciasPorResolver";
import { blocosDaSemana, cabecalhoDia, diaCurto, diaLocal, diasDaSemana, pessoasDaAgenda } from "./regrasAgenda";

/** As cores da legenda do protótipo. */
const COR: Record<TomEmpresa | "atraso", string> = {
  clean: "var(--bmg-ok)", m24: "#4462ff", conc: "#b4561f", gest: "hsl(var(--muted-foreground))", outra: "hsl(var(--border))", atraso: "hsl(38 95% 50%)",
};
const LEGENDA: readonly [string, string][] = [
  ["BMClean", COR.clean], ["BM24", COR.m24], ["Concierge (BMGest)", COR.conc], ["BMGest", COR.gest], ["Em atraso", COR.atraso],
];

export function AgendaPagina() {
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const gestora = tipoNegocio === "gestao_fm";
  const [semana, setSemana] = useState(0);
  const { pessoas, carregando: aCarregarPessoas } = usePessoasResumo(activeCompany?.id);
  const { ocorrencias, total, carregando, emPreparacao, erro, recarregar } = useOcorrenciasPorResolver();

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Agenda operacional"; return () => { document.title = antes; }; }, []);

  const dias = useMemo(() => diasDaSemana(semana), [semana]);
  const hoje = diaLocal(new Date());
  const blocos = useMemo(() => blocosDaSemana(ocorrencias, dias), [ocorrencias, dias]);
  const linhas = useMemo(() => pessoasDaAgenda(pessoas, activeCompany?.name ?? null, ocorrencias), [pessoas, activeCompany?.name, ocorrencias]);
  const inicio = dias[0] ?? hoje, fim = dias[6] ?? hoje;

  return (
    <div className="space-y-6" data-testid="bmg-agenda">
      <Cabecalho
        migalha={`${gestora ? "Todas as empresas" : activeCompany?.name ?? "Edifícios"} · pessoas do RH da Olyvia`}
        titulo="Agenda operacional"
        texto="Turnos, limpezas, revisões, inspeções e ocorrências atribuídas, por pessoa e por dia. Clique num bloco para o abrir."
        acoes={(
          <div className="flex items-center gap-2" role="group" aria-label="Semana">
            <Button type="button" variant="outline" size="icon" onClick={() => setSemana((s) => s - 1)} aria-label="Semana anterior"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
            <span className="bmg-num font-semibold" aria-live="polite">{diaCurto(inicio)} – {diaCurto(fim)}</span>
            <Button type="button" variant="outline" size="icon" onClick={() => setSemana((s) => s + 1)} aria-label="Semana seguinte"><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
            {semana !== 0 ? <Button type="button" variant="outline" size="sm" onClick={() => setSemana(0)}>Esta semana</Button> : null}
          </div>
        )}
      />

      <NotaApoio icone={Info}>
        Por agora a agenda mostra as ocorrências por resolver atribuídas a cada pessoa. Turnos, limpezas, revisões e inspeções chegam na fase {FASE.agenda}.
        {total > MAXIMO_AGENDA ? ` Mostra as ${MAXIMO_AGENDA} com o prazo mais apertado de ${total}.` : null}
      </NotaApoio>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Legenda">
        {LEGENDA.map(([n, c]) => (
          <li key={n} className="inline-flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded-sm" style={{ background: c }} aria-hidden="true" />{n}</li>
        ))}
      </ul>

      {emPreparacao ? <EmPreparacao /> : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : carregando || aCarregarPessoas ? <Carregando /> : linhas.length === 0 ? (
        <VazioIlustrado titulo="Sem pessoas nem tarefas para mostrar."
          texto={`A lista de pessoas vem do RH e só aparece a quem atribui trabalho. Turnos, limpezas, revisões e inspeções chegam na fase ${FASE.agenda}.`} />
      ) : (
        <div className="bmg-painel overflow-x-auto">
          <div role="table" aria-label={`Agenda de ${diaCurto(inicio)} a ${diaCurto(fim)}`} className="grid min-w-[1080px]"
            style={{ gridTemplateColumns: "minmax(200px, 1.3fr) repeat(7, minmax(120px, 1fr))" }}>
            <div role="row" className="contents">
              <div role="columnheader" className="border-b px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pessoa</div>
              {dias.map((d) => (
                <div key={d} role="columnheader" className={cn("border-b border-l px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground", d === hoje && "bg-[color:var(--bmg-linha-hover)] text-foreground")}>
                  {cabecalhoDia(d)}{d === hoje ? " · hoje" : ""}
                </div>
              ))}
            </div>
            {linhas.map((p) => (
              <div key={p.id} role="row" className="contents">
                <div role="rowheader" className="flex items-center gap-2.5 border-b px-3 py-2">
                  <Avatar nome={p.nome} empresa={p.empresa} tamanho={32} />
                  <span className="min-w-0"><b className="block truncate text-sm">{p.nome}</b><small className="block truncate text-muted-foreground">{p.cargo ?? p.empresa ?? ""}</small></span>
                </div>
                {dias.map((d) => (
                  <div key={d} role="cell" className={cn("flex min-h-[64px] flex-col gap-1.5 border-b border-l p-1.5", d === hoje && "bg-[color:var(--bmg-linha-hover)]")}>
                    {blocos.filter((x) => x.pessoaId === p.id && x.dia === d).map((x) => (
                      <Link key={x.id} to={`/edificios/ocorrencias?ocorrencia=${encodeURIComponent(x.id)}`}
                        className="block rounded-md border bg-card px-2 py-1 text-left text-xs leading-snug shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        style={{ borderLeft: `4px solid ${x.atraso ? COR.atraso : COR[tomEmpresa(x.empresa)]}` } as CSSProperties}
                        title={`${x.titulo}${x.atraso ? " · em atraso" : ""}`}>
                        <b className="line-clamp-2">{x.titulo}</b>
                        <span className="block truncate text-muted-foreground">{x.subtitulo}{x.atraso ? " · em atraso" : ""}</span>
                      </Link>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default AgendaPagina;
