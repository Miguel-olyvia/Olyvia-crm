/**
 * Quantas pessoas do MESMO centro estão fora em cada dia — a conta das sobreposições do mapa de férias anual.
 *
 * SÓ INFORMAÇÃO, NUNCA UMA REGRA
 * ------------------------------
 * Não existe na app uma regra de cobertura mínima (quantas pessoas têm de ficar por centro). Por isso isto não decide
 * nada nem bloqueia nada: diz só em que dias há duas ou mais pessoas do mesmo centro fora, para quem aprova ver de
 * relance. O limiar (2) é o que se decidiu para o destaque, não um mínimo de cobertura.
 *
 * O QUE CONTA
 * -----------
 * - Dias aprovados e dias por decidir (`pendente`). Recusados e cancelados não contam.
 * - PESSOAS DISTINTAS: com um pedido de alteração por decidir, a mesma pessoa pode ter duas linhas no mesmo dia (a
 *   aprovada e a nova). Conta uma vez. Só conta como «por decidir» se não tiver nenhum dia aprovado nesse dia.
 * - Só os dias que o chamador diz que contam (no mapa: dias úteis, os mesmos que se pintam).
 * - Só as pessoas com centro: `grupoDe` devolve `null` para quem não tem centro (ou quando os centros não se podem
 *   ler), e essas pessoas ficam fora da conta — sem centro comum não há «mesmo centro».
 */

export interface MarcaDoDia {
  pessoa_id: string;
  data: string;
  estado: "pendente" | "aprovado" | "recusado" | "cancelado";
}

export interface ContagemDoDia {
  /** Pessoas distintas fora (aprovado + por decidir). */
  total: number;
  /** Destas, as que só estão fora por um pedido por decidir. */
  porDecidir: number;
}

/** A partir de quantas pessoas do mesmo centro fora o dia é destacado. */
export const LIMIAR_SOBREPOSICAO = 2;

/** grupo (centro) → data → contagem. */
export type ContagensPorGrupo = Map<string, Map<string, ContagemDoDia>>;

export function contarForaPorDia(
  marcas: readonly MarcaDoDia[],
  grupoDe: (pessoaId: string) => string | null,
  contaODia: (data: string) => boolean = () => true,
): ContagensPorGrupo {
  // grupo → data → pessoa → tem dia aprovado?
  const estado = new Map<string, Map<string, Map<string, boolean>>>();
  for (const marca of marcas) {
    if (marca.estado !== "aprovado" && marca.estado !== "pendente") continue;
    const grupo = grupoDe(marca.pessoa_id);
    if (grupo === null) continue;
    if (!contaODia(marca.data)) continue;
    const porData = estado.get(grupo) ?? new Map<string, Map<string, boolean>>();
    estado.set(grupo, porData);
    const pessoas = porData.get(marca.data) ?? new Map<string, boolean>();
    porData.set(marca.data, pessoas);
    pessoas.set(marca.pessoa_id, (pessoas.get(marca.pessoa_id) ?? false) || marca.estado === "aprovado");
  }

  const resultado: ContagensPorGrupo = new Map();
  for (const [grupo, porData] of estado) {
    const contagens = new Map<string, ContagemDoDia>();
    for (const [data, pessoas] of porData) {
      let porDecidir = 0;
      for (const aprovado of pessoas.values()) if (!aprovado) porDecidir += 1;
      contagens.set(data, { total: pessoas.size, porDecidir });
    }
    resultado.set(grupo, contagens);
  }
  return resultado;
}

/** O dia tem duas ou mais pessoas do mesmo centro fora. */
export function eSobreposicao(contagem: ContagemDoDia | undefined): boolean {
  return (contagem?.total ?? 0) >= LIMIAR_SOBREPOSICAO;
}

/**
 * A sobreposição só existe por causa de pedidos por decidir: tirando quem só está fora por decidir, ficavam menos de
 * duas pessoas. É o caso que interessa a quem aprova (aprovar cria a sobreposição).
 */
export function sobreposicaoDependeDePedidos(contagem: ContagemDoDia | undefined): boolean {
  if (!contagem || !eSobreposicao(contagem)) return false;
  return contagem.total - contagem.porDecidir < LIMIAR_SOBREPOSICAO;
}

/** Os dias de sobreposição de um grupo, por ordem. */
export function diasComSobreposicao(contagens: Map<string, ContagemDoDia> | undefined): string[] {
  if (!contagens) return [];
  return [...contagens].filter(([, c]) => eSobreposicao(c)).map(([data]) => data).sort();
}
