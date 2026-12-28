// O que falta pagar aos fornecedores, pelas faturas de compra lançadas no TOConline. Só para ver: paga-se e regista-se lá.
import { mensagemErro } from "@/hooks/bms/useBms";
import { useComprasToc } from "@/hooks/bms/useToconlineBms";
import { cn } from "@/lib/utils";
import { hoje } from "../contratos/regrasContratos";
import { BotaoSecundario, CARTAO, Carregando, Chip, TOM, Vazio, ordem } from "../pecas";
import { dinheiro } from "../percurso/regrasPercurso";
import { diaMes } from "./regrasCobrancas";

export function ComprasToconline({ texto }: { texto: string }) {
  const q = useComprasToc(), dia = hoje(), t = texto.trim().toLowerCase();
  if (q.isLoading) return <Carregando texto="A perguntar ao TOConline…" />;
  if (!q.data) return <div role="alert" className={cn("flex flex-wrap items-center gap-3 rounded-3xl p-4 text-sm font-medium", TOM.alerta)}><p className="min-w-0 flex-1 basis-52">{mensagemErro(q.error)}</p><BotaoSecundario type="button" disabled={q.isFetching} onClick={() => void q.refetch()} className="bg-card text-foreground">Tentar outra vez</BotaoSecundario></div>;
  const l = q.data.compras.filter((c) => !t || `${c.fornecedor} ${c.numero}`.toLowerCase().includes(t)), soma = l.reduce((s, c) => s + c.emFalta, 0), tarde = l.filter((c) => c.vencimento && c.vencimento < dia).length;
  if (!l.length) return <Vazio titulo={t ? "Não se encontrou nada." : "Nada por pagar aos fornecedores"} texto={t ? undefined : "Aparecem aqui as faturas de compra lançadas no TOConline que ainda não estão pagas."} />;
  return (
    <section aria-label="A pagar aos fornecedores" className="space-y-3">
      <p className="px-1 text-[15px]"><strong className="tabular-nums">{dinheiro(soma)}</strong> por pagar a fornecedores{tarde ? `, ${tarde} ${tarde === 1 ? "fatura fora do prazo" : "faturas fora do prazo"}` : ""}. Só para ver: paga-se e regista-se no TOConline.{q.data.haMais ? " Há mais faturas do que as que cabem aqui." : ""}</p>
      <ul className="space-y-3">
        {l.map((c, i) => (
          <li key={c.id} style={ordem(Math.min(i, 12))} className={cn(CARTAO, "bms-entra flex flex-wrap items-center gap-x-4 gap-y-1.5 p-4")}>
            <span className="min-w-0 flex-1 basis-40"><span className="block break-words font-bold leading-snug">{c.fornecedor || "Fornecedor sem nome"}</span><span className="mt-0.5 block break-words text-sm text-muted-foreground">{c.numero}{c.emFalta < c.total ? ` · de ${dinheiro(c.total)}` : ""}</span></span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="text-lg font-bold tabular-nums">{dinheiro(c.emFalta)}</span>{c.vencimento ? <Chip tom={c.vencimento < dia ? "alerta" : "neutro"}>{c.vencimento < dia ? "Era até" : "Até"} {diaMes(c.vencimento)}</Chip> : null}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
