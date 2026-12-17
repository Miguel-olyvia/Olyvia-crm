// BMG-Services (20270166300000): as peças visuais dos campos de detalhe da ocorrência — categoria (chips com ícone), impacto (três
// interruptores visuais; o risco de segurança a vermelho), acesso (botões com ícone) e os selos de impacto (resumo e ficha).
// Nunca só cor: cada opção tem texto e o estado vai em aria-pressed / aria-checked.
import type { ReactNode } from "react";
import {
  AirVent, ArrowUpDown, Ban, Check, DoorOpen, Droplets, Ellipsis, Hammer, KeyRound, PhoneCall, ShieldAlert, SprayCan, UsersRound, Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ROTULO_ACESSO, ROTULO_CATEGORIA, type AcessoOcorrencia, type CategoriaOcorrencia, type OcorrenciaResumo,
} from "@/hooks/bmg/tipos";
import type { OpcaoCartao } from "./SeletorCartoes";

export const ICONE_CATEGORIA: Record<CategoriaOcorrencia, LucideIcon> = {
  canalizacao: Droplets, eletrica: Zap, elevador: ArrowUpDown, avac: AirVent, serralharia: Hammer, limpeza: SprayCan, seguranca: ShieldAlert,
  outro: Ellipsis,
};
export const OPCOES_CATEGORIA: OpcaoCartao<CategoriaOcorrencia>[] = (Object.keys(ROTULO_CATEGORIA) as CategoriaOcorrencia[]).map((c) => ({
  valor: c, rotulo: ROTULO_CATEGORIA[c], icone: ICONE_CATEGORIA[c], tomIcone: "text-[#4462ff] dark:text-[#b3beff]",
}));

export const ICONE_ACESSO: Record<AcessoOcorrencia, LucideIcon> = { chave_portaria: KeyRound, marcar_condomino: PhoneCall, livre: DoorOpen };
export const OPCOES_ACESSO: OpcaoCartao<AcessoOcorrencia>[] = (Object.keys(ROTULO_ACESSO) as AcessoOcorrencia[]).map((a) => ({
  valor: a, rotulo: ROTULO_ACESSO[a], icone: ICONE_ACESSO[a], tomIcone: "text-[#4462ff] dark:text-[#b3beff]",
}));

export type ChaveImpacto = "afeta_residentes" | "risco_seguranca" | "edificio_parado";
export type Impacto = Pick<OcorrenciaResumo, ChaveImpacto>;

export const IMPACTOS: readonly { chave: ChaveImpacto; rotulo: string; frase: string; icone: LucideIcon; ativo: string; ic: string; selo: string }[] = [
  {
    chave: "afeta_residentes", rotulo: "Afeta residentes", frase: "Os condóminos sentem o problema.", icone: UsersRound,
    ativo: "border-[#d68c14] bg-[#fbeccc]/50 shadow-[0_0_0_3px_rgba(214,140,20,0.18)] dark:bg-[#d68c14]/15",
    ic: "bg-[#fbeccc] text-[#6b4300] dark:bg-[#d68c14]/25 dark:text-[#f3c26b]", selo: "sla-medio",
  },
  {
    chave: "risco_seguranca", rotulo: "Risco de segurança", frase: "Pessoas ou bens em perigo.", icone: ShieldAlert,
    ativo: "border-[#c4224a] bg-[#c4224a]/[0.06] shadow-[0_0_0_3px_rgba(196,34,74,0.16)] dark:bg-[#c4224a]/15",
    ic: "bg-[#c4224a] text-white", selo: "sla-mau",
  },
  {
    chave: "edificio_parado", rotulo: "Edifício parado", frase: "Um serviço essencial do edifício não funciona.", icone: Ban,
    ativo: "border-[#4462ff] bg-[#4462ff]/[0.06] shadow-[0_0_0_3px_rgba(68,98,255,0.16)] dark:bg-[#4462ff]/15",
    ic: "bg-[#e3e8ff] text-[#1d2a8f] dark:bg-[#4462ff]/25 dark:text-[#c3cbff]", selo: "sla-info",
  },
];

/** Os três interruptores do impacto (botões com aria-pressed, num grupo com rótulo). */
export function InterruptoresImpacto({ valor, aoMudar, rotuloId, desativado }: {
  valor: Impacto;
  aoMudar: (k: ChaveImpacto, v: boolean) => void;
  rotuloId: string;
  desativado?: boolean;
}) {
  return (
    <div role="group" aria-labelledby={rotuloId} className="grid gap-3 sm:grid-cols-3">
      {IMPACTOS.map((i) => {
        const on = valor[i.chave];
        const Icone = i.icone;
        return (
          <button key={i.chave} type="button" aria-pressed={on} disabled={desativado} onClick={() => aoMudar(i.chave, !on)}
            data-testid={`oc-impacto-${i.chave}`}
            className={cn(
              "foc-opcao relative flex min-h-[84px] flex-col gap-1.5 rounded-2xl border bg-card p-4 text-left outline-none transition-[border-color,box-shadow,background-color]",
              "focus-visible:ring-2 focus-visible:ring-[#4462ff] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              "hover:border-[#4462ff]/50 disabled:cursor-not-allowed disabled:opacity-60",
              on && i.ativo,
            )}>
            <span className="flex items-center gap-2.5">
              <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", on ? i.ic : "bg-muted text-muted-foreground")} aria-hidden="true">
                <Icone className="h-[18px] w-[18px]" />
              </span>
              <span className="text-[14px] font-semibold leading-tight">{i.rotulo}</span>
            </span>
            <span className="text-[12.5px] leading-snug text-muted-foreground">{i.frase}</span>
            <span aria-hidden="true"
              className={cn("absolute right-3 top-3 grid h-5 w-5 place-items-center rounded-md border transition-colors",
                on ? (i.chave === "risco_seguranca" ? "border-transparent bg-[#c4224a] text-white" : "border-transparent bg-[#4462ff] text-white") : "border-muted-foreground/30 text-transparent")}>
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Os selos do impacto ligado (nada quando não há). */
export function SelosImpacto({ i, vazio }: { i: Impacto; vazio?: ReactNode }) {
  const ligados = IMPACTOS.filter((x) => i[x.chave]);
  if (!ligados.length) return <>{vazio ?? null}</>;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {ligados.map((x) => {
        const Icone = x.icone;
        return (
          <span key={x.chave} className={cn("bmg-chip inline-flex items-center gap-1", x.selo)}>
            <Icone className="h-3 w-3" aria-hidden="true" />{x.rotulo}
          </span>
        );
      })}
    </span>
  );
}
