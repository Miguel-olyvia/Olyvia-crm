// BMLar Beta: o portal do cliente BMG em pré-visualização (especificação, secção 13). A equipa da BMG Services abre-o «como o cliente»
// a partir da ficha do cliente; o que fizer aqui fica gravado com origem «portal» e marcado como pré-visualização (não conta como ação do cliente).
// Só o crítico: Edifícios (3D e ativos), Avença e rotinas, Pedidos (novo pedido, avaria, resposta à proposta) e os dados do cliente.
// Ficam de fora nesta versão: documentos, faturas, chat com a IA e relatório mensal.
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { mensagemErro, useEscopoBms } from "@/hooks/bms/useBms";
import { usePortalAtivos, usePortalCliente, usePortalContratos, usePortalEdificios, usePortalPedidos, usePortalRotinas } from "@/hooks/bms/usePortalBms";
import { Cabecalho, Carregando, Dados, ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { DialogoAvaria, DialogoPedidoPortal } from "./DialogosPortal";
import { PedidosPortal } from "./PedidosPortal";
import { SeparadorAvenca } from "./SeparadorAvenca";
import { SeparadorEdificios } from "./SeparadorEdificios";
import { SEPARADORES_PORTAL, contratosVisiveis, linhasComValor, lerSeparador, rotinasVisiveis, type ClientePortal } from "./regrasPortal";
import { useEnderecoPortal } from "./useEnderecoPortal";

export function PaginaPortalCliente({ clienteId }: { clienteId: string }) {
  const { pronto, ehMae } = useEscopoBms();
  const cliente = usePortalCliente(clienteId);
  const nome = cliente.data?.nome ?? "este cliente";

  return (
    <div className="min-h-[100dvh] bg-background">
      <div role="note" className="border-b sm:sticky sm:top-0 sm:z-30 border-primary/40 bg-background">
        <div className="mx-auto flex max-w-5xl flex-col gap-1 bg-primary/5 px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <p className="text-sm text-primary">
            Está a ver o portal como o cliente {nome} o vê. O que fizer aqui fica gravado e marcado como pré-visualização.
          </p>
          <Link to={`/bmg/clientes/${clienteId}`} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar à ficha do cliente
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

function Portal({ cliente }: { cliente: ClientePortal }) {
  const endereco = useEnderecoPortal();
  const edificios = usePortalEdificios(cliente.id);
  const edificioIds = (edificios.data ?? []).map((e) => e.id);
  const ativos = usePortalAtivos(cliente.id, edificioIds);
  const contratosQ = usePortalContratos(cliente.id);
  const contratos = { ...contratosQ, data: contratosQ.data ? contratosVisiveis(contratosQ.data) : undefined };
  const contratoIds = (contratos.data ?? []).map((c) => c.id);
  const rotinasQ = usePortalRotinas(cliente.id, contratoIds);
  const rotinas = { ...rotinasQ, data: rotinasQ.data ? rotinasVisiveis(rotinasQ.data, contratoIds) : undefined };
  const pedidos = usePortalPedidos(cliente.id);

  const sem = edificioIds.length === 0;
  // Sem edifícios (ou sem contratos) a consulta dependente não corre: não fica «a carregar» para sempre.
  const ativosL = { data: sem ? [] : ativos.data, isLoading: !sem && ativos.isLoading, error: ativos.error };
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

  return (
    <div className="space-y-6">
      <Cabecalho etiqueta="Portal do cliente" titulo={cliente.nome} />

      <Tabs value={endereco.separador} onValueChange={(v) => endereco.irParaSeparador(lerSeparador(v))}>
        <TabsList className="h-auto w-full justify-start gap-0 overflow-x-auto rounded-none border-b border-border bg-transparent p-0">
          {SEPARADORES_PORTAL.map((s) => (
            <TabsTrigger
              key={s.id}
              value={s.id}
              className="min-h-11 shrink-0 rounded-none border-b-2 border-transparent px-3 text-xs font-semibold uppercase tracking-[0.14em] data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none sm:px-4"
            >
              {s.nome}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="edificios" className="mt-6">
          <SeparadorEdificios edificios={edificiosL} ativos={ativosL} endereco={endereco} />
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

      {endereco.janela === "pedido" && edificios.data ? (
        <DialogoPedidoPortal clienteId={cliente.id} edificios={edificios.data} fechar={endereco.fecharJanela} />
      ) : null}
      {endereco.janela === "avaria" && edificios.data ? (
        <DialogoAvaria
          clienteId={cliente.id}
          edificios={edificios.data}
          ativos={ativosL.data ?? []}
          aCarregarAtivos={ativosL.isLoading}
          erroAtivos={ativos.error ? mensagemErro(ativos.error) : null}
          edificioInicial={endereco.edificioId}
          ativoInicial={endereco.ativoId}
          fechar={endereco.fecharJanela}
        />
      ) : null}
    </div>
  );
}
