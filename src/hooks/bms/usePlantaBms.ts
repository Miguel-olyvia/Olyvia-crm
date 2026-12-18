// BMLar Beta (18/12/2026): a planta construída à mão de um edifício (modo «Construir» do 3D), em bmg_beta_plantas: uma linha por
// edifício, com o JSON em `dados` e uma `versao` que a base sobe a cada gravação (duas pessoas a construir ao mesmo tempo: a segunda
// a gravar é avisada, em vez de apagar o trabalho da primeira). A mãe escreve; uma subempresa lê as dos edifícios que pode ver.
import { useQuery } from "@tanstack/react-query";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { contarPecas, lerConstrucao, type Construcao } from "@/components/bms/tresd/regrasConstrucao";
import { tabelaEmFalta } from "@/components/bms/tresd/regrasPlanta";

export interface PlantaGravada {
  construcao: Construcao | null;
  /** A versão gravada (null = ainda não há planta para este edifício). */
  versao: number | null;
  /** A tabela ainda não existe nesta base (falta correr o SQL): o 3D continua a funcionar, só não se guarda. */
  semTabela: boolean;
  /** Há uma planta gravada mas não se consegue ler (formato desconhecido). */
  ilegivel: boolean;
  /** Leu-se, mas houve peças gravadas que não passaram na leitura (ficaram de fora). */
  incompleta: boolean;
}

export function usePlantaEdificio(edificioId: string | undefined) {
  const { org, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "planta", edificioId ?? null],
    enabled: pronto && !!edificioId,
    retry: 1,
    queryFn: async (): Promise<PlantaGravada> => {
      try {
        const linha = await lerBms<{ dados: unknown; versao: number } | null>(
          dbBms.from("bmg_beta_plantas").select("dados, versao").eq("edificio_id", edificioId).maybeSingle(),
        );
        const construcao = linha ? lerConstrucao(linha.dados) : null;
        if (linha && !construcao) console.warn("[planta] a planta gravada não se consegue ler:", edificioId);
        const incompleta = !!construcao && contarPecas(construcao) < contarPecas(linha?.dados);
        if (incompleta) console.warn("[planta] parte da planta gravada ficou de fora na leitura:", edificioId);
        return { construcao, versao: linha?.versao ?? null, semTabela: false, ilegivel: !!linha && !construcao, incompleta };
      } catch (e) {
        if (tabelaEmFalta(e)) return { construcao: null, versao: null, semTabela: true, ilegivel: false, incompleta: false };
        throw e;
      }
    },
  });
}

export interface GravarPlanta {
  edificioId: string;
  construcao: Construcao;
  /** A versão que se leu (null = primeira gravação). */
  versao: number | null;
  /** Os ativos que mudaram de sítio no modo «Construir»: a posição nova (pos_x, pos_z). */
  movidos: Readonly<Record<string, { x: number; z: number }>>;
}

/** O texto de quando outra pessoa gravou primeiro. */
export const TEXTO_PLANTA_MUDOU = "Outra pessoa guardou esta planta entretanto. Saia e volte a abrir o Construir para ver a versão mais recente.";

/**
 * Guarda a planta e, a seguir, a posição dos ativos que mudaram de sítio. Devolve a versão nova e os ativos que não ficaram com a
 * posição (a planta já está guardada nessa altura; o ecrã diz quais faltam e deixa repetir).
 */
export function useGravarPlanta() {
  return useEscreverBms<GravarPlanta, { versao: number; porMover: string[] }>(async ({ edificioId, construcao, versao, movidos }, org) => {
    // a base recusa plantas acima de 2 MB; aqui diz-se antes, por palavras
    if (JSON.stringify(construcao).length > 1_500_000) throw new Error("A planta ficou demasiado grande para guardar. Tire alguns objetos e tente de novo.");
    let nova: number;
    if (versao == null) {
      const l = await lerBms<{ versao: number }>(
        dbBms.from("bmg_beta_plantas").insert({ edificio_id: edificioId, organization_id: org, dados: construcao }).select("versao").single(),
      );
      nova = l.versao;
    } else {
      const l = await lerBms<{ versao: number } | null>(
        dbBms.from("bmg_beta_plantas").update({ dados: construcao }).eq("edificio_id", edificioId).eq("versao", versao).select("versao").maybeSingle(),
      );
      if (!l) throw new Error(TEXTO_PLANTA_MUDOU);
      nova = l.versao;
    }
    // as posições vão em grupos de 6 pedidos (um edifício pode ter dezenas de equipamentos na primeira gravação)
    const porMover: string[] = [];
    const lista = Object.entries(movidos);
    for (let i = 0; i < lista.length; i += 6) {
      await Promise.all(lista.slice(i, i + 6).map(async ([id, p]) => {
        try {
          await lerBms(dbBms.from("bmg_beta_ativos").update({ pos_x: p.x, pos_z: p.z }).eq("id", id).select("id").single());
        } catch (e) {
          console.warn("[planta] o ativo não ficou com a posição nova:", id, e);
          porMover.push(id);
        }
      }));
    }
    return { versao: nova, porMover };
  }, (r) => (r.porMover.length ? "Planta guardada, mas há ativos que não mudaram de sítio" : "Planta guardada"));
}
