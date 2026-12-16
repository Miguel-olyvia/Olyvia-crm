// BMG-Services (fase 1): a página Ocorrências (/edificios/ocorrencias), no visual do protótipo (vOcorrencias): «Todas as
// empresas» ou a empresa, título, texto de apoio e «Nova ocorrência» (bmg.ocorrencias.criar); os 4 KPI (abertas, SLA
// ultrapassado, em risco, extras por faturar) com tom de alerta; Por resolver / Todas / Resolvidas (e, por resolver, só abertas
// ou só em curso), prioridade, pesquisa, páginas de 50; a tabela com o estado em linha. Ordem do servidor: o SLA mais apertado
// primeiro. ?ocorrencia=<id> abre logo a ocorrência (ligação da maquete, de um aviso…).
import { useEffect, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { AlarmClock, Hourglass, Plus, ReceiptText, Search, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterPills } from "@/components/frota/inventarioUi";
import { useCompany } from "@/contexts/CompanyContext";
import { POR_PAGINA, useOcorrencias, type FiltrosOcorrencias } from "@/hooks/bmg/useOcorrencias";
import type { Prioridade } from "@/hooks/bmg/tipos";
import { Cabecalho, Carregando, EmPreparacao, ErroLeitura, KpiRico, PERM_BMG, Segmento, useTemBmg } from "../pecas";
import { FichaOcorrencia } from "./FichaOcorrencia";
import { FormOcorrencia } from "./FormOcorrencia";
import { ListaOcorrencias } from "./ListaOcorrencias";

type FiltroEstado = NonNullable<FiltrosOcorrencias["estado"]>;
type Vista = "resolver" | "todas" | "resolvidas";

const vistaDe = (e: FiltroEstado): Vista => (e === "todas" ? "todas" : e === "resolvida" ? "resolvidas" : "resolver");
const ESTADO_DA_VISTA: Record<Vista, FiltroEstado> = { resolver: "abertas", todas: "todas", resolvidas: "resolvida" };

export function OcorrenciasPagina() {
  const tem = useTemBmg();
  const { activeCompany } = useCompany();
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
  const grupo = tem(PERM_BMG.verGrupoEdificio);
  const vista = vistaDe(estado);

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Ocorrências"; return () => { document.title = antes; }; }, []);

  const abertas = kpis?.abertas ?? 0, ultrapassado = kpis?.sla_ultrapassado ?? 0, risco = kpis?.sla_em_risco ?? 0;
  const v = (n: number | undefined) => (kpis ? n ?? 0 : "—");

  return (
    <div className="space-y-6" data-testid="bmg-ocorrencias">
      <Cabecalho
        migalha={grupo ? "Todas as empresas" : activeCompany?.name ?? "Edifícios"}
        titulo="Ocorrências"
        texto={grupo
          ? "Ordenadas pelo prazo de resposta do contrato de cada edifício. O SLA conta desde o registo. As ocorrências das outras empresas nos edifícios em comum aparecem só para leitura."
          : "Ordenadas pelo prazo de resposta do contrato de cada edifício. O SLA conta desde o registo."}
        acoes={podeCriar && !emPreparacao
          ? <Button type="button" size="lg" className="gap-1.5" onClick={() => setNova(true)}><Plus className="h-4 w-4" aria-hidden="true" />Nova ocorrência</Button>
          : null}
      />
      {emPreparacao ? <EmPreparacao /> : (
        <>
          {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : null}
          <div className="bmg-kpis">
            <KpiRico rotulo="Abertas" valor={v(kpis?.abertas)} icone={TriangleAlert} tom={abertas ? "alerta" : undefined} style={{ "--i": 0 } as CSSProperties}
              sub="aberta ou em curso" aoClicar={() => mudarEstado("abertas")} ativo={estado === "abertas"} rotuloAcao="Mostrar só as por resolver" />
            <KpiRico rotulo="SLA ultrapassado" valor={v(kpis?.sla_ultrapassado)} icone={AlarmClock} tom={ultrapassado ? "alerta" : undefined}
              sub="prazo de resposta passado" subQuente={ultrapassado > 0} style={{ "--i": 1 } as CSSProperties} />
            <KpiRico rotulo="SLA em risco" valor={v(kpis?.sla_em_risco)} icone={Hourglass} tom={risco ? "alerta" : undefined}
              sub="menos de 30 % do prazo" style={{ "--i": 2 } as CSSProperties} />
            <KpiRico rotulo="Extras por faturar" valor={v(kpis?.extras_por_faturar)} icone={ReceiptText}
              sub="fora do contrato, com valor" style={{ "--i": 3 } as CSSProperties} />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Segmento rotulo="Filtrar por estado" valor={vista} aoMudar={(x) => mudarEstado(ESTADO_DA_VISTA[x])} opcoes={[
              { valor: "resolver", rotulo: "Por resolver" }, { valor: "todas", rotulo: "Todas" }, { valor: "resolvidas", rotulo: "Resolvidas" },
            ]} />
            <label className="bmg-pesq" role="search">
              <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="sr-only">Procurar ocorrências</span>
              <input type="search" placeholder="Título, número ou edifício" value={texto} onChange={(e) => setTexto(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap gap-3">
            {vista === "resolver" ? (
              <FilterPills ariaLabel="Por resolver" value={estado} onChange={mudarEstado} options={[
                { value: "abertas", label: "Abertas e em curso" }, { value: "aberta", label: "Só abertas" }, { value: "em_curso", label: "Só em curso" },
              ]} />
            ) : null}
            <FilterPills ariaLabel="Prioridade" value={prioridade} onChange={(p) => { setPrioridade(p); setPagina(0); }} options={[
              { value: "todas", label: "Todas as prioridades" }, { value: "alta", label: "Alta" }, { value: "media", label: "Média" }, { value: "baixa", label: "Baixa" },
            ]} />
          </div>
          {edificio ? (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              Só as ocorrências de um edifício{itens[0]?.edificio_nome ? `: ${itens[0].edificio_nome}` : ""}.
              <Button type="button" size="sm" variant="outline" onClick={() => { const n = new URLSearchParams(params); n.delete("edificio"); setParams(n, { replace: true }); setPagina(0); }}>Ver todos os edifícios</Button>
            </p>
          ) : null}
          {carregando ? <Carregando texto="A carregar as ocorrências…" /> : (
            <ListaOcorrencias itens={itens} aoAbrir={abrir} estadoEmLinha />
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
