// BMLar Beta (18/12/2026): o levantamento do edifício para o 3D (especificação, secção 7.3): vídeo, fotos e o modelo .glb em
// bmg_beta_levantamentos e no bucket privado bmg-beta. Contrato em docs/bmg-services/beta-operacao-contrato.md.
// A mãe lê os da sua organização; uma subempresa lê os dos edifícios onde tem ativos (a RLS decide, por isso não se filtra a organização).
import { useQuery } from "@tanstack/react-query";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, carregarFicheiroBms, dbBms, lerBms, nomeSeguro, useEnderecosAssinados, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { Levantamento } from "@/lib/bms/tiposOperacao";
import {
  FORMATOS_ACEITES, LIMITE_AVISO_BYTES, caminhoLevantamento, mimeDoFicheiro, modeloMaisRecente, tamanhoLegivel, tipoLevantamentoDoFicheiro,
} from "@/components/bms/tresd/regrasPlanta";

/** Quantos ficheiros do levantamento se leem de uma vez (os mais recentes). */
export const LIMITE_LEVANTAMENTOS = 500;

/** Os ficheiros do levantamento de um edifício, do mais recente para o mais antigo (até LIMITE_LEVANTAMENTOS). */
export function useLevantamentos(edificioId: string | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "levantamentos", ehMae, edificioId ?? null],
    enabled: pronto && !!edificioId,
    // a tabela pode ainda não existir na base: uma só tentativa a mais, para o aviso aparecer depressa
    retry: 1,
    queryFn: () => {
      let q = dbBms.from("bmg_beta_levantamentos").select("*").eq("edificio_id", edificioId).is("deleted_at", null);
      if (ehMae) q = q.eq("organization_id", org);
      return lerBms<Levantamento[]>(q.order("created_at", { ascending: false }).limit(LIMITE_LEVANTAMENTOS));
    },
  });
}

/**
 * O endereço temporário (1 hora) do modelo 3D mais recente do edifício. `semEndereco`: há modelo registado mas não se conseguiu o
 * endereço. `tentarDeNovo` volta a ler o levantamento e pede sempre um endereço novo (o antigo pode ter expirado).
 */
export function useModeloEdificio(edificioId: string | undefined) {
  const lev = useLevantamentos(edificioId);
  const modelo = modeloMaisRecente(lev.data);
  const end = useEnderecosAssinados(modelo ? [modelo.caminho] : []);
  const url = modelo ? end.data?.[modelo.caminho] ?? null : null;
  const aCarregar = lev.isLoading || (!!modelo && end.isLoading);
  return {
    modelo,
    url,
    aCarregar,
    erro: lev.error ?? end.error ?? null,
    semEndereco: !!modelo && !aCarregar && !end.error && !url,
    tentarDeNovo: async () => {
      await lev.refetch();
      if (modelo) await end.refetch();
    },
  };
}

/** O registo falhou depois de o ficheiro estar no bucket: `caminho` serve para repetir só o registo (o bucket não deixa apagar). */
export class RegistoEmFalta extends Error {
  constructor(public readonly nome: string, public readonly caminho: string, public readonly causa: unknown) {
    super(`${nome}: o ficheiro foi carregado mas não ficou registado. Tenta de novo.`);
    this.name = "RegistoEmFalta";
  }
}

/**
 * Carrega um ficheiro do levantamento para o bucket e regista-o. O tipo vem do ficheiro e só passa o que o bucket aceita
 * (FORMATOS_ACEITES, até 200 MB); o .glb vai com o tipo explícito model/gltf-binary. O bucket não deixa apagar ficheiros:
 * se o registo falhar, lança RegistoEmFalta com o caminho, e repetir com `caminhoJaCarregado` faz só o registo.
 */
export function useRegistarLevantamento() {
  return useEscreverBms<{ edificioId: string; ficheiro: File; notas?: string | null; caminhoJaCarregado?: string }, Levantamento>(async ({ edificioId, ficheiro, notas, caminhoJaCarregado }, org) => {
    const tipo = tipoLevantamentoDoFicheiro(ficheiro.name, ficheiro.type);
    const mime = mimeDoFicheiro(ficheiro.name, ficheiro.type);
    if (!tipo || !mime) throw new Error(`${ficheiro.name}: este tipo de ficheiro não é aceite. Aceites: ${FORMATOS_ACEITES}.`);
    if (ficheiro.size > LIMITE_AVISO_BYTES) throw new Error(`${ficheiro.name} tem ${tamanhoLegivel(ficheiro.size)}. O limite é 200 MB.`);
    // a repetir só o registo: o ficheiro já está no bucket, não se carrega outra vez
    const caminho = caminhoJaCarregado ?? caminhoLevantamento(org, edificioId, crypto.randomUUID(), nomeSeguro(ficheiro.name));
    if (!caminhoJaCarregado) await carregarFicheiroBms(caminho, ficheiro, mime);
    try {
      return await lerBms<Levantamento>(
        dbBms.from("bmg_beta_levantamentos")
          .insert({ organization_id: org, edificio_id: edificioId, tipo, caminho, nome_ficheiro: ficheiro.name.slice(0, 200), tamanho_bytes: ficheiro.size, notas: notas ?? null })
          .select("*").single(),
      );
    } catch (e) {
      console.warn("[levantamento] o ficheiro está no bucket mas o registo falhou:", caminho, e);
      throw new RegistoEmFalta(ficheiro.name, caminho, e);
    }
  }, (r) => `${r.nome_ficheiro} carregado`);
}

/** Tira um ficheiro da lista do levantamento (fica na base com deleted_at; o ficheiro fica no bucket). */
export function useRetirarLevantamento() {
  return useEscreverBms<{ id: string }, void>(async ({ id }) => {
    await lerBms(dbBms.from("bmg_beta_levantamentos").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").single());
  }, "Ficheiro retirado do levantamento");
}
