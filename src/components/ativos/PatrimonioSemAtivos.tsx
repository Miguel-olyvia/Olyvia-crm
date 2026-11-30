/**
 * O que vê quem NÃO tem `ativos.view` mas gere licenças (`ativos.licencas.view`) ou linhas de comunicações (`ativos.linhas.view`): só os painéis dessas partes, sem os
 * grupos de ativos, os totais, a lista nem «Registar ativo». Com uma só das permissões é esse painel, sem separadores; com as duas, dois separadores («Licenças» e «Linhas»).
 * Quem decide o que cada painel mostra e deixa fazer é a base.
 */
import { useState } from "react";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/useTranslation";
import { LicencasPainel } from "./LicencasPainel";
import { LinhasPainel } from "./LinhasPainel";
import { SeparadorLicencas, VALOR_SEPARADOR_LICENCAS } from "./SeparadorLicencas";
import { SeparadorLinhas, VALOR_SEPARADOR_LINHAS } from "./SeparadorLinhas";

interface Props {
  organizationId: string;
  /** Hoje (AAAA-MM-DD): as renovações e as fidelizações. */
  hoje: string;
  podeVerLicencas: boolean;
  podeVerLinhas: boolean;
  /** O separador que a ligação pede (`?aba=`); só vale se o utilizador o pode ver. */
  abaInicial?: string | null;
}

export function PatrimonioSemAtivos({ organizationId, hoje, podeVerLicencas, podeVerLinhas, abaInicial = null }: Props) {
  const { t } = useTranslation();
  const [aba, setAba] = useState<string>(abaInicial === VALOR_SEPARADOR_LINHAS && podeVerLinhas ? VALOR_SEPARADOR_LINHAS : podeVerLicencas ? VALOR_SEPARADOR_LICENCAS : VALOR_SEPARADOR_LINHAS);
  if (!podeVerLicencas) return podeVerLinhas ? <LinhasPainel organizationId={organizationId} hoje={hoje} /> : null;
  if (!podeVerLinhas) return <LicencasPainel organizationId={organizationId} hoje={hoje} />;
  return (
    <Tabs value={aba} onValueChange={setAba} className="space-y-4">
      <TabsList aria-label={t("ativos.separadores")} className="grid h-auto w-full grid-cols-2 gap-1.5 rounded-2xl border bg-muted/50 p-1.5">
        <SeparadorLicencas />
        <SeparadorLinhas />
      </TabsList>
      <TabsContent value={VALOR_SEPARADOR_LICENCAS} className="mt-0 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
        <LicencasPainel organizationId={organizationId} hoje={hoje} />
      </TabsContent>
      <TabsContent value={VALOR_SEPARADOR_LINHAS} className="mt-0 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
        <LinhasPainel organizationId={organizationId} hoje={hoje} />
      </TabsContent>
    </Tabs>
  );
}
