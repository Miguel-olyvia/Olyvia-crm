/**
 * A faixa dos alertas do património no topo dos Ativos (P8): renovações de licenças, lugares por usar, fim de contrato das viaturas, inspeções, seguros, revisões e garantias, os mesmos
 * que a rotina diária manda para o sino. Os alertas SÓ vão para o sino e para este ecrã (nunca por email). Sai da leitura `usePatrimonioAlertas` (a base decide o que cada um vê) e só
 * aparece com alertas. Ícone E texto (nunca só cor): vermelho se algum é urgente (em atraso ou a 15 dias ou menos), âmbar nos outros. Mostra os mais urgentes (`MAXIMO_VISIVEIS`) e conta
 * os restantes. Cada alerta é um botão quando o ecrã o sabe abrir (o separador das licenças ou das viaturas, ou o próprio ativo) e texto simples quando não (quem só vê licenças).
 * `AvisosAlertaAtivo` mostra, no detalhe de um ativo, os alertas desse ativo.
 */
import { BellRing } from "lucide-react";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { chaveDoAlerta, chaveDosDias, destinoDoAlerta, gravidadeDoAlerta, ordenarAlertas, type AlertaPatrimonio } from "./lib/alertasPatrimonio";

/** Quantos alertas se mostram de cada vez (os mais urgentes); os restantes ficam contados. */
export const MAXIMO_VISIVEIS = 6;

/** A frase de um alerta: «Renovação da licença: Microsoft 365 · daqui a 10 dias». */
function useTextoDoAlerta(): (a: AlertaPatrimonio) => string {
  const { t } = useTranslation();
  return (a) => {
    const rotulo = t(chaveDoAlerta(a));
    let quando = "";
    if (a.marco === "lugares_livres_30") {
      const n = a.n ?? 0;
      quando = t(n === 1 ? "ativos.alerta.lugares.um" : "ativos.alerta.lugares.varios", { n });
    } else {
      const chave = chaveDosDias(a.dias);
      quando = chave ? t(chave, { n: Math.abs(a.dias ?? 0) }) : "";
    }
    return quando ? t("ativos.alerta.linha", { rotulo, nome: a.nome, quando }) : t("ativos.alerta.nome", { rotulo, nome: a.nome });
  };
}

interface Props {
  alertas: readonly AlertaPatrimonio[];
  /** Abre o separador das licenças ou das viaturas; sem ela, os alertas dessas famílias são texto simples. */
  aoAbrirAba?: (aba: "licencas" | "viaturas") => void;
  /** Abre o detalhe de um ativo (com o botão que o abriu, para devolver o foco); sem ela, os alertas de ativos são texto simples. */
  aoAbrirAtivo?: (ativoId: string, origem: HTMLElement) => void;
  className?: string;
}

export function FaixaAlertasPatrimonio({ alertas, aoAbrirAba, aoAbrirAtivo, className }: Props) {
  const { t } = useTranslation();
  const texto = useTextoDoAlerta();
  if (alertas.length === 0) return null;
  const ordenados = ordenarAlertas(alertas);
  const visiveis = ordenados.slice(0, MAXIMO_VISIVEIS);
  const resto = ordenados.length - visiveis.length;
  const urgente = ordenados.some((a) => gravidadeDoAlerta(a) === "urgente");
  const titulo = alertas.length === 1 ? t("ativos.alerta.faixa.um") : t("ativos.alerta.faixa.varios", { n: alertas.length });
  const botao = cn("min-h-11 rounded-xl border bg-background px-3 text-left font-medium underline-offset-2 hover:underline", urgente ? "border-destructive/40" : "border-warning/40", FOCO);
  return (
    <div
      role="status" aria-label={t("ativos.alerta.faixa.nome")} data-testid="faixa-alertas-patrimonio"
      className={cn(
        "space-y-2 rounded-2xl border px-4 py-3 text-sm",
        urgente ? "border-destructive/40 bg-destructive/10 text-red-700 dark:text-red-400" : "border-warning/40 bg-warning/10 text-amber-800 dark:text-warning",
        className,
      )}
    >
      <p className="flex items-center gap-3 font-semibold">
        <BellRing aria-hidden="true" className="h-5 w-5 shrink-0" />
        {titulo}
      </p>
      <ul className="flex flex-wrap gap-2">
        {visiveis.map((a) => {
          const destino = destinoDoAlerta(a);
          const frase = texto(a);
          const chave = `${a.alvoTipo}-${a.alvoId}-${a.marco}-${a.referencia}`;
          if (destino.tipo === "aba" && aoAbrirAba) {
            return <li key={chave}><button type="button" onClick={() => aoAbrirAba(destino.aba)} className={botao}>{frase}</button></li>;
          }
          if (destino.tipo === "ativo" && aoAbrirAtivo) {
            return <li key={chave}><button type="button" onClick={(e) => aoAbrirAtivo(destino.id, e.currentTarget)} className={botao}>{frase}</button></li>;
          }
          return <li key={chave} className="min-h-11 rounded-xl border border-transparent px-3 py-2.5 font-medium">{frase}</li>;
        })}
      </ul>
      {resto > 0 && <p className="text-xs font-medium">{t("ativos.alerta.maisN", { n: resto })}</p>}
    </div>
  );
}

/** Os alertas de um ativo, no topo do seu detalhe: um aviso (âmbar, com ícone e texto) por alerta. Sem alertas não mostra nada. */
export function AvisosAlertaAtivo({ alertas }: { alertas: readonly AlertaPatrimonio[] }) {
  const texto = useTextoDoAlerta();
  if (alertas.length === 0) return null;
  return (
    <>
      {ordenarAlertas(alertas).map((a) => (
        <AvisoAtivo key={`${a.marco}-${a.referencia}`} tom="aviso" role="note" data-testid={`detalhe-alerta-${a.marco}`}>{texto(a)}</AvisoAtivo>
      ))}
    </>
  );
}
