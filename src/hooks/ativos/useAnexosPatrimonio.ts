/**
 * Abrir e remover um documento ou uma foto (P6), sempre pela Edge Function `patrimonio-anexo`: nunca ha ligacao directa ao ficheiro. `ver` abre o ficheiro num separador novo
 * por um URL assinado de curta duracao (o separador abre-se logo, no clique, para o bloqueador de janelas nao o impedir; o URL entra quando a Edge Function o der). `remover`
 * pede a remocao e, se correu (ou se o documento ja nao existia), refaz as leituras. Nunca lancam: devolvem `{ok, codigo}` e quem mostra e o ecra.
 */
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { removerAnexoPatrimonio, verAnexoPatrimonio } from "./anexoPatrimonioEdge";
import { CHAVE_ATIVOS } from "./useAtivos";
import { CHAVE_LICENCAS } from "./useLicencas";
import { CHAVE_LINHAS } from "./useLinhas";

export interface ResultadoAnexoAccao {
  ok: boolean;
  /** O codigo do servidor quando nao correu; `null` quando correu ou quando nao houve codigo (rede). */
  codigo: string | null;
}

export interface AnexosPatrimonio {
  ver: (anexoId: string) => Promise<ResultadoAnexoAccao>;
  remover: (anexoId: string) => Promise<ResultadoAnexoAccao>;
}

/** Quando o documento ja nao existe ou mudou de estado, a lista que o ecra tem esta velha: refaz-se. */
const REFAZ_LISTA: readonly string[] = ["anexo_nao_encontrado", "anexo_estado_invalido"];

export function useAnexosPatrimonio(): AnexosPatrimonio {
  const queryClient = useQueryClient();

  const refazLeituras = useCallback(() => {
    for (const chave of [CHAVE_ATIVOS, CHAVE_LICENCAS, CHAVE_LINHAS]) void queryClient.invalidateQueries({ queryKey: [chave] });
  }, [queryClient]);

  const ver = useCallback(async (anexoId: string): Promise<ResultadoAnexoAccao> => {
    let aba: Window | null = null;
    try {
      aba = window.open("", "_blank");
    } catch {
      aba = null;
    }
    const r = await verAnexoPatrimonio(anexoId);
    if (!r.ok || !r.data) {
      aba?.close();
      return { ok: false, codigo: r.codigo };
    }
    if (aba) {
      aba.opener = null;
      aba.location.href = r.data.url;
    } else {
      window.open(r.data.url, "_blank", "noopener,noreferrer");
    }
    return { ok: true, codigo: null };
  }, []);

  const remover = useCallback(
    async (anexoId: string): Promise<ResultadoAnexoAccao> => {
      const r = await removerAnexoPatrimonio(anexoId);
      if (r.ok || (r.codigo !== null && REFAZ_LISTA.includes(r.codigo))) refazLeituras();
      return { ok: r.ok, codigo: r.ok ? null : r.codigo };
    },
    [refazLeituras],
  );

  return { ver, remover };
}
