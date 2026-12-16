// BMG-Services (fase 1): a Carteira de edifícios (/edificios/carteira), fiel ao protótipo aprovado (vCarteira, tema v2). O que a
// empresa ativa vê (bmg_ler_carteira): na BMGest todos os edifícios; na BM24/BMClean só os ligados.
// - Banda de herói: etiqueta por empresa, título, linha «hoje» com os edifícios que precisam de atenção (ocorrências de prioridade
//   alta abertas), «Novo edifício» e as fachadas dos três primeiros.
// - KPI ricos: Edifícios (zonas, barras dos pisos), Frações (média, barras), Ocorrências abertas (anel por prioridade; clique =
//   só os edifícios com ocorrências), Serviços contratados (pilha por serviço; o «valor mensal contratado» é da F3).
// - Pesquisa grande, Grelha/Lista, filtros de serviço e empresa, linha de estado do filtro.
// - Cartão: fachada sobre céu, anel de ocorrências (✓ sem nenhuma), «Mapa» ao passar o rato (com coordenadas), título que leva à
//   ficha, tipo · morada, chips de nível e serviços, números. A Lista é o mesmo cartão deitado.
// «Novo edifício» só na BMGest (tipo_negocio gestao_fm) e com bmg.edificios.editar (BMG007 no servidor).
// Fase 4 / F3 (cartões do protótipo): «Limpezas em atraso» (bmg_ler_operacao_carteira, só a quem vê a limpeza; senão fica «Alta
// prioridade») e «Próxima renovação» (a renovação mais próxima dos contratos ativos, bmg_ler_prazos_contratos, só a quem vê
// contratos ou o FM; senão ficam as «Frações»). O herói conta também os edifícios com limpezas em atraso.
// Fase 5: a ação rápida «Relatório do mês» do cartão (só a quem tem bmg.relatorio.ver ou .publicar) abre o separador do relatório.
import { useMemo, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Building2, FileText, Handshake, LayoutGrid, List, MapPin, Plus, Search, TriangleAlert, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterPills } from "@/components/frota/inventarioUi";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useCarteira } from "@/hooks/bmg/useEdificios";
import { usePrazosContratos } from "@/hooks/bmg/useContratos";
import { useOperacaoCarteira } from "@/hooks/bmg/useEquipas";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import { ROTULO_ESTADO_EDIFICIO, type EdificioCarteira, type Servico } from "@/hooks/bmg/tipos";
import { cn } from "@/lib/utils";
import {
  AnelPrioridade, BandaHeroi, Barras, Carregando, ChipNivel, ChipServico, EmPreparacao, ErroLeitura, FachadaEdificio, KpiRico, PERM_BMG,
  Pilha, Segmento, Selo, Vazio, fData, hojeExtenso, useTemBmg,
} from "../pecas";
import { DialogoNovoEdificio } from "./DialogoNovoEdificio";

type Kpi = "todos" | "abertas";
type FiltroServico = "todos" | Servico;
type Vista = "grelha" | "lista";
const CHAVE_VISTA = "bmg.carteira.vista";
const SERVICOS: readonly Servico[] = ["limpeza", "manutencao", "concierge"];

/** Os filtros da carteira (puros, para os testes). */
export function filtrarCarteira(l: readonly EdificioCarteira[], f: { kpi: Kpi; servico: FiltroServico; empresa: string; texto: string }): EdificioCarteira[] {
  const t = f.texto.trim().toLocaleLowerCase("pt");
  return l.filter((b) =>
    (f.kpi === "todos" || (b.ocorrencias_abertas?.total ?? 0) > 0)
    && (f.servico === "todos" || b.servicos?.includes(f.servico))
    && (f.empresa === "todas" || b.empresas?.some((e) => e.org_id === f.empresa))
    && (!t || [b.nome, b.morada, b.zona, b.tipo].some((v) => v?.toLocaleLowerCase("pt").includes(t))));
}

/** As ocorrências abertas de prioridade alta (o `urgente` do servidor é uma parte destas: alta com o SLA ultrapassado). */
const altas = (b: EdificioCarteira) => b.ocorrencias_abertas?.alta ?? 0;
const abertas = (b: EdificioCarteira) => b.ocorrencias_abertas?.total ?? 0;
const inteiro = (v: number | null | undefined) => (Number.isFinite(Number(v)) ? Math.max(0, Math.trunc(Number(v))) : 0);
/** Frações do edifício (pisos × frações por piso, como no protótipo); null sem maquete. */
const fracoes = (b: EdificioCarteira): number | null => (b.maquete?.pisos != null && b.maquete?.fracoes_por_piso != null
  ? inteiro(b.maquete.pisos) * inteiro(b.maquete.fracoes_por_piso) : null);
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function lerVista(): Vista {
  try { return localStorage.getItem(CHAVE_VISTA) === "lista" || localStorage.getItem(CHAVE_VISTA) === "tabela" ? "lista" : "grelha"; } catch { return "grelha"; }
}

export function CarteiraEdificios() {
  const navigate = useNavigate();
  const tem = useTemBmg();
  const org = useOrgAtiva();
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const { edificios, carregando, emPreparacao, erro, recarregar } = useCarteira();
  const verLimpeza = tem(PERM_BMG.limpezaVer);
  const verRenovacao = tem(PERM_BMG.contratosVer) || tem(PERM_BMG.faturacaoVerGrupo) || tem(PERM_BMG.fmVer);
  const verRelatorio = tem(PERM_BMG.relatorioVer) || tem(PERM_BMG.relatorioPublicar);
  const operacao = useOperacaoCarteira(org, verLimpeza && !emPreparacao).dados;
  const { prazos } = usePrazosContratos({ ativo: verRenovacao && !emPreparacao });
  const atrasoLimpeza = useMemo(() => {
    const m = new Map<string, number>();
    if (verLimpeza) for (const x of operacao?.edificios ?? []) if (x.limpeza) m.set(x.edificio_id, Number(x.limpeza.atraso) || 0);
    return m;
  }, [operacao, verLimpeza]);
  const proximaRenovacao = useMemo(() => proximasRenovacoes(prazos), [prazos]);
  const [kpi, setKpi] = useState<Kpi>("todos");
  const [servico, setServico] = useState<FiltroServico>("todos");
  const [empresa, setEmpresa] = useState("todas");
  const [texto, setTexto] = useState("");
  const [vista, setVistaEstado] = useState<Vista>(lerVista);
  const [novo, setNovo] = useState(false);
  const setVista = (v: Vista) => { setVistaEstado(v); try { localStorage.setItem(CHAVE_VISTA, v); } catch { /* privado */ } };

  const lista = useMemo(() => filtrarCarteira(edificios, { kpi, servico, empresa, texto }), [edificios, kpi, servico, empresa, texto]);
  const empresas = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of edificios) for (const e of b.empresas ?? []) if (!m.has(e.org_id)) m.set(e.org_id, e.nome_curto);
    return [...m].map(([value, label]) => ({ value, label }));
  }, [edificios]);

  const gestora = tipoNegocio === "gestao_fm";
  const nomeEmpresa = empresas.find((e) => e.value === org)?.label ?? activeCompany?.name ?? "";
  const podeCriar = !!org && gestora && tem(PERM_BMG.edificiosEditar);
  const abrir = (id: string) => navigate(`/edificios/${id}`);
  const limpar = () => { setKpi("todos"); setServico("todos"); setEmpresa("todas"); setTexto(""); };

  // números da carteira toda (como o protótipo: os KPI não mudam com a pesquisa)
  const zonas = new Set(edificios.map((b) => b.zona?.trim()).filter(Boolean)).size;
  const totFracoes = edificios.reduce((a, b) => a + (fracoes(b) ?? 0), 0);
  const totAbertas = edificios.reduce((a, b) => a + abertas(b), 0);
  const totAltas = edificios.reduce((a, b) => a + altas(b), 0);
  const totForaSla = edificios.reduce((a, b) => a + (b.ocorrencias_abertas?.urgente ?? 0), 0);
  const atencao = edificios.filter((b) => altas(b) > 0 || (atrasoLimpeza.get(b.id) ?? 0) > 0).length;
  const totLimpAtraso = edificios.reduce((a, b) => a + (atrasoLimpeza.get(b.id) ?? 0), 0);
  const porServico = SERVICOS.map((s) => ({ s, n: edificios.filter((b) => b.servicos?.includes(s)).length }));
  const totServicos = porServico.reduce((a, x) => a + x.n, 0);
  const filtrado = kpi !== "todos" || servico !== "todos" || empresa !== "todas" || !!texto.trim();

  const hoje = emPreparacao ? undefined : {
    texto: carregando ? hojeExtenso() : `${hojeExtenso()} · ${atencao
      ? `${plural(atencao, "edifício precisa", "edifícios precisam")} de atenção hoje`
      : "tudo em ordem nos edifícios"}${totLimpAtraso ? ` · ${plural(totLimpAtraso, "limpeza em atraso", "limpezas em atraso")}` : ""}`,
    quente: atencao > 0,
  };

  return (
    <div className="space-y-6" data-testid="bmg-carteira">
      <BandaHeroi
        azulejos
        etiqueta={gestora || !nomeEmpresa ? "BMGest · carteira de edifícios" : `${nomeEmpresa} · edifícios onde trabalhamos`}
        titulo="Edifícios que gerimos em Lisboa"
        texto="Limpeza, manutenção e portaria de cada condomínio num só lugar. Abra um edifício para o ver por dentro, piso a piso."
        hoje={hoje}
        acoes={podeCriar && !emPreparacao ? (
          <Button type="button" size="lg" className="gap-1.5" onClick={() => setNovo(true)}><Plus className="h-4 w-4" aria-hidden="true" />Novo edifício</Button>
        ) : null}
        lado={edificios.length ? (
          <div className="bmg-fachadas" aria-hidden="true">
            {edificios.slice(0, 3).map((b) => <span key={b.id}><FachadaEdificio m={b.maquete} semente={b.id} decorativa semRua /></span>)}
          </div>
        ) : null}
      />

      {emPreparacao ? <EmPreparacao /> : (
        <>
          {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : null}

          <div className="bmg-kpis">
            <KpiRico rotulo="Edifícios" valor={edificios.length} icone={Building2} style={{ "--i": 0 } as CSSProperties}
              sub={zonas ? plural(zonas, "zona", "zonas") : edificios.length ? "sem zona registada" : undefined}
              visual={edificios.length ? <Barras valores={edificios.slice(0, 24).map((b) => inteiro(b.maquete?.pisos) + 1)} /> : null}
              aoClicar={() => setKpi("todos")} ativo={kpi === "todos"} rotuloAcao="Mostrar todos os edifícios" />
            <KpiRico rotulo="Frações" valor={totFracoes} icone={Users} style={{ "--i": 1 } as CSSProperties}
              sub={edificios.length ? `média de ${Math.round(totFracoes / edificios.length)} por edifício` : undefined}
              visual={edificios.length ? <Barras valores={edificios.slice(0, 24).map((b) => fracoes(b) ?? 0)} /> : null} />
            <KpiRico rotulo="Ocorrências abertas" valor={totAbertas} icone={TriangleAlert} tom={totAbertas ? "alerta" : undefined} style={{ "--i": 2 } as CSSProperties}
              sub={totAbertas ? `${totAltas} de prioridade alta${totForaSla ? ` · ${totForaSla} fora do SLA` : ""}` : "nada por resolver"}
              subQuente={totAltas > 0}
              visual={<AnelPrioridade n={{ alta: totAltas, outras: totAbertas - totAltas }} tamanho={52} espessura={7} texto={null} />}
              aoClicar={() => setKpi(kpi === "abertas" ? "todos" : "abertas")} ativo={kpi === "abertas"}
              rotuloAcao={kpi === "abertas" ? "Mostrar todos os edifícios" : "Mostrar só os edifícios com ocorrências abertas"} />
            <KpiRico rotulo="Serviços contratados" valor={totServicos} icone={Handshake} style={{ "--i": 3 } as CSSProperties}
              sub={totServicos ? porServico.filter((x) => x.n).map((x) => `${x.n} ${ROTULO_SERVICO_CURTO[x.s]}`).join(" · ") : "nenhum serviço ativo"}
              visual={totServicos ? <Pilha partes={porServico.map((x) => ({ rotulo: ROTULO_SERVICO_CURTO[x.s], valor: x.n, tom: TOM[x.s] }))} /> : null} />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="bmg-pesq" role="search">
              <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="sr-only">Pesquisar edifícios</span>
              <input type="search" placeholder="Pesquisar por nome, morada ou zona" value={texto} onChange={(e) => setTexto(e.target.value)} />
            </label>
            <Segmento rotulo="Mostrar edifícios em" valor={vista} aoMudar={setVista}
              opcoes={[{ valor: "grelha", rotulo: "Grelha", icone: LayoutGrid }, { valor: "lista", rotulo: "Lista", icone: List }]} />
          </div>

          <div className="flex flex-wrap gap-3">
            <FilterPills ariaLabel="Serviço" value={servico} onChange={(v) => setServico(v as FiltroServico)} options={[
              { value: "todos", label: "Todos os serviços" }, { value: "manutencao", label: "BM24 · Manutenção" },
              { value: "limpeza", label: "BMClean · Limpeza" }, { value: "concierge", label: "BMConcierge · Concierge" },
            ]} />
            {empresas.length > 1 ? (
              <FilterPills ariaLabel="Empresa" value={empresa} onChange={setEmpresa} options={[{ value: "todas", label: "Todas as empresas" }, ...empresas]} />
            ) : null}
          </div>

          {!carregando && edificios.length ? (
            <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground" aria-live="polite">
              <span>{filtrado ? `${lista.length} de ${plural(edificios.length, "edifício", "edifícios")}` : plural(edificios.length, "edifício", "edifícios")}</span>
              {kpi === "abertas" ? <span>· <b className="font-semibold text-foreground">a mostrar só edifícios com ocorrências abertas</b></span> : null}
              {filtrado ? (
                <button type="button" className="rounded px-1 font-semibold text-primary underline underline-offset-[3px]" onClick={limpar}>
                  {kpi === "abertas" && servico === "todos" && empresa === "todas" && !texto.trim() ? "Mostrar todos" : "Limpar filtros"}
                </button>
              ) : null}
            </p>
          ) : null}

          {carregando ? <Carregando texto="A carregar a carteira…" /> : !edificios.length ? (
            <Vazio titulo="Ainda não há edifícios" texto={podeCriar ? "Crie o primeiro edifício da carteira." : "Quando a BMGest ligar esta empresa a um edifício, ele aparece aqui."} />
          ) : !lista.length ? (
            <Vazio titulo="Nenhum edifício corresponde à pesquisa"><Button type="button" variant="outline" size="sm" onClick={limpar}>Limpar filtros</Button></Vazio>
          ) : (
            <ul className={cn("bmg-grade", vista === "lista" && "lista")} aria-label="Edifícios">
              {lista.map((b, k) => (
                <li key={b.id} className="flex">
                  <CartaoEdificio b={b} i={k} limpezasAtraso={verLimpeza && operacao ? atrasoLimpeza.get(b.id) ?? 0 : null}
                    renovacao={verRenovacao ? proximaRenovacao.get(b.id) ?? "" : null} relatorio={verRelatorio} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {novo && org ? <DialogoNovoEdificio org={org} aoFechar={() => setNovo(false)} aoCriar={abrir} /> : null}
    </div>
  );
}

const ROTULO_SERVICO_CURTO: Record<Servico, string> = { limpeza: "BMClean", manutencao: "BM24", concierge: "BMConcierge" };
const TOM = { limpeza: "clean", manutencao: "m24", concierge: "conc" } as const;

/** A renovação mais próxima de cada edifício, entre os contratos ativos (os denunciados terminam, não renovam). */
export function proximasRenovacoes(prazos: readonly { edificio_id: string; estado: string; renovacao: string | null }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of prazos) {
    if (p.estado !== "ativo" || !p.renovacao) continue;
    const atual = m.get(p.edificio_id);
    if (!atual || p.renovacao < atual) m.set(p.edificio_id, p.renovacao);
  }
  return m;
}

function CartaoEdificio({ b, i, limpezasAtraso, renovacao, relatorio }: {
  b: EdificioCarteira;
  i: number;
  /** null = a sessão não vê a limpeza (fica «Alta prioridade»). */
  limpezasAtraso: number | null;
  /** null = a sessão não vê contratos (ficam as «Frações»); "" = sem contrato ativo. */
  renovacao: string | null;
  /** A sessão vê o relatório mensal: a ação rápida «Relatório do mês». */
  relatorio?: boolean;
}) {
  const ab = abertas(b);
  const al = altas(b);
  const fr = fracoes(b);
  const temMapa = b.lat != null && b.lng != null && Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng));
  const mapa = temMapa ? `https://www.google.com/maps/search/?api=1&query=${Number(b.lat)},${Number(b.lng)}` : null;
  const resumoOc = ab ? `${plural(ab, "ocorrência aberta", "ocorrências abertas")}${al ? `, ${al} de prioridade alta` : ""}` : "Sem ocorrências abertas";
  return (
    <article className="bmg-cartao bmg-ed bmg-cascata w-full" style={{ "--i": Math.min(i, 12) } as CSSProperties}>
      <div className="bmg-ed-topo">
        {b.foto_url ? (
          <img src={b.foto_url} alt={`Fotografia de ${b.nome}`} width={520} height={400} loading="lazy" className="bmg-ed-foto" />
        ) : <FachadaEdificio m={b.maquete} semente={b.id} nome={b.nome} ceu />}
        <span className={cn("bmg-ed-anel", !ab && "ok")} title={resumoOc}>
          <AnelPrioridade n={{ alta: al, outras: ab - al }} tamanho={50} espessura={6} />
          <span className="sr-only">{resumoOc}</span>
        </span>
      </div>
      {mapa || relatorio ? (
        <div className="bmg-ed-rapido">
          {relatorio ? <Link to={`/edificios/${b.id}?separador=relatorio`} aria-label={`Relatório do mês de ${b.nome}`}><FileText className="h-4 w-4" aria-hidden="true" />Relatório do mês</Link> : null}
          {mapa ? <a href={mapa} target="_blank" rel="noopener noreferrer"><MapPin className="h-4 w-4" aria-hidden="true" />Mapa<span className="sr-only"> de {b.nome} (abre noutra janela)</span></a> : null}
        </div>
      ) : null}
      <div className="bmg-ed-info">
        <h2><Link className="bmg-cartao-a" to={`/edificios/${b.id}`}>{b.nome}</Link></h2>
        <p className="bmg-ed-morada">{[b.tipo, b.morada, b.zona].filter(Boolean).join(" · ") || "—"}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <ChipNivel nivel={b.nivel} />
          {(b.servicos ?? []).map((s) => <ChipServico key={s} s={s} />)}
          {b.estado && b.estado !== "ativo" ? <Selo tom={b.estado === "em_arranque" ? "info" : "neutral"}>{ROTULO_ESTADO_EDIFICIO[b.estado]}</Selo> : null}
        </div>
        <dl className="bmg-ed-num">
          <div className={ab ? "quente" : undefined}><dt>Ocorrências abertas</dt><dd className="bmg-num">{ab}</dd></div>
          {limpezasAtraso != null
            ? <div className={limpezasAtraso ? "quente" : undefined}><dt>Limpezas em atraso</dt><dd className="bmg-num">{limpezasAtraso}</dd></div>
            : <div className={al ? "mau" : undefined}><dt>Alta prioridade</dt><dd className="bmg-num">{al}</dd></div>}
          {renovacao != null
            ? <div><dt>Próxima renovação</dt><dd className="bmg-num text-[15px]">{renovacao ? fData(renovacao) : "—"}</dd></div>
            : <div><dt>Frações</dt><dd className="bmg-num">{fr ?? "—"}</dd></div>}
        </dl>
      </div>
    </article>
  );
}
