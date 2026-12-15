// BMG-Services (fase 1): a Carteira de edifícios (/edificios/carteira). O que a empresa ativa vê (bmg_ler_carteira): na BMGest
// todos os edifícios; na BM24/BMClean só os ligados. KPIs que filtram (edifícios, com ocorrências abertas, com urgentes, com
// Concierge), pílulas por empresa/serviço, pesquisa, cartões com a miniatura da fachada (ou a foto) e a vista em tabela.
// «Novo edifício» só na BMGest (tipo_negocio gestao_fm) e com bmg.edificios.editar.
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, LayoutGrid, List, Plus, Search, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FilterPills, KpiGrid, KpiTile } from "@/components/frota/inventarioUi";
import { LinhaClicavel } from "@/components/frota/pecas";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useCarteira } from "@/hooks/bmg/useEdificios";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import { ROTULO_ESTADO_EDIFICIO, type EdificioCarteira, type Servico } from "@/hooks/bmg/tipos";
import { cn } from "@/lib/utils";
import { Cabecalho, Carregando, ChipEmpresa, ChipServico, EmPreparacao, ErroLeitura, PERM_BMG, Selo, Tabela, Vazio, useTemBmg } from "../pecas";
import { DialogoNovoEdificio } from "./DialogoNovoEdificio";
import { FachadaMiniatura } from "./FachadaMiniatura";

type Kpi = "todos" | "abertas" | "urgentes";
type FiltroServico = "todos" | Servico;
const CHAVE_VISTA = "bmg.carteira.vista";

/** Os filtros da carteira (puros, para os testes). */
export function filtrarCarteira(l: readonly EdificioCarteira[], f: { kpi: Kpi; servico: FiltroServico; empresa: string; texto: string }): EdificioCarteira[] {
  const t = f.texto.trim().toLocaleLowerCase("pt");
  return l.filter((b) =>
    (f.kpi === "todos" || (f.kpi === "abertas" ? b.ocorrencias_abertas?.total > 0 : (b.ocorrencias_abertas?.urgente ?? 0) + (b.ocorrencias_abertas?.alta ?? 0) > 0))
    && (f.servico === "todos" || b.servicos?.includes(f.servico))
    && (f.empresa === "todas" || b.empresas?.some((e) => e.org_id === f.empresa))
    && (!t || [b.nome, b.morada, b.zona, b.tipo].some((v) => v?.toLocaleLowerCase("pt").includes(t))));
}

const urgentes = (b: EdificioCarteira) => (b.ocorrencias_abertas?.urgente ?? 0) + (b.ocorrencias_abertas?.alta ?? 0);

export function CarteiraEdificios() {
  const navigate = useNavigate();
  const tem = useTemBmg();
  const org = useOrgAtiva();
  const { tipoNegocio } = useOrgContextoAtivo();
  const { edificios, carregando, emPreparacao, erro, recarregar } = useCarteira();
  const [kpi, setKpi] = useState<Kpi>("todos");
  const [servico, setServico] = useState<FiltroServico>("todos");
  const [empresa, setEmpresa] = useState("todas");
  const [texto, setTexto] = useState("");
  const [vista, setVistaEstado] = useState<"cartoes" | "tabela">(() => (localStorage.getItem(CHAVE_VISTA) === "tabela" ? "tabela" : "cartoes"));
  const [novo, setNovo] = useState(false);
  const setVista = (v: "cartoes" | "tabela") => { setVistaEstado(v); try { localStorage.setItem(CHAVE_VISTA, v); } catch { /* privado */ } };

  const lista = useMemo(() => filtrarCarteira(edificios, { kpi, servico, empresa, texto }), [edificios, kpi, servico, empresa, texto]);
  const empresas = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of edificios) for (const e of b.empresas ?? []) if (!m.has(e.org_id)) m.set(e.org_id, e.nome_curto);
    return [...m].map(([value, label]) => ({ value, label }));
  }, [edificios]);
  const nAbertas = edificios.filter((b) => b.ocorrencias_abertas?.total > 0).length;
  const nUrgentes = edificios.filter((b) => urgentes(b) > 0).length;
  const totalAbertas = edificios.reduce((a, b) => a + (b.ocorrencias_abertas?.total ?? 0), 0);
  const podeCriar = !!org && tipoNegocio === "gestao_fm" && tem(PERM_BMG.edificiosEditar);
  const abrir = (id: string) => navigate(`/edificios/${id}`);
  const limpar = () => { setKpi("todos"); setServico("todos"); setEmpresa("todas"); setTexto(""); };

  return (
    <div className="space-y-5" data-testid="bmg-carteira">
      <Cabecalho
        titulo="Carteira de edifícios"
        texto="Os edifícios a cargo da empresa, com os serviços contratados e as ocorrências por resolver. Abra um edifício para ver a maquete, os espaços, a manutenção e as ocorrências."
        acoes={podeCriar && !emPreparacao ? <Button type="button" className="gap-1.5" onClick={() => setNovo(true)}><Plus className="h-4 w-4" aria-hidden="true" />Novo edifício</Button> : null}
      />
      {emPreparacao ? <EmPreparacao /> : (
        <>
          {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : null}
          <KpiGrid>
            <KpiTile label="Edifícios" value={edificios.length} hint="na carteira" onClick={() => setKpi("todos")} active={kpi === "todos"} actionLabel="Mostrar todos" />
            <KpiTile label="Com ocorrências abertas" value={nAbertas} hint={`${totalAbertas} ocorrências por resolver`} tone={nAbertas ? "warn" : undefined}
              onClick={() => setKpi(kpi === "abertas" ? "todos" : "abertas")} active={kpi === "abertas"} actionLabel="Filtrar os edifícios com ocorrências abertas" />
            <KpiTile label="Com urgentes" value={nUrgentes} hint="ocorrências de prioridade alta" tone={nUrgentes ? "bad" : undefined}
              onClick={() => setKpi(kpi === "urgentes" ? "todos" : "urgentes")} active={kpi === "urgentes"} actionLabel="Filtrar os edifícios com urgentes" />
            <KpiTile label="Com Concierge" value={edificios.filter((b) => b.servicos?.includes("concierge")).length} hint="portaria da BMGest"
              onClick={() => setServico(servico === "concierge" ? "todos" : "concierge")} active={servico === "concierge"} actionLabel="Filtrar os edifícios com Concierge" />
          </KpiGrid>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3">
              <FilterPills ariaLabel="Serviço" value={servico} onChange={(v) => setServico(v as FiltroServico)} options={[
                { value: "todos", label: "Todos os serviços" }, { value: "manutencao", label: "BM24 · Manutenção" },
                { value: "limpeza", label: "BMClean · Limpeza" }, { value: "concierge", label: "Concierge" },
              ]} />
              {empresas.length > 1 ? (
                <FilterPills ariaLabel="Empresa" value={empresa} onChange={setEmpresa} options={[{ value: "todas", label: "Todas as empresas" }, ...empresas]} />
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-64 max-w-full" role="search">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" aria-label="Procurar edifícios" placeholder="Nome, morada ou zona" className="pl-9" value={texto} onChange={(e) => setTexto(e.target.value)} />
              </div>
              <div role="group" aria-label="Vista" className="inline-flex rounded-md border p-0.5">
                <Button type="button" size="icon" variant={vista === "cartoes" ? "secondary" : "ghost"} className="h-9 w-9" aria-pressed={vista === "cartoes"} aria-label="Ver em cartões" onClick={() => setVista("cartoes")}><LayoutGrid className="h-4 w-4" aria-hidden="true" /></Button>
                <Button type="button" size="icon" variant={vista === "tabela" ? "secondary" : "ghost"} className="h-9 w-9" aria-pressed={vista === "tabela"} aria-label="Ver em tabela" onClick={() => setVista("tabela")}><List className="h-4 w-4" aria-hidden="true" /></Button>
              </div>
            </div>
          </div>
          {carregando ? <Carregando texto="A carregar a carteira…" /> : !edificios.length ? (
            <Vazio titulo="Ainda não há edifícios" texto={podeCriar ? "Crie o primeiro edifício da carteira." : "Quando a BMGest ligar esta empresa a um edifício, ele aparece aqui."} />
          ) : !lista.length ? (
            <Vazio titulo="Nenhum edifício neste filtro" icone={Search}><Button type="button" variant="outline" size="sm" onClick={limpar}>Limpar filtros</Button></Vazio>
          ) : vista === "cartoes" ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Edifícios">
              {lista.map((b) => <li key={b.id}><CartaoEdificio b={b} aoAbrir={() => abrir(b.id)} /></li>)}
            </ul>
          ) : (
            <Tabela>
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Edifício</TableHead><TableHead>Zona</TableHead><TableHead>Empresas</TableHead><TableHead>Serviços</TableHead>
                  <TableHead>Estado</TableHead><TableHead className="text-right">Ocorrências abertas</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {lista.map((b) => (
                    <LinhaClicavel key={b.id} aoAbrir={() => abrir(b.id)} rotulo={`Abrir ${b.nome}`}>
                      <TableCell><b className="font-semibold">{b.nome}</b><span className="block text-xs text-muted-foreground">{b.morada ?? "—"}</span></TableCell>
                      <TableCell>{b.zona ?? "—"}</TableCell>
                      <TableCell><span className="flex flex-wrap gap-1">{(b.empresas ?? []).map((e) => <ChipEmpresa key={e.org_id} nome={e.nome_curto} />)}</span></TableCell>
                      <TableCell><span className="flex flex-wrap gap-1">{(b.servicos ?? []).map((s) => <ChipServico key={s} s={s} />)}</span></TableCell>
                      <TableCell>{b.estado ? <Selo tom={b.estado === "ativo" ? "ok" : b.estado === "em_arranque" ? "info" : "neutral"}>{ROTULO_ESTADO_EDIFICIO[b.estado]}</Selo> : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {b.ocorrencias_abertas?.total || "—"}
                        {urgentes(b) ? <span className="ml-1 text-xs font-semibold text-red-700 dark:text-red-400">({urgentes(b)} alta)</span> : null}
                      </TableCell>
                    </LinhaClicavel>
                  ))}
                </TableBody>
              </Table>
            </Tabela>
          )}
        </>
      )}
      {novo && org ? <DialogoNovoEdificio org={org} aoFechar={() => setNovo(false)} aoCriar={abrir} /> : null}
    </div>
  );
}

function CartaoEdificio({ b, aoAbrir }: { b: EdificioCarteira; aoAbrir: () => void }) {
  const u = urgentes(b);
  const ab = b.ocorrencias_abertas?.total ?? 0;
  return (
    <button type="button" onClick={aoAbrir}
      className="group flex h-full w-full flex-col overflow-hidden rounded-lg border bg-card text-left shadow-sm transition hover:border-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      <div className="relative aspect-[5/3] w-full bg-gradient-to-b from-sky-100 to-sky-50 text-foreground dark:from-slate-800 dark:to-slate-900">
        {b.foto_url ? (
          <img src={b.foto_url} alt="" width={500} height={300} loading="lazy" className="h-full w-full object-cover" />
        ) : <FachadaMiniatura m={b.maquete} titulo={b.nome} className="h-full w-full" />}
        {ab ? (
          <span className={cn("absolute right-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold shadow",
            u ? "bg-red-600 text-white" : "bg-amber-400 text-amber-950")}>
            <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />{ab} aberta{ab === 1 ? "" : "s"}{u ? ` · ${u} alta` : ""}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div>
          <p className="flex items-center gap-1.5 font-semibold group-hover:text-primary"><Building2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />{b.nome}</p>
          <p className="text-sm text-muted-foreground">{[b.morada, b.zona].filter(Boolean).join(" · ") || "—"}</p>
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-1.5">
          {(b.servicos ?? []).map((s) => <ChipServico key={s} s={s} />)}
          {b.nivel ? <span className="text-xs text-muted-foreground">{b.nivel}</span> : null}
          {b.estado && b.estado !== "ativo" ? <Selo tom={b.estado === "em_arranque" ? "info" : "neutral"}>{ROTULO_ESTADO_EDIFICIO[b.estado]}</Selo> : null}
        </div>
      </div>
    </button>
  );
}
