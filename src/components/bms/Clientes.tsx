// BMLar Beta: Clientes (especificação, secção 5). A lista dos clientes da BMG Services e a ficha de cada um, com os separadores
// Edifícios e lugares, Negócios e Dados. Dos edifícios chega-se aos ativos (não há menu Ativos à parte, secção 5.1).
import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Building2, ChevronRight, MapPin, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import {
  useCliente, useClientes, useContagemAtivos, useEdificios, useGravarCliente, useGravarEdificio, useNegocios, useOrgAtivaBms,
} from "@/hooks/bms/useBms";
import { useSaudeDosEdificios } from "@/hooks/bms/useSaudeBms";
import { MedalhaSaude } from "./jogo/PainelSaude";
import { NOME_FASE, SERVICOS, euros, numeroInvalido, numeroOuNulo, ouNulo, siglaDoNome, type Cliente, type Edificio } from "@/lib/bms/tipos";
import { BotaoPrincipal, BotaoSecundario, Cabecalho, Campo, Carregando, Chip, Dados, ErroLeitura, Etiqueta, Vazio } from "./pecas";
import { SeparadorContratos } from "./contratos/SeparadorContratos";
import { SeparadorPedidos } from "./pedidos";

const usePodeEditar = () => useOrgContexto(useOrgAtivaBms()).tipoNegocio === "gestao_fm";

export function ListaClientes() {
  const podeEditar = usePodeEditar();
  const { data: clientes, isLoading, error } = useClientes();
  const { data: edificios } = useEdificios();
  const [pesquisa, setPesquisa] = useState("");
  const [novo, setNovo] = useState(false);

  const nEdificios = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of edificios ?? []) m.set(e.cliente_id, (m.get(e.cliente_id) ?? 0) + 1);
    return m;
  }, [edificios]);
  const filtrados = useMemo(() => {
    const p = pesquisa.trim().toLowerCase();
    return (clientes ?? []).filter((c) => !p || c.nome.toLowerCase().includes(p) || (c.nif ?? "").includes(p));
  }, [clientes, pesquisa]);

  return (
    <div className="space-y-8">
      <Cabecalho
        etiqueta="CRM · Clientes"
        titulo="Clientes"
        descricao="Cada cliente tem os seus edifícios e lugares, e cada edifício os seus ativos."
        acoes={podeEditar ? <BotaoPrincipal onClick={() => setNovo(true)}>Novo cliente</BotaoPrincipal> : null}
      />
      {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (clientes ?? []).length === 0 ? (
        <Vazio
          titulo="Ainda não há clientes."
          texto="Um cliente nasce quando um negócio do Pipeline chega ao contrato, ou cria-se aqui à mão."
          acao={podeEditar ? <BotaoPrincipal onClick={() => setNovo(true)}>Novo cliente</BotaoPrincipal> : undefined}
        />
      ) : (
        <>
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="Pesquisar clientes" placeholder="Pesquisar por nome ou NIF" value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} className="h-11 rounded-none pl-9" />
          </div>
          <ul className="border-t border-border">
            {filtrados.map((c) => (
              <li key={c.id} className="border-b border-border">
                <Link to={`/bmg/clientes/${c.id}`} className="flex min-h-16 items-center gap-4 py-4 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-lg font-semibold">{c.nome}</p>
                    <p className="text-sm text-muted-foreground">
                      {[c.nif ? `NIF ${c.nif}` : null, `${nEdificios.get(c.id) ?? 0} edifício${(nEdificios.get(c.id) ?? 0) === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {c.tem_avenca ? <Chip tom="azul">Avença</Chip> : null}
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
            {filtrados.length === 0 ? <li className="py-6 text-sm text-muted-foreground">Nenhum cliente com «{pesquisa}».</li> : null}
          </ul>
        </>
      )}
      {novo ? <DialogoCliente cliente={null} fechar={() => setNovo(false)} /> : null}
    </div>
  );
}

const SEPARADORES_CLIENTE = ["edificios", "contratos", "pedidos", "negocios", "dados"] as const;
type SeparadorCliente = (typeof SEPARADORES_CLIENTE)[number];

export function FichaCliente() {
  const { id } = useParams<{ id: string }>();
  const podeEditar = usePodeEditar();
  const { data: cliente, isLoading, error } = useCliente(id);
  const { data: edificios, isLoading: aCarregarEdificios, error: erroEdificios } = useEdificios(id);
  const { data: negocios, isLoading: aCarregarNegocios, error: erroNegocios } = useNegocios(id);
  const contagem = useContagemAtivos((edificios ?? []).map((e) => e.id));
  // 18/12 (secção 20.5): a saúde de cada edifício, numa só leitura para todos
  const saudes = useSaudeDosEdificios((edificios ?? []).map((e) => e.id));
  const [editar, setEditar] = useState(false);
  const [novoEdificio, setNovoEdificio] = useState(false);
  // O separador aberto vai no endereço (?sep=): a área Pedidos e as ligações de fora abrem logo o separador certo.
  const [parametros, setParametros] = useSearchParams();
  const separador = SEPARADORES_CLIENTE.includes(parametros.get("sep") as SeparadorCliente) ? (parametros.get("sep") as SeparadorCliente) : "edificios";
  const mudarSeparador = (v: string) => {
    const novos = new URLSearchParams(parametros);
    if (v === "edificios") novos.delete("sep"); else novos.set("sep", v);
    if (v !== "pedidos") novos.delete("pedido");
    setParametros(novos, { replace: true });
  };

  if (isLoading) return <Carregando />;
  if (error) return <ErroLeitura erro={error} />;
  if (!cliente) return <Vazio titulo="Cliente não encontrado." acao={<Link to="/bmg/clientes" className="text-primary underline">Voltar aos clientes</Link>} />;

  return (
    <div className="space-y-8">
      <nav aria-label="Caminho" className="text-sm text-muted-foreground">
        <Link to="/bmg/clientes" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Clientes</Link>
        <span aria-hidden="true"> / </span>
        <span className="text-foreground">{cliente.nome}</span>
      </nav>
      <Cabecalho
        etiqueta={cliente.tem_avenca ? "Cliente · com avença" : "Cliente"}
        titulo={cliente.nome}
        descricao={[cliente.nif ? `NIF ${cliente.nif}` : null, cliente.morada_faturacao].filter(Boolean).join(" · ") || undefined}
        acoes={podeEditar ? (
          <div className="flex flex-wrap gap-2">
            <Link to={`/bmg/portal/${cliente.id}`} className="inline-flex min-h-11 items-center border border-border px-4 text-sm font-semibold uppercase tracking-[0.12em] hover:border-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              Ver como o cliente
            </Link>
            <BotaoSecundario onClick={() => setEditar(true)}>Editar</BotaoSecundario>
          </div>
        ) : null}
      />

      <Tabs value={separador} onValueChange={mudarSeparador}>
        <TabsList className="h-auto w-full justify-start gap-0 overflow-x-auto rounded-none border-b border-border bg-transparent p-0">
          {[
            { v: "edificios", t: `Edifícios e lugares (${edificios?.length ?? 0})` },
            ...(podeEditar ? [{ v: "contratos", t: "Contratos e rotinas" }, { v: "pedidos", t: "Pedidos" }] : []),
            { v: "negocios", t: `Negócios (${negocios?.length ?? 0})` },
            { v: "dados", t: "Dados" },
          ].map((x) => (
            <TabsTrigger
              key={x.v}
              value={x.v}
              className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-4 text-xs font-semibold uppercase tracking-[0.16em] data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
            >
              {x.t}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="edificios" className="mt-6 space-y-4">
          {podeEditar ? <BotaoPrincipal onClick={() => setNovoEdificio(true)}>Novo edifício ou lugar</BotaoPrincipal> : null}
          {aCarregarEdificios ? <Carregando /> : erroEdificios ? <ErroLeitura erro={erroEdificios} /> : (edificios ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Ainda não há edifícios. Junta a sede, os armazéns e cada morada onde a BMG presta serviço.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {(edificios ?? []).map((e) => {
                const c = contagem.data?.get(e.id);
                return (
                  <li key={e.id} className="border border-border bg-card">
                    <Link to={`/bmg/edificios/${e.id}`} className="flex h-full min-h-11 flex-col gap-2 p-5 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <div className="flex items-start justify-between gap-3">
                        <Building2 className="h-5 w-5 text-primary" aria-hidden="true" />
                        <Chip>{e.sigla}</Chip>
                      </div>
                      <p className="bms-titulo text-xl font-semibold">{e.nome}</p>
                      {e.morada ? <p className="flex items-start gap-1 text-sm text-muted-foreground"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{e.morada}</p> : null}
                      <p className="mt-auto pt-2 text-sm">
                        {contagem.error ? "Não foi possível contar os ativos" : contagem.isLoading ? "A contar os ativos…" : `${c?.total ?? 0} ativo${(c?.total ?? 0) === 1 ? "" : "s"}`}
                        {c?.comProblema ? <span className="text-destructive"> · {c.comProblema} com problema</span> : null}
                      </p>
                      {saudes.porEdificio.get(e.id) && (c?.total ?? 0) > 0 ? (
                        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                          <Etiqueta>Saúde</Etiqueta>
                          <MedalhaSaude valor={saudes.porEdificio.get(e.id)!.valor} estrelas={saudes.porEdificio.get(e.id)!.estrelas} tamanho="pequena" />
                        </div>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </TabsContent>

        {podeEditar ? (
          <>
            <TabsContent value="contratos" className="mt-6">
              <SeparadorContratos clienteId={cliente.id} />
            </TabsContent>
            <TabsContent value="pedidos" className="mt-6">
              <SeparadorPedidos clienteId={cliente.id} />
            </TabsContent>
          </>
        ) : null}

        <TabsContent value="negocios" className="mt-6">
          {aCarregarNegocios ? <Carregando /> : erroNegocios ? <ErroLeitura erro={erroNegocios} /> : (negocios ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Sem negócios ligados a este cliente.</p>
          ) : (
            <ul className="border-t border-border">
              {(negocios ?? []).map((n) => (
                <li key={n.id} className="flex flex-wrap items-center gap-3 border-b border-border py-3">
                  <span className="min-w-0 flex-1 break-words font-semibold">{n.titulo}</span>
                  {n.servicos.map((s) => <Chip key={s}>{SERVICOS.find((x) => x.id === s)?.nome ?? s}</Chip>)}
                  <Chip tom="azul">{NOME_FASE[n.fase]}</Chip>
                  {n.valor_mensal ? <span className="text-sm font-semibold">{euros(n.valor_mensal)}/mês</span> : null}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-sm"><Link to="/bmg/pipeline" className="font-semibold text-primary underline underline-offset-4">Abrir o Pipeline</Link></p>
        </TabsContent>

        <TabsContent value="dados" className="mt-6">
          <Dados
            linhas={[
              { rotulo: "Nome", valor: cliente.nome },
              { rotulo: "NIF", valor: cliente.nif },
              { rotulo: "Morada de faturação", valor: cliente.morada_faturacao },
              { rotulo: "Avença", valor: cliente.tem_avenca ? "Sim" : "Não" },
              { rotulo: "Contacto", valor: cliente.contacto_nome },
              { rotulo: "Telefone", valor: cliente.contacto_telefone },
              { rotulo: "Email", valor: cliente.contacto_email },
              { rotulo: "Notas", valor: cliente.notas },
            ]}
          />
        </TabsContent>
      </Tabs>

      {editar ? <DialogoCliente cliente={cliente} fechar={() => setEditar(false)} /> : null}
      {novoEdificio ? <DialogoEdificio edificio={null} clienteId={cliente.id} fechar={() => setNovoEdificio(false)} /> : null}
    </div>
  );
}

export function DialogoCliente({ cliente, fechar }: { cliente: Cliente | null; fechar: () => void }) {
  const gravar = useGravarCliente();
  const [f, setF] = useState({
    nome: cliente?.nome ?? "",
    nif: cliente?.nif ?? "",
    morada_faturacao: cliente?.morada_faturacao ?? "",
    contacto_nome: cliente?.contacto_nome ?? "",
    contacto_email: cliente?.contacto_email ?? "",
    contacto_telefone: cliente?.contacto_telefone ?? "",
    tem_avenca: cliente?.tem_avenca ?? false,
    notas: cliente?.notas ?? "",
  });
  const [erro, setErro] = useState<string | null>(null);
  const mudar = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  function submeter(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    const nif = f.nif.replace(/\s+/g, "").toUpperCase();
    if (!f.nome.trim()) return setErro("Escreve o nome do cliente.");
    if (nif && !/^[0-9A-Z]{5,15}$/.test(nif)) return setErro("O NIF só leva letras e números (5 a 15).");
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
        },
      },
      { onSuccess: fechar },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto rounded-none">
        <form onSubmit={submeter} className="space-y-5">
          <DialogHeader>
            <Etiqueta>Cliente</Etiqueta>
            <DialogTitle className="text-2xl">{cliente ? "Editar cliente" : "Novo cliente"}</DialogTitle>
            <DialogDescription>Os dados de faturação e o contacto principal.</DialogDescription>
          </DialogHeader>
          <fieldset disabled={gravar.isPending} className="space-y-4">
            <Campo id="c-nome" rotulo="Nome">
              <Input id="c-nome" value={f.nome} onChange={(e) => mudar("nome", e.target.value)} className="h-11 rounded-none" />
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="c-nif" rotulo="NIF">
                <Input id="c-nif" value={f.nif} onChange={(e) => mudar("nif", e.target.value)} className="h-11 rounded-none" />
              </Campo>
              <label className="flex min-h-11 items-center gap-3 self-end text-sm">
                <Switch checked={f.tem_avenca} onCheckedChange={(v) => mudar("tem_avenca", v)} aria-label="Tem avença" />
                Tem avença
              </label>
            </div>
            <Campo id="c-morada" rotulo="Morada de faturação">
              <Input id="c-morada" value={f.morada_faturacao} onChange={(e) => mudar("morada_faturacao", e.target.value)} className="h-11 rounded-none" />
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="c-cnome" rotulo="Contacto">
                <Input id="c-cnome" value={f.contacto_nome} onChange={(e) => mudar("contacto_nome", e.target.value)} className="h-11 rounded-none" />
              </Campo>
              <Campo id="c-ctel" rotulo="Telefone">
                <Input id="c-ctel" type="tel" value={f.contacto_telefone} onChange={(e) => mudar("contacto_telefone", e.target.value)} className="h-11 rounded-none" />
              </Campo>
            </div>
            <Campo id="c-cemail" rotulo="Email">
              <Input id="c-cemail" type="email" value={f.contacto_email} onChange={(e) => mudar("contacto_email", e.target.value)} className="h-11 rounded-none" />
            </Campo>
            <Campo id="c-notas" rotulo="Notas">
              <Textarea id="c-notas" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} rows={3} className="rounded-none" />
            </Campo>
          </fieldset>
          {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
          <DialogFooter className="gap-2 sm:gap-2">
            <BotaoSecundario type="button" onClick={fechar}>Cancelar</BotaoSecundario>
            <BotaoPrincipal type="submit" disabled={gravar.isPending}>{gravar.isPending ? "A gravar…" : "Gravar"}</BotaoPrincipal>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DialogoEdificio({ edificio, clienteId, fechar }: { edificio: Edificio | null; clienteId: string; fechar: () => void }) {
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
  const [erro, setErro] = useState<string | null>(null);
  const sigla = siglaTocada ? f.sigla : siglaDoNome(f.nome);

  function submeter(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    const s = sigla.toUpperCase();
    if (!f.nome.trim()) return setErro("Escreve o nome curto do edifício.");
    if (!/^[A-Z0-9]{1,8}$/.test(s)) return setErro("A sigla leva só letras e números, até 8.");
    // Sem coordenadas o check-in do técnico aceita qualquer distância: um valor mal escrito não pode gravar-se como vazio.
    if (numeroInvalido(f.latitude) || numeroInvalido(f.longitude)) return setErro("As coordenadas levam só números, por exemplo 38,7223 e -9,1393.");
    const lat = numeroOuNulo(f.latitude);
    const lng = numeroOuNulo(f.longitude);
    if ((lat == null) !== (lng == null)) return setErro("Escreve a latitude e a longitude, ou deixa as duas vazias.");
    if ((lat != null && (lat < -90 || lat > 90)) || (lng != null && (lng < -180 || lng > 180))) return setErro("As coordenadas não são válidas.");
    gravar.mutate(
      { id: edificio?.id, dados: { cliente_id: clienteId, nome: f.nome.trim(), sigla: s, morada: ouNulo(f.morada), latitude: lat, longitude: lng, notas: ouNulo(f.notas) } },
      { onSuccess: fechar },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto rounded-none">
        <form onSubmit={submeter} className="space-y-5">
          <DialogHeader>
            <Etiqueta>Edifício ou lugar</Etiqueta>
            <DialogTitle className="text-2xl">{edificio ? "Editar edifício" : "Novo edifício ou lugar"}</DialogTitle>
            <DialogDescription>A sigla entra no código de cada ativo (ex.: SEDE-RC-AVAC-003).</DialogDescription>
          </DialogHeader>
          <fieldset disabled={gravar.isPending} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
              <Campo id="e-nome" rotulo="Nome curto">
                <Input id="e-nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Sede Lisboa" className="h-11 rounded-none" />
              </Campo>
              <Campo id="e-sigla" rotulo="Sigla">
                <Input
                  id="e-sigla"
                  value={sigla}
                  maxLength={8}
                  onChange={(e) => { setSiglaTocada(true); setF({ ...f, sigla: e.target.value.toUpperCase() }); }}
                  className="h-11 rounded-none uppercase"
                />
              </Campo>
            </div>
            <Campo id="e-morada" rotulo="Morada">
              <Input id="e-morada" value={f.morada} onChange={(e) => setF({ ...f, morada: e.target.value })} className="h-11 rounded-none" />
            </Campo>
            <div className="grid grid-cols-2 gap-4">
              <Campo id="e-lat" rotulo="Latitude">
                <Input id="e-lat" inputMode="decimal" value={f.latitude} onChange={(e) => setF({ ...f, latitude: e.target.value })} className="h-11 rounded-none" />
              </Campo>
              <Campo id="e-lng" rotulo="Longitude">
                <Input id="e-lng" inputMode="decimal" value={f.longitude} onChange={(e) => setF({ ...f, longitude: e.target.value })} className="h-11 rounded-none" />
              </Campo>
            </div>
            <Campo id="e-notas" rotulo="Notas">
              <Textarea id="e-notas" value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} rows={3} className="rounded-none" />
            </Campo>
          </fieldset>
          {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
          <DialogFooter className="gap-2 sm:gap-2">
            <BotaoSecundario type="button" onClick={fechar}>Cancelar</BotaoSecundario>
            <BotaoPrincipal type="submit" disabled={gravar.isPending}>{gravar.isPending ? "A gravar…" : "Gravar"}</BotaoPrincipal>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
