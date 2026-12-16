// BMG-Services (fase 4): Agenda operacional (/edificios/agenda), com a estrutura do protótipo (vAgenda): cabeçalho, navegação por
// semana (anterior, seguinte, «Esta semana»), a legenda das empresas e a grelha pessoa × dia. Os blocos vêm de bmg_ler_agenda
// (calculados na leitura, nada guardado): turnos da portaria, limpezas, revisões e inspeções (do técnico), ocorrências abertas,
// backlog e prazos FM sem decisão (do gestor do edifício) e prazos de denúncia dos contratos. Em atraso = âmbar. Clique num bloco =
// abre o que lhe deu origem (a ocorrência, o contrato ou o separador certo da ficha do edifício).
// Pessoas: as das empresas onde a sessão tem bmg.equipas.ver (na BMGest, todas as empresas); sem ela, só a própria (so_proprio).
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useAgenda } from "@/hooks/bmg/useEquipas";
import type { BlocoAgendaF4 } from "@/hooks/bmg/tiposF4";
import { cn } from "@/lib/utils";
import { Avatar, Cabecalho, Carregando, EmPreparacao, ErroLeitura, VazioIlustrado, tomEmpresa, type TomEmpresa } from "../pecas";
import { NotaApoio } from "../contratos/pecasSemDados";
import { ROTULO_TIPO_BLOCO, destinoBloco, segundaDaSemana } from "../equipas/regrasEquipas";
import { cabecalhoDia, diaCurto, diaLocal, diasDaSemana } from "./regrasAgenda";

/** As cores da legenda (as mesmas dos chips das empresas). */
const COR: Record<TomEmpresa | "atraso", string> = {
  clean: "var(--bmg-ok)", m24: "#4462ff", conc: "#5b6cf0", gest: "hsl(var(--muted-foreground))", outra: "hsl(var(--border))", atraso: "hsl(38 95% 50%)",
};
const LEGENDA: readonly [string, string][] = [
  ["BMClean", COR.clean], ["BM24", COR.m24], ["BMConcierge", COR.conc], ["BMGest", COR.gest], ["Em atraso", COR.atraso],
];

const ordemBloco = (a: BlocoAgendaF4, b: BlocoAgendaF4) => String(a.ordem).localeCompare(String(b.ordem)) || a.titulo.localeCompare(b.titulo, "pt");

export function AgendaPagina() {
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const gestora = tipoNegocio === "gestao_fm";
  const [semana, setSemana] = useState(0);
  const inicioPedido = useMemo(() => segundaDaSemana(semana), [semana]);
  const { dados, carregando, emPreparacao, erro, recarregar } = useAgenda(gestora ? null : activeCompany?.id ?? null, inicioPedido);

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Agenda operacional"; return () => { document.title = antes; }; }, []);

  const diasLocais = useMemo(() => diasDaSemana(semana), [semana]);
  const dias = dados?.dias?.length === 7 && dados.inicio === inicioPedido ? dados.dias : diasLocais;
  const hoje = dados?.hoje ?? diaLocal(new Date());
  const inicio = dias[0] ?? hoje, fim = dias[6] ?? hoje;
  const pessoas = dados?.pessoas ?? [];
  const empresaDe = useMemo(() => new Map(pessoas.map((p) => [p.pessoa_id, p.empresa])), [pessoas]);
  const porCelula = useMemo(() => {
    const m = new Map<string, BlocoAgendaF4[]>();
    for (const b of dados?.blocos ?? []) {
      const k = `${b.pessoa_id}|${b.dia}`;
      const l = m.get(k) ?? [];
      l.push(b);
      m.set(k, l);
    }
    for (const l of m.values()) l.sort(ordemBloco);
    return m;
  }, [dados]);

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

      {dados?.so_proprio ? <NotaApoio icone={Info}>Mostra só a sua agenda: ver a das equipas pede a permissão «Equipas».</NotaApoio> : null}

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Legenda">
        {LEGENDA.map(([n, c]) => (
          <li key={n} className="inline-flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded-sm" style={{ background: c }} aria-hidden="true" />{n}</li>
        ))}
      </ul>

      {emPreparacao ? <EmPreparacao /> : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : carregando && !dados ? <Carregando /> : pessoas.length === 0 ? (
        <VazioIlustrado titulo="Sem pessoas para mostrar." texto="As pessoas vêm do RH da Olyvia: aparecem as das empresas cujas equipas pode ver." />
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
            {pessoas.map((p) => (
              <div key={p.pessoa_id} role="row" className="contents">
                <div role="rowheader" className="flex items-center gap-2.5 border-b px-3 py-2">
                  <Avatar nome={p.nome} empresa={p.empresa} tamanho={32} />
                  <span className="min-w-0"><b className="block truncate text-sm">{p.nome}</b><small className="block truncate text-muted-foreground">{[p.cargo, p.empresa].filter(Boolean).join(" · ")}</small></span>
                </div>
                {dias.map((d) => (
                  <div key={d} role="cell" className={cn("flex min-h-[64px] flex-col gap-1.5 border-b border-l p-1.5", d === hoje && "bg-[color:var(--bmg-linha-hover)]")}>
                    {(porCelula.get(`${p.pessoa_id}|${d}`) ?? []).map((x, i) => {
                      const para = destinoBloco(x);
                      const estilo = { borderLeft: `4px solid ${x.atraso ? COR.atraso : COR[tomEmpresa(empresaDe.get(x.pessoa_id))]}` } as CSSProperties;
                      const sub = [x.edificio_nome, x.detalhe && x.detalhe !== "em atraso" ? x.detalhe : null, ROTULO_TIPO_BLOCO[x.tipo]].filter(Boolean).join(" · ");
                      const corpo = (
                        <>
                          <b className="line-clamp-2">{x.titulo}</b>
                          <span className="block truncate text-muted-foreground">{sub}{x.atraso ? " · em atraso" : ""}</span>
                        </>
                      );
                      const cls = "block rounded-md border bg-card px-2 py-1 text-left text-xs leading-snug shadow-sm";
                      return para ? (
                        <Link key={`${x.tipo}-${x.ref_id}-${i}`} to={para} style={estilo} title={`${x.titulo}${x.atraso ? " · em atraso" : ""}`}
                          className={cn(cls, "transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>{corpo}</Link>
                      ) : <div key={`${x.tipo}-${x.ref_id}-${i}`} className={cls} style={estilo}>{corpo}</div>;
                    })}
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
