// Portal do cliente: a lista dos pedidos com o estado em palavras simples, «Novo pedido», «Reportar avaria» e a resposta a uma
// proposta (aceitar ou recusar com motivo). O cliente nunca vê preços fora das propostas (o hook já os tira).
import { useMemo, useState } from "react";
import { Plus, TriangleAlert } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useMudarEstadoPedido } from "@/hooks/bms/usePedidosBms";
import { LIMITE_PEDIDOS_PORTAL } from "@/hooks/bms/usePortalBms";
import { euros } from "@/lib/bms/tipos";
import { TIPOS_PEDIDO } from "@/lib/bms/tiposOperacao";
import { BotaoPrincipal, BotaoSecundario, Carregando, ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { dataPorExtenso } from "../contratos/regrasContratos";
import { ChipEstadoCliente } from "./pecasPortal";
import {
  ESTADO_DA_ACAO, ESTADO_PARA_CLIENTE, MAX_MOTIVO, acoesDoCliente, destinoAoAceitar, nomeServicoPortal, pedidosAbertos, pedidosFechados,
  validarMotivoCliente, valorVisivel, type AtivoPortal, type ContratoPortal, type EdificioPortal, type PedidoPortal,
} from "./regrasPortal";
import type { useEnderecoPortal } from "./useEnderecoPortal";

interface Leitura<T> {
  data?: T;
  isLoading: boolean;
  error: unknown;
}

const NOME_TIPO_CLIENTE: Record<PedidoPortal["tipo"], string> = { rotina_nova: "Rotina nova", servico_pontual: "Serviço de uma só vez", avaria: "Avaria" };

export function PedidosPortal({
  pedidos, edificios, ativos, contratos, endereco,
}: {
  pedidos: Leitura<PedidoPortal[]>;
  edificios: Leitura<EdificioPortal[]>;
  ativos: Leitura<AtivoPortal[]>;
  contratos: Leitura<ContratoPortal[]>;
  endereco: ReturnType<typeof useEnderecoPortal>;
}) {
  const nomeEdificio = useMemo(() => new Map((edificios.data ?? []).map((e) => [e.id, e.nome])), [edificios.data]);
  const nomeAtivo = useMemo(() => new Map((ativos.data ?? []).map((a) => [a.id, a.nome])), [ativos.data]);
  const temEdificios = (edificios.data ?? []).length > 0;

  const botoes = (
    <div className="flex flex-col gap-2 sm:flex-row">
      <BotaoPrincipal type="button" seta={false} disabled={!temEdificios} onClick={() => endereco.abrirJanela("pedido")} className="gap-2">
        <Plus className="h-4 w-4" aria-hidden="true" />
        Novo pedido
      </BotaoPrincipal>
      <BotaoSecundario type="button" disabled={!temEdificios} onClick={() => endereco.abrirJanela("avaria", { ativo: null })} className="gap-2">
        <TriangleAlert className="h-4 w-4" aria-hidden="true" />
        Reportar avaria
      </BotaoSecundario>
    </div>
  );

  if (pedidos.isLoading) return <Carregando texto="A carregar os pedidos…" />;
  if (pedidos.error) return <ErroLeitura erro={pedidos.error} />;
  const lista = pedidos.data ?? [];
  const abertos = pedidosAbertos(lista);
  const fechados = pedidosFechados(lista);

  const secao = (titulo: string, itens: PedidoPortal[]) =>
    itens.length === 0 ? null : (
      <section aria-label={titulo} className="space-y-2">
        <h2 className="text-[13px] font-semibold text-muted-foreground">{titulo} ({itens.length})</h2>
        <ul className="space-y-2">
          {itens.map((p) => (
            <CartaoPedido
              key={p.id}
              pedido={p}
              onde={[p.edificio_id ? nomeEdificio.get(p.edificio_id) : null, p.ativo_id ? nomeAtivo.get(p.ativo_id) : null].filter(Boolean).join(" · ")}
              contratos={contratos}
            />
          ))}
        </ul>
      </section>
    );

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Peça uma rotina nova ou um serviço de uma só vez. A BMG Services analisa e, se for preciso, envia uma proposta para aprovar.
        </p>
        {edificios.isLoading ? <Carregando texto="A carregar os edifícios…" /> : edificios.error ? <ErroLeitura erro={edificios.error} /> : !temEdificios ? (
          <p className="text-sm text-muted-foreground">Para fazer pedidos, a BMG Services tem de registar primeiro os seus edifícios.</p>
        ) : null}
        {botoes}
      </div>
      {ativos.error ? (
        <p role="alert" className="rounded-2xl bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))] p-3 text-sm">
          Não foi possível ler os equipamentos, por isso as avarias aparecem sem o nome do equipamento. {mensagemErro(ativos.error)}
        </p>
      ) : null}
      {contratos.error ? (
        <p role="alert" className="rounded-2xl bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))] p-3 text-sm">
          Não foi possível ler os contratos, por isso ainda não dá para aceitar propostas. {mensagemErro(contratos.error)}
        </p>
      ) : null}
      {lista.length === 0 ? <Vazio titulo="Ainda não há pedidos." texto="Os pedidos que fizer aparecem aqui, com o ponto em que estão." /> : null}
      {lista.length >= LIMITE_PEDIDOS_PORTAL ? <p role="status" className="text-sm text-muted-foreground">A mostrar os {LIMITE_PEDIDOS_PORTAL} pedidos mais recentes.</p> : null}
      {secao("Em curso", abertos)}
      {secao("Fechados", fechados)}
    </div>
  );
}

function CartaoPedido({ pedido: p, onde, contratos }: { pedido: PedidoPortal; onde: string; contratos: Leitura<ContratoPortal[]> }) {
  const estado = ESTADO_PARA_CLIENTE[p.estado];
  const acoes = acoesDoCliente(p.estado);
  const mudar = useMudarEstadoPedido();
  const [modo, setModo] = useState<"nada" | "aceitar" | "recusar">("nada");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const servico = nomeServicoPortal(p.servico);

  function aceitar() {
    if (contratos.isLoading || contratos.error) {
      setErro(contratos.error ? `Não foi possível ler os contratos: ${mensagemErro(contratos.error)}` : "Os contratos ainda estão a carregar. Tente de novo dentro de momentos.");
      return;
    }
    setErro(null);
    mudar.mutate(
      // só aceita a proposta que está no ecrã: se a equipa a retirou ou mudou o valor entretanto, nada se grava e a lista atualiza
      { pedidoId: p.id, estado: ESTADO_DA_ACAO.aceitar, destino: destinoAoAceitar(p.tipo, contratos.data ?? []), resposta_pre_visualizacao: true, seEstado: p.estado, seValor: p.valor_proposto ?? null },
      { onSuccess: () => setModo("nada"), onError: () => setModo("nada") },
    );
  }

  function recusar() {
    const problema = validarMotivoCliente(motivo);
    setErro(problema);
    if (problema) return;
    mudar.mutate(
      { pedidoId: p.id, estado: ESTADO_DA_ACAO.recusar, motivo_recusa: motivo.trim(), resposta_pre_visualizacao: true, seEstado: p.estado, seValor: p.valor_proposto ?? null },
      { onSuccess: () => setModo("nada") },
    );
  }

  return (
    <li className="space-y-3 rounded-3xl bg-card p-5 shadow-cartao">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="break-words font-semibold">{p.titulo}</p>
          <p className="break-words text-sm text-muted-foreground">
            {[NOME_TIPO_CLIENTE[p.tipo] ?? TIPOS_PEDIDO.find((t) => t.id === p.tipo)?.nome, servico, onde, dataPorExtenso(p.created_at) ? `Pedido a ${dataPorExtenso(p.created_at)}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <ChipEstadoCliente estado={p.estado} />
      </div>
      <p className="text-sm">{estado.texto}</p>
      {p.descricao ? <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{p.descricao}</p> : null}
      {p.fotos.length ? <p className="text-sm text-muted-foreground">{p.fotos.length === 1 ? "1 foto enviada" : `${p.fotos.length} fotos enviadas`}</p> : null}
      {p.estado === "recusado" && p.motivo_recusa ? <p className="break-words text-sm">Motivo: {p.motivo_recusa}</p> : null}

      {valorVisivel(p) && p.valor_proposto != null ? (
        <div className="rounded-2xl bg-secondary p-4 text-secondary-foreground">
          <Etiqueta>Valor proposto</Etiqueta>
          <p className="text-xl font-semibold">{euros(p.valor_proposto)} <span className="text-sm font-medium">mais IVA</span></p>
        </div>
      ) : null}

      {acoes.length > 0 && modo === "nada" ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          {acoes.includes("aceitar") ? <BotaoPrincipal type="button" onClick={() => { setErro(null); setModo("aceitar"); }}>Aceitar</BotaoPrincipal> : null}
          {acoes.includes("recusar") ? <BotaoSecundario type="button" onClick={() => { setErro(null); setModo("recusar"); }}>Recusar</BotaoSecundario> : null}
        </div>
      ) : null}

      {modo === "aceitar" ? (
        <div className="space-y-3 rounded-2xl bg-[hsl(var(--cartao-dentro))] p-4">
          <p className="text-sm">
            Confirma que aceita a proposta{p.valor_proposto != null ? <> de <strong>{euros(p.valor_proposto)}</strong> mais IVA</> : null}? A BMG Services passa a marcar a intervenção.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <BotaoSecundario type="button" disabled={mudar.isPending} onClick={() => setModo("nada")}>Voltar</BotaoSecundario>
            <BotaoPrincipal type="button" disabled={mudar.isPending} onClick={aceitar}>{mudar.isPending ? "A enviar…" : "Confirmo, aceito"}</BotaoPrincipal>
          </div>
        </div>
      ) : null}

      {modo === "recusar" ? (
        <div className="space-y-3 rounded-2xl bg-[hsl(var(--cartao-dentro))] p-4">
          <label htmlFor={`motivo-${p.id}`} className="block text-[13px] font-semibold text-muted-foreground">Porque recusa?</label>
          <Textarea id={`motivo-${p.id}`} value={motivo} maxLength={MAX_MOTIVO} onChange={(e) => setMotivo(e.target.value)} rows={3}  disabled={mudar.isPending} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <BotaoSecundario type="button" disabled={mudar.isPending} onClick={() => setModo("nada")}>Voltar</BotaoSecundario>
            <BotaoPrincipal type="button" disabled={mudar.isPending} onClick={recusar}>{mudar.isPending ? "A enviar…" : "Recusar a proposta"}</BotaoPrincipal>
          </div>
        </div>
      ) : null}

      {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
      {mudar.error ? <p role="alert" className="text-sm text-destructive">Não foi possível enviar a resposta. {mensagemErro(mudar.error)}</p> : null}
    </li>
  );
}
