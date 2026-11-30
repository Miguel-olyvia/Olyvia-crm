/**
 * Um envio de ficheiro para um ativo, uma licenca ou uma linha (P6): pede o URL assinado, sobe o ficheiro para a quarentena do patrimonio e pede a Edge Function
 * `patrimonio-anexo` que o confirme (ela le a assinatura REAL antes de o promover).
 *
 * ESTE HOOK NUNCA LANCA. O erro fica em `envios[id].codigoErro` e no resultado de `enviar`; quem mostra e o ecra, na lingua dele. Uma recusa de negocio nao e defeito; so o
 * inesperado vai para o registo (em `anexoPatrimonioEdge`).
 *
 * Um `confirmar` que perde a resposta NAO se desfaz com `remover`: o servidor pode ja ter promovido o ficheiro, e remover tiraria o novo. Quem chama recarrega a lista, que e a
 * fonte de verdade: depois de um envio (ou de um confirmar em estado estranho) refazem-se as leituras do ativo, das licencas e das linhas.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BUCKET_QUARENTENA_PATRIMONIO, validarFicheiroAnexo, type AlvoAnexo, type AnexoPatrimonio, type TipoAnexo,
} from "@/components/ativos/lib/anexos";
import { enviarParaQuarentenaComMotivo } from "@/lib/hr/envioQuarentena";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { confirmarAnexoPatrimonio, pedirUploadAnexoPatrimonio, removerAnexoPatrimonio } from "./anexoPatrimonioEdge";
import { CHAVE_ATIVOS } from "./useAtivos";
import { CHAVE_LICENCAS } from "./useLicencas";
import { CHAVE_LINHAS } from "./useLinhas";

const ORIGEM = "patrimonio-anexo";

/** Melhor esforco: depois de um PUT falhado liberta o lugar reservado. Se nao conseguir, regista so o tipo da falha (nunca o id nem o caminho). Nunca lanca nem espera. */
function libertarReserva(anexoId: string): void {
  removerAnexoPatrimonio(anexoId)
    .then((r) => {
      if (!r.ok) captureFlowError(new Error(`${ORIGEM}: libertar_reserva: ${r.codigo ?? "falha_de_rede"}`), ORIGEM);
    })
    .catch(() => {
      captureFlowError(new Error(`${ORIGEM}: libertar_reserva: excepcao`), ORIGEM);
    });
}

export type FaseEnvioAnexo = "a_enviar" | "a_verificar" | "erro";

/** Um envio local, por id local: o que ainda nao e (ou ja nao e) um anexo aceite. */
export interface EnvioAnexo {
  tipo: TipoAnexo;
  nome: string;
  fase: FaseEnvioAnexo;
  /** 0 a 100; durante `a_verificar` fica em 100. */
  progresso: number;
  codigoErro: string | null;
}

export interface ResultadoEnvioAnexo {
  ok: boolean;
  codigo: string | null;
  anexo: AnexoPatrimonio | null;
}

export interface ResultadoAnexarPatrimonio {
  envios: Record<string, EnvioAnexo>;
  enviar: (alvo: AlvoAnexo, alvoId: string, tipo: TipoAnexo, file: File) => Promise<ResultadoEnvioAnexo>;
  /** Tira um envio da lista (tipicamente um erro ja visto). */
  descartarEnvio: (id: string) => void;
  /** Tira todos os envios falhados (ao escolher outro ficheiro, ou depois de um envio que correu): um erro antigo nao fica ao lado do resultado novo. */
  limparErros: () => void;
}

export function useAnexarPatrimonio(): ResultadoAnexarPatrimonio {
  const queryClient = useQueryClient();
  const [envios, setEnvios] = useState<Record<string, EnvioAnexo>>({});
  const enviosRef = useRef<Record<string, EnvioAnexo>>({});
  const contador = useRef(0);
  const montado = useRef(true);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  const guardar = useCallback((proximos: Record<string, EnvioAnexo>) => {
    enviosRef.current = proximos;
    if (montado.current) setEnvios(proximos);
  }, []);

  const actualizar = useCallback(
    (id: string, mudancas: Partial<EnvioAnexo>) => {
      const actual = enviosRef.current[id];
      if (!actual) return;
      guardar({ ...enviosRef.current, [id]: { ...actual, ...mudancas } });
    },
    [guardar],
  );

  const descartarEnvio = useCallback(
    (id: string) => {
      const { [id]: _tirado, ...resto } = enviosRef.current;
      guardar(resto);
    },
    [guardar],
  );

  const limparErros = useCallback(() => {
    const atuais = enviosRef.current;
    if (!Object.values(atuais).some((e) => e.fase === "erro")) return;
    guardar(Object.fromEntries(Object.entries(atuais).filter(([, e]) => e.fase !== "erro")));
  }, [guardar]);

  /** Refaz as leituras que mostram os anexos: a lista, o detalhe do ativo, das licencas e das linhas (e o diálogo de desativar, que le o ativo). */
  const refazLeituras = useCallback(() => {
    for (const chave of [CHAVE_ATIVOS, CHAVE_LICENCAS, CHAVE_LINHAS]) void queryClient.invalidateQueries({ queryKey: [chave] });
  }, [queryClient]);

  const enviar = useCallback(
    async (alvo: AlvoAnexo, alvoId: string, tipo: TipoAnexo, file: File): Promise<ResultadoEnvioAnexo> => {
      const id = `envio-patrimonio-${++contador.current}`;
      const nome = file.name;
      const falhar = (codigo: string | null): ResultadoEnvioAnexo => {
        const codigoFinal = codigo ?? "anexo_falha_envio";
        guardar({ ...enviosRef.current, [id]: { tipo, nome, fase: "erro", progresso: 0, codigoErro: codigoFinal } });
        return { ok: false, codigo: codigoFinal, anexo: null };
      };

      try {
        // Um novo envio deste tipo substitui o erro anterior desse tipo.
        guardar(Object.fromEntries(Object.entries(enviosRef.current).filter(([, e]) => !(e.tipo === tipo && e.fase === "erro"))));

        const recusaLocal = validarFicheiroAnexo(file);
        if (recusaLocal) return falhar(recusaLocal);

        guardar({ ...enviosRef.current, [id]: { tipo, nome, fase: "a_enviar", progresso: 0, codigoErro: null } });

        const url = await pedirUploadAnexoPatrimonio({ alvo, alvoId, tipo, nome, tamanho: file.size, mime: file.type });
        if (!url.ok || !url.data) return falhar(url.codigo);

        const { anexoId, caminho, uploadToken } = url.data;
        const enviado = await enviarParaQuarentenaComMotivo(
          caminho, uploadToken, file, (progresso) => actualizar(id, { progresso }), BUCKET_QUARENTENA_PATRIMONIO,
        );
        if (!enviado.ok) {
          const tempo = enviado.motivo === "tempo_esgotado";
          captureFlowError(new Error(`${ORIGEM}: enviar: ${tempo ? "tempo_esgotado" : "falha_do_put"}`), ORIGEM);
          libertarReserva(anexoId);
          return falhar(tempo ? "anexo_falha_envio_tempo" : null);
        }

        actualizar(id, { fase: "a_verificar", progresso: 100 });
        const confirmacao = await confirmarAnexoPatrimonio({ anexoId });
        if (!confirmacao.ok || !confirmacao.data) {
          // Um confirmar repetido (estado invalido) ou com a resposta perdida (sem codigo: tempo esgotado ou sem rede): o servidor pode ja ter promovido o ficheiro, e a lista e a fonte
          // de verdade. Sem isto o utilizador repetia o envio e criava um duplicado (ou, na participacao, o botao de desativar ficava bloqueado ate refrescar).
          if (confirmacao.codigo === "anexo_estado_invalido" || confirmacao.codigo === null) refazLeituras();
          return falhar(confirmacao.codigo);
        }

        descartarEnvio(id);
        refazLeituras();
        return { ok: true, codigo: null, anexo: confirmacao.data.anexo };
      } catch {
        captureFlowError(new Error(`${ORIGEM}: enviar: excepcao`), ORIGEM);
        return falhar(null);
      }
    },
    [guardar, actualizar, descartarEnvio, refazLeituras],
  );

  return { envios, enviar, descartarEnvio, limparErros };
}
