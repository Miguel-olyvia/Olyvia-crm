// Um pedido registado pela equipa (o cliente ligou ou escreveu). Origem «interno». O serviço sai do ativo escolhido; só se pergunta
// quando não há ativo.
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { mensagemErro, useAtivos, useClientes, useEdificios } from "@/hooks/bms/useBms";
import { useCriarPedido } from "@/hooks/bms/usePedidosBms";
import { SERVICOS, TIPOS_ATIVO, ouNulo, type Servico } from "@/lib/bms/tipos";
import type { TipoPedido } from "@/lib/bms/tiposOperacao";
import { JanelaForm } from "../contratos/JanelaForm";
import { ASPETO_SERVICO, Campo, EscolhaCartoes, Etiqueta } from "../pecas";
import { ASPETO_PEDIDO } from "./pecasPedidos";
import { validarNovoPedido, type FormNovoPedido } from "./regrasPedidos";

const TIPOS = (["avaria", "servico_pontual", "rotina_nova"] as const).map((id) => ({ id, ...ASPETO_PEDIDO[id] }));
const OPCOES_SERVICO = SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }));

export function DialogoNovoPedido({ clienteId, fechar }: { clienteId?: string; fechar: () => void }) {
  const criar = useCriarPedido();
  const { data: clientes, isLoading: aCarregarClientes, error: erroClientes } = useClientes();
  const [f, setF] = useState<FormNovoPedido>({ cliente_id: clienteId ?? "", edificio_id: "", tipo: "avaria", servico: "", ativo_id: "", titulo: "", descricao: "" });
  const [erro, setErro] = useState<string | null>(null);
  const { data: edificios, isLoading: aCarregarEdificios, error: erroEdificios } = useEdificios(f.cliente_id || undefined);
  const doCliente = useMemo(() => (f.cliente_id ? (edificios ?? []).filter((e) => e.cliente_id === f.cliente_id) : []), [edificios, f.cliente_id]);
  // com um só edifício não há nada para escolher
  const edificioId = f.edificio_id || (doCliente.length === 1 ? doCliente[0]!.id : "");
  const { data: ativos, isLoading: aCarregarAtivos, error: erroAtivos } = useAtivos(edificioId || undefined);
  const mudar = <K extends keyof FormNovoPedido>(k: K, v: FormNovoPedido[K]) => setF((x) => ({ ...x, [k]: v }));
  const ativo = (ativos ?? []).find((a) => a.id === f.ativo_id);
  const servico = ativo ? TIPOS_ATIVO.find((t) => t.id === ativo.tipo)?.servico ?? "" : f.servico;
  const falhaLeitura = erroClientes ?? erroEdificios ?? erroAtivos;

  function submeter() {
    const pedido = { ...f, edificio_id: edificioId, servico };
    const problema = validarNovoPedido(pedido);
    setErro(problema);
    if (problema) return;
    criar.mutate(
      { cliente_id: pedido.cliente_id, edificio_id: pedido.edificio_id, ativo_id: pedido.ativo_id || null, tipo: pedido.tipo as TipoPedido, servico: servico as Servico, titulo: pedido.titulo.trim(), descricao: ouNulo(pedido.descricao) },
      { onSuccess: fechar },
    );
  }

  return (
    <JanelaForm titulo="Novo pedido" descricao="O cliente ligou ou escreveu? Regista aqui." erro={erro} aGravar={criar.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Registar">
      {falhaLeitura ? <p role="alert" className="text-sm font-semibold text-destructive">Não foi possível ler {erroClientes ? "os clientes" : erroEdificios ? "os edifícios" : "os ativos"}. {mensagemErro(falhaLeitura)}</p> : null}
      <EscolhaCartoes rotulo="Tipo de pedido" opcoes={TIPOS} escolhido={(t: TipoPedido) => t === f.tipo} aoTocar={(t) => mudar("tipo", t)} />
      <Campo id="np-titulo" rotulo="O que se passa">
        <Input id="np-titulo" autoFocus value={f.titulo} onChange={(e) => mudar("titulo", e.target.value)} placeholder={f.tipo === "avaria" ? "Ex.: O ar condicionado da sala 2 não arrefece" : "Ex.: Limpeza dos vidros da fachada"} className="h-11" />
      </Campo>
      <div className="grid gap-4 sm:grid-cols-2">
        {clienteId ? null : (
          <Campo id="np-cliente" rotulo="Cliente">
            <NativeSelect id="np-cliente" value={f.cliente_id} onValueChange={(v) => setF((x) => ({ ...x, cliente_id: v, edificio_id: "", ativo_id: "" }))} placeholder={aCarregarClientes ? "A carregar…" : "Escolhe"} options={(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))} className="h-11" />
          </Campo>
        )}
        <Campo id="np-edificio" rotulo="Edifício">
          <NativeSelect
            id="np-edificio" value={edificioId} disabled={!f.cliente_id} onValueChange={(v) => setF((x) => ({ ...x, edificio_id: v, ativo_id: "" }))}
            placeholder={!f.cliente_id ? "Primeiro o cliente" : aCarregarEdificios ? "A carregar…" : doCliente.length === 0 && !erroEdificios ? "Ainda não tem edifícios" : "Escolhe"}
            options={doCliente.map((e) => ({ value: e.id, label: e.nome }))} className="h-11"
          />
        </Campo>
      </div>
      {edificioId ? (
        <Campo id="np-ativo" rotulo={f.tipo === "avaria" ? "Ativo com o problema" : "Ativo (se for o caso)"}>
          <NativeSelect
            id="np-ativo" value={f.ativo_id} onValueChange={(v) => mudar("ativo_id", v)}
            options={[{ value: "", label: aCarregarAtivos ? "A carregar…" : (ativos ?? []).length === 0 ? "Este edifício ainda não tem ativos" : f.tipo === "avaria" ? "Escolhe" : "Nenhum em particular" }, ...(ativos ?? []).map((a) => ({ value: a.id, label: [a.nome, a.piso ? `piso ${a.piso}` : null].filter(Boolean).join(", ") }))]}
            className="h-11"
          />
        </Campo>
      ) : null}
      {ativo ? null : (
        <div className="space-y-2">
          <Etiqueta className="pl-1 text-sm text-foreground">Serviço</Etiqueta>
          <EscolhaCartoes rotulo="Serviço" opcoes={OPCOES_SERVICO} escolhido={(s: Servico) => s === f.servico} aoTocar={(s) => mudar("servico", s)} />
        </div>
      )}
      <Campo id="np-descricao" rotulo="Mais pormenores (opcional)">
        <Textarea id="np-descricao" value={f.descricao} onChange={(e) => mudar("descricao", e.target.value)} rows={3} />
      </Campo>
    </JanelaForm>
  );
}
