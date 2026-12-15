// BMG-Services (fase 1): a página Ocorrências (/edificios/ocorrencias) da empresa ativa: KPIs (abertas, SLA ultrapassado, em risco,
// extras por faturar) que filtram, pílulas de estado e prioridade, pesquisa, páginas de 50 e «Nova ocorrência». Ordem do servidor:
// o SLA mais apertado primeiro. ?ocorrencia=<id> abre logo a ocorrência (ligação da maquete, de um aviso…).
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FilterPills, KpiGrid, KpiTile } from "@/components/frota/inventarioUi";
import { POR_PAGINA, useOcorrencias, type FiltrosOcorrencias } from "@/hooks/bmg/useOcorrencias";
import type { Prioridade } from "@/hooks/bmg/tipos";
import { Cabecalho, Carregando, EmPreparacao, ErroLeitura, PERM_BMG, useTemBmg } from "../pecas";
import { FichaOcorrencia } from "./FichaOcorrencia";
import { FormOcorrencia } from "./FormOcorrencia";
import { ListaOcorrencias } from "./ListaOcorrencias";

type FiltroEstado = NonNullable<FiltrosOcorrencias["estado"]>;

export function OcorrenciasPagina() {
  const tem = useTemBmg();
  const [params, setParams] = useSearchParams();
  const [estado, setEstado] = useState<FiltroEstado>("abertas");
  const [prioridade, setPrioridade] = useState<Prioridade | "todas">("todas");
  const [texto, setTexto] = useState("");
  const [pesquisa, setPesquisa] = useState("");
  const [pagina, setPagina] = useState(0);
  const [nova, setNova] = useState(false);
  const aberta = params.get("ocorrencia");
  const abrir = (id: string | null) => {
    const n = new URLSearchParams(params);
    if (id) n.set("ocorrencia", id); else n.delete("ocorrencia");
    setParams(n, { replace: true });
  };

  // a pesquisa vai ao servidor meio segundo depois de parar de escrever
  useEffect(() => { const t = setTimeout(() => { setPesquisa(texto.trim()); setPagina(0); }, 400); return () => clearTimeout(t); }, [texto]);

  const edificio = params.get("edificio") || undefined;
  const filtros: FiltrosOcorrencias = { edificio_id: edificio, estado, prioridade: prioridade === "todas" ? undefined : prioridade, pesquisa: pesquisa || undefined };
  const { itens, total, kpis, carregando, emPreparacao, erro, recarregar } = useOcorrencias(filtros, pagina);
  const mudarEstado = (e: FiltroEstado) => { setEstado(e); setPagina(0); };
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const podeCriar = tem(PERM_BMG.ocorrenciasCriar);

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Ocorrências"; return () => { document.title = antes; }; }, []);

  return (
    <div className="space-y-5" data-testid="bmg-ocorrencias">
      <Cabecalho
        titulo="Ocorrências"
        texto={tem(PERM_BMG.verGrupoEdificio)
          ? "Ordenadas pelo prazo de resposta (SLA). Inclui as ocorrências das outras empresas nos edifícios em comum, só para leitura."
          : "Ordenadas pelo prazo de resposta (SLA). O prazo conta desde o registo."}
        acoes={podeCriar && !emPreparacao ? <Button type="button" className="gap-1.5" onClick={() => setNova(true)}><Plus className="h-4 w-4" aria-hidden="true" />Nova ocorrência</Button> : null}
      />
      {emPreparacao ? <EmPreparacao /> : (
        <>
          {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : null}
          <KpiGrid>
            <KpiTile label="Abertas" value={kpis?.abertas ?? "—"} hint="aberta ou em curso" tone={kpis?.abertas ? "bad" : undefined}
              onClick={() => mudarEstado("abertas")} active={estado === "abertas"} actionLabel="Mostrar só as por resolver" />
            <KpiTile label="SLA ultrapassado" value={kpis?.sla_ultrapassado ?? "—"} hint="prazo de resposta passado" tone={kpis?.sla_ultrapassado ? "bad" : undefined} />
            <KpiTile label="SLA em risco" value={kpis?.sla_em_risco ?? "—"} hint="menos de 30 % do prazo" tone={kpis?.sla_em_risco ? "warn" : undefined} />
            <KpiTile label="Extras por faturar" value={kpis?.extras_por_faturar ?? "—"} hint="fora do contrato, com valor" />
          </KpiGrid>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3">
              <FilterPills ariaLabel="Estado" value={estado} onChange={mudarEstado} options={[
                { value: "abertas", label: "Por resolver" }, { value: "aberta", label: "Abertas" }, { value: "em_curso", label: "Em curso" },
                { value: "resolvida", label: "Resolvidas" }, { value: "todas", label: "Todas" },
              ]} />
              <FilterPills ariaLabel="Prioridade" value={prioridade} onChange={(v) => { setPrioridade(v); setPagina(0); }} options={[
                { value: "todas", label: "Todas as prioridades" }, { value: "alta", label: "Alta" }, { value: "media", label: "Média" }, { value: "baixa", label: "Baixa" },
              ]} />
            </div>
            <div className="relative w-full max-w-xs" role="search">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" aria-label="Procurar ocorrências" placeholder="Título, número ou edifício" className="pl-9" value={texto} onChange={(e) => setTexto(e.target.value)} />
            </div>
          </div>
          {edificio ? (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              Só as ocorrências de um edifício{itens[0]?.edificio_nome ? `: ${itens[0].edificio_nome}` : ""}.
              <Button type="button" size="sm" variant="outline" onClick={() => { const n = new URLSearchParams(params); n.delete("edificio"); setParams(n, { replace: true }); setPagina(0); }}>Ver todos os edifícios</Button>
            </p>
          ) : null}
          {carregando ? <Carregando texto="A carregar as ocorrências…" /> : (
            <ListaOcorrencias itens={itens} aoAbrir={abrir} />
          )}
          {total > POR_PAGINA ? (
            <nav aria-label="Páginas" className="flex items-center justify-end gap-2 text-sm">
              <Button type="button" size="sm" variant="outline" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>Anterior</Button>
              <span className="tabular-nums">Página {pagina + 1} de {paginas} · {total} ocorrências</span>
              <Button type="button" size="sm" variant="outline" disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)}>Seguinte</Button>
            </nav>
          ) : null}
        </>
      )}
      {aberta ? <FichaOcorrencia key={aberta} id={aberta} verCustos={tem(PERM_BMG.custosVer)} aoFechar={() => abrir(null)} /> : null}
      {nova ? <FormOcorrencia aoFechar={() => setNova(false)} aoGravar={(id) => abrir(id)} /> : null}
    </div>
  );
}
