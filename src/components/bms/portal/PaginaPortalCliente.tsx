// BMLar Beta: o portal do cliente BMG em pré-visualização (especificação, secção 13). A equipa da BMG Services abre-o «como o cliente»
// a partir da ficha do cliente; o que fizer aqui fica gravado com origem «portal» e marcado como pré-visualização (não conta como ação do cliente).
// Só o crítico: Edifícios (3D e ativos), Avença e rotinas, Pedidos (novo pedido, avaria, resposta à proposta) e os dados do cliente.
// Ficam de fora nesta versão: documentos, faturas, chat com a IA e relatório mensal.
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { mensagemErro, useEscopoBms } from "@/hooks/bms/useBms";
import { usePortalAtivos, usePortalCliente, usePortalContratos, usePortalEdificios, usePortalEmCurso, usePortalFaturas, usePortalPedidos, usePortalRotinas } from "@/hooks/bms/usePortalBms";
import { usePercursosCliente } from "@/hooks/bms/usePercursoBms";
import { useLevantamentoDoCliente } from "@/hooks/bms/useLevantamentoClienteBms";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { CARTAO, Cabecalho, Carregando, Dados, ErroLeitura, Etiqueta, Separadores, Vazio } from "../pecas";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { dinheiro, etapaDoPercurso, percursoAberto } from "../percurso/regrasPercurso";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { alertasDoCliente, porResponder, type Alerta } from "./regrasAlertas";
import { ComoCorreu } from "./ComoCorreu";
import { ListaAlertas } from "./SeparadorAlertas";
import { SeparadorDocumentos } from "./SeparadorDocumentos";
import { DialogoAvaria, DialogoPedidoPortal } from "./DialogosPortal";
import { LevantamentoCliente } from "./LevantamentoCliente";
import { PedidosPortal } from "./PedidosPortal";
import { SeparadorAvenca } from "./SeparadorAvenca";
import { SeparadorEdificios } from "./SeparadorEdificios";
import { CONVITE_VENDA, SEPARADORES_PORTAL, pedidoDeAjuda, contratosVisiveis, linhasComValor, lerSeparador, rotinasVisiveis, type ClientePortal, type FormPedidoPortal } from "./regrasPortal";
import { VendaNoPortal } from "./VendaNoPortal";
import { useEnderecoPortal } from "./useEnderecoPortal";

export function PaginaPortalCliente({ clienteId }: { clienteId: string }) {
  const { pronto, ehMae } = useEscopoBms();
  const cliente = usePortalCliente(clienteId);
  const nome = cliente.data?.nome ?? "este cliente";
  // guarda-se de onde se veio: dentro do portal o endereço muda
  const [params] = useSearchParams(), [doOverview] = useState(params.get("de") === "overview");

  return (
    <div className="min-h-[100dvh] bg-background">
      <div role="note" className="mx-2 rounded-3xl bg-secondary text-secondary-foreground sm:sticky sm:top-2 sm:z-30">
        <div className="mx-auto flex max-w-5xl flex-col gap-1 px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <p className="text-sm">
            Está a ver o portal como o cliente {nome} o vê. O que fizer aqui fica gravado e marcado como pré-visualização.
          </p>
          <Link to={doOverview ? "/bmg/overview?v=clientes" : `/bmg/clientes/${clienteId}`} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {doOverview ? "Voltar ao Overview" : "Voltar à ficha do cliente"}
          </Link>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 py-6">
        {!pronto ? (
          <Carregando />
        ) : !ehMae ? (
          <Vazio titulo="O portal abre-se na BMG Services." texto="Mude para a BMG Services para ver o portal deste cliente." />
        ) : cliente.isLoading ? (
          <Carregando />
        ) : cliente.error ? (
          <ErroLeitura erro={cliente.error} />
        ) : !cliente.data ? (
          <Vazio titulo="Cliente não encontrado." acao={<Link to="/bmg/clientes" className="inline-flex min-h-11 items-center text-primary underline">Voltar aos clientes</Link>} />
        ) : (
          <Portal cliente={cliente.data} />
        )}
      </div>
    </div>
  );
}

/** O portal em si: o mesmo para o cliente (pela ligação dele) e para a equipa a ver como ele. */
export function Portal({ cliente }: { cliente: ClientePortal }) {
  const levantamento = useLevantamentoDoCliente();
  const endereco = useEnderecoPortal(), [ajuda, setAjuda] = useState<FormPedidoPortal | null>(null);
  // quem fecha com o «Voltar» do browser também larga o pedido já preenchido
  const janelaAntes = useRef(endereco.janela);
  useEffect(() => { if (janelaAntes.current === "pedido" && endereco.janela !== "pedido") setAjuda(null); janelaAntes.current = endereco.janela; }, [endereco.janela]);
  const percursos = usePercursosCliente(cliente.id);
  const edificios = usePortalEdificios(cliente.id);
  const edificioIds = (edificios.data ?? []).map((e) => e.id);
  const ativos = usePortalAtivos(cliente.id, edificioIds);
  const contratosQ = usePortalContratos(cliente.id);
  const contratos = { ...contratosQ, data: contratosQ.data ? contratosVisiveis(contratosQ.data) : undefined };
  const contratoIds = (contratos.data ?? []).map((c) => c.id);
  const rotinasQ = usePortalRotinas(cliente.id, contratoIds);
  const rotinas = { ...rotinasQ, data: rotinasQ.data ? rotinasVisiveis(rotinasQ.data, contratoIds) : undefined };
  const pedidos = usePortalPedidos(cliente.id), faturas = usePortalFaturas(cliente.id), emCurso = usePortalEmCurso(cliente.id);

  const sem = edificioIds.length === 0;
  // Sem edifícios (ou sem contratos) a consulta dependente não corre: não fica «a carregar» para sempre.
  const ativosL = { data: !edificios.data ? undefined : sem ? [] : ativos.data, isLoading: edificios.isLoading || (!sem && ativos.isLoading), error: edificios.error ?? ativos.error };
  const rotinasL = { data: contratoIds.length === 0 ? [] : rotinas.data, isLoading: contratoIds.length > 0 && rotinasQ.isLoading, error: rotinasQ.error };
  const edificiosL = { data: edificios.data, isLoading: edificios.isLoading, error: edificios.error };
  const contratosL = { data: contratos.data, isLoading: contratosQ.isLoading, error: contratosQ.error };
  const pedidosL = { data: pedidos.data, isLoading: pedidos.isLoading, error: pedidos.error };

  const dados = linhasComValor([
    { rotulo: "Nome", valor: cliente.nome },
    { rotulo: "NIF", valor: cliente.nif },
    { rotulo: "Morada de faturação", valor: cliente.morada_faturacao },
    { rotulo: "Pessoa de contacto", valor: cliente.contacto_nome },
    { rotulo: "Email", valor: cliente.contacto_email },
    { rotulo: "Telefone", valor: cliente.contacto_telefone },
  ]);

  // «Proposta» só aparece quando há uma; as que já terminaram ou começaram ficam por baixo da que está a andar
  const abertas = (percursos.data ?? []).filter(percursoAberto), venda = abertas[0] ?? percursos.data?.[0];
  // com o edifício aberto, a venda dele já lá está
  const alertas = alertasDoCliente({
    hoje: diaLisboa(new Date()), percursos: percursos.data ?? [], pedidos: pedidos.data ?? [], ativos: ativosL.data ?? [], edificios: edificios.data ?? [], faturas: faturas.data ?? [], emCurso: emCurso.data ?? [],
    dinheiro, dia: (d) => dataPorExtenso(d).replace(/ de \d{4}$/, ""),
  });
  const lidos = !!pedidos.data && !!ativosL.data && !!faturas.data && !!percursos.data && !!emCurso.data, erroAlertas = pedidos.error ?? ativosL.error ?? faturas.error ?? percursos.error ?? emCurso.error;
  const pedem = porResponder(alertas);
  function abrirAlerta(a: Alerta) {
    if ("sep" in a.ir) return endereco.irParaSeparador(a.ir.sep);
    endereco.abrirEdificio(a.ir.ed, a.ir.ativo ?? null);
  }
  const convites = endereco.separador === "proposta" || endereco.separador === "alertas" ? [] : abertas.filter((p) => !endereco.edificioId || p.edificio?.id !== endereco.edificioId);
  // quem ainda não é cliente vê só o que tem para mostrar: os separadores vazios só atrapalhavam
  const soLevantamento = !!levantamento.data?.length && contratosQ.data?.length === 0 && percursos.data?.length === 0 && pedidos.data?.length === 0;
  const separadores = SEPARADORES_PORTAL.filter((x) => x.id !== "proposta" || venda || endereco.separador === "proposta");

  return (
    <div className="space-y-6">
      <Cabecalho etiqueta="Olá," titulo={cliente.nome} />
      {/* um erro a reler não fecha o que o cliente tem aberto: perdia as imagens escolhidas */}
      {levantamento.error ? <ErroLeitura erro={levantamento.error} /> : null}
      {levantamento.data?.length ? <LevantamentoCliente imoveis={levantamento.data} /> : null}
      {soLevantamento ? null : <>

      {convites.map((v) => (
        <button key={v.id} type="button" onClick={() => (v.edificio ? endereco.abrirEdificio(v.edificio.id) : endereco.irParaSeparador("proposta"))} className={cn(CARTAO, "bms-mola bms-levanta bms-entra flex w-full items-center gap-4 p-4 text-left sm:p-5")}>
          <Predio semente={v.negocio_id} humor="feliz" className="h-14 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-lg font-bold">{CONVITE_VENDA[etapaDoPercurso(v)] ?? "A sua proposta"}</span>
            <span className="block truncate text-sm text-muted-foreground">{v.proposta.titulo}</span>
          </span>
          <ArrowRight className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
        </button>
      ))}

      {(endereco.separador === "edificios" && !endereco.edificioId) || endereco.separador === "alertas" ? <ComoCorreu clienteId={cliente.id} edificios={edificios.data ?? []} /> : null}

      <Tabs value={endereco.separador} onValueChange={(v) => endereco.irParaSeparador(lerSeparador(v))}>
        <Separadores valor={endereco.separador} itens={separadores.map((x) => ({ v: x.id, t: x.id === "alertas" && pedem ? <>{x.nome}<span className="ml-1.5 inline-grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1.5 text-xs font-bold tabular-nums text-destructive-foreground">{pedem}<span className="sr-only"> à sua espera</span></span></> : x.nome }))} />

        <TabsContent value="proposta" className="mt-6">
          {percursos.isLoading ? <Carregando /> : percursos.error ? <ErroLeitura erro={percursos.error} /> : venda ? <div className="space-y-12">{(abertas.length ? abertas : [venda]).map((p) => <VendaNoPortal key={p.id} percurso={p} />)}</div> : <Vazio titulo="Não há nenhuma proposta." />}
        </TabsContent>
        <TabsContent value="edificios" className="mt-6">
          <SeparadorEdificios alertas={alertas.filter((a) => "ed" in a.ir)} aoAbrirAlerta={abrirAlerta} edificios={edificiosL} ativos={ativosL} endereco={endereco} percursos={percursos.data ?? []} aoPedirAjuda={(ed, o) => { setAjuda(pedidoDeAjuda(ed, o)); endereco.abrirJanela("pedido", { ed }); }} />
          {percursos.error ? <ErroLeitura erro={percursos.error} /> : null}
        </TabsContent>
        <TabsContent value="alertas" className="mt-6 space-y-4">
          {erroAlertas ? <ErroLeitura erro={erroAlertas} /> : null}
          {alertas.length || (lidos && !erroAlertas) ? <ListaAlertas alertas={alertas} aoAbrir={abrirAlerta} /> : erroAlertas ? null : <Carregando />}
        </TabsContent>
        <TabsContent value="documentos" className="mt-6">
          <SeparadorDocumentos clienteId={cliente.id} percursos={percursos} contratos={contratosL} faturas={faturas} edificios={edificios.data ?? []} aoAbrirProposta={() => endereco.irParaSeparador("proposta")} />
        </TabsContent>
        <TabsContent value="avenca" className="mt-6">
          <SeparadorAvenca contratos={contratosL} rotinas={rotinasL} edificios={edificiosL} ativos={ativosL} />
        </TabsContent>
        <TabsContent value="pedidos" className="mt-6">
          <PedidosPortal pedidos={pedidosL} edificios={edificiosL} ativos={ativosL} contratos={contratosL} endereco={endereco} />
        </TabsContent>
        <TabsContent value="dados" className="mt-6 space-y-4">
          <Etiqueta>Os seus dados e contactos</Etiqueta>
          {dados.length ? <Dados linhas={dados} /> : <p className="text-sm text-muted-foreground">Ainda sem dados registados.</p>}
          <p className="text-sm text-muted-foreground">Para mudar algum dado, fale com a BMG Services.</p>
        </TabsContent>
      </Tabs>
      </>}

      {endereco.janela === "pedido" && edificios.data ? (
        <DialogoPedidoPortal clienteId={cliente.id} edificios={edificios.data} inicial={ajuda ?? undefined} fechar={() => { setAjuda(null); endereco.fecharJanela(); }} />
      ) : null}
      {endereco.janela === "avaria" && edificios.data ? (
        <DialogoAvaria
          clienteId={cliente.id}
          edificios={edificios.data}
          ativos={ativosL.data ?? []}
          aCarregarAtivos={ativosL.isLoading}
          erroAtivos={ativosL.error ? mensagemErro(ativosL.error) : null}
          pedidos={pedidos.data ?? []}
          edificioInicial={endereco.edificioId}
          ativoInicial={endereco.ativoId}
          fechar={endereco.fecharJanela}
        />
      ) : null}
    </div>
  );
}
