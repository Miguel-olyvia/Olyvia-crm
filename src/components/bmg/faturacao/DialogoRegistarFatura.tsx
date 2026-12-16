// BMG-Services (fase 3): «Marcar como faturado» — o registo da fatura emitida no software certificado (bmg_registar_fatura). A
// Olyvia não emite nem numera: pede-se o n.º, a data de emissão, o total com IVA (como no software) e o vencimento (por omissão,
// dia 20). Uma fatura junta avenças e extras da MESMA empresa e do MESMO edifício: a lista mostra só os itens por faturar desse
// grupo, com os que abriram o diálogo já marcados.
import { useMemo, useState } from "react";
import { Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alerta, Campo } from "@/components/frota/campos";
import { useRegistarFatura } from "@/hooks/bmg/useFaturacao";
import type { AvencaMes, ExtraFaturacao } from "@/hooks/bmg/tiposF3";
import { fEur } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { hojeIso } from "../contratos/regrasContratos";
import { itensDoGrupo } from "./regrasFaturacao";

export interface PedidoFatura {
  edificio_id: string;
  organization_id: string;
  edificio_nome: string | null;
  empresa: string | null;
  avencas: string[];
  ocorrencias: string[];
}

export function DialogoRegistarFatura({ pedido, avencas, extras, aoFechar }: {
  pedido: PedidoFatura;
  avencas: readonly AvencaMes[];
  extras: readonly ExtraFaturacao[];
  aoFechar: () => void;
}) {
  const registar = useRegistarFatura();
  const grupo = useMemo(() => itensDoGrupo(`${pedido.edificio_id}|${pedido.organization_id}`, avencas, extras), [pedido, avencas, extras]);
  const [selAv, setSelAv] = useState<Set<string>>(() => new Set(pedido.avencas));
  const [selEx, setSelEx] = useState<Set<string>>(() => new Set(pedido.ocorrencias));
  const [numero, setNumero] = useState("");
  const [emissao, setEmissao] = useState(hojeIso());
  const [vencimento, setVencimento] = useState("");
  const [total, setTotal] = useState("");
  const [notas, setNotas] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});

  const soma = grupo.avencas.filter((a) => selAv.has(a.id)).reduce((s, a) => s + Number(a.valor), 0)
    + grupo.extras.filter((x) => selEx.has(x.ocorrencia_id)).reduce((s, x) => s + Number(x.orcamento), 0);
  const alternar = (set: Set<string>, id: string, on: boolean) => { const n = new Set(set); if (on) n.add(id); else n.delete(id); return n; };

  const confirmar = () => {
    const e: Record<string, string> = {};
    const t = Number(total.replace(",", "."));
    if (!numero.trim()) e.numero = "O número da fatura (do software certificado) é obrigatório.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(emissao) || emissao > hojeIso()) e.emissao = "A data de emissão é obrigatória e não pode ser futura.";
    if (vencimento && (!/^\d{4}-\d{2}-\d{2}$/.test(vencimento) || vencimento < emissao)) e.vencimento = "O vencimento não pode ser antes da emissão.";
    if (!total.trim() || !Number.isFinite(t) || t <= 0) e.total = "Indique o total da fatura com IVA.";
    if (!selAv.size && !selEx.size) e.itens = "Marque pelo menos uma avença ou um extra.";
    setErros(e);
    if (Object.keys(e).length) throw new Error("validação");
    return registar.mutateAsync({
      edificio_id: pedido.edificio_id, organization_id: pedido.organization_id, numero: numero.trim(), data_emissao: emissao,
      data_vencimento: vencimento || null, valor_total: Math.round(t * 100) / 100, notas: notas.trim() || null,
      avencas: grupo.avencas.filter((a) => selAv.has(a.id)).map((a) => a.id),
      ocorrencias: grupo.extras.filter((x) => selEx.has(x.ocorrencia_id)).map((x) => x.ocorrencia_id),
    });
  };

  return (
    <DialogoAcao largo titulo="Marcar como faturado" acao="Registar fatura" ocupado={registar.isPending} aoFechar={aoFechar} aoConfirmar={confirmar}
      descricao={<p>{pedido.edificio_nome ?? "Edifício"} · {pedido.empresa ?? "Empresa"}. Registe a fatura já emitida no software certificado: a Olyvia não emite nem numera faturas.</p>}>
      <fieldset className="space-y-2 sm:col-span-2" aria-describedby={erros.itens ? "fat-itens-erro" : undefined}>
        <legend className="mb-1 text-sm font-medium">O que esta fatura inclui</legend>
        {grupo.avencas.map((a) => (
          <label key={a.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={selAv.has(a.id)} onCheckedChange={(v) => setSelAv((s) => alternar(s, a.id, v === true))} />
            <span className="flex-1">Avença {a.servico_nome} · {a.contrato_numero}{a.meses > 1 ? ` (${a.meses} meses)` : ""}</span>
            <span className="tabular-nums">{fEur(a.valor)}</span>
          </label>
        ))}
        {grupo.extras.map((x) => (
          <label key={x.ocorrencia_id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={selEx.has(x.ocorrencia_id)} onCheckedChange={(v) => setSelEx((s) => alternar(s, x.ocorrencia_id, v === true))} />
            <span className="flex-1">Extra {x.numero ? `${x.numero} · ` : ""}{x.titulo}</span>
            <span className="tabular-nums">{fEur(x.orcamento)}</span>
          </label>
        ))}
        {!grupo.avencas.length && !grupo.extras.length ? <p className="text-sm text-muted-foreground">Nada por faturar neste edifício e empresa.</p> : null}
        <p className="flex justify-between border-t pt-2 text-sm"><span>Soma sem IVA</span><strong className="tabular-nums">{fEur(soma)}</strong></p>
        {erros.itens ? <p id="fat-itens-erro" role="alert" className="text-sm font-medium text-destructive">{erros.itens}</p> : null}
      </fieldset>
      <Campo rotulo="N.º da fatura (software certificado)" erro={erros.numero}>
        {(p) => <Input {...p} maxLength={60} value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Ex.: FT 2026/123" />}
      </Campo>
      <Campo rotulo="Total da fatura com IVA (€)" erro={erros.total}>
        {(p) => <Input {...p} type="number" inputMode="decimal" min={0} step="0.01" value={total} onChange={(e) => setTotal(e.target.value)} />}
      </Campo>
      <Campo rotulo="Data de emissão" erro={erros.emissao}>
        {(p) => <Input {...p} type="date" max={hojeIso()} value={emissao} onChange={(e) => setEmissao(e.target.value)} />}
      </Campo>
      <Campo rotulo="Vencimento (opcional)" erro={erros.vencimento} ajuda="Por omissão, dia 20.">
        {(p) => <Input {...p} type="date" min={emissao} value={vencimento} onChange={(e) => setVencimento(e.target.value)} />}
      </Campo>
      <Campo rotulo="Notas (opcional)" largo>
        {(p) => <Textarea {...p} rows={2} maxLength={2000} value={notas} onChange={(e) => setNotas(e.target.value)} />}
      </Campo>
      <div className="sm:col-span-2">
        <Alerta tom="info" icone={Info}>Depois de registada, o valor do extra fica fechado na ocorrência. Para corrigir, anula-se o registo da fatura.</Alerta>
      </div>
    </DialogoAcao>
  );
}
