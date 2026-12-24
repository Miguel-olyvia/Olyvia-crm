// Na ficha do cliente (BMG Services): que empresas lá trabalham e com que número de cliente. É isto que decide quem vê o cliente.
import { useState } from "react";
import { Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { mensagemErro, useSubempresas } from "@/hooks/bms/useBms";
import { useEmpresasDosClientes, useGravarEmpresasDoCliente, type EmpresaDoCliente } from "@/hooks/bms/useClientesEmpresasBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { BotaoLigeiro, CARTAO, Carregando, Chip, ErroLeitura } from "../pecas";

const curto = (n: string) => n.replace(/\s*Beta$/, "");

export function EmpresasDoCliente({ clienteId, podeEditar }: { clienteId: string; podeEditar: boolean }) {
  const q = useEmpresasDosClientes(), empresas = useSubempresas(), [editar, setEditar] = useState(false);
  if (q.data === null) return null;
  const suas = q.data?.get(clienteId) ?? [], nome = new Map((empresas.data ?? []).map((e) => [e.id, curto(e.nome)])), erro = q.error ?? empresas.error;
  return (
    <section aria-label="Empresas do cliente" className={cn(CARTAO, "space-y-4 p-5")}>
      <div className="flex items-center justify-between gap-2"><h2 className="text-xl font-semibold">Empresas</h2>{podeEditar && q.data && empresas.data ? <BotaoLigeiro type="button" onClick={() => setEditar(true)}>Mudar</BotaoLigeiro> : null}</div>
      {erro ? <ErroLeitura erro={erro} /> : !q.data || !empresas.data ? <Carregando /> : suas.length ? (
        <ul className="flex flex-wrap gap-2">{suas.map((e) => <li key={e.empresa_id}><Chip tom="azul">{nome.get(e.empresa_id) ?? "Outra empresa"}{e.codigo ? ` · n.º ${e.codigo}` : ""}</Chip></li>)}</ul>
      ) : <p className="text-[15px] text-muted-foreground">Só a BMG Services o vê, e quem lá tiver serviços marcados.</p>}
      {editar && empresas.data ? <JanelaEmpresas clienteId={clienteId} empresas={empresas.data.map((e) => ({ id: e.id, nome: curto(e.nome) }))} suas={suas} fechar={() => setEditar(false)} /> : null}
    </section>
  );
}

function JanelaEmpresas({ clienteId, empresas, suas, fechar }: { clienteId: string; empresas: { id: string; nome: string }[]; suas: EmpresaDoCliente[]; fechar: () => void }) {
  const gravar = useGravarEmpresasDoCliente(), [erro, setErro] = useState<string | null>(null);
  const [x, setX] = useState<ReadonlyMap<string, string>>(new Map(suas.map((e) => [e.empresa_id, e.codigo ?? ""])));
  const mudar = (id: string, v: string | null) => setX((m) => { const n = new Map(m); if (v === null) n.delete(id); else n.set(id, v); return n; });
  return (
    <JanelaForm titulo="Empresas do cliente" descricao="Cada empresa vê só os seus clientes: nome, contacto e edifícios." erro={erro} aGravar={gravar.isPending} fechar={fechar}
      aoSubmeter={() => { setErro(null); gravar.mutate({ clienteId, empresas: [...x].map(([empresa_id, codigo]) => ({ empresa_id, codigo: codigo.trim() || null })) }, { onSuccess: fechar, onError: (e) => setErro(mensagemErro(e)) }); }}>
      <ul className="space-y-2">
        {empresas.map((e) => {
          const sim = x.has(e.id);
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-3xl bg-card p-3 shadow-cartao">
              <button type="button" role="checkbox" aria-checked={sim} onClick={() => mudar(e.id, sim ? null : "")} className="bms-mola flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-2xl px-1 text-left font-bold">
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full", sim ? "bg-primary text-primary-foreground" : "bg-muted")}>{sim ? <Check className="h-4 w-4" aria-hidden="true" /> : null}</span>{e.nome}
              </button>
              {sim ? <Input aria-label={`Número de cliente na ${e.nome}`} placeholder="N.º de cliente" maxLength={40} value={x.get(e.id)} onChange={(ev) => mudar(e.id, ev.target.value)} className="h-11 w-40" /> : null}
            </li>
          );
        })}
      </ul>
    </JanelaForm>
  );
}
