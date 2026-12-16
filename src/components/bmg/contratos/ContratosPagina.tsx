// BMG-Services (fase 3): Contratos (avenças) (/edificios/contratos), com a estrutura do protótipo (vContratos) e os dados da fase 3
// (bmg_ler_contratos): cabeçalho, os 4 KPI (contratos ativos, valor mensal, renovações em 60 dias, valor anual), «Renovações a
// tratar», o filtro de estado (com «Denunciado»), a lista em tabela ou cartões e a ficha do contrato com as ações.
// Decisão: um contrato por serviço e por edifício. «Novo contrato» e as ações só com `pode_criar` / `pode_editar` do servidor
// (bmg.contratos.editar na dona do edifício, a BMGest): Direção e Financeiro. As filhas (BM24, BMClean, BMConcierge…) veem só
// para leitura. O gestor FM vê os contratos da própria empresa e, dos das outras, SÓ os prazos (bmg_ler_prazos_contratos, sem
// valores). A empresa de cada contrato é a que vem da RPC (ChipEmpresa), nunca deduzida do serviço.
import { useEffect, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClock, Euro, FileSignature, LayoutGrid, List, Plus, Search, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useContratos, usePrazosContratos } from "@/hooks/bmg/useContratos";
import type { EstadoContratoVista } from "@/hooks/bmg/tiposF3";
import { Cabecalho, Carregando, EmPreparacao, ErroLeitura, KpiRico, Seccao, Segmento, SeloSoLeitura, VazioIlustrado, fEur } from "../pecas";
import { FichaContrato } from "./FichaContrato";
import { FormContrato } from "./FormContrato";
import { CartoesContratos, RenovacoesATratar, TabelaContratos, TabelaPrazos } from "./ListaContratos";
import { FILTRO_ESTADOS, ROTULO_ESTADO_CONTRATO, filtrarContratos, prazosSoDePrazo } from "./regrasContratos";

export { COLUNAS_CONTRATOS } from "./ListaContratos";

type Vista = "lista" | "cartoes";

export function ContratosPagina() {
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const gestora = tipoNegocio === "gestao_fm";
  const [estado, setEstado] = useState<EstadoContratoVista | "">("");
  const [pesquisa, setPesquisa] = useState("");
  const [vista, setVista] = useState<Vista>("lista");
  const [novo, setNovo] = useState(false);
  const [params, setParams] = useSearchParams();
  const aberto = params.get("contrato");
  const abrir = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("contrato", id); else n.delete("contrato"); return n; });

  const lista = useContratos();
  const prazos = usePrazosContratos({ ativo: !lista.emPreparacao });
  const soPrazos = prazosSoDePrazo(prazos.prazos, lista.contratos);
  const filtrados = filtrarContratos(lista.contratos, estado, pesquisa);
  const k = lista.kpis;
  const soLeitura = !lista.carregando && !lista.podeCriar;

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Contratos (avenças)"; return () => { document.title = antes; }; }, []);

  return (
    <div className="space-y-6" data-testid="bmg-contratos">
      <Cabecalho
        migalha={gestora ? "Todas as empresas" : activeCompany?.name ?? "Edifícios"}
        titulo={<>Contratos (avenças){soLeitura && !lista.emPreparacao ? <SeloSoLeitura /> : null}</>}
        texto="Um contrato por serviço e por edifício, com valor mensal, SLA de resposta e atualização anual."
        acoes={lista.podeCriar ? (
          <Button type="button" size="lg" className="gap-1.5" onClick={() => setNovo(true)}><Plus className="h-4 w-4" aria-hidden="true" />Novo contrato</Button>
        ) : null}
      />

      {lista.emPreparacao ? <EmPreparacao texto="Os contratos ainda não estão ligados à base de dados desta empresa." /> : (
        <>
          <div className="bmg-kpis">
            <KpiRico rotulo="Contratos ativos" valor={k ? k.ativos : "—"} icone={FileSignature} sub="ativos e em renovação" style={{ "--i": 0 } as CSSProperties} />
            <KpiRico rotulo="Valor mensal" valor={k ? fEur(k.valor_mensal) : "—"} icone={Euro} sub="soma das avenças ativas" style={{ "--i": 1 } as CSSProperties} />
            <KpiRico rotulo="Renovações em 60 dias" valor={k ? k.renovacoes_60d : "—"} icone={CalendarClock} tom={k?.renovacoes_60d ? "alerta" : undefined}
              sub={k?.denuncias_15d ? `${k.denuncias_15d} com prazo de denúncia em 15 dias` : "a tratar antes da data"} subQuente={!!k?.denuncias_15d}
              style={{ "--i": 2 } as CSSProperties} />
            <KpiRico rotulo="Valor anual" valor={k ? fEur(k.valor_anual) : "—"} icone={Wallet} sub="valor mensal × 12" style={{ "--i": 3 } as CSSProperties} />
          </div>

          {lista.renovacoes.length ? (
            <Seccao titulo="Renovações a tratar" texto="Contratos que renovam nos próximos 60 dias">
              <RenovacoesATratar renovacoes={lista.renovacoes} aoAbrir={abrir} />
            </Seccao>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex min-w-[220px] flex-col gap-1 text-sm">
              <span className="sr-only">Estado</span>
              <select className="h-10 rounded-lg border border-input bg-background px-3 text-sm" value={estado} onChange={(e) => setEstado(e.target.value as EstadoContratoVista | "")}>
                <option value="">Todos os estados</option>
                {FILTRO_ESTADOS.map((e) => <option key={e} value={e}>{ROTULO_ESTADO_CONTRATO[e]}</option>)}
              </select>
            </label>
            <label className="relative min-w-[240px] flex-1 sm:max-w-sm">
              <span className="sr-only">Pesquisar contratos</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="pl-9" type="search" placeholder="Edifício, serviço, número" value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} />
            </label>
            <Segmento<Vista> className="ml-auto" rotulo="Mostrar contratos em" valor={vista} aoMudar={setVista}
              opcoes={[{ valor: "lista", rotulo: "Lista", icone: List }, { valor: "cartoes", rotulo: "Cartões", icone: LayoutGrid }]} />
          </div>

          {lista.erro ? <ErroLeitura erro={lista.erro} aoTentar={() => void lista.recarregar()} />
            : lista.carregando ? <Carregando texto="A ler os contratos…" />
            : !filtrados.length ? (
              <VazioIlustrado
                titulo={lista.contratos.length ? "Nenhum contrato neste filtro." : "Ainda sem contratos registados."}
                texto={lista.contratos.length ? undefined : lista.podeCriar ? "Crie o primeiro com «Novo contrato»: um por serviço e por edifício." : "Os contratos são criados pela Direção ou pelo Financeiro da BMGest."} />
            ) : vista === "lista" ? <TabelaContratos contratos={filtrados} aoAbrir={abrir} /> : <CartoesContratos contratos={filtrados} aoAbrir={abrir} />}
          {lista.incompleta ? <p className="text-xs text-muted-foreground">Há demasiados contratos para ler de uma vez: a lista pode não estar completa.</p> : null}

          {soPrazos.length ? (
            <Seccao titulo="Prazos dos contratos das outras empresas" texto="Renovação, denúncia e fim. Os valores ficam com a Direção e o Financeiro.">
              <TabelaPrazos prazos={soPrazos} />
            </Seccao>
          ) : null}
        </>
      )}

      {aberto ? <FichaContrato id={aberto} aoFechar={() => abrir(null)} /> : null}
      {novo ? <FormContrato aoFechar={() => setNovo(false)} aoCriar={(id) => abrir(id)} /> : null}
    </div>
  );
}

export default ContratosPagina;
