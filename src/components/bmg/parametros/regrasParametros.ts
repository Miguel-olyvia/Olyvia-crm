// BMG-Services (fase 2): rótulos dos Parâmetros do Método BMG. Os grupos, rótulos, unidades e limites vêm do servidor
// (bmg_metodo_param_def via bmg_ler_metodo); aqui só os textos fixos do ecrã.
import type { EstadoVersaoMetodo, NivelPacote, ServicoPedido } from "@/hooks/bmg/tiposF2";

/** Os três pacotes do orçamento. */
export const PACOTES_METODO: readonly NivelPacote[] = ["Good", "Better", "Best"];

/** Os serviços que um pacote pode levar além do FM (sempre incluído), com a empresa que os faz. */
export const SERVICOS_PACOTE: readonly { codigo: ServicoPedido; nome: string; empresa: string }[] = [
  { codigo: "S3", nome: "Limpeza", empresa: "BMClean" },
  { codigo: "S2", nome: "Manutenção", empresa: "BM24" },
  { codigo: "S4", nome: "Concierge", empresa: "BMConcierge" },
];

export const DESCRICAO_AUTOMATICA: Record<NivelPacote, string> = {
  Good: "1.º serviço pedido",
  Better: "2 primeiros serviços pedidos",
  Best: "todos os serviços pedidos",
};

export const ROTULO_ESTADO_VERSAO: Record<EstadoVersaoMetodo, string> = { rascunho: "Rascunho", validada: "Validada", substituida: "Substituída" };
export const TOM_ESTADO_VERSAO: Record<EstadoVersaoMetodo, "medio" | "bom" | "sem"> = { rascunho: "medio", validada: "bom", substituida: "sem" };

/** As colunas da lista de versões. */
export const COLUNAS_VERSOES = ["Versão", "Estado", "Validada por", "Validada em", "Nota", ""] as const;

/** «38,5» para o campo (vírgula decimal). */
export const valorCampo = (v: number | null | undefined): string => (v == null ? "" : String(v).replace(".", ","));
