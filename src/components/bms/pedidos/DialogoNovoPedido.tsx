// Novo pedido registado pela equipa (por exemplo, chegou por telefone). Origem «interno».
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { mensagemErro, useAtivos, useClientes, useEdificios } from "@/hooks/bms/useBms";
import { useCriarPedido } from "@/hooks/bms/usePedidosBms";
import { SERVICOS, ouNulo, type Servico } from "@/lib/bms/tipos";
import { TIPOS_PEDIDO, type TipoPedido } from "@/lib/bms/tiposOperacao";
import { BotaoPrincipal, BotaoSecundario, Campo, Etiqueta } from "../pecas";
import { validarNovoPedido, type FormNovoPedido } from "./regrasPedidos";

export function DialogoNovoPedido({ clienteId, fechar }: { clienteId?: string; fechar: () => void }) {
  const criar = useCriarPedido();
  const { data: clientes, isLoading: aCarregarClientes, error: erroClientes } = useClientes();
  const [f, setF] = useState<FormNovoPedido>({ cliente_id: clienteId ?? "", edificio_id: "", tipo: "", servico: "", ativo_id: "", titulo: "", descricao: "" });
  const [pesquisaAtivo, setPesquisaAtivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const { data: edificios, isLoading: aCarregarEdificios, error: erroEdificios } = useEdificios(f.cliente_id || undefined);
  const { data: ativos, isLoading: aCarregarAtivos, error: erroAtivos } = useAtivos(f.edificio_id || undefined);
  const mudar = <K extends keyof FormNovoPedido>(k: K, v: FormNovoPedido[K]) => setF((x) => ({ ...x, [k]: v }));

  const edificiosDoCliente = useMemo(() => (f.cliente_id ? (edificios ?? []).filter((e) => e.cliente_id === f.cliente_id) : []), [edificios, f.cliente_id]);
  const ativosFiltrados = useMemo(() => {
    const p = pesquisaAtivo.trim().toLowerCase();
    return (ativos ?? []).filter((a) => !p || a.nome.toLowerCase().includes(p) || (a.codigo ?? "").toLowerCase().includes(p));
  }, [ativos, pesquisaAtivo]);
  const ehAvaria = f.tipo === "avaria";

  function submeter(e: React.FormEvent) {
    e.preventDefault();
    const problema = validarNovoPedido(f);
    setErro(problema);
    if (problema) return;
    criar.mutate(
      {
        cliente_id: f.cliente_id,
        edificio_id: f.edificio_id,
        ativo_id: f.ativo_id || null,
        tipo: f.tipo as TipoPedido,
        servico: f.servico as Servico,
        titulo: f.titulo.trim(),
        descricao: ouNulo(f.descricao),
      },
      { onSuccess: fechar },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto rounded-none [&>button]:h-11 [&>button]:w-11">
        <form onSubmit={submeter} className="space-y-5">
          <DialogHeader>
            <Etiqueta>Pedidos</Etiqueta>
            <DialogTitle className="text-2xl">Novo pedido</DialogTitle>
            <DialogDescription>Para registar um pedido que chegou por telefone ou por email.</DialogDescription>
          </DialogHeader>
          {erroClientes || erroEdificios ? (
            <p role="alert" className="border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
              Não foi possível ler {erroClientes ? "os clientes" : "os edifícios"}. {mensagemErro(erroClientes ?? erroEdificios)}
            </p>
          ) : null}
          <fieldset disabled={criar.isPending} className="space-y-4">
            <Campo id="np-cliente" rotulo="Cliente">
              <NativeSelect
                id="np-cliente"
                value={f.cliente_id}
                disabled={!!clienteId}
                onValueChange={(v) => setF((x) => ({ ...x, cliente_id: v, edificio_id: "", ativo_id: "" }))}
                placeholder={aCarregarClientes ? "A carregar os clientes…" : "Escolhe o cliente"}
                options={(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))}
                className="h-11 rounded-none"
              />
            </Campo>
            <Campo id="np-edificio" rotulo="Edifício ou lugar">
              <NativeSelect
                id="np-edificio"
                value={f.edificio_id}
                disabled={!f.cliente_id}
                onValueChange={(v) => setF((x) => ({ ...x, edificio_id: v, ativo_id: "" }))}
                placeholder={!f.cliente_id ? "Escolhe primeiro o cliente" : aCarregarEdificios ? "A carregar os edifícios…" : edificiosDoCliente.length === 0 && !erroEdificios ? "Este cliente ainda não tem edifícios" : "Escolhe o edifício"}
                options={edificiosDoCliente.map((e) => ({ value: e.id, label: e.nome }))}
                className="h-11 rounded-none"
              />
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="np-tipo" rotulo="Tipo">
                <NativeSelect id="np-tipo" value={f.tipo} onValueChange={(v) => mudar("tipo", v as TipoPedido)} placeholder="Escolhe o tipo" options={TIPOS_PEDIDO.map((t) => ({ value: t.id, label: t.nome }))} className="h-11 rounded-none" />
              </Campo>
              <Campo id="np-servico" rotulo="Serviço">
                <NativeSelect id="np-servico" value={f.servico} onValueChange={(v) => mudar("servico", v)} placeholder="Escolhe o serviço" options={SERVICOS.map((s) => ({ value: s.id, label: `${s.nome} (${s.empresa})` }))} className="h-11 rounded-none" />
              </Campo>
            </div>
            {ehAvaria ? (
              <fieldset className="space-y-2 border border-border p-3">
                <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Ativo com o problema</legend>
                {!f.edificio_id ? (
                  <p className="text-sm text-muted-foreground">Escolhe primeiro o edifício.</p>
                ) : erroAtivos ? (
                  <p role="alert" className="text-sm text-destructive">Não foi possível ler os ativos. {mensagemErro(erroAtivos)}</p>
                ) : aCarregarAtivos ? (
                  <p role="status" className="text-sm text-muted-foreground">A carregar os ativos…</p>
                ) : (ativos ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">Este edifício ainda não tem ativos registados.</p>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                      <Input aria-label="Pesquisar ativos" placeholder="Pesquisar por nome ou código" value={pesquisaAtivo} onChange={(e) => setPesquisaAtivo(e.target.value)} className="h-11 rounded-none pl-9" />
                    </div>
                    <ul role="radiogroup" aria-label="Ativos do edifício" className="max-h-48 overflow-y-auto border border-border">
                      {ativosFiltrados.map((a) => (
                        <li key={a.id} className="border-b border-border last:border-b-0">
                          <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm has-[:checked]:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                            <input type="radio" name="np-ativo" value={a.id} checked={f.ativo_id === a.id} onChange={() => mudar("ativo_id", a.id)} className="h-4 w-4" />
                            <span className="min-w-0 break-words">{a.nome}{a.codigo ? <span className="text-muted-foreground"> · {a.codigo}</span> : null}</span>
                          </label>
                        </li>
                      ))}
                      {ativosFiltrados.length === 0 ? <li className="px-3 py-3 text-sm text-muted-foreground">Nenhum ativo com «{pesquisaAtivo}».</li> : null}
                    </ul>
                  </>
                )}
              </fieldset>
            ) : null}
            <Campo id="np-titulo" rotulo="Título">
              <Input id="np-titulo" value={f.titulo} onChange={(e) => mudar("titulo", e.target.value)} placeholder="Ex.: Ar condicionado da sala 2 não arrefece" className="h-11 rounded-none" />
            </Campo>
            <Campo id="np-descricao" rotulo="Descrição">
              <Textarea id="np-descricao" value={f.descricao} onChange={(e) => mudar("descricao", e.target.value)} rows={3} className="rounded-none" />
            </Campo>
          </fieldset>
          {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
          <DialogFooter className="gap-2 sm:gap-2">
            <BotaoSecundario type="button" onClick={fechar}>Cancelar</BotaoSecundario>
            <BotaoPrincipal type="submit" disabled={criar.isPending}>{criar.isPending ? "A gravar…" : "Registar"}</BotaoPrincipal>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
