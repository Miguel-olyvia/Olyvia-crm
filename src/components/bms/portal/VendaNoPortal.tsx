// Portal do cliente: a proposta, o contrato e o pagamento, no separador «Proposta» e na página do edifício a que dizem respeito.
import { useState } from "react";
import { ChevronDown, Hourglass } from "lucide-react";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useAEsperaDeOrcamento } from "@/hooks/bms/useLevantamentoBms";
import { useAgirPercurso } from "@/hooks/bms/usePercursoBms";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { CARTAO, ErroLeitura, TOM } from "../pecas";
import { PercursoCliente } from "../percurso/PercursoCliente";
import { cadaQuanto, comIva, dinheiro, etapaDoPercurso, percursoAberto, type Percurso } from "../percurso/regrasPercurso";
import { CONVITE_VENDA } from "./regrasPortal";

/** A mesma página que o cliente recebe na ligação, a gravar com as permissões da equipa. */
export function VendaNoPortal({ percurso }: { percurso: Percurso }) {
  const agir = useAgirPercurso(percurso.id);
  return <PercursoCliente percurso={percurso} agir={(a) => agir.mutateAsync(a).catch(() => null)} aAgir={agir.isPending} erro={agir.error ? mensagemErro(agir.error) : null} />;
}

/** No edifício: o que há para aceitar, assinar ou pagar, e os equipamentos registados que ainda esperam pelo orçamento. */
export function VendasDoEdificio({ edificioId, percursos }: { edificioId: string; percursos: readonly Percurso[] }) {
  const abertas = percursos.filter((p) => p.edificio?.id === edificioId && percursoAberto(p));
  const { data: aEspera = [], error } = useAEsperaDeOrcamento(edificioId);
  return (
    <>
      {abertas.map((p) => <CartaoVenda key={p.id} percurso={p} />)}
      {error ? <ErroLeitura erro={error} /> : null}
      {aEspera.length ? (
        <div className={cn("flex items-start gap-4 rounded-[1.75rem] p-5", TOM.aviso)}>
          <Hourglass className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-lg font-bold">{aEspera.length === 1 ? "1 equipamento à espera do orçamento" : `${aEspera.length} equipamentos à espera do orçamento`}</p>
            <p className="break-words text-sm">{aEspera.slice(0, 6).join(", ")}{aEspera.length > 6 ? ` e mais ${aEspera.length - 6}` : ""}. Assim que a BMG Services o enviar, aparece aqui para aceitar e pagar.</p>
          </div>
        </div>
      ) : null}
    </>
  );
}

function CartaoVenda({ percurso: p }: { percurso: Percurso }) {
  const [aberta, setAberta] = useState(false), pr = p.proposta;
  return (
    <section aria-label={pr.titulo} className="bms-entra">
      <button type="button" aria-expanded={aberta} onClick={() => setAberta((v) => !v)} className={cn(CARTAO, "bms-levanta flex w-full items-center gap-4 p-4 text-left sm:p-5")}>
        <Predio semente={p.negocio_id} humor="feliz" className="h-14 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-lg font-bold">{CONVITE_VENDA[etapaDoPercurso(p)] ?? "A sua proposta"}</span>
          <span className="block break-words text-sm text-muted-foreground">{pr.titulo}</span>
          <span className="block text-sm font-bold tabular-nums">{dinheiro(comIva(pr.valor_mes * pr.meses, pr.iva_taxa))} <span className="font-medium text-muted-foreground">{cadaQuanto(pr.periodicidade)}</span></span>
        </span>
        <ChevronDown className={cn("h-6 w-6 shrink-0 text-primary transition-transform", aberta && "rotate-180")} aria-hidden="true" />
      </button>
      {aberta ? <div className="pb-4 pt-6"><VendaNoPortal percurso={p} /></div> : null}
    </section>
  );
}
