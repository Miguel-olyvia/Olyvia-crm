// BMG-Services (18/12): os selos da validação (✓ Validada, ⏳ Por validar, ↺ A corrigir), em três tamanhos: o selo com texto (fichas e
// listas), o ícone redondo (blocos da agenda, cartões das equipas) e o «Em verificação» das ocorrências resolvidas à espera de validação.
// Nunca só cor: o texto vai escrito (ou no aria-label/title do ícone).
import { CheckCircle2, Hourglass, RotateCcw, ShieldCheck, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { normalizarValidacao, ROTULO_VALIDACAO, type EstadoValidacao } from "@/hooks/bmg/tiposValidacao";

const ICONE: Record<EstadoValidacao, LucideIcon> = { validada: CheckCircle2, por_validar: Hourglass, correcao: RotateCcw };
const TOM: Record<EstadoValidacao, string> = { validada: "sla-bom", por_validar: "sla-medio", correcao: "sla-mau" };
const COR_ICONE: Record<EstadoValidacao, string> = {
  validada: "bg-[hsl(152_60%_36%)] text-white",
  por_validar: "bg-[hsl(38_95%_50%)] text-[#3b2600]",
  correcao: "bg-[#c4224a] text-white",
};

/** O selo com texto. Sem validação conhecida, nada. */
export function SeloValidacao({ v, className, curto }: { v: string | null | undefined; className?: string; curto?: boolean }) {
  const e = normalizarValidacao(v);
  if (!e) return null;
  const I = ICONE[e];
  return (
    <span className={cn("bmg-chip", TOM[e], className)} data-validacao={e}>
      <I className="h-3.5 w-3.5" aria-hidden="true" />{curto && e === "por_validar" ? "Por validar" : ROTULO_VALIDACAO[e]}
    </span>
  );
}

/** O ícone redondo (14–18 px) para blocos e cartões compactos; o estado vai no aria-label e no title. */
export function IconeValidacao({ v, tamanho = 16, className }: { v: string | null | undefined; tamanho?: number; className?: string }) {
  const e = normalizarValidacao(v);
  if (!e) return null;
  const I = ICONE[e];
  return (
    <span role="img" aria-label={ROTULO_VALIDACAO[e]} title={ROTULO_VALIDACAO[e]} data-validacao={e}
      className={cn("inline-grid flex-none place-items-center rounded-full shadow-[0_0_0_1.5px_hsl(var(--card))]", COR_ICONE[e], className)}
      style={{ width: tamanho, height: tamanho }}>
      <I style={{ width: tamanho * 0.66, height: tamanho * 0.66 }} aria-hidden="true" />
    </span>
  );
}

/** «Em verificação»: a ocorrência resolvida pelo técnico, à espera de quem valida. */
export const SeloEmVerificacao = ({ className }: { className?: string }) => (
  <span className={cn("bmg-chip sla-info", className)} data-validacao="em_verificacao">
    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />Em verificação
  </span>
);

/** A ocorrência está resolvida e à espera de validação? */
export const emVerificacao = (o: { estado: string; validacao?: string | null }): boolean =>
  o.estado === "resolvida" && normalizarValidacao(o.validacao) === "por_validar";
