// Um pedido tratado no funil (secção 9.3): o caminho, os dados e só as ações que o estado permite.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useEnderecosAssinados } from "@/hooks/bms/useOperacao";
import { useCriarTarefaDoPedido, useMudarEstadoPedido } from "@/hooks/bms/usePedidosBms";
import { SERVICOS, euros } from "@/lib/bms/tipos";
import { TIPOS_PEDIDO, type Pedido } from "@/lib/bms/tiposOperacao";
import { BotaoPrincipal, BotaoSecundario, Campo, Chip, Dados } from "../pecas";
import { CaminhoPedido } from "./pecasPedidos";
import {
  acoesDoEstado, inicioIso, lerValorEuros, sugestaoEmAnalise, sugestaoInicio, textoOrigemPedido, textoRespostaProposta, validarMotivo, validarTarefa, validarValor,
  type AcaoPedido,
} from "./regrasPedidos";

export interface ContextoPedido {
  edificio?: string | null;
  ativo?: { nome: string; codigo: string | null; incluido_contrato: boolean } | null;
}

export function FichaPedido({ pedido, contexto }: { pedido: Pedido; contexto: ContextoPedido }) {
  const mudar = useMudarEstadoPedido();
  const criarTarefa = useCriarTarefaDoPedido();
  const [aberta, setAberta] = useState<AcaoPedido | null>(null);
  const [motivo, setMotivo] = useState("");
  const [valor, setValor] = useState(pedido.valor_proposto != null ? String(pedido.valor_proposto).replace(".", ",") : "");
  const [destino, setDestino] = useState<"avenca" | "fatura" | "">("");
  const [dia, setDia] = useState(() => sugestaoInicio(pedido.tipo, new Date()).dia);
  const [hora, setHora] = useState(() => sugestaoInicio(pedido.tipo, new Date()).hora);
  const [duracao, setDuracao] = useState("60");
  const [erro, setErro] = useState<string | null>(null);
  const { data: urls, isError: fotosComErro } = useEnderecosAssinados(pedido.fotos ?? []);

  const acoes = acoesDoEstado(pedido.estado);
  const sugestao = sugestaoEmAnalise(pedido, contexto.ativo?.incluido_contrato ?? null);
  const ocupado = mudar.isPending || criarTarefa.isPending;
  const tipo = TIPOS_PEDIDO.find((t) => t.id === pedido.tipo)?.nome ?? pedido.tipo;
  const servico = SERVICOS.find((s) => s.id === pedido.servico)?.nome;

  function fecharAcao() {
    setAberta(null);
    setErro(null);
  }

  function executar(a: AcaoPedido) {
    setErro(null);
    const ok = { onSuccess: fecharAcao };
    switch (a.pede) {
      case "nada":
        return mudar.mutate({ pedidoId: pedido.id, estado: a.destino }, ok);
      case "motivo": {
        const p = validarMotivo(motivo);
        if (p) return setErro(p);
        return mudar.mutate({ pedidoId: pedido.id, estado: a.destino, motivo_recusa: motivo.trim() }, ok);
      }
      case "valor": {
        const p = validarValor(valor);
        if (p) return setErro(p);
        return mudar.mutate({ pedidoId: pedido.id, estado: a.destino, valor_proposto: lerValorEuros(valor)! }, ok);
      }
      case "destino_aceite":
        if (!destino) return setErro("Diz se entra na avença ou se se fatura.");
        return mudar.mutate({ pedidoId: pedido.id, estado: a.destino, destino }, ok);
      case "tarefa": {
        if (!pedido.edificio_id) return setErro("Este pedido não tem edifício. Escolhe o edifício do pedido antes de criar a tarefa.");
        const p = validarTarefa(dia, hora, duracao);
        if (p) return setErro(p);
        return criarTarefa.mutate({ pedidoId: pedido.id, inicio: inicioIso(dia, hora)!, duracaoMin: Number(duracao) }, ok);
      }
    }
  }

  /** Ações que se fazem logo com um toque ficam sempre visíveis; as que pedem dados abrem o seu campo por baixo. */
  function carregar(a: AcaoPedido) {
    if (a.pede === "nada") executar(a);
    else {
      setErro(null);
      setAberta(aberta?.id === a.id ? null : a);
    }
  }

  return (
    <div className="space-y-5 border-t border-border bg-card p-4 sm:p-5">
      <CaminhoPedido pedido={pedido} />

      <Dados
        linhas={[
          { rotulo: "Tipo", valor: tipo },
          { rotulo: "Serviço", valor: servico },
          { rotulo: "Edifício", valor: contexto.edificio },
          { rotulo: "Ativo", valor: contexto.ativo ? `${contexto.ativo.nome}${contexto.ativo.codigo ? ` · ${contexto.ativo.codigo}` : ""}` : null },
          { rotulo: "Origem", valor: textoOrigemPedido(pedido) },
          { rotulo: "Valor proposto", valor: pedido.valor_proposto != null ? euros(pedido.valor_proposto) : null },
          ...(pedido.destino ? [{ rotulo: "Depois de aceite", valor: pedido.destino === "avenca" ? "Entra na avença" : "Fatura-se" }] : []),
          { rotulo: "Resposta à proposta", valor: textoRespostaProposta(pedido) },
        ].filter((l) => !!l.valor)}
      />
      {pedido.descricao ? <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">{pedido.descricao}</p> : null}

      {(pedido.fotos ?? []).length > 0 ? (
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Fotos</p>
          {fotosComErro ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar as fotos.</p> : null}
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {pedido.fotos.map((c, i) => (
              <li key={c} className="aspect-square border border-border bg-muted">
                {urls?.[c] ? (
                  <a href={urls[c]} target="_blank" rel="noreferrer" className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <img src={urls[c]} alt={`Foto ${i + 1} do pedido`} loading="lazy" className="h-full w-full object-cover" />
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {pedido.estado === "recusado" ? (
        <p className="border border-destructive/40 bg-destructive/5 p-3 text-sm"><strong>Recusado.</strong> {pedido.motivo_recusa || "Sem motivo registado."}</p>
      ) : null}
      {pedido.estado === "tarefa_criada" ? (
        <p className="text-sm">
          {pedido.tarefa_id ? (
            <Link to={`/bmg/tarefas?tarefa=${pedido.tarefa_id}`} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">Ver a tarefa</Link>
          ) : (
            "A tarefa foi criada."
          )}
        </p>
      ) : null}

      {sugestao ? (
        <p role="note" className="border border-primary/40 p-3 text-sm">
          <Chip tom="azul">Sugestão</Chip> <span className="ml-1">{sugestao.texto}</span>
        </p>
      ) : null}

      {acoes.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {acoes.map((a) => {
              const sugerida = sugestao?.acao === a.id;
              const comuns = { type: "button" as const, disabled: ocupado, "aria-expanded": a.pede === "nada" ? undefined : aberta?.id === a.id, onClick: () => carregar(a) };
              return a.principal || sugerida
                ? <BotaoPrincipal key={a.id} seta={false} {...comuns}>{a.rotulo}</BotaoPrincipal>
                : <BotaoSecundario key={a.id} {...comuns}>{a.rotulo}</BotaoSecundario>;
            })}
          </div>

          {aberta ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                executar(aberta);
              }}
              className="space-y-3 border border-border p-3 sm:p-4"
            >
              {aberta.pede === "motivo" ? (
                <Campo id={`motivo-${pedido.id}`} rotulo="Motivo">
                  <Textarea id={`motivo-${pedido.id}`} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} className="rounded-none" />
                </Campo>
              ) : null}
              {aberta.pede === "valor" ? (
                <Campo id={`valor-${pedido.id}`} rotulo="Valor proposto (euros)" ajuda="Só a BMG Services vê este valor até a proposta seguir para o cliente.">
                  <Input id={`valor-${pedido.id}`} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 450,00" className="h-11 rounded-none" />
                </Campo>
              ) : null}
              {aberta.pede === "destino_aceite" ? (
                <fieldset className="space-y-1">
                  <legend className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Depois de aceite</legend>
                  {([["avenca", "Entra na avença (serviço recorrente)"], ["fatura", "Fatura-se (uma só vez)"]] as const).map(([v, t]) => (
                    <label key={v} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                      <input type="radio" name={`destino-${pedido.id}`} checked={destino === v} onChange={() => setDestino(v)} className="h-4 w-4" />
                      {t}
                    </label>
                  ))}
                </fieldset>
              ) : null}
              {aberta.pede === "tarefa" && !pedido.edificio_id ? (
                <p role="alert" className="text-sm text-destructive">Este pedido não tem edifício. É preciso escolher o edifício antes de criar a tarefa.</p>
              ) : null}
              {aberta.pede === "tarefa" ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Campo id={`dia-${pedido.id}`} rotulo="Dia">
                    <Input id={`dia-${pedido.id}`} type="date" value={dia} onChange={(e) => setDia(e.target.value)} className="h-11 rounded-none" />
                  </Campo>
                  <Campo id={`hora-${pedido.id}`} rotulo="Hora">
                    <Input id={`hora-${pedido.id}`} type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-11 rounded-none" />
                  </Campo>
                  <Campo id={`dur-${pedido.id}`} rotulo="Duração (minutos)">
                    <Input id={`dur-${pedido.id}`} type="number" inputMode="numeric" min={5} max={1440} step={5} value={duracao} onChange={(e) => setDuracao(e.target.value)} className="h-11 rounded-none" />
                  </Campo>
                </div>
              ) : null}
              {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
              <div className="flex flex-wrap gap-2">
                <BotaoPrincipal type="submit" disabled={ocupado}>{ocupado ? "A gravar…" : aberta.rotulo}</BotaoPrincipal>
                <BotaoSecundario type="button" onClick={fecharAcao}>Cancelar</BotaoSecundario>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
