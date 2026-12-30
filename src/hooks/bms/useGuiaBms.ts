// O guia do posto de um edifício (30/12/2026), em bmg_beta_guias: uma linha por edifício, com o JSON em `dados` e uma `versao` que a
// base sobe a cada gravação. A mãe escreve; uma subempresa lê os dos edifícios que pode ver.
import { useQuery } from "@tanstack/react-query";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { lerGuia, type Guia } from "@/components/bms/edificio/guia/regrasGuia";
import { tabelaEmFalta } from "@/components/bms/tresd/regrasPlanta";

/** `ligado` falso: falta correr o SQL do guia nesta base. `ilegivel`: há um guia gravado que não se sabe ler (não se escreve por cima). */
export interface GuiaGravado { guia: Guia | null; versao: number | null; em: string | null; ligado: boolean; ilegivel: boolean }

export function useGuiaDoPosto(edificioId: string | undefined) {
  const { org, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "guia", edificioId ?? null], enabled: pronto && !!edificioId, retry: 1,
    queryFn: async (): Promise<GuiaGravado> => {
      try {
        const l = await lerBms<{ dados: unknown; versao: number; updated_at: string } | null>(dbBms.from("bmg_beta_guias").select("dados, versao, updated_at").eq("edificio_id", edificioId).maybeSingle());
        const guia = l ? lerGuia(l.dados) : null;
        return { guia, versao: l?.versao ?? null, em: l?.updated_at ?? null, ligado: true, ilegivel: !!l && !guia };
      } catch (e) {
        if (tabelaEmFalta(e)) return { guia: null, versao: null, em: null, ligado: false, ilegivel: false };
        throw e;
      }
    },
  });
}

export const TEXTO_GUIA_MUDOU = "Outra pessoa mudou este guia entretanto. Feche e volte a abrir para ver o que mudou.";
export function useGravarGuia() {
  return useEscreverBms<{ edificioId: string; guia: Guia; versao: number | null }, void>(async ({ edificioId, guia, versao }, org) => {
    if (versao == null) return void (await lerBms(dbBms.from("bmg_beta_guias").insert({ edificio_id: edificioId, organization_id: org, dados: guia }).select("versao").single()));
    const l = await lerBms<{ versao: number } | null>(dbBms.from("bmg_beta_guias").update({ dados: guia }).eq("edificio_id", edificioId).eq("versao", versao).select("versao").maybeSingle());
    if (!l) throw new Error(TEXTO_GUIA_MUDOU);
  }, "Guia guardado");
}
