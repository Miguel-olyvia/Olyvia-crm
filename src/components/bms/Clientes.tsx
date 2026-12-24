// BMG Services: Clientes (especificação, secção 5). 22/12/2026: a lista mostra as carinhas dos edifícios de cada cliente; a ficha diz
// o que falta fazer a seguir (edifício, ativos, avença, em serviço) e tem quatro separadores. A hierarquia é sempre a mesma:
// Pipeline › Cliente › Edifícios › Ativos (não há menu Ativos à parte, secção 5.1).
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Check, ChevronRight, LocateFixed, Mail, MapPin, Pencil, Phone, Plus, Smartphone } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import {
  useCliente, useClientes, useContagemAtivos, useEdificios, useGravarCliente, useGravarEdificio, useGravarNegocio, useNegocios, useOrgAtivaBms, useSubempresas,
} from "@/hooks/bms/useBms";
import { useContratos } from "@/hooks/bms/useContratosBms";
import { usePercursosCliente } from "@/hooks/bms/usePercursoBms";
import { useSaudeDosEdificios } from "@/hooks/bms/useSaudeBms";
import { MedalhaSaude } from "./jogo/PainelSaude";
import { Festa, useFesta } from "./jogo/Festa";
import { NOME_FASE, NOME_TIPO_CLIENTE, euros, numeroInvalido, numeroOuNulo, ouNulo, siglaDoNome, type Cliente, type Edificio, type Negocio, type TipoCliente } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "./contratos/JanelaForm";
import { PagamentosDoCliente } from "./cobrancas/PagamentosDoCliente";
import { MostrarMais, Procurar } from "./clientes/ClientesDaEmpresa";
import { EmpresasDoCliente } from "./clientes/EmpresasDoCliente";
import { MOSTRA, casaCom } from "./clientes/regrasClientes";
import { useEmpresasDosClientes } from "@/hooks/bms/useClientesEmpresasBms";
import { SeparadorContratos } from "./contratos/SeparadorContratos";
import { SeparadorPedidos } from "./pedidos";
import { LigacaoDoPortal } from "./portal/LigacaoDoPortal";
import { useRotinasAtivas } from "@/hooks/bms/usePlanoServicoBms";
import { Predio, humorDoEdificio } from "./Predio";
import { BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Campo, Carregando, Chip, ChipServico, Dados, ErroLeitura, MaisDetalhes, Separadores, Vazio, ordem } from "./pecas";
import { etapaDoPercurso, percursoAberto, type EtapaCliente } from "./percurso/regrasPercurso";
import { arranqueDoCliente, passoDaFase, type IdArranque } from "./regrasFluxo";

const usePodeEditar = () => useOrgContexto(useOrgAtivaBms()).tipoNegocio === "gestao_fm";
const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function ListaClientes() {
  const podeEditar = usePodeEditar();
  const { data: clientes, isLoading, error } = useClientes();
  const { data: edificios } = useEdificios();
  const contagem = useContagemAtivos((edificios ?? []).map((e) => e.id));
  const deQuem = useEmpresasDosClientes(), empresas = useSubempresas();
  const [pesquisa, setPesquisa] = useState(""), [empresa, setEmpresa] = useState("todas"), [ate, setAte] = useState(MOSTRA);
  const [novo, setNovo] = useState(false);

  const porCliente = useMemo(() => {
    const m = new Map<string, Edificio[]>();
    for (const e of edificios ?? []) m.set(e.cliente_id, [...(m.get(e.cliente_id) ?? []), e]);
    return m;
  }, [edificios]);
  const filtrados = useMemo(() => {
    return (clientes ?? []).filter((c) => {
      const suas = deQuem.data?.get(c.id) ?? [];
      return (empresa === "todas" || suas.some((x) => x.empresa_id === empresa)) && casaCom(pesquisa, [c.nome, c.nif, c.codigo, ...suas.map((x) => x.codigo), ...(porCliente.get(c.id) ?? []).map((e) => e.nome)]);
    });
  }, [clientes, pesquisa, porCliente, deQuem.data, empresa]);
  // só se escolhe a empresa quando já há clientes ligados a alguma
  const filtros = deQuem.data?.size ? [{ id: "todas", nome: "Todos" }, ...(empresas.data ?? []).map((e) => ({ id: e.id, nome: e.nome.replace(/\s*Beta$/, "") }))] : [];
  const botaoNovo = podeEditar ? <BotaoPrincipal onClick={() => setNovo(true)}><Plus className="h-5 w-5" aria-hidden="true" />Novo cliente</BotaoPrincipal> : undefined;

  return (
    <div className="space-y-6">
      <Cabecalho titulo="Clientes" descricao={clientes?.length ? `${contar(clientes.length, "cliente", "clientes")} · ${contar(edificios?.length ?? 0, "edifício", "edifícios")}` : undefined} acoes={botaoNovo} />
      {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (clientes ?? []).length === 0 ? (
        <Vazio titulo="Ainda não há clientes" texto="Quando um negócio do Pipeline é aceite, o cliente aparece aqui sozinho." acao={botaoNovo} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full max-w-md"><Procurar valor={pesquisa} aoMudar={(v) => { setPesquisa(v); setAte(MOSTRA); }} /></div>
            {filtros.length ? (
              <div role="group" aria-label="Clientes de que empresa" className="flex max-w-full flex-wrap gap-1 rounded-[1.75rem] bg-card p-1 shadow-cartao">
                {filtros.map((f) => <button key={f.id} type="button" aria-pressed={empresa === f.id} onClick={() => { setEmpresa(f.id); setAte(MOSTRA); }} className={cn("bms-mola min-h-11 rounded-full px-4 text-sm font-bold", empresa === f.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{f.nome}</button>)}
              </div>
            ) : null}
          </div>
          {deQuem.error ? <ErroLeitura erro={deQuem.error} /> : null}
          {filtrados.length === 0 ? <Vazio titulo="Nenhum cliente assim" texto="Procura por outro nome, ou vê os de todas as empresas." /> : null}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtrados.slice(0, ate).map((c, i) => {
              const seus = porCliente.get(c.id) ?? [];
              const problemas = seus.reduce((s, e) => s + (contagem.data?.get(e.id)?.comProblema ?? 0), 0);
              return (
                <li key={c.id} className="bms-entra" style={ordem(i % MOSTRA)}>
                  <Link to={`/bmg/clientes/${c.id}`} className={cn(CARTAO, "bms-mola bms-levanta group flex h-full flex-col gap-4 p-5")}>
                    <span className="flex h-20 items-end gap-1">
                      {seus.length === 0 ? <Predio semente={c.id} humor="dorme" className="h-16 opacity-60" /> : seus.slice(0, 4).map((e) => <Predio key={e.id} semente={e.id} humor={contagem.data ? humorDoEdificio(contagem.data.get(e.id)) : "feliz"} className="h-[4.5rem]" />)}
                      {seus.length > 4 ? <span className="mb-2 ml-1 text-sm font-bold text-muted-foreground">+{seus.length - 4}</span> : null}
                    </span>
                    <span className="flex items-end justify-between gap-2">
                      <span className="min-w-0">
                        <span className="bms-titulo block break-words text-xl font-semibold leading-tight">{c.nome}</span>
                        <span className="mt-1 block text-sm text-muted-foreground">{seus.length ? contar(seus.length, "edifício", "edifícios") : "Falta o primeiro edifício"}</span>
                      </span>
                      <ChevronRight className="mb-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </span>
                    {c.tem_avenca || problemas || deQuem.data?.get(c.id)?.length ? (
                      <span className="flex flex-wrap gap-1.5">
                        {c.tem_avenca ? <Chip tom="azul">Avença</Chip> : null}
                        {(deQuem.data?.get(c.id) ?? []).map((x) => <Chip key={x.empresa_id}>{(empresas.data?.find((e) => e.id === x.empresa_id)?.nome ?? "Outra empresa").replace(/\s*Beta$/, "")}</Chip>)}
                        {problemas ? <Chip tom="alerta">{contar(problemas, "problema", "problemas")}</Chip> : null}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
          <MostrarMais total={filtrados.length} ate={ate} aoMostrar={() => setAte((n) => n + MOSTRA)} />
        </>
      )}
      {novo ? <DialogoCliente cliente={null} fechar={() => setNovo(false)} /> : null}
    </div>
  );
}

const SEPARADORES_CLIENTE = ["edificios", "contratos", "pedidos", "dados"] as const;
type SeparadorCliente = (typeof SEPARADORES_CLIENTE)[number];
/** «negocios» era um separador à parte: os endereços antigos abrem nos dados. */
const lerSeparador = (v: string | null): SeparadorCliente => (v === "negocios" ? "dados" : SEPARADORES_CLIENTE.find((x) => x === v) ?? "edificios");

const AVISO_VENDA: Partial<Record<EtapaCliente, string>> = { responder: "O cliente está a ver a proposta", fora_de_prazo: "A proposta passou do prazo", a_ajustar: "O cliente pediu um ajuste à proposta", a_preparar: "O cliente aceitou. Falta preparar o contrato", assinar: "Falta o cliente assinar", falta_bmg: "O cliente assinou. Falta a nossa assinatura", pagar: "Assinado. Falta o pagamento", a_confirmar: "O cliente diz que já pagou" };

export function FichaCliente() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const podeEditar = usePodeEditar();
  const { data: cliente, isLoading, error } = useCliente(id);
  const { data: edificios, isLoading: aCarregarEdificios, error: erroEdificios } = useEdificios(id);
  const { data: negocios, isLoading: aCarregarNegocios, error: erroNegocios } = useNegocios(id);
  const contratos = useContratos(podeEditar ? id : undefined);
  const percursos = usePercursosCliente(podeEditar ? id : undefined);
  const ativosC = (contratos.data ?? []).filter((c) => c.estado === "ativo"), rotinas = useRotinasAtivas(ativosC.map((c) => c.id));
  const contagem = useContagemAtivos((edificios ?? []).map((e) => e.id));
  // 18/12 (secção 20.5): a saúde de cada edifício, numa só leitura para todos
  const saudes = useSaudeDosEdificios((edificios ?? []).map((e) => e.id));
  const gravarNegocio = useGravarNegocio();
  const { quando, festejar } = useFesta();
  const [editar, setEditar] = useState(false);
  const [novoEdificio, setNovoEdificio] = useState(false);
  const [portal, setPortal] = useState(false);
  // O separador aberto vai no endereço (?sep=): a área Pedidos e as ligações de fora abrem logo o separador certo.
  const [parametros, setParametros] = useSearchParams();
  const separador = lerSeparador(parametros.get("sep"));
  const mudarSeparador = (v: string) => {
    const novos = new URLSearchParams(parametros);
    if (v === "edificios") novos.delete("sep"); else novos.set("sep", v);
    if (v !== "pedidos") novos.delete("pedido");
    setParametros(novos, { replace: true });
  };

  if (isLoading) return <Carregando />;
  if (error) return <ErroLeitura erro={error} />;
  if (!cliente) return <Vazio titulo="Cliente não encontrado" acao={<Link to="/bmg/clientes" className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4">Voltar aos clientes</Link>} />;

  // uma venda a meio (por responder, assinar ou pagar) segue o caminho dela no Pipeline: daqui não se salta para «em serviço»
  const vendas = (percursos.data ?? []).filter(percursoAberto);
  const porArrancar = (negocios ?? []).filter((n) => passoDaFase(n.fase) === "contrato" && !vendas.some((v) => v.negocio_id === n.id));
  const semAtivos = (edificios ?? []).filter((e) => (contagem.data?.get(e.id)?.total ?? 0) === 0);
  // Só se diz o que falta quando está tudo lido: um passo «por fazer» que afinal está feito confundia.
  const pronto = podeEditar && !percursos.isLoading && !percursos.error && !!edificios && !!negocios && !!contratos.data && (ativosC.length === 0 || rotinas.data !== undefined) && (edificios.length === 0 || !!contagem.data);
  const arranque = pronto ? arranqueDoCliente({ edificios: edificios.length, semAtivos: semAtivos.length, contratosAtivos: ativosC.length, semRotinas: rotinas.data === false, porArrancar: porArrancar.length > 0 }) : null;
  async function porEmServico() {
    try {
      for (const n of porArrancar) await gravarNegocio.mutateAsync({ id: n.id, dados: { fase: "em_servico" } });
      festejar();
    } catch { /* o aviso do erro já apareceu */ }
  }
  const ACOES: Record<IdArranque, { titulo: string; texto: string; botao: string; fazer: () => void }> = {
    edificio: { titulo: "Onde é que trabalhamos?", texto: "Junta o primeiro edifício. Só precisa de um nome.", botao: "Juntar edifício", fazer: () => setNovoEdificio(true) },
    ativos: { titulo: `O que há em ${semAtivos[0]?.nome ?? "cada edifício"}?`, texto: "Regista os equipamentos, os espaços e os postos que ficam a nosso cargo.", botao: "Juntar ativos", fazer: () => { if (semAtivos[0]) navigate(`/bmg/edificios/${semAtivos[0].id}?ver=ativos`); } },
    contrato: vendas[0] ? { titulo: AVISO_VENDA[etapaDoPercurso(vendas[0])] ?? "À espera do cliente", texto: "Assim que o pagamento entrar, a avença fica ativa sozinha.", botao: "Abrir no Pipeline", fazer: () => navigate(`/bmg/pipeline?negocio=${vendas[0]!.negocio_id}`) } : { titulo: "Falta a avença", texto: "Com a avença ativa, as rotinas criam as tarefas sozinhas.", botao: "Tratar da avença", fazer: () => mudarSeparador("contratos") },
    rotinas: { titulo: "Falta marcar o trabalho", texto: "O plano já está feito pelo que há nos edifícios. É só confirmar e os técnicos recebem as tarefas.", botao: "Ver o plano", fazer: () => mudarSeparador("contratos") },
    servico: { titulo: "Está tudo pronto!", texto: "Já podemos começar a trabalhar neste cliente.", botao: "Pôr em serviço", fazer: () => void porEmServico() },
  };
  const agora = arranque?.seguinte ? ACOES[arranque.seguinte] : null;

  return (
    <div className="space-y-6">
      <Festa quando={quando} />
      {portal ? <LigacaoDoPortal cliente={cliente} fechar={() => setPortal(false)} /> : null}
      <Caminho itens={[{ para: "/bmg/clientes", nome: "Clientes" }]} atual={cliente.nome} />
      <Cabecalho
        titulo={cliente.nome}
        descricao={(
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {cliente.contacto_nome ? <span>{cliente.contacto_nome}</span> : null}
            {cliente.contacto_telefone ? <a href={`tel:${cliente.contacto_telefone.replace(/\s+/g, "")}`} className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-foreground hover:text-primary"><Phone className="h-4 w-4" aria-hidden="true" />{cliente.contacto_telefone}</a> : null}
            {cliente.contacto_email ? <a href={`mailto:${cliente.contacto_email}`} className="inline-flex min-h-11 min-w-0 items-center gap-1.5 font-semibold text-foreground hover:text-primary"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{cliente.contacto_email}</span></a> : null}
          </span>
        )}
        acoes={podeEditar ? (
          <>
            <BotaoSecundario onClick={() => setPortal(true)}><Smartphone className="h-4 w-4" aria-hidden="true" />Portal do cliente</BotaoSecundario>
            <BotaoSecundario onClick={() => setEditar(true)}><Pencil className="h-4 w-4" aria-hidden="true" />Editar</BotaoSecundario>
          </>
        ) : null}
      />
      {percursos.error ? <ErroLeitura erro={percursos.error} /> : null}

      {arranque && agora ? (
        <section aria-label="O que falta fazer" className={cn(CARTAO, "bms-entra flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center")}>
          <Predio semente={semAtivos[0]?.id ?? cliente.id} humor={arranque.seguinte === "servico" ? "feliz" : "dorme"} className="hidden h-24 sm:block" />
          <div className="min-w-0 flex-1 space-y-3">
            <ol className="flex flex-wrap gap-1.5">
              {arranque.passos.map((p, i) => (
                <li key={p.id} aria-current={p.id === arranque.seguinte ? "step" : undefined} className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold", p.feito ? "bg-[hsl(var(--bms-menta))] text-[hsl(var(--bms-menta-t))]" : p.id === arranque.seguinte ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                  {p.feito ? <Check className="h-3 w-3" aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}{p.nome}<span className="sr-only">{p.feito ? " (feito)" : ""}</span>
                </li>
              ))}
            </ol>
            <div>
              <h2 className="text-xl font-semibold">{agora.titulo}</h2>
              <p className="text-[15px] text-muted-foreground">{agora.texto}</p>
            </div>
          </div>
          {(arranque.seguinte === "rotinas" || (arranque.seguinte === "contrato" && !vendas[0])) && separador === "contratos" ? null : <BotaoPrincipal onClick={agora.fazer} disabled={gravarNegocio.isPending} seta className="shrink-0">{agora.botao}</BotaoPrincipal>}
        </section>
      ) : null}

      <Tabs value={separador} onValueChange={mudarSeparador}>
        <Separadores valor={separador} itens={[{ v: "edificios", t: "Edifícios" }, ...(podeEditar ? [{ v: "contratos", t: "Avença" }, { v: "pedidos", t: "Pedidos" }] : []), { v: "dados", t: "Dados" }]} />

        <TabsContent value="edificios" className="mt-5">
          {aCarregarEdificios ? <Carregando /> : erroEdificios ? <ErroLeitura erro={erroEdificios} /> : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {(edificios ?? []).map((e, i) => {
                const c = contagem.data?.get(e.id);
                const saude = saudes.porEdificio.get(e.id);
                return (
                  <li key={e.id} className="bms-entra" style={ordem(i)}>
                    <Link to={`/bmg/edificios/${e.id}`} className={cn(CARTAO, "bms-mola bms-levanta group flex h-full items-center gap-4 p-5")}>
                      <Predio semente={e.id} humor={contagem.data ? humorDoEdificio({ total: c?.total ?? 0, comProblema: c?.comProblema ?? 0, saude: saude?.valor }) : "feliz"} className="h-28" dizer />
                      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <span className="bms-titulo break-words text-xl font-semibold leading-tight">{e.nome}</span>
                        {e.morada ? <span className="line-clamp-2 text-sm text-muted-foreground">{e.morada}</span> : null}
                        <span className="text-sm font-semibold">
                          {contagem.error ? "Não foi possível contar os ativos" : contagem.isLoading ? "A contar…" : c?.total ? contar(c.total, "ativo", "ativos") : "Falta juntar ativos"}
                        </span>
                        {c?.comProblema ? <span><Chip tom="alerta">{contar(c.comProblema, "problema", "problemas")}</Chip></span> : null}
                        {saude && (c?.total ?? 0) > 0 ? <span className="pt-1"><MedalhaSaude valor={saude.valor} estrelas={saude.estrelas} tamanho="pequena" /></span> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}
              {podeEditar && edificios?.length ? (
                <li className="bms-entra" style={ordem(edificios?.length ?? 0)}>
                  <button type="button" onClick={() => setNovoEdificio(true)} className="bms-mola group flex h-full min-h-[9.25rem] w-full flex-col items-center justify-center gap-2 rounded-[1.75rem] bg-[hsl(var(--muted)/0.7)] p-5 text-[15px] font-bold text-muted-foreground hover:bg-secondary hover:text-secondary-foreground">
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-card text-primary shadow-cartao"><Plus className="h-6 w-6" aria-hidden="true" /></span>
                    Juntar edifício
                  </button>
                </li>
              ) : (edificios ?? []).length === 0 ? <li className="text-muted-foreground">Ainda não há edifícios.</li> : null}
            </ul>
          )}
        </TabsContent>

        {podeEditar ? (
          <>
            <TabsContent value="contratos" className="mt-5 space-y-8"><SeparadorContratos clienteId={cliente.id} /><PagamentosDoCliente clienteId={cliente.id} nome={cliente.nome} /></TabsContent>
            <TabsContent value="pedidos" className="mt-5"><SeparadorPedidos clienteId={cliente.id} /></TabsContent>
          </>
        ) : null}

        <TabsContent value="dados" className="mt-5 grid gap-4 lg:grid-cols-2">
          <section aria-label="Dados do cliente" className={cn(CARTAO, "space-y-4 p-5")}>
            <h2 className="text-xl font-semibold">Dados</h2>
            <Dados
              linhas={[
                ...(cliente.codigo ? [{ rotulo: "Número", valor: cliente.codigo }] : []),
                ...(cliente.tipo ? [{ rotulo: "Tipo", valor: NOME_TIPO_CLIENTE[cliente.tipo] }] : []),
                { rotulo: "NIF", valor: cliente.nif },
                { rotulo: "Avença", valor: cliente.tem_avenca ? "Sim" : "Não" },
                { rotulo: "Morada de faturação", valor: cliente.morada_faturacao },
                { rotulo: "Contacto", valor: cliente.contacto_nome },
                ...(cliente.notas ? [{ rotulo: "Notas", valor: <span className="whitespace-pre-line">{cliente.notas}</span> }] : []),
              ]}
            />
          </section>
          <EmpresasDoCliente clienteId={cliente.id} podeEditar={podeEditar} />
          <section aria-label="Negócios do cliente" className={cn(CARTAO, "space-y-4 p-5")}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xl font-semibold">Negócios</h2>
              <Link to="/bmg/pipeline" className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-primary hover:underline">Pipeline<ChevronRight className="h-4 w-4" aria-hidden="true" /></Link>
            </div>
            {aCarregarNegocios ? <Carregando /> : erroNegocios ? <ErroLeitura erro={erroNegocios} /> : (negocios ?? []).length === 0 ? (
              <p className="text-[15px] text-muted-foreground">Sem negócios ligados a este cliente.</p>
            ) : (
              <ul className="space-y-2">{(negocios ?? []).map((n) => <LinhaNegocio key={n.id} n={n} />)}</ul>
            )}
          </section>
        </TabsContent>
      </Tabs>

      {editar ? <DialogoCliente cliente={cliente} fechar={() => setEditar(false)} /> : null}
      {novoEdificio ? <DialogoEdificio edificio={null} clienteId={cliente.id} fechar={() => setNovoEdificio(false)} feito={(e) => navigate(`/bmg/edificios/${e.id}?ver=ativos`)} /> : null}
    </div>
  );
}

function LinhaNegocio({ n }: { n: Negocio }) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3">
      <span className="min-w-0 flex-1 break-words font-bold">{n.titulo}</span>
      {n.servicos.map((s) => <ChipServico key={s} servico={s} curto />)}
      <Chip tom="azul">{NOME_FASE[n.fase]}</Chip>
      {n.valor_mensal ? <span className="text-sm font-bold tabular-nums">{euros(n.valor_mensal)}/mês</span> : null}
    </li>
  );
}

/** O caminho da hierarquia, para subir um nível com um toque. */
export function Caminho({ itens, atual }: { itens: { para: string; nome: string }[]; atual: string }) {
  return (
    <nav aria-label="Caminho" className="flex flex-wrap items-center gap-x-1 text-sm font-semibold text-muted-foreground">
      {itens.map((i) => (
        <span key={i.para} className="inline-flex items-center gap-1">
          <Link to={i.para} className="-mx-2 inline-flex min-h-11 items-center rounded-full px-2 hover:bg-muted hover:text-foreground">{i.nome}</Link>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </span>
      ))}
      <span aria-current="page" className="text-foreground">{atual}</span>
    </nav>
  );
}

export function DialogoCliente({ cliente, fechar }: { cliente: Cliente | null; fechar: () => void }) {
  const gravar = useGravarCliente(), conhecidos = useClientes().data;
  // o tipo e o número só se pedem quando a base já os tem
  const comTipo = "tipo" in (cliente ?? conhecidos?.[0] ?? {});
  const [f, setF] = useState({
    nome: cliente?.nome ?? "",
    nif: cliente?.nif ?? "",
    morada_faturacao: cliente?.morada_faturacao ?? "",
    contacto_nome: cliente?.contacto_nome ?? "",
    contacto_email: cliente?.contacto_email ?? "",
    contacto_telefone: cliente?.contacto_telefone ?? "",
    tem_avenca: cliente?.tem_avenca ?? false,
    notas: cliente?.notas ?? "",
    codigo: cliente?.codigo ?? "",
    tipo: cliente?.tipo ?? null as TipoCliente | null,
  });
  const [detalhes, setDetalhes] = useState(!!cliente);
  const [erro, setErro] = useState<string | null>(null);
  const mudar = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  function submeter() {
    setErro(null);
    const nif = f.nif.replace(/\s+/g, "").toUpperCase();
    if (!f.nome.trim()) return setErro("Escreve o nome do cliente.");
    if (nif && !/^[0-9A-Z]{5,15}$/.test(nif)) { setDetalhes(true); return setErro("O NIF só leva letras e números (5 a 15)."); }
    gravar.mutate(
      {
        id: cliente?.id,
        dados: {
          nome: f.nome.trim(),
          nif: nif || null,
          morada_faturacao: ouNulo(f.morada_faturacao),
          contacto_nome: ouNulo(f.contacto_nome),
          contacto_email: ouNulo(f.contacto_email),
          contacto_telefone: ouNulo(f.contacto_telefone),
          tem_avenca: f.tem_avenca,
          notas: ouNulo(f.notas),
          ...(comTipo ? { codigo: ouNulo(f.codigo), tipo: f.tipo } : {}),
        },
      },
      { onSuccess: fechar },
    );
  }

  return (
    <JanelaForm
      titulo={cliente ? "Editar cliente" : "Novo cliente"} descricao={cliente ? undefined : "O nome chega. O resto pode vir depois."}
      figura={<Predio semente={cliente?.id ?? "novo cliente"} humor="feliz" className="h-14" />}
      erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo={cliente ? "Gravar" : "Criar cliente"}
    >
      <Campo id="c-nome" rotulo="Nome">
        <Input id="c-nome" value={f.nome} onChange={(e) => mudar("nome", e.target.value)} className="h-11" autoFocus={!cliente} />
      </Campo>
      {comTipo ? (
        <div role="group" aria-label="Tipo de cliente" className="flex flex-wrap gap-2">
          {(Object.keys(NOME_TIPO_CLIENTE) as TipoCliente[]).map((t) => (
            <button key={t} type="button" aria-pressed={f.tipo === t} onClick={() => mudar("tipo", f.tipo === t ? null : t)} className={cn("bms-mola min-h-11 rounded-full px-4 text-sm font-bold", f.tipo === t ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground shadow-cartao")}>{NOME_TIPO_CLIENTE[t]}</button>
          ))}
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="c-cnome" rotulo="Contacto">
          <Input id="c-cnome" value={f.contacto_nome} onChange={(e) => mudar("contacto_nome", e.target.value)} className="h-11" />
        </Campo>
        <Campo id="c-ctel" rotulo="Telefone">
          <Input id="c-ctel" type="tel" value={f.contacto_telefone} onChange={(e) => mudar("contacto_telefone", e.target.value)} className="h-11" />
        </Campo>
      </div>
      <MaisDetalhes aberto={detalhes} aoMudar={setDetalhes}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id="c-cemail" rotulo="Email">
            <Input id="c-cemail" type="email" value={f.contacto_email} onChange={(e) => mudar("contacto_email", e.target.value)} className="h-11" />
          </Campo>
          <Campo id="c-nif" rotulo="NIF">
            <Input id="c-nif" value={f.nif} onChange={(e) => mudar("nif", e.target.value)} className="h-11" />
          </Campo>
        </div>
        {comTipo ? <Campo id="c-codigo" rotulo="Número de cliente na BMG Services"><Input id="c-codigo" value={f.codigo} maxLength={40} onChange={(e) => mudar("codigo", e.target.value)} className="h-11" /></Campo> : null}
        <Campo id="c-morada" rotulo="Morada de faturação">
          <Input id="c-morada" value={f.morada_faturacao} onChange={(e) => mudar("morada_faturacao", e.target.value)} className="h-11" />
        </Campo>
        <label className="flex min-h-11 items-center gap-3 text-[15px] font-semibold">
          <Switch checked={f.tem_avenca} onCheckedChange={(v) => mudar("tem_avenca", v)} aria-label="Tem avença" />
          Tem avença
        </label>
        <Campo id="c-notas" rotulo="Notas">
          <Textarea id="c-notas" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} rows={3} />
        </Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}

export function DialogoEdificio({ edificio, clienteId, fechar, feito }: { edificio: Edificio | null; clienteId: string; fechar: () => void; feito?: (e: Edificio) => void }) {
  const gravar = useGravarEdificio();
  const [f, setF] = useState({
    nome: edificio?.nome ?? "",
    sigla: edificio?.sigla ?? "",
    morada: edificio?.morada ?? "",
    latitude: edificio?.latitude != null ? String(edificio.latitude) : "",
    longitude: edificio?.longitude != null ? String(edificio.longitude) : "",
    notas: edificio?.notas ?? "",
  });
  const [siglaTocada, setSiglaTocada] = useState(!!edificio);
  const [detalhes, setDetalhes] = useState(!!edificio);
  const [erro, setErro] = useState<string | null>(null);
  const [aLocalizar, setALocalizar] = useState(false);
  const sigla = siglaTocada ? f.sigla : siglaDoNome(f.nome);

  /** As coordenadas do sítio onde a pessoa está agora: evita escrevê-las à mão na visita. */
  function usarOndeEstou() {
    setErro(null);
    if (!navigator.geolocation) return setErro("Este aparelho não dá a localização.");
    setALocalizar(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setALocalizar(false); setF((x) => ({ ...x, latitude: p.coords.latitude.toFixed(6), longitude: p.coords.longitude.toFixed(6) })); },
      () => { setALocalizar(false); setErro("Não foi possível saber onde estás. Vê se a localização está permitida."); },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }

  function submeter() {
    setErro(null);
    const falhou = (m: string) => { setDetalhes(true); setErro(m); };
    const s = sigla.toUpperCase();
    if (!f.nome.trim()) return setErro("Escreve o nome curto do edifício.");
    if (!/^[A-Z0-9]{1,8}$/.test(s)) return falhou("A sigla leva só letras e números, até 8.");
    // Sem coordenadas o check-in do técnico aceita qualquer distância: um valor mal escrito não pode gravar-se como vazio.
    if (numeroInvalido(f.latitude) || numeroInvalido(f.longitude)) return falhou("As coordenadas levam só números, por exemplo 38,7223 e -9,1393.");
    const lat = numeroOuNulo(f.latitude);
    const lng = numeroOuNulo(f.longitude);
    if ((lat == null) !== (lng == null)) return falhou("Escreve a latitude e a longitude, ou deixa as duas vazias.");
    if ((lat != null && (lat < -90 || lat > 90)) || (lng != null && (lng < -180 || lng > 180))) return falhou("As coordenadas não são válidas.");
    gravar.mutate(
      { id: edificio?.id, dados: { cliente_id: clienteId, nome: f.nome.trim(), sigla: s, morada: ouNulo(f.morada), latitude: lat, longitude: lng, notas: ouNulo(f.notas) } },
      { onSuccess: (e) => { fechar(); feito?.(e); } },
    );
  }

  return (
    <JanelaForm
      titulo={edificio ? "Editar edifício" : "Novo edifício"} descricao={edificio ? undefined : "Uma sede, um armazém, uma loja: cada morada onde trabalhamos."}
      figura={<Predio semente={edificio?.id ?? "novo edifício"} humor="feliz" className="h-14" />}
      erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo={edificio ? "Gravar" : "Criar edifício"}
    >
      <Campo id="e-nome" rotulo="Nome">
        <Input id="e-nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Sede Lisboa" className="h-11" autoFocus={!edificio} />
      </Campo>
      <Campo id="e-morada" rotulo="Morada">
        <Input id="e-morada" value={f.morada} onChange={(e) => setF({ ...f, morada: e.target.value })} className="h-11" />
      </Campo>
      <div className="space-y-1.5">
        <BotaoSecundario type="button" onClick={usarOndeEstou} disabled={aLocalizar}>
          {f.latitude && f.longitude ? <Check className="h-4 w-4" aria-hidden="true" /> : <LocateFixed className="h-4 w-4" aria-hidden="true" />}
          {aLocalizar ? "A localizar…" : f.latitude && f.longitude ? "Localização marcada" : "Estou no edifício agora"}
        </BotaoSecundario>
        <p className="pl-1 text-xs text-muted-foreground">Marca o sítio para confirmar a chegada dos técnicos.</p>
      </div>
      <MaisDetalhes aberto={detalhes} aoMudar={setDetalhes}>
        <div className="grid grid-cols-2 gap-4">
          <Campo id="e-lat" rotulo="Latitude">
            <Input id="e-lat" inputMode="decimal" value={f.latitude} onChange={(e) => setF({ ...f, latitude: e.target.value })} className="h-11" />
          </Campo>
          <Campo id="e-lng" rotulo="Longitude">
            <Input id="e-lng" inputMode="decimal" value={f.longitude} onChange={(e) => setF({ ...f, longitude: e.target.value })} className="h-11" />
          </Campo>
        </div>
        <Campo id="e-sigla" rotulo="Sigla" ajuda="Começa o código de cada ativo, por exemplo SEDE-RC-AVAC-003.">
          <Input id="e-sigla" value={sigla} maxLength={8} onChange={(e) => { setSiglaTocada(true); setF({ ...f, sigla: e.target.value.toUpperCase() }); }} className="h-11 uppercase" />
        </Campo>
        <Campo id="e-notas" rotulo="Notas">
          <Textarea id="e-notas" value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} rows={3} />
        </Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}
