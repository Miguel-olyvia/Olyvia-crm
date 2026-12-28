// Na ficha do cliente, por baixo da avença: o que tem por pagar e os últimos pagamentos. O resto está em «Cobranças».
import { useState } from "react";
import { Link } from "react-router-dom";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { useCobrancas } from "@/hooks/bms/useCobrancasBms";
import { useDocumentosToc } from "@/hooks/bms/useToconlineBms";
import { hoje } from "../contratos/regrasContratos";
import { ErroLeitura } from "../pecas";
import { JanelaCobranca } from "./JanelasCobranca";
import { LinhaCobranca } from "./LinhaCobranca";
import { gruposPorTratar } from "./regrasCobrancas";
import { estadoDoDocumento } from "./regrasToconline";

const ULTIMOS = 3;
export function PagamentosDoCliente({ clienteId, nome }: { clienteId: string; nome: string }) {
  const { ehMae } = useEscopoBms(), q = useCobrancas({ clienteId }), docs = useDocumentosToc(), dia = hoje(), [aberta, setAberta] = useState<string | null>(null);
  if (!ehMae) return null;
  if (q.error) return <ErroLeitura erro={q.error} />;
  const l = q.data?.cobrancas ?? [], abertas = gruposPorTratar(l, dia).flatMap((g) => g.itens), pagas = l.filter((c) => c.estado === "paga").sort((a, b) => (b.paga_em ?? "").localeCompare(a.paga_em ?? "")).slice(0, ULTIMOS);
  if (!abertas.length && !pagas.length) return null;
  const viva = l.find((c) => c.id === aberta);
  return (
    <section aria-label="Pagamentos" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold">Pagamentos</h3><Link to={`/bmg/cobrancas?cliente=${clienteId}`} className="inline-flex min-h-11 items-center px-1 text-sm font-bold text-primary hover:underline">Ver todos</Link></div>
      <ul className="space-y-3">{[...abertas, ...pagas].map((c, i) => <LinhaCobranca key={c.id} cobranca={c} dia={dia} i={i} ver={c.estado !== "anulada" && !!estadoDoDocumento(docs.data?.find((d) => d.fatura_id === c.id), dia)?.ver} abrir={() => setAberta(c.id)} />)}</ul>
      {viva ? <JanelaCobranca key={viva.id} cobranca={viva} nome={nome} primeiro={(q.data?.contratos ?? []).some((k) => k.id === viva.contrato_id && k.estado === "assinado")} fechar={() => setAberta(null)} /> : null}
    </section>
  );
}
