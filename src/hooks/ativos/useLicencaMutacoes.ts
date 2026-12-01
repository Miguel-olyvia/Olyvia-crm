/**
 * As escritas das licenças (P4), só pelas RPC do desenho: `rpc_licenca_gravar`, `rpc_licenca_cancelar`, `rpc_licenca_lugar_atribuir`, `rpc_licenca_lugar_fechar` e
 * `rpc_licenca_refaturacao_gravar`. A permissão (`ativos.licencas.edit`, e `ativos.custos.view` nos valores), os lugares livres e as regras ATV66 a ATV73 decidem-se na
 * base. Cada escrita devolve um RESULTADO (nunca lança): `{ok:true}` ou `{ok:false, codigo, campo, mensagem}`, com a mensagem já traduzida (o ATV67 diz o motivo da base
 * sem a chave que o abre, e o campo do formulário a que se refere). Depois de escrever refazem-se as licenças, o detalhe do ativo (as licenças de um dispositivo) e as
 * saídas por devolver (um lugar libertado deixa de bloquear a saída).
 */
import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, chaveDoErro, codigoAtv } from "@/components/ativos/lib/errosAtivo";
import { campoDoErroLicenca, motivoDaLicenca, type CampoLicenca, type MotivoFechoLugar } from "@/components/ativos/lib/licencas";
import { CHAVE_POR_DEVOLVER } from "@/hooks/hr/chavesEquipamentos";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";
import { CHAVE_ATIVOS } from "./useAtivos";
import { CHAVE_LICENCAS } from "./useLicencas";
import { refazAlertasPatrimonio } from "./usePatrimonioAlertas";

/** `ok` verdadeiro: gravou (e `id` quando a RPC o devolve). Falso: `mensagem` já traduzida e, se a regra é de um campo, o `campo` do formulário. */
export interface ResultadoLicenca {
  ok: boolean;
  id?: string;
  codigo?: string | null;
  campo?: CampoLicenca | null;
  mensagem?: string;
}

export interface LugarAAtribuir {
  /** Uma pessoa (modelo por utilizador) ou um dispositivo (por dispositivo): só um dos dois. */
  pessoaId: string | null;
  ativoId: string | null;
  /** Nulo = hoje (a base põe a data). */
  desde: string | null;
}

export interface FechoDeLugar {
  data: string;
  motivo: MotivoFechoLugar;
  /** Só ao reatribuir. */
  novaPessoaId: string | null;
}

export interface DestinoDeRefaturacao {
  org_destino_id: string;
  percentagem: number | null;
}

export interface LicencaMutacoes {
  /** `id` nulo cria; `dados` são as chaves de `p_dados` (formato de `argumentosDaLicenca`). */
  gravar: (id: string | null, dados: Record<string, unknown>) => Promise<ResultadoLicenca>;
  cancelar: (id: string, data: string | null) => Promise<ResultadoLicenca>;
  atribuirLugar: (licencaId: string, lugar: LugarAAtribuir) => Promise<ResultadoLicenca>;
  fecharLugar: (lugarId: string, fecho: FechoDeLugar) => Promise<ResultadoLicenca>;
  gravarRefaturacao: (id: string, destinos: readonly DestinoDeRefaturacao[]) => Promise<ResultadoLicenca>;
}

/** A licença ou o lugar mudou entretanto (já não existe, sem lugares livres, a pessoa ou o lugar mudaram): as leituras refazem-se sozinhas. */
const MUDOU_ENTRETANTO: readonly string[] = ["ATV66", "ATV68", "ATV70", "ATV71", "ATV73"];

export function useLicencaMutacoes(): LicencaMutacoes {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const queryClient = useQueryClient();

  const chamar = useCallback(
    async (rpc: string, args: Record<string, unknown>): Promise<ResultadoLicenca> => {
      if (!organizationId) return { ok: false, codigo: null, campo: null, mensagem: getLocalizedFallback("ativos.erro.semOrganizacao") };
      try {
        const { data, error } = await hrRpc(rpc, { ...args, p_organization_id: organizationId });
        if (error) {
          const codigo = codigoAtv(error);
          // Regras (ATVnn), recusas e RPC por aplicar não são defeitos: só o resto vai para o registo.
          if (!codigo && !ativosRecusado(error) && !ativosIndisponivel(error)) captureFlowError(error, "ativos-escrever");
          if (codigo && MUDOU_ENTRETANTO.includes(codigo)) await queryClient.invalidateQueries({ queryKey: [CHAVE_LICENCAS] });
          return { ok: false, codigo, campo: campoDoErroLicenca(error), mensagem: motivoDaLicenca(error) ?? getLocalizedFallback(chaveDoErro(error)) };
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: [CHAVE_LICENCAS] }),
          queryClient.invalidateQueries({ queryKey: [CHAVE_ATIVOS] }),
          queryClient.invalidateQueries({ queryKey: [CHAVE_POR_DEVOLVER, organizationId] }),
        ]);
        refazAlertasPatrimonio(queryClient);
        const id = (data as { id?: unknown } | null)?.id;
        return { ok: true, ...(typeof id === "string" ? { id } : {}) };
      } catch (e) {
        captureFlowError(e, "ativos-escrever");
        return { ok: false, codigo: null, campo: null, mensagem: getLocalizedFallback("ativos.erro.generico") };
      }
    },
    [organizationId, queryClient],
  );

  return useMemo<LicencaMutacoes>(
    () => ({
      gravar: (id, dados) => chamar("rpc_licenca_gravar", { p_id: id, p_dados: dados }),
      cancelar: (id, data) => chamar("rpc_licenca_cancelar", { p_id: id, p_data: data }),
      atribuirLugar: (licencaId, l) => chamar("rpc_licenca_lugar_atribuir", { p_licenca_id: licencaId, p_pessoa_id: l.pessoaId, p_ativo_id: l.ativoId, p_desde: l.desde }),
      fecharLugar: (lugarId, f) => chamar("rpc_licenca_lugar_fechar", { p_lugar_id: lugarId, p_data: f.data, p_motivo: f.motivo, p_nova_pessoa_id: f.novaPessoaId }),
      gravarRefaturacao: (id, destinos) => chamar("rpc_licenca_refaturacao_gravar", { p_id: id, p_destinos: destinos }),
    }),
    [chamar],
  );
}
