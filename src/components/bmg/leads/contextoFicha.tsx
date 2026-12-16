// BMG-Services (16/12): o estado partilhado entre separadores da ficha da lead: os serviços de interesse (otimistas, para o
// levantamento abrir a secção do serviço ao vivo, antes de a ficha voltar a ler-se) e o «ir para o campo» das condições.
import { createContext, useContext, type ReactNode } from "react";
import { Building2, ConciergeBell, Sparkles, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Check, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DetalheLead, ServicoPedido } from "@/hooks/bmg/tiposF2";
import { rpcLead, useCampoAuto, useGravacao } from "./autoGravar";
import { EMPRESA_SERVICO, SERVICOS_LEAD } from "./regrasLeads";

interface CtxFicha {
  servicos: ServicoPedido[];
  alternarServico: (s: ServicoPedido) => void;
  podeServicos: boolean;
}
const Ctx = createContext<CtxFicha | null>(null);

const ordenar = (x: readonly ServicoPedido[]) => [...x].sort();

export function FichaProvider({ d, children }: { d: DetalheLead; children: ReactNode }) {
  const g = useGravacao();
  const l = d.lead;
  const podeServicos = d.permissoes.pode_editar && !l.resultado && !d.permissoes.orcamento_bloqueado;
  const c = useCampoAuto<ServicoPedido[]>({
    servidor: ordenar(l.servicos),
    gravar: (novo, ant) => g.executar({
      rotulo: "Serviços de interesse",
      chamar: () => rpcLead(l.id, { servicos: novo }),
      desfazer: () => rpcLead(l.id, { servicos: ant }),
    }),
  });
  const alternarServico = (s: ServicoPedido) =>
    c.mudar(ordenar(c.valor.includes(s) ? c.valor.filter((x) => x !== s) : [...c.valor, s]), true);
  return <Ctx.Provider value={{ servicos: c.valor, alternarServico, podeServicos }}>{children}</Ctx.Provider>;
}

export function useFicha(): CtxFicha {
  const c = useContext(Ctx);
  if (!c) throw new Error("useFicha fora de FichaProvider");
  return c;
}

const ICONE: Record<string, LucideIcon> = { S1: Building2, S2: Wrench, S3: Sparkles, S4: ConciergeBell };

/** Os serviços de interesse em cartões ligáveis (S1 sempre incluído e bloqueado). `compacto` = a barra do levantamento. */
export function CartoesServicos({ compacto = false, ajuda }: { compacto?: boolean; ajuda?: ReactNode }) {
  const { servicos, alternarServico, podeServicos } = useFicha();
  return (
    <fieldset className="space-y-2">
      <legend className="bmg-fl-rot">Serviços de interesse <span className="font-normal normal-case tracking-normal text-muted-foreground">(S1 Facility Management está sempre incluído)</span></legend>
      <div className={cn("bmg-fl-serv", compacto && "compacto")}>
        {SERVICOS_LEAD.map((s) => {
          const sempre = "sempre" in s;
          const on = sempre || servicos.includes(s.cod as ServicoPedido);
          const I = ICONE[s.cod]!;
          const conteudo = (
            <>
              <span className="bmg-fl-serv-ic" aria-hidden="true"><I className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1 text-left">
                <b className="block">{s.cod} {s.nome}</b>
                {!compacto ? <span className="block text-xs text-muted-foreground">{EMPRESA_SERVICO[s.cod]}{"nota" in s ? ` · ${s.nota}` : ""}</span> : null}
              </span>
              <span className="bmg-fl-serv-m" aria-hidden="true">{sempre ? <Lock className="h-3.5 w-3.5" /> : on ? <Check className="h-3.5 w-3.5" /> : null}</span>
            </>
          );
          if (sempre || !podeServicos) {
            return (
              <div key={s.cod} className={cn("bmg-fl-serv-c", on && "on", sempre && "sempre")} aria-label={`${s.cod} ${s.nome}: ${sempre ? "sempre incluído" : on ? "incluído" : "não incluído"}`} role="img">
                {conteudo}
              </div>
            );
          }
          return (
            <button key={s.cod} type="button" className={cn("bmg-fl-serv-c", on && "on")} aria-pressed={on} onClick={() => alternarServico(s.cod as ServicoPedido)}>
              {conteudo}
              <span className="sr-only">{`${s.cod} ${s.nome}`}</span>
            </button>
          );
        })}
      </div>
      {ajuda}
    </fieldset>
  );
}
