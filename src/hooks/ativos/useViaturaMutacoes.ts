/**
 * As escritas das viaturas nos Ativos (P7), só pelas RPC do desenho: `rpc_viatura_patrimonio_gravar` (o contrato, o cartão em 4 dígitos, a Via Verde, o GPS: `fleet.manage`),
 * `rpc_patrimonio_cedencia_gravar` (ceder uma viatura ou um ativo a outra empresa do mesmo grupo) e `rpc_patrimonio_cedencia_terminar`. A permissão e as regras ATV81 a ATV83 decidem-se
 * na base. Cada escrita devolve um RESULTADO (nunca lança): `{ok:true}` ou `{ok:false, codigo, campo, mensagem}`, com a mensagem já traduzida (os ATV82 e ATV83 dizem o motivo da base sem
 * a chave que o abre, e o campo do formulário a que se refere). Os motivos conhecidos mostram-se na língua do ecrã (o DETAIL em bruto, que é pt-PT, só como último recurso e só em pt).
 * Depois de escrever refazem-se as leituras das viaturas SEM esperar por elas: a gravação já acabou, e o painel não fica preso a reler a lista inteira.
 */
import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, chaveDoErro, codigoAtv } from "@/components/ativos/lib/errosAtivo";
import { campoDoErroCedencia, campoDoErroViatura, chaveDoMotivo, motivoDaViatura, type CampoCedencia, type CampoContrato } from "@/components/ativos/lib/viaturas";
import { useTranslation } from "@/hooks/useTranslation";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { refazAlertasPatrimonio } from "./usePatrimonioAlertas";
import { CHAVE_VIATURAS } from "./useViaturasPatrimonio";

/** `ok` verdadeiro: gravou (e `id` quando a RPC o devolve). Falso: `mensagem` já traduzida e, se a regra é de um campo, o `campo` do contrato ou o `campoCedencia` do diálogo da cedência. */
export interface ResultadoViatura {
  ok: boolean;
  id?: string;
  codigo?: string | null;
  campo?: CampoContrato | null;
  campoCedencia?: CampoCedencia | null;
  mensagem?: string;
}

/** O alvo de uma cedência: uma viatura OU um ativo (nunca os dois). */
export interface AlvoDeCedencia {
  vehicleId: string | null;
  ativoId: string | null;
}

export interface DadosDeCedencia {
  orgUtilizadoraId: string;
  /** Nulo = hoje (a base põe a data). */
  desde: string | null;
  ate: string | null;
  nota: string | null;
}

export interface ViaturaMutacoes {
  /** `dados` são as chaves de `p_dados` (formato de `argumentosDoContrato`). */
  gravar: (vehicleId: string, dados: Record<string, unknown>) => Promise<ResultadoViatura>;
  ceder: (alvo: AlvoDeCedencia, dados: DadosDeCedencia) => Promise<ResultadoViatura>;
  /** `ate` nulo = hoje. */
  terminarCedencia: (id: string, ate: string | null) => Promise<ResultadoViatura>;
}

/** A viatura ou a cedência mudou entretanto (já não existe, já terminou): as leituras refazem-se sozinhas. */
const MUDOU_ENTRETANTO: readonly string[] = ["ATV81", "ATV83"];

/** O texto geral da recusa («gerir ativos») não é a permissão em falta nas viaturas (a da Frota): estas têm texto próprio. */
const CHAVE_SEM_PERMISSAO_DE_ATIVOS = "ativos.erro.semPermissao";
const CHAVE_SEM_PERMISSAO_DA_FROTA = "ativos.via.erro.semPermissaoFrota";

export function useViaturaMutacoes(): ViaturaMutacoes {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const queryClient = useQueryClient();
  const { t, language } = useTranslation();

  // Refaz as leituras sem esperar: o resultado da escrita não depende delas, e uma falha ao relê-las só deixa a lista como estava (a leitura mostra o seu próprio erro).
  const refazerLeituras = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: [CHAVE_VIATURAS] }).catch(() => undefined);
    refazAlertasPatrimonio(queryClient);
  }, [queryClient]);

  const mensagemDoErro = useCallback(
    (error: unknown): string => {
      const motivo = chaveDoMotivo(error);
      if (motivo) return t(motivo.chave, motivo.params);
      // O motivo em bruto vem em pt-PT: só serve a quem usa o ecrã em pt, e só se não houver texto traduzido.
      if (language === "pt") {
        const bruto = motivoDaViatura(error);
        if (bruto) return bruto;
      }
      const chave = chaveDoErro(error);
      return t(chave === CHAVE_SEM_PERMISSAO_DE_ATIVOS ? CHAVE_SEM_PERMISSAO_DA_FROTA : chave);
    },
    [t, language],
  );

  const chamar = useCallback(
    async (rpc: string, args: Record<string, unknown>): Promise<ResultadoViatura> => {
      if (!organizationId) return { ok: false, codigo: null, campo: null, mensagem: t("ativos.erro.semOrganizacao") };
      try {
        const { data, error } = await hrRpc(rpc, { ...args, p_organization_id: organizationId });
        if (error) {
          const codigo = codigoAtv(error);
          // Regras (ATVnn), recusas e RPC por aplicar não são defeitos: só o resto vai para o registo.
          if (!codigo && !ativosRecusado(error) && !ativosIndisponivel(error)) captureFlowError(error, "ativos-escrever");
          if (codigo && MUDOU_ENTRETANTO.includes(codigo)) refazerLeituras();
          return { ok: false, codigo, campo: campoDoErroViatura(error), campoCedencia: campoDoErroCedencia(error), mensagem: mensagemDoErro(error) };
        }
        refazerLeituras();
        const id = (data as { id?: unknown } | null)?.id;
        return { ok: true, ...(typeof id === "string" ? { id } : {}) };
      } catch (e) {
        captureFlowError(e, "ativos-escrever");
        return { ok: false, codigo: null, campo: null, mensagem: t("ativos.erro.generico") };
      }
    },
    [organizationId, refazerLeituras, mensagemDoErro, t],
  );

  return useMemo<ViaturaMutacoes>(
    () => ({
      gravar: (vehicleId, dados) => chamar("rpc_viatura_patrimonio_gravar", { p_vehicle_id: vehicleId, p_dados: dados }),
      ceder: (alvo, d) => chamar("rpc_patrimonio_cedencia_gravar", {
        p_vehicle_id: alvo.vehicleId, p_ativo_id: alvo.ativoId, p_org_utilizadora_id: d.orgUtilizadoraId, p_desde: d.desde, p_ate: d.ate, p_nota: d.nota,
      }),
      terminarCedencia: (id, ate) => chamar("rpc_patrimonio_cedencia_terminar", { p_id: id, p_ate: ate }),
    }),
    [chamar],
  );
}
