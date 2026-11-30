/**
 * Os dados de IT de um ativo (P3): o nome do computador, o sistema operativo, a memória RAM e o disco. Só existem num portátil (pessoa) e em
 * eletrónica (estrutura); o formulário só os mostra aí e a base recusa-os nos outros tipos (ATV62).
 */
import { CampoTexto } from "@/components/rh-exemplo/form/Campos";
import { useTranslation } from "@/hooks/useTranslation";
import { CampoNumero } from "./CampoNumero";
import type { DetalhesFicha } from "./lib/detalhesAtivo";

interface Props {
  detalhes: DetalhesFicha;
  mudar: (parcial: Partial<DetalhesFicha>) => void;
  erro: (campo: "itNomePc" | "itSistema" | "itRam" | "itDisco") => string | null;
}

export function CamposIt({ detalhes, mudar, erro }: Props) {
  const { t } = useTranslation();
  return (
    <fieldset className="space-y-4 rounded-xl border p-3.5">
      <legend className="px-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">{t("ativos.ficha.it")}</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoTexto
          id="ativo-it-nome" label={t("ativos.ficha.itNomePc")} valor={detalhes.itNomePc} onChange={(v) => mudar({ itNomePc: v })}
          ajuda={t("ativos.ficha.itNomePcAjuda")} erro={erro("itNomePc")}
        />
        <CampoTexto id="ativo-it-sistema" label={t("ativos.ficha.itSistema")} valor={detalhes.itSistema} onChange={(v) => mudar({ itSistema: v })} erro={erro("itSistema")} />
        <CampoNumero id="ativo-it-ram" label={t("ativos.ficha.itRam")} modo="numeric" valor={detalhes.itRamGb} onChange={(v) => mudar({ itRamGb: v })} erro={erro("itRam")} />
        <CampoNumero id="ativo-it-disco" label={t("ativos.ficha.itDisco")} modo="numeric" valor={detalhes.itDiscoGb} onChange={(v) => mudar({ itDiscoGb: v })} erro={erro("itDisco")} />
      </div>
    </fieldset>
  );
}
